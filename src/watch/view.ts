import { ItemView, Notice, TFile } from 'obsidian';
import type { WorkspaceLeaf } from 'obsidian';
import type { YouTubeDestination } from '../platform/youtube.ts';
import { youtubeTimeUrl } from '../platform/youtube.ts';
import { WatchPlayer } from './player.ts';
import type { WatchPlayback, WatchPlayerCallbacks } from './player.ts';
import { LocalWatchPlayer } from './local-player.ts';
import { formatTime, transcriptPresentation } from '../platform/transcript.ts';
import { previewInputAllowed } from '../platform/preview-input.ts';
import { cacheMetadataOnlyChange } from '../platform/note/watch-cache-metadata.ts';

export const watchViewType = 'arbor-youtube-watch';
export interface WatchSegment {
  text: string;
  lineStart: number;
  lineEnd: number;
  seconds?: number;
  sourceIndex?: number;
}
export interface WatchHeading {
  text: string;
  level: number;
  lineStart: number;
  lineEnd: number;
}
export interface WatchDocument {
  snapshot: string;
  title: string;
  destination: YouTubeDestination;
  seconds?: number;
  bookmark?: string;
  segments: WatchSegment[];
  headings?: WatchHeading[];
  hasTranscript?: boolean;
  playbackSupported?: boolean;
  localVideoUrl?: string;
}
export interface WatchPlaybackObservation {
  readonly ready: boolean;
  readonly seconds?: number;
  readonly activeCueSeconds?: number;
  readonly cueStarts: readonly number[];
}
export interface WatchServices {
  read(file: TFile): Promise<WatchDocument>;
  save(
    file: TFile,
    snapshot: string,
    patch: { playback_seconds?: number; bookmark?: string },
  ): Promise<string>;
  canClip(snapshot: string, parts: { index: number; from: number; to: number }[]): boolean;
  decorateClippings?(
    file: TFile,
    snapshot: string,
    paragraphs: readonly { element: HTMLElement; lineStart: number; lineEnd: number }[],
  ): () => void;
  clip(
    file: TFile,
    snapshot: string,
    parts: { index: number; from: number; to: number }[],
    seconds?: number,
  ): Promise<{ snapshot: string; message: string }>;
  fetchTranscript?(
    file: TFile,
    retry?: boolean,
  ): Promise<{ markdown: string; videoId: string; language?: string }>;
  saveTranscript?(
    file: TFile,
    snapshot: string,
    markdown: string,
    videoId: string,
  ): Promise<string>;
  pasteTranscript?(): Promise<string | undefined>;
  parseTranscript?(text: string): { markdown: string; language?: string };
  markdown(file: TFile, leaf: WorkspaceLeaf): Promise<void>;
  done(file: TFile): Promise<string>;
  cache?(file: TFile): Promise<void>;
  trash?(
    file: TFile,
    current: () => boolean,
  ): Promise<
    | { outcome: 'deleted'; path: string }
    | { outcome: 'blocked' | 'protected'; path: string; message: string }
  >;
  player?: (
    container: HTMLElement,
    videoId: string,
    callbacks: WatchPlayerCallbacks,
  ) => WatchPlayback;
}
const MAX_SECONDS = 604800;
const bounded = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(MAX_SECONDS, n)) : 0);

