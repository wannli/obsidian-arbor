export type WatchPlayback = Pick<
  WatchPlayer,
  'load' | 'seek' | 'pause' | 'currentTime' | 'observeTime' | 'destroy'
> & { play?(): void; isPlaying?(): boolean | undefined };

export type WatchPlayerState = 'ready' | 'playing' | 'paused' | 'ended';

export interface WatchPlayerCallbacks {
  time(seconds: number): void;
  state(state: WatchPlayerState): void;
  error(message: string): void;
}

export interface IframePlayer {
  playVideo?(): void;
  getPlayerState?(): number;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  destroy(): void;
  getIframe?(): HTMLIFrameElement;
}

type YTEvent = { data: number };
type YTPlayerConstructor = new (
  element: HTMLElement,
  options: Record<string, unknown>,
) => IframePlayer;
type YTNamespace = { Player: YTPlayerConstructor };
type OwnerWindow = Window & {
  YT?: YTNamespace;
  onYouTubeIframeAPIReady?: (() => void) | null;
};
export type WatchPlayerFactory = (
  element: HTMLElement,
  videoId: string,
  events: {
    ready(): void;
    state(state: number): void;
    error(code: number): void;
  },
  startSeconds: number,
) => IframePlayer;
export interface WatchPlayerOptions {
  factory?: WatchPlayerFactory;
  timeoutMs?: number;
  setTimeout?: typeof globalThis.setTimeout;
  clearTimeout?: typeof globalThis.clearTimeout;
  setInterval?: typeof globalThis.setInterval;
  clearInterval?: typeof globalThis.clearInterval;
}

const API_URL = 'https://www.youtube.com/iframe_api';
const API_TIMEOUT = 15_000;
const STATE = { ended: 0, playing: 1, paused: 2 };
const loaders = new WeakMap<Window, Promise<YTNamespace>>();

function loadApi(win: OwnerWindow, timeoutMs: number): Promise<YTNamespace> {
  if (win.YT?.Player) return Promise.resolve(win.YT);
  const existing = loaders.get(win);
  if (existing) return existing;

  const promise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    let ownedScript: HTMLScriptElement | undefined;
    const previous = win.onYouTubeIframeAPIReady;
    const restoreHandler = () => {
      if (win.onYouTubeIframeAPIReady === readyHandler) win.onYouTubeIframeAPIReady = previous;
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      win.clearTimeout(timer);
      restoreHandler();
      if (error) {
        ownedScript?.remove();
        reject(error);
      } else if (win.YT?.Player) resolve(win.YT);
      else {
        ownedScript?.remove();
        reject(new Error("YouTube's player API loaded without its Player constructor."));
      }
    };
    const readyHandler = () => {
      try {
        previous?.();
      } finally {
        finish();
      }
    };
    win.onYouTubeIframeAPIReady = readyHandler;
    const timer = win.setTimeout(
      () =>
        finish(
          new Error(
            "YouTube's player API did not load. Check your connection or allow youtube.com, then try again.",
          ),
        ),
      timeoutMs,
    );
    let script = [...win.document.scripts].find((candidate) => candidate.src === API_URL);
    if (!script) {
      script = win.document.createElement('script');
      script.src = API_URL;
      script.async = true;
      ownedScript = script;
    }
    script.addEventListener(
      'error',
      () =>
        finish(
          new Error(
            "Could not load YouTube's player API. Check your connection or allow youtube.com, then try again.",
          ),
        ),
      { once: true },
    );
    if (ownedScript) win.document.head.append(ownedScript);
  });
  loaders.set(win, promise);
  promise.catch(() => loaders.delete(win));
  return promise;
}

function supportedOrigin(win: OwnerWindow): string | undefined {
  try {
    const url = new URL(win.location.href);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && url.origin !== 'null')
      return url.origin;
  } catch {
    // An opaque/custom application origin must not be disguised as a fabricated web origin.
  }
  return undefined;
}

export class WatchPlayer {
  private player?: IframePlayer;
  private mount?: HTMLElement;
  private destroyed = false;
  private ready = false;
  private pendingSeek?: number;
  private pendingState?: number;
  private interval?: ReturnType<typeof globalThis.setInterval>;
  private pendingLoad?: Promise<void>;
  private readonly win: OwnerWindow;
  private readonly factory?: WatchPlayerFactory;
  private readonly timeoutMs: number;
  private readonly setTimeoutFn: typeof globalThis.setTimeout;
  private readonly clearTimeoutFn: typeof globalThis.clearTimeout;
  private readonly setTimer: typeof globalThis.setInterval;
  private readonly clearTimer: typeof globalThis.clearInterval;
  private readonly container: HTMLElement;
  private readonly videoId: string;
  private readonly callbacks: WatchPlayerCallbacks;

