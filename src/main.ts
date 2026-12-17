import { notify } from './platform/notice.ts';
import { Platform, Plugin } from 'obsidian';
import { httpGet } from './platform/http.ts';
import { errorMessage } from './platform/async.ts';
import { TFile, type WorkspaceLeaf } from 'obsidian';
import { registerClipping } from './marking/host.ts';
import { TypedNoteUI } from './marking/typed-note-ui.ts';
import { registerClippingHighlights } from './marking/highlights/host.ts';
import { registerArticleCapture } from './capture/commands.ts';
import { registerNativeArticleCapture } from './capture/native.ts';
import { confirmReextraction } from './capture/reextract-modal.ts';
import { PendingArticleExtractor } from './capture/pending.ts';
import { FeedHost } from './feeds/host.ts';
import { FeedCommands } from './feeds/commands.ts';
import { NativeReadingView } from './reading/native-view.ts';
import { createReadingPosition } from './reading/position-host.ts';
import { ReadingPositionView } from './reading/position-view.ts';
import { ReadingRouter } from './reading/router.ts';
import {
  ReadingCommands,
  drainPositionBeforeStop,
  flushPositionBeforeNavigation,
} from './reading/commands.ts';
import { createReadingQueues } from './states/host.ts';
import { QueueView, queueViewType } from './states/view.ts';
import { QueueNavigation } from './states/navigation.ts';
import { revealQueue, registerStateCommands } from './states/commands.ts';
import { readingStates } from './states/states.ts';
import { retainClippedArticle } from './states/retention.ts';
import { SchemaCommands } from './schemas/commands.ts';
import { getFileclassPlugin, readFileclassConfiguration } from './platform/fileclass.ts';
import { ArborConfiguration, ArborSettings } from './settings.ts';
import { WatchHost } from './watch/host.ts';
import { registerWatchVideoCache } from './watch/cache-host.ts';
import type { WatchCacheCoordinator } from './watch/cache.ts';
import { formatTime } from './watch/transcript.ts';
import { createTranscriptCapture } from './marking/transcript-capture.ts';
import { transcriptClipping, transcriptParagraphs } from './marking/transcript-selection.ts';
import { frontmatterProperties } from './platform/note/frontmatter.ts';
import { youtubeFromProperties, youtubeTimeUrl } from './platform/youtube.ts';

export default class ArborPlugin extends Plugin {
  private readonly lifetime = new AbortController();
  private readonly positionLifetime = new AbortController();
  private readonly configurationState = new ArborConfiguration(this, {
    beforeArticleClassChange: () => this.positionView.reset(),
    articleClassChanged: () => {
      for (const leaf of this.app.workspace.getLeavesOfType(queueViewType)) {
        if (leaf.view instanceof QueueView) leaf.view.scheduleRefresh();
      }
      this.queueNavigation.reset();
      this.router.articleClassChanged();
      this.videoCache?.request();
    },
    clippingClassChanged: () => this.clippingHighlights?.refresh(),
  });
  private readonly position = createReadingPosition(
    this.app,
    () => this.getFileclass(),
    () => this.articleClass,
    this.positionLifetime.signal,
  );
  private readonly positionView = new ReadingPositionView(this.position, (error) => {
    if (!this.lifetime.signal.aborted)
      notify(errorMessage(error), undefined, 'Arbor reading position');
  });
  private readonly transcriptCapture = createTranscriptCapture(
    this,
    () => this.getFileclass(),
    () => this.clippingClass,
    () => this.articleClass,
    (file) => retainClippedArticle(this.app, this.queues, file),
    this.lifetime.signal,
  );
  private readonly watch: WatchHost = new WatchHost(
    this.app,
    () => this.getFileclass(),
    () => this.articleClass,
    this.lifetime.signal,
    {
      flush: () => flushPositionBeforeNavigation(this.positionView, this.position),
      markdown: (file, leaf) => this.router.openMarkdownFile(file, leaf),
      done: async (file) => {
        const result = await this.queues.move(file.path, 'done');
        if (result.outcome !== 'saved') throw new Error(result.message);
        return 'Marked done.';
      },
      trash: (file, current) => {
        const path = file.path;
        const check = () => {
          if (
            this.lifetime.signal.aborted ||
            !current() ||
            file.path !== path ||
            this.app.vault.getAbstractFileByPath(path) !== file
          )
            throw new Error('The active Watch item changed before Trash.');
        };
        check();
        return this.feeds.delete(path, async () => {
          check();
          return check;
        });
      },
      cache: Platform.isDesktopApp
        ? async (_file, videoId) => {
            if (!this.videoCache)
              throw new Error('Video caching is still starting; try again shortly.');
            this.videoCache.requestVideo(videoId);
          }
        : undefined,
      segments: transcriptParagraphs,
      canClip: (snapshot, parts) => {
        try {
          transcriptClipping(snapshot, parts);
          return true;
        } catch {
          return false;
        }
      },
      decorateClippings: (file, snapshot, paragraphs) =>
        this.clippingHighlights?.decorateTranscript(file, snapshot, paragraphs) ?? (() => {}),
      clip: (file, snapshot, parts) => {
        const paragraphs = transcriptParagraphs(snapshot);
        const first = parts[0]?.index;
        const seconds =
          first === undefined
            ? undefined
            : paragraphs
                .slice(0, first + 1)
                .map((paragraph) => paragraph.seconds)
                .filter((time) => time !== undefined)
                .pop();
        const destination = youtubeFromProperties(frontmatterProperties(snapshot));
        return this.transcriptCapture(
          file,
          snapshot,
          parts,
          destination?.videoId && seconds !== undefined
            ? { label: formatTime(seconds), url: youtubeTimeUrl(destination, seconds) }
            : undefined,
        );
      },
    },
  );
  private readonly router: ReadingRouter = new ReadingRouter(
    this.app,
    () => this.getFileclass(),
    () => this.articleClass,
    this.lifetime.signal,
    new NativeReadingView((leaf, direction) => this.queueNavigation.navigate(direction, leaf)),
    this.positionView,
    (leaf, file, current) => this.watch.route(leaf, file, current),
  );
  private readonly readingCommands = new ReadingCommands(
    this.app,
    () => this.getFileclass(),
    () => this.articleClass,
    this.lifetime.signal,
    this.position,
    this.positionView,
    this.router,
    (queue) =>
      revealQueue(
        this.app,
        readingStates.find((state) => state === queue),
      ),
  );
  private videoCache?: WatchCacheCoordinator;
  private pendingExtraction?: PendingArticleExtractor;
  private readonly extractionJobs = new Map<TFile, Promise<unknown>>();
  private clippingHighlights?: ReturnType<typeof registerClippingHighlights>;

