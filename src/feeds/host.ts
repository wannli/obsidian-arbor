import { errorMessage, SerialQueue } from '../platform/async.ts';
import { TFile } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import { ArticleDeletion } from './deletion.ts';
import { FeedImportSafety } from './import-safety.ts';
import type { ImportSafety } from './import-safety.ts';
export type DuplicateArticles = { url: string; paths: string[] };
import type { ArticleDeletionOptions, ArticleDeletionResult } from './deletion.ts';
import {
  splitFrontmatter,
  frontmatterProperties,
  createFrontmatter,
} from '../platform/note/frontmatter.ts';
import { feedUrl, parseFeed, recentEntries, safeFeedText } from './parser.ts';
import type { FeedEntry } from './parser.ts';
import {
  pinFileclass,
  fileclassMembership,
  waitForFileclassMembership,
} from '../platform/fileclass.ts';
import type { FileclassSession } from '../platform/fileclass.ts';
import { guardedNoteStore, sameFile } from '../platform/note/guarded-store.ts';
import { sanitizeNoteName, freeNotePath } from '../platform/note/filenames.ts';

type FeedSession = FileclassSession<'getSchema' | 'listNotes' | 'explain'>;
type Response = { status: number; text: string };
export type FeedReport = {
  imported: number;
  existing: number;
  suppressed: number;
  interrupted?: string;
  conflicts: string[];
  failures: string[];
  /** Import is finished; full-text preparation has its own completion. */
  extraction: Promise<FeedExtractionReport>;
};
export type FeedExtractionReport = {
  extracted: number;
  deferred: number;
  skipped: string[];
  failures: string[];
};
type ImportedArticle = { file: TFile; initial: string };
type ExtractImported = (
  file: TFile,
  initial: string,
) => Promise<{ outcome: string; reason?: string }>;
type RefreshRun = {
  current: FeedSession;
  seen: Set<string>;
  report: Omit<FeedReport, 'extraction'>;
  created: ImportedArticle[];
  progress?: (imported: number) => void;
};

/** A shared readiness failure stops the run, not just the current entry. */
class ImportInterrupted extends Error {}

/** All feed writes are explicit; no startup refresh, expiry or deletion hook. */
export class FeedHost {
  private running = false;
  // Serialize batches across refreshes: releasing the import gate must not multiply workers.
  private readonly extractionBatches = new SerialQueue();
  private readonly deletion?: ArticleDeletion;
  private readonly importSafety: ImportSafety;
  constructor(
    private readonly app: App,
    private readonly getPlugin: () => unknown,
    private readonly articleClass: () => string,
    private readonly get: (url: string) => Promise<Response>,
    private readonly signal: AbortSignal,
    retention?: ArticleDeletionOptions,
    private readonly extractImported?: ExtractImported,
    importSafety?: ImportSafety,
  ) {
    this.importSafety = importSafety ?? new FeedImportSafety(app, signal);
    if (retention)
      this.deletion = new ArticleDeletion(app, getPlugin, articleClass, signal, retention);
  }

  register(plugin: Pick<Plugin, 'registerEvent'>): void {
    this.deletion?.register(plugin);
    this.importSafety.register?.(plugin);
  }

  async delete(
    path: string,
    prepareTrash?: () => Promise<() => void>,
  ): Promise<ArticleDeletionResult> {
    if (!this.deletion)
      return { outcome: 'blocked', path, message: 'Safe deletion is not available.' };
    if (this.running)
      return {
        outcome: 'blocked',
        path,
        message: 'Wait for the current feed operation to finish.',
      };
    this.running = true;
    try {
      return await this.deletion.delete(path, prepareTrash);
    } finally {
      this.running = false;
    }
  }

  private session(): FeedSession {
    const pinned = pinFileclass(this.getPlugin, ['getSchema', 'listNotes', 'explain'], this.signal);
    const articleClass = this.articleClass().trim();
    const check = () => {
      pinned.check();
      if (this.articleClass().trim() !== articleClass)
        throw new Error('Article configuration changed during the feed operation.');
    };
    return {
      ...pinned,
      check,
      async read(operation, milliseconds) {
        check();
        const result = await pinned.read(operation, milliseconds);
        check();
        return result;
      },
    };
  }