  constructor(
    container: HTMLElement,
    videoId: string,
    callbacks: WatchPlayerCallbacks,
    options: WatchPlayerOptions = {},
  ) {
    this.container = container;
    this.videoId = videoId;
    this.callbacks = callbacks;
    this.win = container.ownerDocument.defaultView as OwnerWindow;
    this.factory = options.factory;
    this.timeoutMs = options.timeoutMs ?? API_TIMEOUT;
    // Browser timers are Web IDL methods: calling a stored function with this=WatchPlayer
    // throws Illegal invocation in the native WebView (Node's timer doubles do not).
    this.setTimeoutFn = options.setTimeout ?? this.win.setTimeout.bind(this.win);
    this.clearTimeoutFn = options.clearTimeout ?? this.win.clearTimeout.bind(this.win);
    this.setTimer = options.setInterval ?? this.win.setInterval.bind(this.win);
    this.clearTimer = options.clearInterval ?? this.win.clearInterval.bind(this.win);
  }

  async load(seconds: number): Promise<void> {
    if (this.destroyed) throw new Error('This player has been destroyed.');
    if (!/^[A-Za-z0-9_-]{11}$/.test(this.videoId)) {
      const error = new Error('Invalid YouTube video ID; expected exactly 11 safe characters.');
      this.callbacks.error(error.message);
      throw error;
    }
    if (this.ready) return;
    if (this.pendingLoad) {
      await this.pendingLoad;
      return;
    }
    this.pendingLoad = this.createPlayer(seconds);
    try {
      await this.pendingLoad;
    } finally {
      this.pendingLoad = undefined;
    }
  }

  private async createPlayer(seconds: number): Promise<void> {
    const startSeconds = Number.isFinite(seconds)
      ? Math.min(604800, Math.max(0, Math.floor(seconds)))
      : 0;
    const mount = this.container.ownerDocument.createElement('div');
    mount.style.width = '100%';
    mount.style.height = '100%';
    mount.style.display = 'block';
    this.container.append(mount);
    this.mount = mount;
    let failureReported = false;
    let instance: IframePlayer | undefined;
    let instanceDestroyed = false;
    const disposeInstance = () => {
      if (!instance || instanceDestroyed) return;
      instanceDestroyed = true;
      try {
        instance.destroy?.();
      } catch {
        // A partial API must not prevent cancellation/rejection or owner DOM cleanup.
      }
    };
    let readySettled = false;
    let readySignalled = false;
    let readyTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
    let resolveReady!: () => void;
    let rejectReady!: (error: Error) => void;
    const readyPromise = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    // It can reject during cancellation while the API script is still loading.
    void readyPromise.catch(() => {});
    const clearReadyTimer = () => {
      if (readyTimer !== undefined) {
        this.clearTimeoutFn(readyTimer);
        readyTimer = undefined;
      }
    };
    const failBeforeReady = (error: Error) => {
      if (readySettled) return;
      readySettled = true;
      this.pendingSeek = undefined;
      this.pendingState = undefined;
      clearReadyTimer();
      disposeInstance();
      if (this.player === instance) this.player = undefined;
      this.removeMount();
      if (!this.destroyed) {
        this.callbacks.error(error.message);
        failureReported = true;
      }
      rejectReady(error);
    };
    const finishReady = () => {
      if (readySettled || this.destroyed || !instance) return;
      try {
        this.configureIframe(instance);
        const seek = this.pendingSeek;
        this.pendingSeek = undefined;
        if (seek !== undefined) instance.seekTo(seek, true);
      } catch (cause) {
        failBeforeReady(cause instanceof Error ? cause : new Error(String(cause)));
        return;
      }
      if (readySettled || this.destroyed) return;
      readySettled = true;
      clearReadyTimer();
      this.ready = true;
      this.callbacks.state('ready');
      resolveReady();
      // Ready callbacks may destroy/pause or deliver a newer state before this replay.
      const state = this.pendingState;
      this.pendingState = undefined;
      if (state !== undefined) this.onState(state);
    };
    this.cancelPending = (error) => failBeforeReady(error);
    const events = {
      ready: () => {
        if (this.destroyed) return;
        readySignalled = true;
        finishReady();
      },
      state: (state: number) => {
        if (!instanceDestroyed) this.onState(state);
      },
      error: (code: number) => {
        if (instanceDestroyed || this.destroyed) return;
        const message = `YouTube player error ${code}. Check that the video is available and embedding is allowed.`;
        if (!readySettled) failBeforeReady(new Error(message));
        else if (!this.destroyed) this.callbacks.error(message);
      },
    };

    try {
      if (!this.factory) {
        const origin = supportedOrigin(this.win);
        const { Player } = await Promise.race([
          loadApi(this.win, this.timeoutMs),
          readyPromise.then(() => {
            throw new Error('The player was destroyed before its API loaded.');
          }),
        ]);
        if (this.destroyed) return;
        instance = new Player(mount, {
          host: 'https://www.youtube-nocookie.com',
          videoId: this.videoId,
          playerVars: {
            ...(origin ? { origin } : {}),
            playsinline: 1,
            autoplay: 1,
            start: startSeconds,
          },
          events: {
            onReady: () => events.ready(),
            onStateChange: (event: YTEvent) => events.state(event.data),
            onError: (event: YTEvent) => events.error(event.data),
            onAutoplayBlocked: () => {
              if (!this.destroyed && !instanceDestroyed)
                this.callbacks.error(
                  'Your device blocked automatic playback. Press Play in the video to start; the transcript is still available.',
                );
            },
          },
        });
      } else {
        instance = this.factory(mount, this.videoId, events, startSeconds);
      }
      if (this.destroyed) {
        disposeInstance();
        this.removeMount();
        await readyPromise;
        return;
      }
      this.player = instance;
      if (readySettled) {
        disposeInstance();
        this.player = undefined;
        await readyPromise;
        return;
      }
      if (readySignalled) finishReady();
      else {
        readyTimer = this.setTimeoutFn(
          () =>
            failBeforeReady(
              new Error(
                "YouTube's embedded player did not become ready. Check that youtube-nocookie.com is allowed, then try again or use Open in YouTube.",
              ),
            ),
          this.timeoutMs,
        );
      }
      // Resume through the initial start parameter, not a second seek/play request.
      // Autoplay policy remains with the device; onAutoplayBlocked exposes its fallback.
      await readyPromise;
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      if (!readySettled) failBeforeReady(error);
      else if (instance && !this.destroyed) {
        disposeInstance();
        if (this.player === instance) this.player = undefined;
      }
      if (!this.destroyed && !failureReported) this.callbacks.error(error.message);
      throw error;
    }
  }