  get articleClass(): string {
    return this.configurationState.articleClass;
  }
  get clippingClass(): string {
    return this.configurationState.clippingClass;
  }
  readonly queues = createReadingQueues(
    this.app,
    () => this.getFileclass(),
    () => this.articleClass,
  );
  private readonly queueNavigation = new QueueNavigation(
    this.app,
    this.queues,
    () => flushPositionBeforeNavigation(this.positionView, this.position),
    (queue) => revealQueue(this.app, queue),
    { delete: (path, prepareTrash) => this.feeds.delete(path, prepareTrash) },
    (file, current) => this.extractPending(file, false, current),
  );
  private readonly feeds = new FeedHost(
    this.app,
    () => this.getFileclass(),
    () => this.articleClass,
    (url) => httpGet(url, 'application/rss+xml, application/atom+xml, application/xml, text/xml'),
    this.lifetime.signal,
    {
      isBusy: (file) => this.extractionJobs.has(file),
      moveToDone: async (file) => (await this.queues.move(file.path, 'done')).outcome === 'saved',
    },
    async (file, initial) => {
      const job = this.pendingExtraction?.run(file, initial);
      if (!job) return { outcome: 'deferred', reason: 'Article extraction is not ready.' };
      this.extractionJobs.set(file, job);
      try {
        return await job;
      } finally {
        if (this.extractionJobs.get(file) === job) this.extractionJobs.delete(file);
      }
    },
  );
  private readonly feedCommands = new FeedCommands(this.app, this.feeds, this.lifetime.signal);
  private readonly schemaCommands = new SchemaCommands(
    this.app,
    () => this.getFileclass(),
    this.lifetime.signal,
  );

  /** Narrow host-check seam: no mutable feature internals are exposed. */
  readonly testing = {
    refreshFeed: (file: TFile) => this.feeds.refresh(file),
    hasRouted: (leaf: WorkspaceLeaf, file: TFile): boolean => this.router.hasSeen(leaf, file),
    inspectWatchPlayback: (leaf: WorkspaceLeaf) => this.watch.playbackObservation(leaf),
    flushWatchVideoCache: async (): Promise<void> => {
      this.videoCache?.request();
      await this.videoCache?.whenIdle();
    },
    isExtractionPending: (file: TFile): boolean => this.extractionJobs.has(file),
    highlightsReady: (): boolean => !!this.clippingHighlights,
    refreshClippingHighlights: (): void => {
      this.clippingHighlights?.refresh();
    },
  };

