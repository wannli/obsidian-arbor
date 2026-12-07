import type { WatchPlayback, WatchPlayerCallbacks } from './player.ts';

/** Native media, using Obsidian's resource URL rather than an expiring remote stream. */
export class LocalWatchPlayer implements WatchPlayback {
  private video?: HTMLVideoElement;
  private ready = false;
  private destroyed = false;
  private played = false;
  private autoplayAllowed = true;
  private playRequest = 0;
  private pendingSeek?: number;
  private pending?: Promise<void>;
  private cancel?: () => void;
  private listeners: Array<() => void> = [];

  private readonly container: HTMLElement;
  private readonly url: string;
  private readonly callbacks: WatchPlayerCallbacks;
  constructor(container: HTMLElement, url: string, callbacks: WatchPlayerCallbacks) {
    this.container = container;
    this.url = url;
    this.callbacks = callbacks;
  }

  load(seconds: number): Promise<void> {
    if (this.destroyed) return Promise.reject(new Error('This player has been destroyed.'));
    if (this.ready) return Promise.resolve();
    if (this.pending) return this.pending;
    const video = this.container.ownerDocument.createElement('video');
    this.video = video;
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.setAttribute('aria-label', 'Cached video player');
    const listen = (name: string, handler: () => void) => {
      video.addEventListener(name, handler);
      this.listeners.push(() => video.removeEventListener(name, handler));
    };
    this.pending = new Promise<void>((resolve, reject) => {
      const win = this.container.ownerDocument.defaultView!;
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        win.clearTimeout(timer);
        this.cancel = undefined;
        if (error) reject(error);
        else resolve();
      };
      this.cancel = () => finish(new Error('The local player was closed before it became ready.'));
      const fail = () => {
        if (this.destroyed) return;
        const error = new Error(
          'The cached video could not be played. Check that its MP4 attachment has finished syncing; Open in YouTube remains available.',
        );
        this.callbacks.error(error.message);
        finish(error);
      };
      const timer = win.setTimeout(fail, 15_000);
      listen('error', fail);
      listen('loadedmetadata', () => {
        if (this.destroyed || this.ready || settled) return;
        try {
          const start = this.pendingSeek ?? seconds;
          this.pendingSeek = undefined;
          this.ready = true;
          this.seek(start);
          this.callbacks.state('ready');
          finish();
          if (this.destroyed || !this.autoplayAllowed) return;
          this.play();
        } catch (cause) {
          this.ready = false;
          const error = cause instanceof Error ? cause : new Error(String(cause));
          this.callbacks.error(error.message);
          finish(error);
        }
      });
      listen('playing', () => {
        if (!this.ready || this.destroyed) return;
        this.played = true;
        this.callbacks.state('playing');
      });
      listen('timeupdate', () => this.emitTime());
      for (const event of ['pause', 'ended'] as const)
        listen(event, () => {
          if (!this.ready || this.destroyed) return;
          this.emitTime();
          this.callbacks.state(event === 'pause' ? 'paused' : 'ended');
        });
      video.src = this.url;
      this.container.append(video);
      video.load();
    });
    return this.pending;
  }

  seek(seconds: number): void {
    if (this.destroyed || !Number.isFinite(seconds)) return;
    const value = Math.max(0, Math.min(seconds, 604800));
    if (!this.ready || !this.video) {
      this.pendingSeek = value;
      return;
    }
    const duration = this.video.duration;
    this.video.currentTime = Number.isFinite(duration) ? Math.min(value, duration) : value;
  }
  isPlaying(): boolean | undefined {
    if (this.destroyed || !this.ready || !this.video) return;
    try {
      return !this.video.paused && !this.video.ended;
    } catch {
      return;
    }
  }
  play(): void {
    if (this.destroyed || !this.ready || !this.video) return;
    this.autoplayAllowed = true;
    const video = this.video;
    const request = ++this.playRequest;
    // iPhone may require a user gesture. Native controls remain usable on rejection.
    const blocked = () => {
      if (!this.destroyed && request === this.playRequest && video.paused)
        this.callbacks.error('Tap Play on the cached video to start playback.');
    };
    try {
      void video.play().catch(blocked);
    } catch {
      blocked();
    }
  }
  pause(): void {
    this.playRequest++;
    this.autoplayAllowed = false;
    if (!this.destroyed) this.video?.pause();
  }
  currentTime(): number | undefined {
    return this.observeTime();
  }
  observeTime(): number | undefined {
    if (!this.ready || this.destroyed || !this.video) return;
    try {
      const time = this.video.currentTime;
      return Number.isFinite(time) ? time : undefined;
    } catch {
      return;
    }
  }
  private emitTime(): void {
    // Restoring metadata/initial time is not evidence of watching.
    if (!this.played) return;
    const time = this.observeTime();
    if (time !== undefined) this.callbacks.time(time);
  }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cancel?.();
    this.cancel = undefined;
    for (const dispose of this.listeners.splice(0)) dispose();
    const video = this.video;
    this.video = undefined;
    this.ready = false;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
  }
}
