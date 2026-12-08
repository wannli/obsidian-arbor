import { TFile } from 'obsidian';
import { lexer } from 'marked';
import type { Token } from 'marked';
import { decodeHTML } from 'entities';
import type { App, Plugin, WorkspaceLeaf } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import { notify } from '../platform/notice.ts';
import { articleTitle } from '../platform/article-order.ts';
import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { pinFileclass } from '../platform/fileclass.ts';
import { httpGet } from '../platform/http.ts';
import { youtubeDestination, youtubeFromProperties } from '../platform/youtube.ts';
import { createWatchStore } from './store.ts';
import { createWatchMetadata } from './metadata.ts';
import { createCaptionLoader, parsePastedTranscript } from './captions.ts';
import { promptTranscript } from './transcript-import.ts';
import { captionFetch } from './http.ts';
import { localVideoPath, MAX_LOCAL_VIDEO_BYTES } from './local-video.ts';
import { WatchView, watchViewType } from './view.ts';
import type {
  WatchServices,
  WatchSegment,
  WatchHeading,
  WatchPlaybackObservation,
} from './view.ts';

interface Actions {
  flush(): Promise<void>;
  markdown(file: TFile, leaf: WorkspaceLeaf): Promise<void>;
  done(file: TFile): Promise<string>;
  trash?: WatchServices['trash'];
  cache?: (file: TFile, videoId: string) => Promise<void>;
  segments(snapshot: string): WatchSegment[];
  canClip: WatchServices['canClip'];
  decorateClippings?: WatchServices['decorateClippings'];
  clip: WatchServices['clip'];
}

/** Project parser-proven heading labels to inert text, never links or raw HTML. */
function headingText(tokens: readonly Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === 'html') return '';
      if (token.type === 'br') return ' ';
      if ('tokens' in token && token.tokens) return headingText(token.tokens);
      if ('text' in token) return token.type === 'codespan' ? token.text : decodeHTML(token.text);
      return '';
    })
    .join('');
}