  private async notes(current: FeedSession, role: string): Promise<TFile[]> {
    role = role.trim();
    if (!(await current.read(() => current.api.getSchema(role))))
      throw new Error(`Load the ${role} Fileclass schema first.`);
    const candidates = await current.read(() => current.api.listNotes(role, { columns: ['url'] }));
    const notes: TFile[] = [];
    for (const { path } of candidates) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile) || file.extension !== 'md')
        throw new Error(`Feed lookup is uncertain: indexed note moved or disappeared (${path}).`);
      const membership = fileclassMembership(
        await current.read(() => current.api.explain(path)),
        role,
      );
      if (file.path !== path || !sameFile(this.app, file))
        throw new Error('A note changed during feed lookup.');
      // Unknown indexed membership must not permit a duplicate create.
      if (membership === 'unknown') throw new Error(`Fileclass membership is unknown for ${path}.`);
      if (membership === 'member') notes.push(file);
    }
    return notes;
  }

  private async data(current: FeedSession, file: TFile): Promise<Record<string, unknown>> {
    const unavailable = (): never => {
      throw new Error(`The known Fileclass note could not be inspected safely: ${file.path}.`);
    };
    current.check();
    const path = file.path;
    if (!sameFile(this.app, file)) return unavailable();
    const bytes = await this.app.vault.read(file);
    current.check();
    if (file.path !== path || !sameFile(this.app, file)) return unavailable();
    if (!splitFrontmatter(bytes).exists) return unavailable();
    return frontmatterProperties(bytes);
  }

  private async matches(current: FeedSession, role: string, url: string): Promise<TFile[]> {
    const matches: TFile[] = [];
    for (const file of await this.notes(current, role)) {
      // This lookup authorizes creates. Unreadable or ambiguous known members
      // cannot be treated as absent merely because their URL could not be read.
      const data = await this.data(current, file);
      try {
        if (typeof data?.url === 'string' && feedUrl(data.url) === url) matches.push(file);
      } catch {
        /* Invalid URLs are not candidates. */
      }
    }
    return matches;
  }

  private async verify(current: FeedSession, file: TFile, role: string): Promise<void> {
    const check = () => {
      current.check();
      if (!sameFile(this.app, file)) throw new Error('The new note changed during recognition.');
    };
    if (
      (await waitForFileclassMembership(current, () => file.path, role, {
        milliseconds: 2500,
        signal: this.signal,
        check,
        retryNonmember: true,
      })) !== 'member'
    )
      throw new Error(`Created ${file.path}, but Fileclass recognition was not verified.`);
  }

  private async create(
    current: FeedSession,
    role: string,
    fields: Record<string, unknown>,
    name: string,
    source: TFile | null,
    checkImport?: () => void,
    body = '',
  ): Promise<ImportedArticle> {
    role = role.trim();
    if (!(await current.read(() => current.api.getSchema(role))))
      throw new Error(`Load the ${role} Fileclass schema first.`);
    const alias = current.bindingProperty;
    if (Object.keys(fields).includes(alias))
      throw new Error('The Fileclass binding property conflicts with feed metadata.');
    const safe = sanitizeNoteName(name, {
      maxLength: 60,
      fallback: 'Feed entry',
      replacement: ' ',
      forbidden: /[^\p{L}\p{N} -]/gu,
    });
    const parent = this.app.fileManager.getNewFileParent(source?.path ?? '', `${safe}.md`);
    if (this.app.vault.getAbstractFileByPath(parent.path) !== parent)
      throw new Error('The new-note folder is unavailable.');
    const path = freeNotePath(
      safe,
      (stem) => `${parent.path ? `${parent.path}/` : ''}${stem}.md`,
      (candidate) => !!this.app.vault.getAbstractFileByPath(candidate),
      100,
    );
    current.check();
    // A racing or uncertain create is never retried, even if it may have persisted.
    // A single create leaves a readable pending article even if the app closes next.
    const initial = createFrontmatter({ [alias]: role, ...fields }) + (body ? `\n${body}\n` : '');
    checkImport?.(); // No await between this permit and dispatching the create.
    const file = await this.app.vault.create(path, initial);
    await this.verify(current, file, role); // Failure leaves a visible note; no silent rollback.
    const store = guardedNoteStore(this.app, file, {
      editorPolicy: 'forbid',
      check: current.check,
    });
    if ((await store.read()) !== initial)
      throw new Error(`Created ${file.path}; note changed before its content could be verified.`);
    return { file, initial };
  }

  async add(url: string): Promise<{ file: TFile; created: boolean }> {
    if (this.running) throw new Error('A feed operation is already running.');
    this.running = true;
    try {
      const current = this.session();
      const normalized = feedUrl(url);
      const matches = await this.matches(current, 'feed', normalized);
      if (matches.length > 1)
        throw new Error('Multiple subscriptions have this URL; resolve the conflict manually.');
      if (matches.length === 1) return { file: matches[0], created: false };
      const host = new URL(normalized).hostname;
      const { file } = await this.create(
        current,
        'feed',
        { url: normalized, title: host, prefix: host, enabled: true },
        host,
        null,
      );
      return { file, created: true };
    } finally {
      this.running = false;
    }
  }

  /** Validate every known subscription before any network request or import. */
  private async subscriptions(
    current: FeedSession,
  ): Promise<{ files: TFile[]; counts: Map<string, number> }> {
    const files = await this.notes(current, 'feed');
    await this.notes(current, this.articleClass());
    const counts = new Map<string, number>();
    for (const file of files) {
      // Ambiguous YAML must not hide a duplicate subscription and authorize imports.
      const data = await this.data(current, file);
      try {
        if (typeof data.url === 'string') {
          const url = feedUrl(data.url);
          counts.set(url, (counts.get(url) ?? 0) + 1);
        }
      } catch {
        /* Invalid subscription URLs are reported when reached. */
      }
    }
    return { files, counts };
  }

  private async importPermit(): Promise<() => void> {
    try {
      const permit = await this.importSafety.prepare();
      return () => {
        try {
          permit();
        } catch (error) {
          throw new ImportInterrupted(errorMessage(error));
        }
      };
    } catch (error) {
      throw new ImportInterrupted(errorMessage(error));
    }
  }

  private async importEntry(
    run: RefreshRun,
    subscription: TFile,
    url: string,
    entry: FeedEntry,
  ): Promise<void> {
    const { current, seen, report } = run;
    try {
      const fresh = await this.data(current, subscription);
      if (fresh.enabled === false || feedUrl(String(fresh.url)) !== url)
        throw new Error('Subscription changed during refresh.');
      const suppressed =
        Array.isArray(fresh.deleted_urls) &&
        fresh.deleted_urls.some((value) => {
          try {
            return typeof value === 'string' && feedUrl(value) === entry.url;
          } catch {
            return false;
          }
        });
      if (suppressed) {
        report.suppressed++;
        return;
      }
      if (seen.has(entry.url)) {
        report.existing++;
        return;
      }
      const checkImport = await this.importPermit();
      const matches = await this.matches(current, this.articleClass(), entry.url);
      if (matches.length > 1) {
        seen.add(entry.url);
        report.conflicts.push(
          `This article wasn’t imported because notes with its URL already exist: ${entry.url}\n${matches.map((file) => file.path).join('\n')}`,
        );
        return;
      }
      if (matches.length) {
        seen.add(entry.url);
        report.existing++;
        return;
      }
      const text = safeFeedText(entry.text);
      // Recognition can fail after create persisted but before indexing catches up.
      // A repeated feed occurrence must not retry that uncertain create.
      seen.add(entry.url);
      const created = await this.create(
        current,
        this.articleClass(),
        {
          url: entry.url,
          title: entry.title,
          reading: 'stream',
          extraction: 'pending',
          feed: `[[${subscription.path}]]`,
          ...(entry.published ? { published: entry.published } : {}),
        },
        entry.title,
        subscription,
        checkImport,
        text,
      );
      run.created.push(created);
      report.imported++;
    } catch (error) {
      if (error instanceof ImportInterrupted) throw error;
      report.failures.push(`${entry.url}: ${errorMessage(error)}`);
    }
  }

  private async refreshSubscription(
    run: RefreshRun,
    subscription: TFile,
    counts: Map<string, number>,
  ): Promise<void> {
    const { current, report } = run;
    const settings = await this.data(current, subscription);
    if (settings.enabled === false || typeof settings.url !== 'string') return;
    let url: string;
    try {
      url = feedUrl(settings.url);
    } catch {
      report.failures.push(`${subscription.path}: invalid feed URL`);
      return;
    }
    if ((counts.get(url) ?? 0) > 1) {
      const conflict = `Multiple feed subscriptions have this URL: ${url}`;
      if (!report.conflicts.includes(conflict)) report.conflicts.push(conflict);
      return;
    }
    try {
      const response = await this.get(url);
      if (response.status < 200 || response.status >= 300)
        throw new Error(`HTTP ${response.status}`);
      const feed = parseFeed(response.text, url);
      for (const entry of recentEntries(feed, new Date())) {
        if (this.signal.aborted) break;
        const imported = report.imported;
        await this.importEntry(run, subscription, url, entry);
        if (report.imported !== imported) run.progress?.(report.imported);
      }
    } catch (error) {
      if (error instanceof ImportInterrupted) throw error;
      report.failures.push(`${subscription.path}: ${errorMessage(error)}`);
    }
  }

  private async extractNew(run: RefreshRun): Promise<FeedExtractionReport> {
    const report: FeedExtractionReport = { extracted: 0, deferred: 0, skipped: [], failures: [] };
    const extract = this.extractImported;
    if (!extract) return report;
    let next = 0;
    const worker = async () => {
      while (!this.signal.aborted && next < run.created.length) {
        const { file, initial } = run.created[next++];
        try {
          if (!sameFile(this.app, file)) {
            report.skipped.push(`${file.path}: article was removed before extraction.`);
            continue;
          }
          run.current.check();
          const result = await extract(file, initial);
          if (result.outcome === 'complete') report.extracted++;
          else if (result.outcome === 'deferred') report.deferred++;
          else if (result.outcome === 'skipped' || result.outcome === 'conflict')
            report.skipped.push(`${file.path}: ${result.reason ?? result.outcome}`);
          else report.failures.push(`${file.path}: ${result.reason ?? result.outcome}`);
        } catch (error) {
          report.failures.push(`${file.path}: ${errorMessage(error)}`);
        }
      }
    };
    await Promise.all([worker(), worker()]);
    report.deferred += run.created.length - next;
    return report;
  }

  /** Advisory detection only: never merge, trash, or suppress duplicate articles. */
  async findDuplicates(): Promise<DuplicateArticles[]> {
    const current = this.session(),
      role = this.articleClass().trim();
    if (!(await current.read(() => current.api.getSchema(role))))
      throw new Error(`Load the ${role} Fileclass schema first.`);
    const rows = await current.read(() => current.api.listNotes(role, { columns: ['url'] }));
    const candidates = new Map<string, Set<string>>();
    for (const row of rows) {
      try {
        if (typeof row.values.url !== 'string') continue;
        const url = feedUrl(row.values.url),
          paths = candidates.get(url) ?? new Set<string>();
        paths.add(row.path);
        candidates.set(url, paths);
      } catch {
        /* Advisory lookup ignores invalid URLs, not uncertain mutations. */
      }
    }
    const result: DuplicateArticles[] = [];
    for (const [url, candidatesForUrl] of candidates) {
      if (candidatesForUrl.size < 2) continue;
      const paths: string[] = [];
      for (const path of candidatesForUrl) {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile))
          throw new Error('Duplicate lookup changed; waiting for indexing.');
        if (
          fileclassMembership(await current.read(() => current.api.explain(path)), role) !==
          'member'
        )
          throw new Error('Duplicate membership changed; waiting for indexing.');
        const data = await this.data(current, file);
        if (typeof data.url === 'string' && feedUrl(data.url) === url) paths.push(file.path);
      }
      if (paths.length > 1) result.push({ url, paths: paths.sort() });
    }
    return result.sort((a, b) => a.url.localeCompare(b.url));
  }

  async refresh(only?: TFile, progress?: (imported: number) => void): Promise<FeedReport> {
    if (this.running) throw new Error('A feed operation is already running.');
    this.running = true;
    const report: Omit<FeedReport, 'extraction'> = {
      imported: 0,
      existing: 0,
      suppressed: 0,
      conflicts: [],
      failures: [],
    };
    try {
      const current = this.session();
      await this.importSafety.prepare(); // No feed request while Sync/index readiness is uncertain.
      const { files, counts } = await this.subscriptions(current);
      if (only && !files.includes(only))
        throw new Error('The selected subscription is no longer recognised.');
      const run: RefreshRun = { current, seen: new Set<string>(), report, created: [], progress };
      try {
        for (const subscription of only ? [only] : files) {
          if (this.signal.aborted) break;
          await this.refreshSubscription(run, subscription, counts);
        }
      } catch (error) {
        if (!(error instanceof ImportInterrupted)) throw error;
        report.interrupted = error.message;
      }
      const extraction = this.extractionBatches.run(() => this.extractNew(run));
      return { ...report, extraction };
    } finally {
      this.running = false;
    }
  }
}
