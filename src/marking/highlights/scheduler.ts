interface HighlightRefreshOptions {
  valid(): boolean;
  revision(): number;
  clear(): void;
  refresh(): Promise<boolean>;
  publish(): void;
  report(error: unknown): void;
  recovered(): void;
}

/** Serial refresh with trailing retry for delayed Fileclass recognition. Request fails closed. */
export class HighlightScheduler {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private refreshing = false;
  private queued = false;
  private stopped = false;
  private readonly options: HighlightRefreshOptions;

  constructor(options: HighlightRefreshOptions) {
    this.options = options;
  }
  private valid(): boolean {
    return !this.stopped && this.options.valid();
  }

  refresh = async (): Promise<void> => {
    if (!this.valid()) return;
    if (this.refreshing) {
      this.queued = true;
      return;
    }
    this.refreshing = true;
    const turn = this.options.revision();
    try {
      const changed = await this.options.refresh();
      if (this.valid() && turn === this.options.revision()) {
        this.options.recovered();
        if (changed) this.options.publish();
      }
    } catch (error) {
      if (!this.valid() || turn !== this.options.revision()) return;
      this.options.clear();
      this.options.publish();
      this.options.report(error);
    } finally {
      this.refreshing = false;
      if (this.queued) {
        this.queued = false;
        void this.refresh();
      }
    }
  };

  request = (): void => {
    if (!this.valid()) return;
    clearTimeout(this.timer);
    clearTimeout(this.retry);
    this.options.clear();
    this.options.publish();
    this.timer = setTimeout(() => {
      void this.refresh();
    }, 100);
    this.retry = setTimeout(() => {
      void this.refresh();
    }, 1000);
  };

  dispose(): void {
    this.stopped = true;
    this.queued = false;
    clearTimeout(this.timer);
    clearTimeout(this.retry);
  }
}