function transcriptSection(snapshot: string, segments: WatchSegment[]) {
  const body = splitFrontmatter(snapshot).body;
  const offset = snapshot.slice(0, snapshot.length - body.length).split('\n').length - 1;
  let start = -1,
    level = 0,
    line = 0,
    end = body.split('\n').length;
  const headings: WatchHeading[] = [];
  // Parse actual top-level headings: code examples and formatted heading labels
  // must not turn descriptions/notes into transcript content.
  for (const token of lexer(body.replace(/\r\n?/gu, '\n'))) {
    if (token.type === 'heading') {
      if (start < 0 && /^transcript\b/iu.test(token.text.replace(/[*_`]/gu, '').trim())) {
        start = line;
        level = token.depth;
      } else if (start >= 0 && token.depth <= level) {
        end = line;
        break;
      } else if (start >= 0) {
        const text = headingText(token.tokens ?? []).trim();
        if (text)
          headings.push({
            text,
            level: token.depth,
            lineStart: offset + line,
            lineEnd: offset + line + token.raw.trimEnd().split('\n').length - 1,
          });
      }
    }
    line += token.raw.split('\n').length - 1;
  }
  const indexed = segments.map((segment, sourceIndex) => ({ ...segment, sourceIndex }));
  if (start < 0)
    return {
      segments: indexed,
      headings,
      present: segments.some((segment) => segment.seconds !== undefined),
    };
  return {
    segments: indexed.filter(
      (segment) => segment.lineStart > offset + start && segment.lineEnd < offset + end,
    ),
    headings,
    present: true,
  };
}

/** Owns host routing and caption transport; main composes state and marking operations. */
export class WatchHost {
  private readonly store;
  private readonly metadata;
  private readonly captions;
  constructor(
    private readonly app: App,
    private readonly getFileclass: () => unknown,
    private readonly articleClass: () => string,
    private readonly signal: AbortSignal,
    private readonly actions: Actions,
  ) {
    this.store = createWatchStore(app, getFileclass, articleClass, signal);
    this.captions = createCaptionLoader({ fetch: captionFetch, signal });
    this.metadata = createWatchMetadata({
      get: async (url, accept) => {
        const response = await httpGet(url, accept ?? 'application/json');
        return { body: response.text, status: response.status };
      },
      read: async (path) => {
        const file = this.file(path);
        const saved = await this.store.read(file);
        return { ...frontmatterProperties(saved.snapshot), snapshot: saved.snapshot };
      },
      saveTitle: async (path, snapshot, title) => {
        await this.store.save(this.file(path), snapshot, { title });
      },
      signal,
    });
  }
  private file(path: string): TFile {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== 'md')
      throw new Error('The saved video note is unavailable.');
    return file;
  }
  register(plugin: Plugin): void {
    const trash = this.actions.trash;
    plugin.registerView(
      watchViewType,
      (leaf) =>
        new WatchView(leaf, {
          read: async (file) => {
            let saved = await this.store.read(file);
            let properties = frontmatterProperties(saved.snapshot);
            let destination = youtubeFromProperties(properties);
            if (!destination)
              throw new Error(
                'This note no longer has a YouTube destination. Open Markdown to inspect it.',
              );
            if (navigator.onLine !== false) {
              await this.title({
                path: file.path,
                title: articleTitle(file.path, properties.title),
                url: destination.url,
              });
              saved = await this.store.read(file);
              properties = frontmatterProperties(saved.snapshot);
              destination = youtubeFromProperties(properties);
              if (!destination)
                throw new Error('The source destination changed. Open Markdown to inspect it.');
            }
            const transcript = transcriptSection(
              saved.snapshot,
              this.actions.segments(saved.snapshot),
            );
            return {
              ...saved,
              seconds: saved.seconds ?? destination.seconds,
              title: articleTitle(file.path, properties.title),
              destination,
              segments: transcript.segments,
              headings: transcript.headings,
              hasTranscript: transcript.present,
              localVideoUrl: this.localVideoUrl(destination.videoId),
            };
          },
          save: (file, snapshot, patch) => this.store.save(file, snapshot, patch),
          clip: this.actions.clip,
          canClip: this.actions.canClip,
          decorateClippings: this.actions.decorateClippings,
          fetchTranscript: async (file, retry) => {
            if (navigator.onLine === false)
              throw new Error('You are offline. Saved transcripts remain readable.');
            const saved = await this.store.read(file);
            const destination = youtubeFromProperties(frontmatterProperties(saved.snapshot));
            if (destination?.kind !== 'video' || !destination.videoId)
              throw new Error('This YouTube destination has no single-video captions.');
            return {
              ...(await this.captions.load(destination.videoId, { retry })),
              videoId: destination.videoId,
            };
          },
          saveTranscript: (file, snapshot, markdown, videoId) =>
            this.store.appendTranscript(file, snapshot, videoId, markdown),
          pasteTranscript: () => promptTranscript(this.app),
          parseTranscript: parsePastedTranscript,
          markdown: this.actions.markdown,
          done: this.actions.done,
          cache: this.actions.cache ? (file) => this.cacheVideo(file.path) : undefined,
          trash: trash
            ? async (file, current) => {
                const active = () => !this.signal.aborted && current();
                if (!active()) throw new Error('The active Watch item changed before Trash.');
                return trash(file, active);
              }
            : undefined,
        }),
    );
    plugin.registerEvent(
      this.app.vault.on('delete', (file) => {
        for (const leaf of this.app.workspace.getLeavesOfType(watchViewType)) {
          const view = leaf.view;
          if (view instanceof WatchView && view.file === file)
            void view.setState({ file: file.path }, { history: false });
        }
      }),
    );
  }
  private localVideoUrl(videoId: string | undefined): string | undefined {
    if (!videoId) return;
    const file = this.app.vault.getAbstractFileByPath(localVideoPath(videoId));
    if (
      file instanceof TFile &&
      file.extension === 'mp4' &&
      file.stat.size > 0 &&
      file.stat.size <= MAX_LOCAL_VIDEO_BYTES
    )
      return this.app.vault.getResourcePath(file);
    return;
  }
  /** Local availability uses the same attachment guard as playback, including on mobile. */
  readonly cached = (entry: { url: string }): boolean => {
    if (this.signal.aborted) return false;
    const destination = youtubeDestination(entry.url);
    return destination?.kind === 'video' && !!this.localVideoUrl(destination.videoId);
  };
  /** Desktop controls are absent entirely when the composed host has no downloader. */
  get cache(): ((path: string) => Promise<void>) | undefined {
    return this.actions.cache ? this.cacheVideo : undefined;
  }
  private readonly cacheVideo = async (path: string): Promise<void> => {
    try {
      if (this.signal.aborted || !this.actions.cache) return;
      const pinned = pinFileclass(this.getFileclass, ['explain'], this.signal);
      const className = this.articleClass().trim();
      const file = this.file(path);
      const saved = await this.store.read(file);
      pinned.check();
      if (this.file(path) !== file || this.articleClass().trim() !== className)
        throw new Error('The video note or article configuration changed.');
      const values = frontmatterProperties(saved.snapshot);
      const binding = values[pinned.bindingProperty];
      if (
        binding !== className &&
        !(
          Array.isArray(binding) &&
          binding.every((name) => typeof name === 'string') &&
          binding.includes(className)
        )
      )
        throw new Error('The saved note is no longer bound to the article Fileclass.');
      const destination = youtubeFromProperties(values);
      if (destination?.kind !== 'video' || !destination.videoId)
        throw new Error('Only individual YouTube videos can be cached, not channels or playlists.');
      if (values.reading === 'done')
        throw new Error('Move this video out of Done before caching it.');
      await this.actions.cache(file, destination.videoId);
      if (!this.signal.aborted)
        notify(
          'Video caching requested. See video_cache_status in Properties; reselect the video after it is Cached to use the local copy.',
        );
    } catch (error) {
      if (!this.signal.aborted) notify(`Video caching: ${errorMessage(error)}`);
    }
  };
  async refreshCacheMetadata(file: TFile): Promise<void> {
    if (this.signal.aborted) return;
    for (const leaf of this.app.workspace.getLeavesOfType(watchViewType)) {
      const view = leaf.view;
      if (view instanceof WatchView && view.file === file)
        await view.refreshIfChanged({ cacheMetadataOnly: true });
    }
  }
  playbackObservation(leaf: WorkspaceLeaf): WatchPlaybackObservation | undefined {
    if (this.signal.aborted) return;
    const view = leaf.view;
    if (!(view instanceof WatchView) || view.app !== this.app || view.leaf !== leaf) return;
    return view.playbackObservation();
  }
  activeFile(): TFile | undefined {
    if (this.signal.aborted) return undefined;
    const view = this.app.workspace.activeLeaf?.view;
    return view instanceof WatchView ? (view.file ?? undefined) : undefined;
  }
  keepClipping(): boolean {
    if (this.signal.aborted) return false;
    const view = this.app.workspace.activeLeaf?.view;
    if (!(view instanceof WatchView)) return false;
    view.keepClipping();
    return true;
  }
  readonly activePath = (): string | undefined => {
    const active = this.app.workspace.activeLeaf;
    if (active?.view instanceof WatchView) return active.view.file?.path;
    if (active?.view.getViewType() === 'arbor-reading-queues') {
      const view = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view;
      if (view instanceof WatchView) return view.file?.path;
    }
    return undefined;
  };
  readonly title = async (entry: {
    path: string;
    title: string;
    url: string;
  }): Promise<string | undefined> => {
    if (this.signal.aborted || navigator.onLine === false) return;
    try {
      return await this.metadata.title(entry);
    } catch (error) {
      if (!this.signal.aborted) notify(`Video title not saved: ${errorMessage(error)}`);
      return undefined;
    }
  };
  readonly open = async (path: string, newTab = false): Promise<void> => {
    try {
      const file = this.file(path);
      const saved = await this.store.read(file);
      if (!youtubeFromProperties(frontmatterProperties(saved.snapshot)))
        throw new Error('The YouTube destination changed. Refresh Watch.');
      await this.actions.flush();
      if (this.signal.aborted) return;
      const leaf = newTab
        ? this.app.workspace.getLeaf('tab')
        : (this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit) ??
          this.app.workspace.getLeaf('tab'));
      // Re-selecting a video expresses play intent without recreating unchanged media.
      let view = leaf.view;
      if (view instanceof WatchView && view.file === file) await view.refreshIfChanged();
      else {
        await leaf.setViewState({ type: watchViewType, state: { file: file.path }, active: true });
        view = leaf.view;
      }
      if (this.signal.aborted || leaf.view !== view) return;
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      if (this.signal.aborted || this.app.workspace.activeLeaf !== leaf || leaf.view !== view)
        return;
      if (
        view instanceof WatchView &&
        view.file === file &&
        this.app.vault.getAbstractFileByPath(path) === file
      )
        view.requestPlayback();
      const document = view.containerEl.ownerDocument;
      if (
        document.body.classList.contains('is-mobile') &&
        (document.body.classList.contains('is-phone') ||
          (document.defaultView?.innerWidth ?? 1024) < 800)
      ) {
        this.app.workspace.leftSplit.collapse();
        this.app.workspace.rightSplit.collapse();
      }
    } catch (error) {
      if (!this.signal.aborted) notify(errorMessage(error));
    }
  };
  async route(leaf: WorkspaceLeaf, file: TFile, current: () => boolean): Promise<boolean> {
    const store = guardedNoteStore(this.app, file, {
      editorPolicy: 'matching',
      check: () => {
        if (this.signal.aborted || !current()) throw new Error('The active note changed.');
      },
    });
    const snapshot = await store.read();
    if (!youtubeFromProperties(frontmatterProperties(snapshot))) return false;
    if (!current()) return true;
    await leaf.setViewState({ type: watchViewType, state: { file: file.path }, active: true });
    return true;
  }
}
