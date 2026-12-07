import { ItemView, TFile } from 'obsidian';
import type { WorkspaceLeaf } from 'obsidian';
import type { YouTubeDestination } from '../platform/youtube.ts';
import { youtubeTimeUrl } from '../platform/youtube.ts';
import { WatchPlayer } from './player.ts';
import type { WatchPlayerCallbacks } from './player.ts';
import { formatTime } from './transcript.ts';

export const watchViewType = 'arbor-youtube-watch';
export interface WatchSegment {
  text: string;
  lineStart: number;
  lineEnd: number;
  seconds?: number;
  sourceIndex?: number;
}
export interface WatchDocument {
  snapshot: string;
  title: string;
  destination: YouTubeDestination;
  seconds?: number;
  bookmark?: string;
  segments: WatchSegment[];
  hasTranscript?: boolean;
  playbackSupported?: boolean;
}
export interface WatchServices {
  read(file: TFile): Promise<WatchDocument>;
  save(
    file: TFile,
    snapshot: string,
    patch: { playback_seconds?: number; bookmark?: string },
  ): Promise<string>;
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
  player?: (
    container: HTMLElement,
    videoId: string,
    callbacks: WatchPlayerCallbacks,
  ) => Pick<WatchPlayer, 'load' | 'seek' | 'pause' | 'currentTime' | 'destroy'>;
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
  private player?: Pick<WatchPlayer, 'load' | 'seek' | 'pause' | 'currentTime' | 'destroy'>;
  private loaded = false;
  private loadingPlayer = false;
  private inspecting?: number;
  private seconds = 0;
  private savedSeconds = 0;
  private played = false;
  private follow = false;
  private snapshot = '';
  private busy = false;
  private conflict = false;
  private progressTimer?: ReturnType<typeof setTimeout>;
  private chain: Promise<unknown> = Promise.resolve();
  private status?: HTMLElement;
  private followButton?: HTMLButtonElement;
  private inspectionActions?: HTMLElement;
  private transcript?: HTMLElement;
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
  async setState(
    state: { file?: unknown },
    result: Parameters<ItemView['setState']>[1],
  ): Promise<void> {
    const generation = ++this.generation;
    await super.setState(state, result);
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
    if (!this.file) {
      this.renderMessage('This Watch item is unavailable.');
      return;
    }
    try {
      const doc = await this.services.read(this.file);
      if (this.closed || generation !== this.generation) return;
      this.doc = doc;
      this.snapshot = doc.snapshot;
      this.seconds = bounded(doc.seconds ?? 0);
      this.savedSeconds = this.seconds;
      this.played = false;
      this.render();
      this.startWhenActive();
    } catch (error) {
      if (!this.closed && generation === this.generation)
        this.renderMessage(error instanceof Error ? error.message : String(error));
    }
  }
  async refreshIfChanged(): Promise<void> {
    await this.flush();
    const file = this.file,
      generation = this.generation,
      snapshot = this.snapshot;
    if (!file || this.closed) return;
    const latest = await this.services.read(file);
    if (this.closed || this.file !== file || generation !== this.generation) return;
    // Own queued writes can finish during this read. Neither an old observation of
    // our starting snapshot nor the newly adopted snapshot justifies a live reset.
    if (latest.snapshot !== snapshot && latest.snapshot !== this.snapshot)
      await this.reloadSource();
  }
  private startWhenActive(): void {
    if (this.closed || this.closing || !this.doc || this.app.workspace?.activeLeaf !== this.leaf)
      return;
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
  private activeLeafChanged = (): void => {
    if (this.app.workspace?.activeLeaf === this.leaf) {
      this.startWhenActive();
    } else if (this.loadingPlayer) {
      // A pending IFrame API load must not start audio after the user leaves.
      this.playerGeneration++;
      this.player?.destroy();
      this.player = undefined;
      this.loaded = false;
      this.loadingPlayer = false;
      this.autoplayPending = true;
      this.render();
    } else {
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
    this.headerActions = [
      this.addAction('file-pen-line', 'Open Markdown', () => void this.openMarkdown()),
      this.addAction('archive', 'Done', () => void this.markDone()),
    ];
    for (const action of this.headerActions) action.classList.add('arbor-queue-native-action');
  }
  async onClose(): Promise<void> {
    this.closing = true;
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
    this.pendingBookmark = undefined;
    clearTimeout(this.progressTimer);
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
  private renderMessage(text: string): void {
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
    const b = parent.createEl('button', { text: label });
    b.disabled = disabled;
    b.addEventListener('click', action);
    return b;
  }
  private render(): void {
    if (!this.doc || !this.file) return;
    if (this.loaded && this.playerBox && this.transcript) {
      const title = this.contentEl.querySelector('h1');
      if (title) title.textContent = this.doc.title;
      this.fillTranscript();
      this.schemaNotice();
      const clipButton = this.contentEl.querySelector<HTMLButtonElement>(
        '.arbor-watch-inspection button:last-child',
      );
      if (clipButton) clipButton.disabled = !this.selection;
      this.statusText(this.playerMessage ?? '', !!this.playerMessage);
      this.updateTimeLinks();
      if (this.doc.bookmark) this.restoreBookmark(this.doc.bookmark);
      return;
    }
    this.listeners.splice(0).forEach((remove) => remove());
    this.contentEl.empty();
    const header = this.contentEl.createDiv({ cls: 'arbor-watch-header' });
    header.createEl('h1', { text: this.doc.title });
    this.status = this.contentEl.createDiv({
      cls: 'arbor-watch-status',
      attr: { role: 'status', 'aria-live': 'polite' },
    });
    this.statusText(this.playerMessage ?? '', !!this.playerMessage);
    this.schemaNotice();
    if (this.conflict) this.button(this.contentEl, 'Reload source', () => void this.reloadSource());
    const controls = this.contentEl.createDiv({ cls: 'arbor-watch-controls' });
    this.button(
      controls,
      this.loaded
        ? 'Hide player'
        : this.doc.destination.kind === 'video'
          ? 'Load video'
          : 'Playback unavailable',
      () => {
        if (this.loaded) void this.hidePlayer();
        else void this.loadPlayer();
      },
      this.doc.destination.kind !== 'video' && !this.loaded,
    );
    this.followButton = this.button(controls, this.follow ? 'Follow: on' : 'Follow: off', () => {
      this.follow = !this.follow;
      this.updateFollowControl();
      this.statusText(this.follow ? 'Following video.' : 'Follow video is off.');
    });
    this.updateFollowControl();
    controls.createEl('a', {
      text: 'Open in YouTube',
      href: youtubeTimeUrl(
        this.doc.destination,
        this.inspecting ?? this.player?.currentTime() ?? this.seconds,
      ),
      attr: { target: '_blank', rel: 'noopener noreferrer' },
    });
    this.playerBox = this.contentEl.createDiv({ cls: 'arbor-watch-player' });
    this.playerBox.hidden = this.doc.destination.kind === 'video';
    if (this.doc.destination.kind !== 'video')
      this.playerBox.createEl('p', {
        text:
          this.doc.destination.kind === 'playlist'
            ? 'This playlist is available on YouTube; it is not a single seekable video.'
            : 'This YouTube page cannot be embedded as a single video.',
      });
    const actions = this.contentEl.createDiv({ cls: 'arbor-watch-inspection' });
    this.inspectionActions = actions;
    this.renderInspectionControls();
    this.transcript = this.contentEl.createDiv({
      cls: 'arbor-watch-transcript',
      attr: { 'aria-label': 'Transcript' },
    });
    this.fillTranscript();
    const ownerDocument = this.contentEl.ownerDocument;
    this.listen(this.contentEl, 'pointerdown', () => {
      this.manualScroll = true;
    });
    this.listen(this.transcript, 'mouseup', () => this.captureSelection());
    this.listen(this.transcript, 'keyup', () => this.captureSelection());
    const selectionChange = () => this.captureSelection();
    this.listen(ownerDocument, 'selectionchange', selectionChange);
    this.listen(this.contentEl, 'scroll', () => {
      if (this.manualScroll) this.captureBookmark();
    });
    this.listen(this.contentEl, 'keydown', (event) => {
      const key = (event as KeyboardEvent).key;
      if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(key)) {
        this.manualScroll = true;
        this.disengage();
      }
    });
    this.listen(this.contentEl, 'wheel', () => {
      this.manualScroll = true;
      this.disengage();
    });
    this.listen(this.contentEl, 'touchmove', () => {
      this.manualScroll = true;
      this.disengage();
    });
    this.listen(ownerDocument, 'visibilitychange', this.visibility);
    if (this.doc.bookmark) this.restoreBookmark(this.doc.bookmark);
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
  private fillTranscript(): void {
    if (!this.transcript || !this.doc) return;
    this.transcript.empty();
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
    if (!this.doc.segments.length) {
      this.transcript.createEl('p', {
        text: 'The saved Transcript section is empty. Open Markdown to fill or remove its heading, then reload the source.',
        attr: { role: 'status' },
      });
      this.button(this.transcript, 'Reload source', () => void this.reloadSource());
      return;
    }
    this.doc.segments.forEach((seg, index) => {
      const p = this.transcript!.createEl('p', { cls: 'arbor-watch-paragraph' });
      p.dataset.index = String(index);
      if (seg.seconds !== undefined) {
        const seek = p.createEl('button', {
          // Saved timed paragraphs already show their timestamp. Keep that source text
          // selectable and use a compact seek glyph instead of displaying the time twice.
          text: seg.text.trimStart().startsWith(formatTime(seg.seconds))
            ? '▶'
            : formatTime(seg.seconds),
          cls: 'arbor-watch-seek',
        });
        seek.setAttribute('aria-label', `Seek to ${formatTime(seg.seconds)}`);
        seek.addEventListener('click', () => this.inspect(seg.seconds!));
      }
      p.createSpan({ text: seg.text, cls: 'arbor-watch-text' });
    });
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
    const a = this.contentEl.querySelector<HTMLAnchorElement>('a[href*="youtube"]');
    if (a && this.doc)
      a.href = youtubeTimeUrl(
        this.doc.destination,
        this.inspecting ?? this.player?.currentTime() ?? this.seconds,
      );
  }
  private stopPlayer(): Promise<void> {
    const player = this.player;
    this.playerGeneration++;
    this.loadingPlayer = false;
    player?.pause();
    // Capture the last position before destroying, but never leave audio/initialization
    // alive while a guarded write or readback is waiting.
    const pending = this.flush();
    player?.destroy();
    this.player = undefined;
    this.loaded = false;
    return pending;
  }
  private async hidePlayer(): Promise<void> {
    const generation = this.generation;
    await this.stopPlayer();
    if (generation === this.generation && !this.closed && !this.closing) this.render();
  }
  private async loadPlayer(): Promise<void> {
    const d = this.doc;
    if (this.contentEl.ownerDocument.defaultView?.navigator.onLine === false) {
      this.statusText(
        'You appear to be offline. The saved transcript remains available; connect and try loading the video again.',
        true,
      );
      return;
    }
    if (!d || d.destination.kind !== 'video' || !d.destination.videoId || !this.playerBox) {
      this.statusText('A single embeddable video is not available.', true);
      return;
    }
    this.loaded = true;
    this.loadingPlayer = true;
    this.playerMessage = undefined;
    this.playerBox.empty();
    this.playerBox.hidden = false;
    const callbacks: WatchPlayerCallbacks = {
      time: (t) => this.onTime(t),
      state: (s) => {
        if (s === 'playing' && this.playerMessage) {
          this.playerMessage = undefined;
          this.statusText('');
        }
        if (s === 'playing' && this.follow && !this.closed && this.inspecting === undefined)
          this.followCurrent();
        if (s === 'paused' || s === 'ended') void this.flush();
      },
      error: (e) => {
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
      this.player = this.services.player
        ? this.services.player(this.playerBox, d.destination.videoId, guarded)
        : new WatchPlayer(this.playerBox, d.destination.videoId, guarded);
      this.renderPlayerControl();
      await this.player.load(this.savedSeconds);
    } catch (e) {
      if (active()) callbacks.error(e instanceof Error ? e.message : String(e));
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
      if (this.follow) this.followCurrent();
      if (this.played && !this.progressTimer)
        this.progressTimer = setTimeout(() => {
          this.progressTimer = undefined;
          if (this.played && this.inspecting === undefined)
            void this.savePatch({ playback_seconds: this.seconds }).catch(() => {});
        }, 5000);
    } else this.inspecting = t;
    this.updateTimeLinks();
  }
  private inspect(seconds: number): void {
    this.inspectionVersion++;
    clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    this.inspecting = bounded(seconds);
    this.renderInspectionControls();
    this.player?.seek(this.inspecting);
    this.updateTimeLinks();
    this.statusText(
      `Inspecting ${formatTime(this.inspecting)}. Continue from here to save this position.`,
    );
  }
  private followCurrent(): void {
    const t = this.player?.currentTime();
    if (t === undefined || !this.transcript) return;
    let best: HTMLElement | null = null;
    for (const p of this.transcript.querySelectorAll<HTMLElement>('[data-index]')) {
      const seg = this.doc?.segments[Number(p.dataset.index)];
      if (seg?.seconds !== undefined && seg.seconds <= t) best = p;
    }
    if (best) {
      this.manualScroll = false;
      best.scrollIntoView({ block: 'nearest' });
    }
  }
  private disengage(): void {
    this.follow = false;
    this.updateFollowControl();
  }
  private updateFollowControl(): void {
    if (!this.followButton) return;
    this.followButton.textContent = this.follow ? 'Follow: on' : 'Follow: off';
    this.followButton.setAttribute('aria-pressed', String(this.follow));
  }
  private renderInspectionControls(): void {
    const actions = this.inspectionActions;
    if (!actions) return;
    actions.empty();
    if (this.inspecting !== undefined) {
      this.button(
        actions,
        'Continue from here',
        () =>
          void this.savePatch({ playback_seconds: bounded(this.inspecting ?? this.seconds) }, true),
        this.doc?.playbackSupported === false,
      );
      this.button(actions, 'Return to saved position', () => {
        this.inspectionVersion++;
        this.inspecting = undefined;
        this.player?.seek(this.savedSeconds);
        this.seconds = this.savedSeconds;
        this.updateTimeLinks();
        this.renderInspectionControls();
      });
    }
    const clip = this.button(
      actions,
      'Keep clipping',
      () => void this.clipSelection(),
      !this.selection,
    );
    clip.addEventListener('mousedown', (event) => event.preventDefault());
  }
  private listen(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.listeners.push(() => target.removeEventListener(type, listener));
  }
  private captureSelection(): void {
    if (!this.transcript) return;
    const sel = this.transcript.ownerDocument.getSelection();
    if (
      !sel ||
      sel.isCollapsed ||
      !this.transcript.contains(sel.anchorNode) ||
      !this.transcript.contains(sel.focusNode)
    )
      return;
    const range = sel.getRangeAt(0),
      parts: { index: number; from: number; to: number }[] = [];
    for (const p of this.transcript.querySelectorAll<HTMLElement>('[data-index]')) {
      const text = p.querySelector('.arbor-watch-text');
      if (!text) continue;
      const node = text.firstChild;
      if (!node || node.nodeType !== 3) continue;
      const length = node.textContent?.length ?? 0;
      const startPosition = range.comparePoint(node, 0);
      const endPosition = range.comparePoint(node, length);
      if (startPosition === 1 || endPosition === -1) continue;
      const start = range.startContainer === node ? range.startOffset : 0;
      const end = range.endContainer === node ? range.endOffset : length;
      if (end > start) {
        const index = Number(p.dataset.index);
        parts.push({
          index: this.doc?.segments[index]?.sourceIndex ?? index,
          from: start,
          to: end,
        });
      }
    }
    if (parts.length) {
      this.selection = { parts, text: sel.toString() };
      const b = this.contentEl.querySelector<HTMLButtonElement>(
        '.arbor-watch-inspection button:last-child',
      );
      if (b) b.disabled = false;
    }
  }
  private async clipSelection(): Promise<void> {
    const selected = this.selection,
      file = this.file;
    if (!selected || !file || this.busy) return;
    const seconds = this.inspecting ?? this.player?.currentTime() ?? this.seconds;
    this.busy = true;
    try {
      const scrollTop = this.contentEl.scrollTop;
      const result = await this.enqueue(async () => {
        const saved = await this.services.clip(file, this.snapshot, selected.parts, seconds);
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
      this.selection = undefined;
      this.render();
      this.contentEl.scrollTop = scrollTop;
      this.statusText(result.message);
    } catch (e) {
      this.statusText(e instanceof Error ? e.message : String(e), true);
    } finally {
      this.busy = false;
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
        this.statusText(this.playerMessage ?? 'Saved playback position.', !!this.playerMessage);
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
      const message = await this.services.done(file);
      if (this.file !== file || this.closed) return;
      const doc = await this.services.read(file);
      if (this.file !== file || this.closed) return;
      if (
        doc.destination.videoId !== this.doc?.destination.videoId ||
        doc.destination.kind !== this.doc?.destination.kind
      ) {
        await this.reloadSource();
        this.statusText(message);
        return;
      }
      this.doc = doc;
      this.snapshot = doc.snapshot;
      this.savedSeconds = this.seconds = bounded(doc.seconds ?? this.savedSeconds);
      this.render();
      this.statusText(message);
    } catch (e) {
      this.statusText(e instanceof Error ? e.message : String(e), true);
    }
  }
  private async reloadSource(): Promise<void> {
    const file = this.file;
    if (!file) return;
    const generation = ++this.generation;
    this.transcriptLoading = false;
    this.transcriptPending = false;
    this.loadingPlayer = false;
    this.playerGeneration++;
    this.player?.destroy();
    this.player = undefined;
    this.loaded = false;
    this.played = false;
    clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    this.playerBox?.empty();
    this.renderPlayerControl();
    try {
      await this.chain;
      const doc = await this.services.read(file);
      if (this.file !== file || generation !== this.generation || this.closed) return;
      this.conflict = false;
      this.pendingBookmark = undefined;
      this.doc = doc;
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
  private renderPlayerControl(): void {
    const controls = this.contentEl.querySelector('.arbor-watch-controls');
    const button = controls?.querySelector('button');
    if (button) button.textContent = this.loaded ? 'Hide player' : 'Load video';
  }
  private captureBookmark(): void {
    if (!this.transcript || !this.file) return;
    clearTimeout(this.bookmarkTimer);
    const generation = this.generation;
    const height =
      this.contentEl.ownerDocument.defaultView?.innerHeight ?? this.contentEl.clientHeight;
    const text = [...(this.transcript?.querySelectorAll<HTMLElement>('.arbor-watch-text') ?? [])]
      .find((e) => {
        const r = e.getBoundingClientRect();
        const viewport = this.contentEl.getBoundingClientRect();
        return r.bottom > viewport.top && r.top < Math.min(viewport.bottom, viewport.top + height);
      })
      ?.textContent?.replace(/\s+/gu, ' ')
      .trim()
      .slice(0, 256);
    if (!text) return;
    this.pendingBookmark = text;
    this.bookmarkTimer = setTimeout(() => {
      if (this.closed || generation !== this.generation) return;
      if (this.pendingBookmark !== undefined)
        void this.savePatch({ bookmark: this.pendingBookmark }).catch(() => {});
    }, 400);
  }
  private restoreBookmark(bookmark: string): void {
    const normalized = bookmark.replace(/\s+/gu, ' ').trim();
    const matches = [
      ...(this.transcript?.querySelectorAll<HTMLElement>('.arbor-watch-text') ?? []),
    ].filter((e) => (e.textContent ?? '').replace(/\s+/gu, ' ').includes(normalized));
    if (matches.length === 1) {
      this.manualScroll = false;
      matches[0]!.scrollIntoView({ block: 'nearest' });
    }
  }
}