export class WatchView extends ItemView {
  file: TFile | null = null;
  private services: WatchServices;
  private doc?: WatchDocument;
  private generation = 0;
  private closed = true;
  private closing = false;
  private player?: WatchPlayback;
  // Write readbacks can adopt a newer document without replacing its live player.
  private playbackLocalVideoUrl?: string;
  private loaded = false;
  private playing = false;
  private wasActive = false;
  private resumeOnActivate = false;
  private playRequested = false;
  private loadingPlayer = false;
  private inspecting?: number;
  private seconds = 0;
  private savedSeconds = 0;
  private played = false;
  private snapshot = '';
  private busy = false;
  private trashGeneration?: number;
  private conflict = false;
  private progressTimer?: ReturnType<typeof setTimeout>;
  private chain: Promise<unknown> = Promise.resolve();
  private status?: HTMLElement;
  private clipAction?: HTMLElement;
  private continueAction?: HTMLElement;
  private returnAction?: HTMLElement;
  private youtubeAction?: HTMLElement;
  private transcript?: HTMLElement;
  private disposeClippings?: () => void;
  private playerBox?: HTMLElement;
  private selection?: { parts: { index: number; from: number; to: number }[]; text: string };
  private bookmarkTimer?: ReturnType<typeof setTimeout>;
  private pendingBookmark?: string;
  private inspectionVersion = 0;
  private playerGeneration = 0;
  private playerMessage?: string;
  private autoplayPending = true;
  private transcriptPending = true;
  private transcriptLoading = false;
  private transcriptMessage?: string;
  private headerActions: HTMLElement[] = [];
  private manualScroll = false;
  private transcriptScrollTop = 0;
  private browsePaused = false;
  private returnPlayback?: HTMLButtonElement;
  private selecting = false;
  private pointerStart?: { x: number; y: number };
  private suppressSeek = false;
  private listeners: Array<() => void> = [];
  constructor(leaf: WorkspaceLeaf, services: WatchServices) {
    super(leaf);
    this.services = services;
  }
  getViewType(): string {
    return watchViewType;
  }
  getDisplayText(): string {
    return this.doc?.title ?? 'Watch';
  }
  getIcon(): string {
    return 'play';
  }
  getState(): Record<string, unknown> {
    return { file: this.file?.path ?? null };
  }
  playbackObservation(): WatchPlaybackObservation | undefined {
    if (this.closed || this.closing || !this.doc) return;
    const active = this.transcript?.querySelector<HTMLElement>('.arbor-watch-paragraph.is-active');
    const cue = active ? this.doc.segments[Number(active.dataset.index)]?.seconds : undefined;
    const cueStarts = Object.freeze(
      this.doc.segments
        .map((segment) => segment.seconds)
        .filter((seconds): seconds is number => seconds !== undefined && Number.isFinite(seconds)),
    );
    let seconds: number | undefined;
    if (this.loaded && !this.loadingPlayer && this.player) {
      try {
        const actual = this.player.observeTime();
        if (actual !== undefined && Number.isFinite(actual)) seconds = actual;
      } catch {
        // Observation must not change playback or turn SDK getter failures into UI state.
      }
    }
    return Object.freeze({
      ready: seconds !== undefined,
      seconds,
      activeCueSeconds: cue !== undefined && Number.isFinite(cue) ? cue : undefined,
      cueStarts,
    });
  }
  async setState(
    state: { file?: unknown },
    result: Parameters<ItemView['setState']>[1],
  ): Promise<void> {
    const generation = ++this.generation;
    await this.stopPlayer();
    if (generation !== this.generation || this.closed) return;
    this.listeners.splice(0).forEach((remove) => remove());
    clearTimeout(this.bookmarkTimer);
    clearTimeout(this.progressTimer);
    this.selection = undefined;
    const file =
      typeof state.file === 'string' ? this.app.vault.getAbstractFileByPath(state.file) : null;
    this.file = file instanceof TFile ? file : null;
    this.resetFile();
    if (!this.file) this.renderMessage('This Watch item is unavailable.');
    else {
      try {
        const doc = await this.services.read(this.file);
        if (this.closed || generation !== this.generation) return;
        this.doc = doc;
        this.playbackLocalVideoUrl = doc.localVideoUrl;
        this.snapshot = doc.snapshot;
        this.seconds = bounded(doc.seconds ?? 0);
        this.savedSeconds = this.seconds;
        this.played = false;
        this.render();
      } catch (error) {
        if (this.closed || generation !== this.generation) return;
        this.renderMessage(error instanceof Error ? error.message : String(error));
      }
    }
    if (this.closed || generation !== this.generation) return;
    // Keep the public state lifecycle after the document is ready. The base can
    // be a no-op; rendering maintains this view's scoped native title.
    await super.setState(state, result);
    if (!this.closed && generation === this.generation) this.startWhenActive();
  }
  async refreshIfChanged(options: { cacheMetadataOnly?: boolean } = {}): Promise<void> {
    await this.flush();
    const file = this.file,
      generation = this.generation,
      snapshot = this.snapshot;
    if (!file || this.closed) return;
    const latest = await this.services.read(file);
    if (this.closed || this.file !== file || generation !== this.generation) return;
    // A background cache callback may adopt only parser-proven cache metadata.
    // It must never reload unrelated edits or hand off an active player.
    const metadataChanged =
      latest.snapshot !== this.snapshot && cacheMetadataOnlyChange(this.snapshot, latest.snapshot);
    if (options.cacheMetadataOnly) {
      if (latest.snapshot !== this.snapshot && !metadataChanged) return;
      this.doc = latest;
      this.snapshot = latest.snapshot;
      return;
    }
    if (metadataChanged && latest.localVideoUrl === this.playbackLocalVideoUrl) {
      this.doc = latest;
      this.snapshot = latest.snapshot;
      return;
    }
    // Own queued writes can finish during this read. Neither an old observation of
    // our starting snapshot nor the newly adopted snapshot justifies a live reset.
    if (
      (latest.snapshot !== snapshot && latest.snapshot !== this.snapshot) ||
      latest.localVideoUrl !== this.playbackLocalVideoUrl
    )
      await this.reloadSource();
  }
  private startWhenActive(): void {
    if (this.closed || this.closing || !this.doc || this.app.workspace?.activeLeaf !== this.leaf)
      return;
    this.wasActive = true;
    if (this.autoplayPending && !this.loaded && this.doc.destination.kind === 'video') {
      this.autoplayPending = false;
      void this.loadPlayer();
    }
    if (
      this.transcriptPending &&
      !this.hasTranscript() &&
      this.doc.destination.kind === 'video' &&
      this.services.fetchTranscript
    ) {
      this.transcriptPending = false;
      void this.retrieveTranscript();
    }
  }
  /** Explicit user selection may resume a deliberate pause; passive activation may not. */
  requestPlayback(): void {
    if (
      this.closed ||
      this.closing ||
      !this.file ||
      !this.doc ||
      this.leaf.view !== this ||
      this.app.workspace.activeLeaf !== this.leaf ||
      this.app.vault.getAbstractFileByPath(this.file.path) !== this.file ||
      this.trashGeneration === this.generation
    )
      return;
    this.startWhenActive();
    this.playPlayer();
  }
  private playPlayer(): void {
    if (
      !this.loaded ||
      this.loadingPlayer ||
      this.playRequested ||
      !this.player?.play ||
      this.player.isPlaying?.() === true
    )
      return;
    this.playRequested = true;
    this.player.play();
  }
  private activeLeafChanged = (): void => {
    if (this.app.workspace?.activeLeaf === this.leaf) {
      this.startWhenActive();
      if (this.resumeOnActivate && this.loaded && !this.loadingPlayer) {
        this.resumeOnActivate = false;
        this.playPlayer();
      }
    } else if (this.loadingPlayer) {
      this.wasActive = false;
      this.playing = false;
      this.resumeOnActivate = false;
      // A pending IFrame API load must not start audio after the user leaves.
      this.playerGeneration++;
      this.player?.destroy();
      this.player = undefined;
      this.loaded = false;
      this.loadingPlayer = false;
      this.autoplayPending = true;
      this.render();
    } else if (this.wasActive) {
      this.wasActive = false;
      this.playRequested = false;
      // Native pause is synchronous, but its state event may still be queued.
      this.resumeOnActivate = this.player?.isPlaying
        ? this.player.isPlaying() === true
        : this.playing;
      this.player?.pause();
    }
  };
  async onOpen(): Promise<void> {
    this.closed = false;
    this.closing = false;
    if (this.app.workspace?.on)
      this.registerEvent(this.app.workspace.on('active-leaf-change', this.activeLeafChanged));
    this.contentEl.classList.add('arbor-watch');
    this.contentEl.empty();
    this.youtubeAction = this.addAction('external-link', 'Open in YouTube', () => {
      const url = this.youtubeAction?.dataset.url;
      if (url) this.contentEl.ownerDocument.defaultView?.open(url, '_blank', 'noopener,noreferrer');
    });
    this.clipAction = this.addAction('scissors', 'Keep clipping', () => this.keepClipping());
    this.clipAction.addEventListener('mousedown', (event) => event.preventDefault());
    this.continueAction = this.addAction('play', 'Continue from here', () => {
      if (this.inspecting !== undefined)
        void this.savePatch({ playback_seconds: bounded(this.inspecting) }, true);
    });
    this.returnAction = this.addAction('undo-2', 'Return to saved position', () => {
      if (this.inspecting === undefined) return;
      this.inspectionVersion++;
      this.inspecting = undefined;
      this.player?.seek(this.savedSeconds);
      this.seconds = this.savedSeconds;
      this.updateActiveCue(this.savedSeconds);
      this.updateTimeLinks();
      this.renderInspectionControls();
    });
    const cacheAction = this.services.cache
      ? this.addAction('download', 'Cache video', () => {
          const file = this.file;
          if (file && !this.closed && !this.closing && this.doc?.destination.kind === 'video')
            void this.services.cache!(file).catch((error) => {
              if (this.file === file && !this.closed && !this.closing)
                this.statusText(error instanceof Error ? error.message : String(error), true);
            });
        })
      : undefined;
    if (cacheAction) cacheAction.dataset.watchCacheAction = 'true';
    cacheAction?.addEventListener('mousedown', (event) => event.preventDefault());
    this.headerActions = [
      this.youtubeAction,
      ...(cacheAction ? [cacheAction] : []),
      this.addAction('file-pen-line', 'Open Markdown', () => void this.openMarkdown()),
      this.addAction('archive', 'Done', () => void this.markDone()),
      this.clipAction,
      this.continueAction,
      this.returnAction,
    ];
    for (const action of this.headerActions)
      action.classList.add('arbor-queue-native-action', 'arbor-watch-action');
    this.renderInspectionControls();
  }
  async onClose(): Promise<void> {
    this.closing = true;
    this.renderInspectionControls();
    this.browsePaused = false;
    this.returnPlayback?.remove();
    this.returnPlayback = undefined;
    this.clearClippingDecorations();
    this.playerGeneration++;
    clearTimeout(this.progressTimer);
    clearTimeout(this.bookmarkTimer);
    await this.stopPlayer();
    this.closed = true;
    this.generation++;
    this.player?.destroy();
    this.player = undefined;
    this.listeners.splice(0).forEach((remove) => remove());
    this.headerActions.splice(0).forEach((action) => action.remove());
  }
  private resetFile(): void {
    this.clearClippingDecorations();
    this.playerGeneration++;
    this.player?.destroy();
    this.player = undefined;
    this.loaded = false;
    this.loadingPlayer = false;
    this.autoplayPending = true;
    this.transcriptPending = true;
    this.transcriptLoading = false;
    this.transcriptMessage = undefined;
    this.playerMessage = undefined;
    this.doc = undefined;
    this.inspecting = undefined;
    this.conflict = false;
    this.manualScroll = false;
    this.transcriptScrollTop = 0;
    this.browsePaused = false;
    if (this.returnPlayback) this.returnPlayback.hidden = true;
    this.selecting = false;
    this.pointerStart = undefined;
    this.suppressSeek = false;
    this.pendingBookmark = undefined;
    clearTimeout(this.progressTimer);
    this.renderInspectionControls();
    if (this.youtubeAction) delete this.youtubeAction.dataset.url;
  }
  private statusText(text: string, alert = false): void {
    if (this.status) {
      this.status.textContent = text;
      this.status.setAttribute('role', alert ? 'alert' : 'status');
      if (alert && !this.status.querySelector('button') && this.file) {
        if (this.conflict)
          this.button(this.status, 'Reload source', () => void this.reloadSource());
        this.button(this.status, 'Open Markdown', () => void this.openMarkdown());
      }
    }
  }
  private updateHeaderTitle(): void {
    if (this.closed || this.closing) return;
    const header = this.containerEl?.querySelector('.view-header-title');
    const title = this.getDisplayText();
    if (header && header.textContent !== title) header.textContent = title;
  }
  private renderMessage(text: string): void {
    this.updateHeaderTitle();
    this.clearClippingDecorations();
    this.contentEl.empty();
    this.status = this.contentEl.createDiv({ text, attr: { role: 'alert' } });
    const row = this.contentEl.createDiv();
    if (this.file)
      this.button(row, 'Open Markdown', () => void this.services.markdown(this.file!, this.leaf));
  }
  private button(
    parent: HTMLElement,
    label: string,
    action: () => void,
    disabled = false,
  ): HTMLButtonElement {
    const b = parent.createEl('button', { text: label, cls: 'arbor-watch-fallback' });
    b.disabled = disabled;
    b.addEventListener('click', action);
    return b;
  }
  private render(): void {
    if (!this.doc || !this.file) return;
    this.observeTranscriptScroll();
    const pausedScrollTop = this.browsePaused ? this.transcript?.scrollTop : undefined;
    this.updateHeaderTitle();
    if (this.loaded && this.playerBox && this.transcript) {
      this.fillTranscript();
      this.schemaNotice();
      this.renderInspectionControls();
      this.statusText(this.playerMessage ?? '', !!this.playerMessage);
      this.updateTimeLinks();
      if (this.doc.bookmark) this.restoreBookmark(this.doc.bookmark);
      if (pausedScrollTop !== undefined) this.setTranscriptScrollTop(pausedScrollTop);
      return;
    }
    this.listeners.splice(0).forEach((remove) => remove());
    this.clearClippingDecorations();
    this.contentEl.empty();
    this.status = this.contentEl.createDiv({
      cls: 'arbor-watch-status',
      attr: { role: 'status', 'aria-live': 'polite' },
    });
    this.statusText(this.playerMessage ?? '', !!this.playerMessage);
    this.schemaNotice();
    if (this.conflict) this.button(this.contentEl, 'Reload source', () => void this.reloadSource());
    this.playerBox = this.contentEl.createDiv({ cls: 'arbor-watch-player' });
    this.playerBox.hidden = false;
    if (this.doc.destination.kind !== 'video')
      this.playerBox.createEl('p', {
        text:
          this.doc.destination.kind === 'playlist'
            ? 'This playlist is available on YouTube; it is not a single seekable video.'
            : 'This YouTube page cannot be embedded as a single video.',
      });
    this.renderInspectionControls();
    this.updateTimeLinks();
    this.transcript = this.contentEl.createDiv({
      cls: 'arbor-watch-transcript',
      attr: { 'aria-label': 'Transcript' },
    });
    this.fillTranscript();
    this.returnPlayback = this.contentEl.createEl('button', {
      text: 'Return to playback',
      cls: 'arbor-watch-return-playback',
    });
    this.updateReturnToPlayback();
    this.listen(this.returnPlayback, 'mousedown', (event) => event.preventDefault());
    this.listen(this.returnPlayback, 'click', () => {
      if (this.closed || this.closing) return;
      const current = this.player?.currentTime() ?? this.inspecting ?? this.seconds;
      const paragraph = this.updateActiveCue(current);
      if (!paragraph) return;
      const selection = this.contentEl.ownerDocument.getSelection();
      if (
        selection &&
        this.transcript?.contains(selection.anchorNode) &&
        this.transcript.contains(selection.focusNode)
      )
        selection.removeAllRanges();
      this.captureSelection();
      this.browsePaused = false;
      this.manualScroll = false;
      this.returnPlayback!.hidden = true;
      this.centerPassage(paragraph);
    });
    const ownerDocument = this.contentEl.ownerDocument;
    this.listen(ownerDocument, 'keydown', this.trashKeydown);
    this.listen(this.transcript, 'pointerdown', (event) => {
      const pointer = event as PointerEvent;
      if (pointer.button !== 0) return;
      this.manualScroll = true;
      this.selecting = true;
      this.suppressSeek = false;
      this.pointerStart = { x: pointer.clientX, y: pointer.clientY };
    });
    this.listen(ownerDocument, 'pointermove', (event) => {
      const pointer = event as PointerEvent;
      if (
        this.pointerStart &&
        Math.hypot(pointer.clientX - this.pointerStart.x, pointer.clientY - this.pointerStart.y) > 4
      )
        this.suppressSeek = true;
    });
    const endSelection = () => {
      this.selecting = false;
      this.pointerStart = undefined;
      this.captureSelection();
    };
    this.listen(ownerDocument, 'pointerup', endSelection);
    this.listen(ownerDocument, 'pointercancel', () => {
      this.suppressSeek = true;
      endSelection();
    });
    this.listen(this.transcript, 'mouseup', () => this.captureSelection());
    this.listen(this.transcript, 'keyup', () => this.captureSelection());
    const selectionChange = () => this.captureSelection();
    this.listen(ownerDocument, 'selectionchange', selectionChange);
    this.transcriptScrollTop = this.transcript.scrollTop;
    this.listen(this.transcript, 'scroll', () => {
      this.observeTranscriptScroll();
      if (this.manualScroll) this.captureBookmark();
    });
    this.listen(this.transcript, 'keydown', (event) => {
      const key = (event as KeyboardEvent).key;
      if (['Tab', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(key)) {
        this.manualScroll = true;
      }
    });
    this.listen(this.transcript, 'wheel', () => {
      this.manualScroll = true;
    });
    this.listen(this.transcript, 'touchmove', () => {
      this.manualScroll = true;
    });
    const window = ownerDocument.defaultView;
    if (window)
      this.listen(window, 'online', () => {
        if (this.closed || this.closing || this.loadingPlayer) return;
        if (this.playerMessage) {
          this.playerGeneration++;
          this.player?.destroy();
          this.player = undefined;
          this.loaded = false;
        }
        if (!this.loaded) {
          this.autoplayPending = true;
          this.startWhenActive();
        }
      });
    this.listen(ownerDocument, 'visibilitychange', this.visibility);
    if (this.doc.bookmark) this.restoreBookmark(this.doc.bookmark);
    if (pausedScrollTop !== undefined) this.setTranscriptScrollTop(pausedScrollTop);
  }
  private schemaNotice(): void {
    this.contentEl.querySelector('.arbor-watch-schema')?.remove();
    if (this.doc?.playbackSupported === false) {
      const notice = this.contentEl.createDiv({
        cls: 'arbor-watch-schema',
        text: 'To save watching progress, declare playback_seconds as Number in the article Fileclass schema. Video and transcript remain available.',
        attr: { role: 'note' },
      });
      this.status?.after(notice);
    }
  }
  private hasTranscript(): boolean {
    return (
      this.doc?.hasTranscript ??
      !!this.doc?.segments.some((segment) => segment.seconds !== undefined)
    );
  }
  private clearClippingDecorations(): void {
    const dispose = this.disposeClippings;
    this.disposeClippings = undefined;
    dispose?.();
  }
  private fillTranscript(): void {
    if (this.closed || this.closing || !this.transcript || !this.doc) return;
    this.clearClippingDecorations();
    this.transcript.empty();
    this.updateReturnToPlayback();
    if (!this.hasTranscript()) {
      this.transcript.createEl('p', {
        text:
          'No transcript is saved. ' +
          (this.transcriptMessage ??
            'Available captions will appear here; you can also paste a transcript.'),
        attr: { role: 'status' },
      });
      const actions = this.transcript.createDiv({ cls: 'arbor-watch-transcript-actions' });
      if (this.services.fetchTranscript && this.doc.destination.kind === 'video')
        this.button(
          actions,
          'Get transcript',
          () => void this.retrieveTranscript(true),
          this.transcriptLoading,
        );
      if (this.services.pasteTranscript)
        this.button(
          actions,
          'Paste transcript',
          () => void this.importTranscript(),
          this.transcriptLoading,
        );
      return;
    }
    const headings = [...(this.doc.headings ?? [])].sort((a, b) => a.lineStart - b.lineStart);
    let nextHeading = 0;
    const renderHeadingsBefore = (line: number) => {
      while (nextHeading < headings.length && headings[nextHeading]!.lineStart < line) {
        const heading = headings[nextHeading++]!;
        const tag = (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)[heading.level - 1] ?? 'h6';
        this.transcript!.createEl(tag, { text: heading.text, cls: 'arbor-watch-heading' });
      }
    };
    if (!this.doc.segments.length) {
      renderHeadingsBefore(Infinity);
      this.transcript.createEl('p', {
        text: 'The saved Transcript section is empty. Open Markdown to fill or remove its heading, then reload the source.',
        attr: { role: 'status' },
      });
      this.button(this.transcript, 'Reload source', () => void this.reloadSource());
      return;
    }
    const paragraphs: { element: HTMLElement; lineStart: number; lineEnd: number }[] = [];
    this.doc.segments.forEach((seg, index) => {
      renderHeadingsBefore(seg.lineStart);
      const p = this.transcript!.createEl('p', { cls: 'arbor-watch-paragraph' });
      p.dataset.index = String(index);
      if (seg.seconds !== undefined) {
        p.classList.add('arbor-watch-timed');
        p.tabIndex = 0;
        p.setAttribute('aria-description', 'Seek video to this passage');
        const seek = () => {
          if (this.selecting || this.hasActiveSelection()) return;
          this.inspect(seg.seconds!);
        };
        const interactive = (target: EventTarget | null) => {
          const node = target as Node | null;
          const element = node?.nodeType === 1 ? (node as Element) : node?.parentElement;
          return !!element?.closest(
            '.arbor-note-pills, .arbor-clipped, a, button, input, textarea, select, [role="button"], [role="link"], [contenteditable="true"]',
          );
        };
        p.addEventListener('click', (event) => {
          if (!this.suppressSeek && !interactive(event.target)) seek();
        });
        p.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !interactive(event.target)) {
            event.preventDefault();
            seek();
          }
        });
      }
      const element = p.createSpan({ text: seg.text, cls: 'arbor-watch-text' });
      paragraphs.push({ element, lineStart: seg.lineStart, lineEnd: seg.lineEnd });
    });
    renderHeadingsBefore(Infinity);
    if (this.file)
      this.disposeClippings = this.services.decorateClippings?.(
        this.file,
        this.snapshot,
        paragraphs,
      );
    this.updateActiveCue(this.inspecting ?? this.seconds);
  }
  private async retrieveTranscript(retry = false): Promise<void> {
    const file = this.file,
      generation = this.generation,
      videoId = this.doc?.destination.videoId;
    if (
      !file ||
      this.closed ||
      this.closing ||
      this.transcriptLoading ||
      this.hasTranscript() ||
      !videoId ||
      !this.services.fetchTranscript
    )
      return;
    this.transcriptLoading = true;
    this.transcriptMessage = 'Retrieving available YouTube captions…';
    this.fillTranscript();
    try {
      const result = await this.services.fetchTranscript(file, retry);
      if (this.closed || this.closing || generation !== this.generation || this.file !== file)
        return;
      if (result.videoId !== videoId || this.doc?.destination.videoId !== videoId)
        throw new Error(
          'The video source changed during retrieval. Reload source before continuing.',
        );
      await this.persistTranscript(file, result.markdown, videoId);
    } catch (error) {
      if (!this.closed && generation === this.generation && this.file === file)
        this.transcriptMessage = `${error instanceof Error ? error.message : String(error)} Paste a transcript to keep reading here.`;
    } finally {
      if (!this.closed && !this.closing && generation === this.generation && this.file === file) {
        this.transcriptLoading = false;
        if (!this.hasTranscript()) this.fillTranscript();
      }
    }
  }
  private async importTranscript(): Promise<void> {
    const file = this.file,
      generation = this.generation,
      videoId = this.doc?.destination.videoId;
    if (
      !file ||
      this.closed ||
      this.closing ||
      this.transcriptLoading ||
      !videoId ||
      !this.services.pasteTranscript ||
      !this.services.parseTranscript
    )
      return;
    try {
      const input = await this.services.pasteTranscript();
      if (
        input === undefined ||
        this.closed ||
        this.closing ||
        generation !== this.generation ||
        this.file !== file
      )
        return;
      this.transcriptLoading = true;
      const result = this.services.parseTranscript(input);
      await this.persistTranscript(file, result.markdown, videoId);
    } catch (error) {
      if (!this.closed && generation === this.generation && this.file === file) {
        this.transcriptMessage = error instanceof Error ? error.message : String(error);
        this.fillTranscript();
      }
    } finally {
      if (!this.closed && !this.closing && generation === this.generation && this.file === file) {
        this.transcriptLoading = false;
        if (!this.hasTranscript()) this.fillTranscript();
      }
    }
  }
  private async persistTranscript(file: TFile, markdown: string, videoId: string): Promise<void> {
    if (!this.services.saveTranscript) throw new Error('Transcript saving is unavailable.');
    const generation = this.generation;
    await this.enqueue(async () => {
      if (this.closed || this.closing || generation !== this.generation || this.file !== file)
        return;
      if (this.doc?.destination.videoId !== videoId)
        throw new Error('The video source changed before transcript saving. Reload source.');
      const snapshot = await this.services.saveTranscript!(file, this.snapshot, markdown, videoId);
      if (this.file !== file || this.closed) return;
      this.snapshot = snapshot;
      const document = await this.services.read(file);
      if (document.snapshot !== snapshot)
        throw new Error(
          'The transcript was saved, but the note changed again. Reload source before continuing.',
        );
      this.doc = document;
    });
    if (this.closed || generation !== this.generation || this.file !== file) return;
    this.selection = undefined;
    this.render();
  }
  private visibility = (): void => {
    if (this.contentEl.ownerDocument.visibilityState === 'hidden') void this.flush();
  };
  private updateTimeLinks(): void {
    if (this.youtubeAction && this.doc)
      this.youtubeAction.dataset.url = youtubeTimeUrl(
        this.doc.destination,
        this.inspecting ?? this.player?.currentTime() ?? this.seconds,
      );
  }
  private stopPlayer(): Promise<void> {
    const player = this.player;
    this.playerGeneration++;
    this.loadingPlayer = false;
    this.playRequested = false;
    this.playing = false;
    this.wasActive = false;
    this.resumeOnActivate = false;
    player?.pause();
    // Capture the last position before destroying, but never leave audio/initialization
    // alive while a guarded write or readback is waiting.
    const pending = this.flush();
    player?.destroy();
    this.player = undefined;
    this.loaded = false;
    return pending;
  }
  private async loadPlayer(): Promise<void> {
    const d = this.doc;
    if (this.closed || this.closing || this.loaded || this.loadingPlayer) return;
    if (!d?.localVideoUrl && this.contentEl.ownerDocument.defaultView?.navigator.onLine === false) {
      this.playerMessage =
        'You appear to be offline. The video will retry when you reconnect; the saved transcript remains available.';
      this.statusText(this.playerMessage, true);
      return;
    }
    if (!d || d.destination.kind !== 'video' || !d.destination.videoId || !this.playerBox) {
      this.statusText('A single embeddable video is not available.', true);
      return;
    }
    this.loaded = true;
    this.loadingPlayer = true;
    if (this.playerMessage && !this.conflict) this.statusText('');
    this.playerMessage = undefined;
    this.playerBox.empty();
    this.playerBox.hidden = false;
    const callbacks: WatchPlayerCallbacks = {
      time: (t) => this.onTime(t),
      state: (s) => {
        if (s === 'playing' || s === 'paused' || s === 'ended') this.playRequested = false;
        if (s === 'playing') this.playing = true;
        if (s === 'paused' || s === 'ended') this.playing = false;
        if (s === 'playing' && this.playerMessage) {
          this.playerMessage = undefined;
          if (!this.conflict) this.statusText('');
        }
        if (s === 'playing' && !this.closed) this.followCurrent();
        if (s === 'paused' || s === 'ended') void this.flush();
      },
      error: (e) => {
        this.playRequested = false;
        this.playerMessage = e;
        this.statusText(e, true);
      },
    };
    const generation = this.generation;
    const playerGeneration = ++this.playerGeneration;
    const active = () =>
      !this.closed &&
      !this.closing &&
      generation === this.generation &&
      playerGeneration === this.playerGeneration;
    const guarded: WatchPlayerCallbacks = {
      time: (t) => {
        if (active()) this.onTime(t);
      },
      state: (s) => {
        if (!active()) return;
        callbacks.state(s);
      },
      error: (e) => {
        if (active()) callbacks.error(e);
      },
    };
    try {
      this.playbackLocalVideoUrl = d.localVideoUrl;
      this.player = this.services.player
        ? this.services.player(this.playerBox, d.destination.videoId, guarded)
        : d.localVideoUrl
          ? new LocalWatchPlayer(this.playerBox, d.localVideoUrl, guarded)
          : new WatchPlayer(this.playerBox, d.destination.videoId, guarded);
      await this.player.load(this.savedSeconds);
    } catch (e) {
      if (active()) {
        callbacks.error(e instanceof Error ? e.message : String(e));
        this.player?.destroy();
        this.player = undefined;
        this.loaded = false;
      }
    } finally {
      if (active()) this.loadingPlayer = false;
    }
  }
  private onTime(value: number): void {
    if (this.closed || !Number.isFinite(value)) return;
    const t = bounded(value);
    if (this.inspecting === undefined) {
      this.seconds = t;
      this.played = this.doc?.playbackSupported !== false;
      if (this.played && !this.progressTimer)
        this.progressTimer = setTimeout(() => {
          this.progressTimer = undefined;
          if (this.played && this.inspecting === undefined)
            void this.savePatch({ playback_seconds: this.seconds }).catch(() => {});
        }, 5000);
    } else this.inspecting = t;
    this.followCurrent(t);
    this.updateTimeLinks();
  }
  private inspect(seconds: number): void {
    this.inspectionVersion++;
    clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    this.inspecting = bounded(seconds);
    this.renderInspectionControls();
    this.player?.seek(this.inspecting);
    this.updateActiveCue(this.inspecting);
    this.updateTimeLinks();
  }
  private hasActiveSelection(): boolean {
    const selection = this.contentEl.ownerDocument.getSelection();
    return !!selection && !selection.isCollapsed;
  }
  private updateReturnToPlayback(): void {
    if (!this.returnPlayback) return;
    const hidden =
      !this.browsePaused || !this.transcript?.querySelector('.arbor-watch-paragraph.is-active');
    if (this.returnPlayback.hidden !== hidden) this.returnPlayback.hidden = hidden;
  }
  private observeTranscriptScroll(): void {
    if (!this.transcript) return;
    const current = this.transcript.scrollTop;
    if (this.manualScroll && current !== this.transcriptScrollTop) {
      this.browsePaused = true;
      this.updateReturnToPlayback();
    }
    this.transcriptScrollTop = current;
  }
  private setTranscriptScrollTop(value: number): void {
    if (!this.transcript) return;
    this.manualScroll = false;
    this.transcript.scrollTop = value;
    // Record own movements immediately: their scroll events can arrive after
    // new input, and must not be mistaken for a fresh manual movement.
    this.transcriptScrollTop = this.transcript.scrollTop;
  }
  private centerPassage(passage: HTMLElement): void {
    if (!this.transcript) return;
    const viewport = this.transcript.getBoundingClientRect();
    const rect = passage.getBoundingClientRect();
    // The same midpoint calculation converges for ordinary and oversized prose.
    // The browser owns the upper scroll bound; the first paragraph cannot go negative.
    this.setTranscriptScrollTop(
      Math.max(
        0,
        this.transcript.scrollTop + (rect.top + rect.bottom - viewport.top - viewport.bottom) / 2,
      ),
    );
  }
  private scrollPassage(passage: HTMLElement): void {
    if (!this.transcript) return;
    const viewport = this.transcript.getBoundingClientRect();
    const rect = passage.getBoundingClientRect();
    this.manualScroll = false;
    this.transcriptScrollTop = this.transcript.scrollTop;
    // A tall passage cannot fit. Leave it still while it spans the viewport;
    // otherwise align its nearest edge, not alternating between both ends.
    if (rect.top <= viewport.top && rect.bottom >= viewport.bottom) return;
    const oversized = rect.bottom - rect.top > viewport.bottom - viewport.top;
    if (rect.top < viewport.top)
      this.setTranscriptScrollTop(
        this.transcript.scrollTop +
          (oversized ? rect.bottom - viewport.bottom : rect.top - viewport.top),
      );
    else if (rect.bottom > viewport.bottom)
      this.setTranscriptScrollTop(
        this.transcript.scrollTop +
          (oversized ? rect.top - viewport.top : rect.bottom - viewport.bottom),
      );
  }
  private updateActiveCue(seconds: number): HTMLElement | null {
    if (!this.transcript) return null;
    let best: HTMLElement | null = null;
    for (const paragraph of this.transcript.querySelectorAll<HTMLElement>('[data-index]')) {
      const segment = this.doc?.segments[Number(paragraph.dataset.index)];
      if (segment?.seconds !== undefined && segment.seconds <= seconds) best = paragraph;
    }
    const previous = this.transcript.querySelector('.arbor-watch-paragraph.is-active');
    if (previous !== best) {
      previous?.classList.remove('is-active');
      previous?.removeAttribute('aria-current');
      best?.classList.add('is-active');
      best?.setAttribute('aria-current', 'true');
    }
    this.updateReturnToPlayback();
    return best;
  }
  private followCurrent(seconds = this.player?.currentTime()): void {
    if (seconds === undefined) return;
    // The browser can update scrollTop before delivering its queued scroll
    // event. Observe that manual movement before any automatic follow scroll.
    this.observeTranscriptScroll();
    const best = this.updateActiveCue(seconds);
    if (best && !this.browsePaused && !this.selecting && !this.hasActiveSelection())
      this.centerPassage(best);
  }
  private renderInspectionControls(): void {
    const update = (action: HTMLElement | undefined, visible: boolean, enabled = true) => {
      if (!action) return;
      action.hidden = !visible;
      action.setAttribute('aria-disabled', String(!visible || !enabled));
      action.toggleAttribute('disabled', !visible || !enabled);
      action.tabIndex = visible && enabled ? 0 : -1;
    };
    update(
      this.clipAction,
      !!this.selection,
      !this.busy && this.trashGeneration !== this.generation && !this.conflict,
    );
    update(
      this.continueAction,
      this.inspecting !== undefined,
      this.doc?.playbackSupported !== false && !this.conflict,
    );
    update(this.returnAction, this.inspecting !== undefined);
    const cacheAction = this.headerActions.find(
      (action) => action.dataset.watchCacheAction === 'true',
    );
    update(
      cacheAction,
      this.doc?.destination.kind === 'video',
      !this.busy &&
        this.trashGeneration !== this.generation &&
        !this.conflict &&
        !this.closed &&
        !this.closing,
    );
  }
  private listen(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.listeners.push(() => target.removeEventListener(type, listener));
  }
  private projectSelection():
    { parts: { index: number; from: number; to: number }[]; text: string } | undefined {
    const root = this.transcript;
    const selection = root?.ownerDocument.getSelection();
    if (!root || !this.doc || !selection || selection.rangeCount !== 1 || selection.isCollapsed)
      return;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;
    const parent = (node: Node) => (node.nodeType === 1 ? (node as Element) : node.parentElement);
    const controls =
      '.arbor-note-pills, button, input, textarea, select, [role="button"], [contenteditable="true"]';
    if (
      parent(range.startContainer)?.closest(controls) ||
      parent(range.endContainer)?.closest(controls)
    )
      return;
    const prose = (fragment: DocumentFragment | HTMLElement) => {
      fragment.querySelectorAll('.arbor-note-pills').forEach((element) => element.remove());
      if (
        fragment.querySelector(
          'button, input, textarea, select, img, iframe, video, audio, hr, br, [contenteditable="true"]',
        )
      )
        throw new Error('Generated content is not transcript prose.');
      return fragment.textContent ?? '';
    };
    const selectedProse = prose(range.cloneContents());
    const parts: { index: number; from: number; to: number }[] = [];
    const texts: string[] = [];
    for (const paragraph of root.querySelectorAll<HTMLElement>('[data-index]')) {
      const element = paragraph.querySelector<HTMLElement>('.arbor-watch-text');
      const index = Number(paragraph.dataset.index);
      const segment = this.doc.segments[index];
      if (!element || !segment || !range.intersectsNode(element)) continue;
      if (prose(element.cloneNode(true) as HTMLElement) !== segment.text) return;
      const walker = root.ownerDocument.createTreeWalker(element, 4);
      let first: { node: Text; offset: number } | undefined;
      let last: { node: Text; offset: number } | undefined;
      for (let at = walker.nextNode(); at; at = walker.nextNode()) {
        const node = at as Text;
        if (node.parentElement?.closest('.arbor-note-pills') || !range.intersectsNode(node))
          continue;
        const from = range.startContainer === node ? range.startOffset : 0;
        const to = range.endContainer === node ? range.endOffset : node.length;
        if (
          range.comparePoint(node, node.length) < 0 ||
          range.comparePoint(node, 0) > 0 ||
          to <= from
        )
          continue;
        first ??= { node, offset: from };
        last = { node, offset: to };
      }
      if (!first || !last) continue;
      const selected = root.ownerDocument.createRange();
      selected.setStart(first.node, first.offset);
      selected.setEnd(last.node, last.offset);
      const before = selected.cloneRange();
      before.selectNodeContents(element);
      before.setEnd(first.node, first.offset);
      const from = prose(before.cloneContents()).length;
      const text = prose(selected.cloneContents());
      parts.push({ index: segment.sourceIndex ?? index, from, to: from + text.length });
      texts.push(text);
    }
    if (
      !parts.length ||
      !selectedProse.trim() ||
      selectedProse !== texts.join('') ||
      !this.services.canClip(this.snapshot, parts)
    )
      return;
    return { parts, text: texts.join('\n\n') };
  }
  private captureSelection(): void {
    const hadSelection = !!this.selection;
    this.selection = undefined;
    try {
      this.selection = this.projectSelection();
    } catch {
      // Unsupported or stale projections are not attempted writes.
    }
    this.renderInspectionControls();
    if (hadSelection && !this.selection && !this.selecting) this.followCurrent();
  }
  keepClipping(): void {
    void this.clipSelection();
  }
  private async clipSelection(): Promise<void> {
    if (this.closed || this.closing) return;
    this.captureSelection();
    const selected = this.selection,
      file = this.file,
      generation = this.generation;
    if (!selected || !file) {
      new Notice('Select a passage within ordinary transcript prose to keep a clipping.');
      return;
    }
    if (this.busy || this.trashGeneration === this.generation || this.conflict) return;
    const seconds = this.inspecting ?? this.player?.currentTime() ?? this.seconds;
    this.busy = true;
    this.renderInspectionControls();
    try {
      const result = await this.enqueue(async () => {
        const latest = await this.services.read(file);
        if (this.file !== file || this.closed || generation !== this.generation)
          throw new Error('The Watch source changed before clipping.');
        if (latest.snapshot !== this.snapshot) {
          if (!cacheMetadataOnlyChange(this.snapshot, latest.snapshot))
            throw new Error('The note changed before clipping; reload source before continuing.');
          this.snapshot = latest.snapshot;
          this.doc = latest;
        }
        const freshSelection = this.projectSelection();
        const sameParts =
          freshSelection?.parts.length === selected.parts.length &&
          freshSelection.parts.every(
            (part, index) =>
              part.index === selected.parts[index].index &&
              part.from === selected.parts[index].from &&
              part.to === selected.parts[index].to,
          );
        if (!freshSelection || freshSelection.text !== selected.text || !sameParts)
          throw new Error('The selected passage changed before clipping; select it again.');
        const saved = await this.services.clip(file, this.snapshot, freshSelection.parts, seconds);
        if (this.file !== file || this.closed) return saved;
        this.snapshot = saved.snapshot;
        const doc = await this.services.read(file);
        if (doc.snapshot !== saved.snapshot)
          throw new Error(
            'The clipping was saved, but its source changed again; reload source before continuing.',
          );
        this.doc = doc;
        return saved;
      });
      if (this.file !== file || this.closed) return;
      this.observeTranscriptScroll();
      const scrollTop = this.transcript?.scrollTop ?? 0;
      this.selection = undefined;
      this.render();
      this.setTranscriptScrollTop(scrollTop);
      new Notice(result.message);
    } catch (e) {
      this.statusText(e instanceof Error ? e.message : String(e), true);
    } finally {
      this.busy = false;
      this.renderInspectionControls();
    }
  }
  private savePatch(
    patch: { playback_seconds?: number; bookmark?: string },
    adopt = false,
  ): Promise<void> {
    const file = this.file,
      generation = this.generation,
      inspectionVersion = this.inspectionVersion;
    if (!file || this.conflict) return Promise.resolve();
    if (patch.playback_seconds !== undefined && this.doc?.playbackSupported === false) {
      this.schemaNotice();
      return Promise.resolve();
    }
    return this.enqueue(async () => {
      const snapshot = this.snapshot;
      const next = await this.services.save(file, snapshot, patch);
      if (this.file !== file) return;
      // Navigation waits for this chain before replacing the file. Its queued bookmark
      // still needs the confirmed preceding snapshot even though generation has advanced.
      this.snapshot = next;
      if (generation !== this.generation) return;
      if (patch.bookmark !== undefined && this.pendingBookmark === patch.bookmark)
        this.pendingBookmark = undefined;
      if (patch.playback_seconds !== undefined) {
        this.savedSeconds = bounded(patch.playback_seconds);
        if (this.seconds === this.savedSeconds) this.played = false;
        if (adopt && inspectionVersion === this.inspectionVersion) {
          this.inspectionVersion++;
          this.seconds = this.savedSeconds;
          this.played = false;
          this.inspecting = undefined;
          this.renderInspectionControls();
        }
      }
    });
  }
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(() => {
      if (this.conflict)
        throw new Error(
          'A previous write was not confirmed; reload the source before trying again.',
        );
      return work();
    });
    this.chain = next.catch((e) => {
      this.conflict = true;
      this.statusText(
        `Save not confirmed; reload source before continuing: ${e instanceof Error ? e.message : String(e)}`,
        true,
      );
    });
    return next;
  }
  private async flush(): Promise<void> {
    clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    clearTimeout(this.bookmarkTimer);
    this.bookmarkTimer = undefined;
    const patch: { playback_seconds?: number; bookmark?: string } = {};
    if (this.pendingBookmark !== undefined) patch.bookmark = this.pendingBookmark;
    if (this.inspecting === undefined && this.player && this.played && !this.conflict) {
      this.seconds = bounded(this.player.currentTime() ?? this.seconds);
      patch.playback_seconds = this.seconds;
    }
    if (Object.keys(patch).length && !this.conflict) await this.savePatch(patch).catch(() => {});
    else await this.chain;
  }
  private ownsTrashFocus(): boolean {
    const document = this.contentEl.ownerDocument;
    const active = document.activeElement;
    return (
      !active || active === document.body || (this.containerEl ?? this.contentEl).contains(active)
    );
  }
  private readonly trashKeydown = (event: Event): void => {
    const key = event as KeyboardEvent;
    if (
      key.key !== 'x' ||
      key.shiftKey ||
      !this.services.trash ||
      !this.doc ||
      !this.file ||
      this.closed ||
      this.closing ||
      this.busy ||
      this.trashGeneration === this.generation ||
      this.conflict ||
      this.leaf.view !== this ||
      this.app.workspace.activeLeaf !== this.leaf ||
      !previewInputAllowed(key, this.contentEl)
    )
      return;
    const target = key.target as Node | null;
    const document = this.contentEl.ownerDocument;
    const active = document.activeElement;
    const root = this.containerEl ?? this.contentEl;
    // DOM focus can move to a sidebar before Obsidian updates activeLeaf.
    // Body keys are safe only when the document body itself owns focus.
    if (
      !target ||
      (!root.contains(target) && !(target === document.body && active === document.body)) ||
      !this.ownsTrashFocus() ||
      this.playerBox?.contains(target) ||
      (active && this.playerBox?.contains(active))
    )
      return;
    key.preventDefault();
    key.stopPropagation();
    void this.trash();
  };
  private async trash(): Promise<void> {
    const file = this.file,
      generation = this.generation,
      trash = this.services.trash;
    if (!file || !trash) return;
    const path = file.path;
    const current = () =>
      !this.closed &&
      !this.closing &&
      this.generation === generation &&
      this.file === file &&
      this.leaf.view === this &&
      this.app.workspace.activeLeaf === this.leaf &&
      this.ownsTrashFocus() &&
      file.path === path &&
      this.app.vault.getAbstractFileByPath(path) === file;
    this.trashGeneration = generation;
    this.renderInspectionControls();
    try {
      await this.flush();
      if (!current() || this.conflict) return;
      const result = await trash(file, current);
      if (!current()) return;
      if (result.path !== path)
        this.statusText(
          'Deletion was not confirmed. Inspect the note and Trash before retrying.',
          true,
        );
      else if (result.outcome !== 'deleted') this.statusText(result.message, true);
    } catch (error) {
      if (current()) this.statusText(error instanceof Error ? error.message : String(error), true);
    } finally {
      if (this.trashGeneration === generation) {
        this.trashGeneration = undefined;
        if (this.generation === generation && !this.closed && !this.closing)
          this.renderInspectionControls();
      }
    }
  }
  private async openMarkdown(): Promise<void> {
    const file = this.file;
    if (!file) return;
    await this.flush();
    if (this.file === file) await this.services.markdown(file, this.leaf);
  }
  private async markDone(): Promise<void> {
    const file = this.file;
    if (!file) return;
    try {
      await this.flush();
      await this.services.done(file);
      if (this.file !== file || this.closed) return;
      const doc = await this.services.read(file);
      if (this.file !== file || this.closed) return;
      if (
        doc.destination.videoId !== this.doc?.destination.videoId ||
        doc.destination.kind !== this.doc?.destination.kind
      ) {
        await this.reloadSource();
        return;
      }
      this.doc = doc;
      this.snapshot = doc.snapshot;
      this.savedSeconds = this.seconds = bounded(doc.seconds ?? this.savedSeconds);
      this.render();
    } catch (e) {
      this.statusText(e instanceof Error ? e.message : String(e), true);
    }
  }
  private async reloadSource(): Promise<void> {
    const file = this.file;
    if (!file) return;
    this.clearClippingDecorations();
    const generation = ++this.generation;
    this.transcriptLoading = false;
    this.transcriptPending = false;
    this.loadingPlayer = false;
    this.playerGeneration++;
    this.player?.destroy();
    this.player = undefined;
    this.loaded = false;
    this.played = false;
    this.playing = false;
    this.playRequested = false;
    this.wasActive = false;
    this.resumeOnActivate = false;
    clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    this.playerBox?.empty();
    try {
      await this.chain;
      const doc = await this.services.read(file);
      if (this.file !== file || generation !== this.generation || this.closed) return;
      this.conflict = false;
      this.pendingBookmark = undefined;
      this.doc = doc;
      this.playbackLocalVideoUrl = doc.localVideoUrl;
      this.snapshot = doc.snapshot;
      this.savedSeconds = this.seconds = bounded(doc.seconds ?? 0);
      this.inspecting = undefined;
      this.selection = undefined;
      this.autoplayPending = true;
      this.transcriptPending = true;
      this.render();
      this.startWhenActive();
    } catch (e) {
      if (this.file !== file || generation !== this.generation || this.closed) return;
      this.conflict = true;
      this.statusText(e instanceof Error ? e.message : String(e), true);
    }
  }
  private bookmarkText(index: number): string {
    const segment = this.doc?.segments[index];
    if (!segment) return '';
    const prefix = segment.seconds === undefined ? '' : `${formatTime(segment.seconds)} · `;
    return (prefix + segment.text).replace(/\s+/gu, ' ').trim();
  }
  private captureBookmark(): void {
    if (!this.transcript || !this.file) return;
    clearTimeout(this.bookmarkTimer);
    const generation = this.generation;
    const viewport = this.transcript.getBoundingClientRect();
    const paragraph = [...this.transcript.querySelectorAll<HTMLElement>('[data-index]')].find(
      (element) => {
        const rect = element.querySelector('.arbor-watch-text')?.getBoundingClientRect();
        return rect && rect.bottom > viewport.top && rect.top < viewport.bottom;
      },
    );
    const text = paragraph ? this.bookmarkText(Number(paragraph.dataset.index)).slice(0, 256) : '';
    if (!text) return;
    this.pendingBookmark = text;
    this.bookmarkTimer = setTimeout(() => {
      if (this.closed || generation !== this.generation) return;
      if (this.pendingBookmark !== undefined)
        void this.savePatch({ bookmark: this.pendingBookmark }).catch(() => {});
    }, 400);
  }
  private restoreBookmark(bookmark: string): void {
    if (this.browsePaused) return;
    const normalized = bookmark.replace(/\s+/gu, ' ').trim();
    const presentation = transcriptPresentation(normalized);
    const matches = [
      ...(this.transcript?.querySelectorAll<HTMLElement>('[data-index]') ?? []),
    ].filter((paragraph) => {
      const index = Number(paragraph.dataset.index);
      if (presentation.seconds !== undefined)
        return (
          this.doc?.segments[index]?.seconds === presentation.seconds &&
          (this.doc?.segments[index]?.text ?? '').replace(/\s+/gu, ' ').includes(presentation.text)
        );
      return (this.doc?.segments[index]?.text ?? '').replace(/\s+/gu, ' ').includes(normalized);
    });
    if (matches.length === 1) this.scrollPassage(matches[0]!);
  }
}