  async onload(): Promise<void> {
    await this.configurationState.load();
    if (this.lifetime.signal.aborted) return;
    this.feeds.register(this);
    this.watch.register(this);
    registerStateCommands(this, this.queues, this.queueNavigation, this.watch);
    this.queueNavigation.register(this);
    this.pendingExtraction = new PendingArticleExtractor({
      app: this.app,
      getFileclass: this.getFileclass,
      articleClass: () => this.articleClass,
      signal: this.lifetime.signal,
      online: () => navigator.onLine !== false,
      get: httpGet,
    });
    registerNativeArticleCapture(
      this,
      {
        app: this.app,
        getFileclass: this.getFileclass,
        articleClass: () => this.articleClass,
        signal: this.lifetime.signal,
        extract: (file) => this.extractPending(file, true),
      },
      (message) => notify(message, undefined, 'Arbor native capture'),
    );
    registerArticleCapture(
      this,
      this.getFileclass,
      () => this.articleClass,
      (file) => {
        void this.extractPending(file, true);
      },
    );
    this.readingCommands.register(this);
    this.addCommand({
      id: 'extract-current-article',
      name: 'Extract current article',
      callback: () => {
        const file = this.app.workspace.getActiveFile();
        if (!file) {
          notify('Open a pending article first.');
          return;
        }
        void this.extractPending(file, false);
      },
    });
    const notes = new TypedNoteUI(
      this.app,
      this.getFileclass,
      () => this.clippingClass,
      this.lifetime.signal,
      () => this.clippingHighlights?.refresh(),
      (source, owner) => this.clippingHighlights?.quotation(source, owner),
    );
    this.registerEvent(this.app.metadataCache.on('changed', (file) => notes.index.update(file)));
    this.registerEvent(
      this.app.vault.on('rename', (file) => {
        if (file instanceof TFile) notes.index.update(file);
      }),
    );
    this.registerEvent(
      this.app.vault.on('delete', (file) => {
        if (file instanceof TFile) notes.index.update(file, true);
      }),
    );
    this.clippingHighlights = registerClippingHighlights(
      this,
      this.getFileclass,
      () => this.clippingClass,
      this.lifetime.signal,
      (path, anchor) => {
        void notes.menu(path, anchor);
      },
      () => this.watch.activeFile(),
    );
    registerClipping(
      this,
      this.getFileclass,
      () => this.clippingClass,
      () => this.articleClass,
      (file) => retainClippedArticle(this.app, this.queues, file),
      this.lifetime.signal,
      () => this.watch.keepClipping(),
    );
    this.feedCommands.register(this);
    this.schemaCommands.register(this);
    this.router.register(this, (file) => {
      void this.extractPending(file, true);
    });
    this.addSettingTab(new ArborSettings(this.app, this));
    this.videoCache = await registerWatchVideoCache(
      this,
      () => this.queues.watchEntries(),
      this.lifetime.signal,
      {
        getFileclass: () => this.getFileclass(),
        articleClass: () => this.articleClass,
        refreshMetadata: (file) => this.watch.refreshCacheMetadata(file),
      },
    );
    if (this.videoCache)
      this.addCommand({
        id: 'cache-current-watch-video',
        name: 'Cache current Watch video',
        checkCallback: (checking) => {
          const file = this.watch.activeFile();
          const cache = this.watch.cache;
          if (this.lifetime.signal.aborted || !file || !cache) return false;
          if (!checking) void cache(file.path);
          return true;
        },
      });
  }

  onunload(): void {
    this.clippingHighlights?.dispose();
    drainPositionBeforeStop(this.positionView, this.position, this.positionLifetime);
    this.lifetime.abort();
    this.router.dispose();
    this.schemaCommands.dispose();
  }

  private async extractPending(
    file: TFile,
    automatic: boolean,
    refresh?: () => boolean,
  ): Promise<void> {
    if (refresh && this.extractionJobs.has(file)) {
      notify('Article extraction is already in progress.');
      return;
    }
    const job = refresh
      ? this.pendingExtraction?.refresh(
          file,
          () => confirmReextraction(this.app, file, this.lifetime.signal),
          refresh,
        )
      : this.pendingExtraction?.run(file);
    if (!job) return;
    this.extractionJobs.set(file, job);
    let result;
    try {
      result = await job;
    } finally {
      if (this.extractionJobs.get(file) === job) this.extractionJobs.delete(file);
    }
    if (this.lifetime.signal.aborted) return;
    if (!automatic || ['complete', 'failed', 'uncertain'].includes(result.outcome))
      notify(`${file.path} — ${result.outcome}${'reason' in result ? `: ${result.reason}` : ''}`);
  }

  private getFileclass = (): unknown => getFileclassPlugin(this.app);

  setClippingClass(name: string): Promise<void> {
    return this.configurationState.setClippingClass(name);
  }
  setArticleClass(name: string): Promise<void> {
    return this.configurationState.setArticleClass(name);
  }
  configuration(): { folder: string; bindingProperty: string } {
    return readFileclassConfiguration(this.getFileclass);
  }
  addFeedDialog(): void {
    this.feedCommands.addFeedDialog();
  }
  refreshFeeds(): Promise<void> {
    return this.feedCommands.refreshFeeds();
  }
  loadSchemas(): Promise<void> {
    return this.schemaCommands.loadSchemas();
  }
}