  private configureIframe(player: IframePlayer): void {
    const iframe =
      player.getIframe?.() ??
      this.mount?.querySelector('iframe') ??
      this.container.querySelector('iframe') ??
      undefined;
    if (!iframe) return;
    iframe.title = 'YouTube video player';
    iframe.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
  }

  private removeMount(): void {
    this.mount?.remove();
    this.mount = undefined;
    // The IFrame API replaces its mount node with an iframe; the outer host stays ours.
    this.container.querySelector('iframe')?.remove();
  }

  private onState(state: number): void {
    if (this.destroyed) return;
    if (!this.ready) {
      this.pendingState = state;
      return;
    }
    this.pendingState = undefined;
    if (state === STATE.playing) {
      this.callbacks.state('playing');
      if (this.interval === undefined) this.interval = this.setTimer(() => this.emitTime(), 2000);
    } else if (state === STATE.paused || state === STATE.ended) {
      this.stopPolling();
      this.emitTime();
      this.callbacks.state(state === STATE.ended ? 'ended' : 'paused');
    }
  }

  private emitTime(): void {
    if (this.destroyed || !this.ready || !this.player) return;
    try {
      const time = this.player.getCurrentTime();
      if (Number.isFinite(time)) this.callbacks.time(time);
    } catch (cause) {
      this.stopPolling();
      if (!this.destroyed)
        this.callbacks.error(
          `Could not read playback progress: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
    }
  }
  private stopPolling(): void {
    if (this.interval !== undefined) {
      this.clearTimer(this.interval);
      this.interval = undefined;
    }
  }
  seek(seconds: number): void {
    if (this.destroyed || !Number.isFinite(seconds)) return;
    if (!this.ready) {
      this.pendingSeek = Math.min(604800, Math.max(0, seconds));
      return;
    }
    this.player?.seekTo(Math.max(0, seconds), true);
  }
  isPlaying(): boolean | undefined {
    if (this.destroyed || !this.ready || !this.player?.getPlayerState) return;
    try {
      return this.player.getPlayerState() === STATE.playing;
    } catch {
      return;
    }
  }
  play(): void {
    if (this.destroyed || !this.ready) return;
    try {
      this.player?.playVideo?.();
    } catch (cause) {
      this.callbacks.error(
        `Could not resume playback: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
  }
  pause(): void {
    if (!this.destroyed && this.ready) {
      this.pendingState = undefined;
      this.player?.pauseVideo();
    }
  }
  currentTime(): number | undefined {
    return this.readTime(true);
  }
  /** Passive observation: never publishes progress or errors to the host. */
  observeTime(): number | undefined {
    return this.readTime(false);
  }
  private readTime(reportErrors: boolean): number | undefined {
    if (this.destroyed || !this.ready || !this.player) return undefined;
    try {
      const time = this.player.getCurrentTime();
      return Number.isFinite(time) ? time : undefined;
    } catch (cause) {
      if (reportErrors && !this.destroyed)
        this.callbacks.error(
          `Could not read playback progress: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      return undefined;
    }
  }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pendingSeek = undefined;
    this.pendingState = undefined;
    this.stopPolling();
    if (!this.ready) {
      const error = new Error('The player was destroyed before it became ready.');
      // Abort a readiness wait through its normal cancellation path; this also disposes the partial iframe.
      this.cancelPending?.(error);
      this.player = undefined;
      this.removeMount();
    } else {
      this.player?.destroy();
      this.player = undefined;
      this.removeMount();
    }
  }

  private cancelPending?: (error: Error) => void;
}
