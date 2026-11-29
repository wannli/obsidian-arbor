import { getFrontMatterInfo, parseYaml, TFile } from 'obsidian';
import type { App } from 'obsidian';
import { stringify } from 'yaml';
import { feedUrl, parseFeed, recentEntries, safeFeedText } from './feeds.ts';
import { readFileclassConfiguration } from './schema-loading.ts';

type FeedApi = {
  getSchema(name: string): Promise<unknown>;
  listNotes(name: string, options: { columns: string[] }): Promise<{ path: string }[]>;
  explain(path: string): Promise<{ fileClasses?: string[] } | null>;
};
type Response = { status: number; text: string };
export type FeedReport = { imported: number; existing: number; suppressed: number; conflicts: string[]; failures: string[] };

/** All feed writes are explicit; no startup refresh, expiry or deletion hook. */
export class FeedHost {
  private running = false;
  constructor(private readonly app: App, private readonly getPlugin: () => unknown,
    private readonly articleClass: () => string, private readonly get: (url: string) => Promise<Response>,
    private readonly signal: AbortSignal) {}

  private api(): FeedApi {
    const api = (this.getPlugin() as { api?: Partial<FeedApi> } | null)?.api;
    if (!api || typeof api.getSchema !== 'function' || typeof api.listNotes !== 'function' || typeof api.explain !== 'function')
      throw new Error('Enable Fileclass with public API v1 to manage feeds.');
    return api as FeedApi;
  }

  private async notes(role: string): Promise<TFile[]> {
    const api = this.api();
    if (!await api.getSchema(role)) throw new Error(`Load the ${role} Fileclass schema first.`);
    const candidates = await api.listNotes(role, { columns: ['url'] });
    return candidates.map(({ path }) => this.app.vault.getAbstractFileByPath(path))
      .filter((file): file is TFile => file instanceof TFile && file.extension === 'md');
  }

  private async data(file: TFile): Promise<Record<string, unknown> | null> {
    if (this.app.vault.getAbstractFileByPath(file.path) !== file) return null;
    const bytes = await this.app.vault.read(file);
    if (this.app.vault.getAbstractFileByPath(file.path) !== file) return null;
    const info = getFrontMatterInfo(bytes);
    if (!info.exists) return null;
    try {
      const data: unknown = parseYaml(info.frontmatter);
      return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
    } catch { return null; }
  }

  private async matches(role: string, url: string): Promise<TFile[]> {
    const matches: TFile[] = [];
    for (const file of await this.notes(role)) {
      const data = await this.data(file);
      try { if (typeof data?.url === 'string' && feedUrl(data.url) === url) matches.push(file); }
      catch { /* Invalid URLs are not candidates. */ }
    }
    return matches;
  }

  private async verify(file: TFile, role: string, token: unknown, alias: string): Promise<void> {
    const deadline = Date.now() + 2500;
    while (!this.signal.aborted && Date.now() <= deadline) {
      if (this.getPlugin() !== token || readFileclassConfiguration(this.getPlugin).bindingProperty !== alias ||
        this.app.vault.getAbstractFileByPath(file.path) !== file)
        throw new Error('Fileclass or the new note changed during recognition.');
      if ((await this.api().explain(file.path))?.fileClasses?.includes(role)) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Created ${file.path}, but Fileclass recognition was not verified.`);
  }

  private async create(role: string, fields: Record<string, unknown>, name: string, source: TFile | null): Promise<TFile> {
    const token = this.getPlugin();
    if (!await this.api().getSchema(role)) throw new Error(`Load the ${role} Fileclass schema first.`);
    const { bindingProperty: alias } = readFileclassConfiguration(this.getPlugin);
    if (!alias || ['__proto__', 'prototype', 'constructor', ...Object.keys(fields)].includes(alias))
      throw new Error('The Fileclass binding property conflicts with feed metadata.');
    const safe = name.replace(/[^\p{L}\p{N} -]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 60) || 'Feed entry';
    const parent = this.app.fileManager.getNewFileParent(source?.path ?? '', `${safe}.md`);
    if (this.app.vault.getAbstractFileByPath(parent.path) !== parent) throw new Error('The new-note folder is unavailable.');
    for (let n = 0; n < 100; n++) {
      if (this.signal.aborted) throw new Error('Feed operation cancelled.');
      const path = `${parent.path ? `${parent.path}/` : ''}${safe}${n ? ` ${n + 1}` : ''}.md`;
      if (this.app.vault.getAbstractFileByPath(path)) continue;
      // Create only. A collision after the check is not permission to overwrite or retry an uncertain write.
      const file = await this.app.vault.create(path, `---\n${stringify({ [alias]: role, ...fields })}---\n`);
      await this.verify(file, role, token, alias); // Failure leaves a visible note; no silent rollback.
      return file;
    }
    throw new Error('No unoccupied note name is available.');
  }

  async add(url: string): Promise<{ file: TFile; created: boolean }> {
    if (this.running) throw new Error('A feed operation is already running.');
    this.running = true;
    try {
      const normalized = feedUrl(url);
      const matches = await this.matches('feed', normalized);
      if (matches.length > 1) throw new Error('Multiple subscriptions have this URL; resolve the conflict manually.');
      if (matches.length === 1) return { file: matches[0], created: false };
      const host = new URL(normalized).hostname;
      const file = await this.create('feed', { url: normalized, title: host, prefix: host, enabled: true }, host, null);
      return { file, created: true };
    } finally { this.running = false; }
  }

  async refresh(): Promise<FeedReport> {
    if (this.running) throw new Error('A feed operation is already running.');
    this.running = true;
    const report: FeedReport = { imported: 0, existing: 0, suppressed: 0, conflicts: [], failures: [] };
    try {
      const feeds = await this.notes('feed');
      await this.notes(this.articleClass());
      const seen = new Set<string>();
      const subscriptions = new Map<string, number>();
      for (const file of feeds) {
        const data = await this.data(file);
        try {
          if (typeof data?.url === 'string') {
            const url = feedUrl(data.url);
            subscriptions.set(url, (subscriptions.get(url) ?? 0) + 1);
          }
        } catch { /* Invalid subscription URLs are reported when reached. */ }
      }
      for (const subscription of feeds) {
        if (this.signal.aborted) break;
        const settings = await this.data(subscription);
        if (!settings || settings.enabled === false || typeof settings.url !== 'string') continue;
        let url: string;
        try { url = feedUrl(settings.url); }
        catch { report.failures.push(`${subscription.path}: invalid feed URL`); continue; }
        if ((subscriptions.get(url) ?? 0) > 1) {
          if (!report.conflicts.includes(url)) report.conflicts.push(url);
          continue;
        }
        try {
          const response = await this.get(url);
          if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
          const feed = parseFeed(response.text, url);
          for (const entry of recentEntries(feed, new Date())) {
            if (this.signal.aborted) break;
            try {
              const fresh = await this.data(subscription);
              if (!fresh || fresh.enabled === false || feedUrl(String(fresh.url)) !== url)
                throw new Error('Subscription changed during refresh.');
              const suppressed = Array.isArray(fresh.deleted_urls) && fresh.deleted_urls.some((value) => {
                try { return typeof value === 'string' && feedUrl(value) === entry.url; } catch { return false; }
              });
              if (suppressed) { report.suppressed++; continue; }
              if (seen.has(entry.url)) { report.existing++; continue; }
              const matches = await this.matches(this.articleClass(), entry.url);
              if (matches.length > 1) { seen.add(entry.url); report.conflicts.push(entry.url); continue; }
              if (matches.length) { seen.add(entry.url); report.existing++; continue; }
              const text = safeFeedText(entry.text);
              const file = await this.create(this.articleClass(), {
                url: entry.url, title: entry.title, reading: 'stream', feed: subscription.path,
                ...(entry.published ? { published: entry.published } : {}),
              }, entry.title, subscription);
              // Do not create another copy if the content write fails or indexing is delayed.
              seen.add(entry.url);
              if (text) {
                // Only this newly created empty note is writable. Refuse edits or open source buffers.
                const initial = await this.data(file);
                if (!initial || initial.url !== entry.url) throw new Error(`Created ${file.path}; content save was not verified.`);
                const sourceEditorOpen = () => {
                  let open = false;
                  this.app.workspace.iterateAllLeaves((leaf) => {
                    const view = leaf.view as typeof leaf.view & { file?: TFile; getMode?: () => string };
                    if (view.getViewType() === 'markdown' && view.file === file && view.getMode?.() === 'source') open = true;
                  });
                  return open;
                };
                if (sourceEditorOpen()) throw new Error(`Created ${file.path}; source editor is open, content not saved.`);
                const before = await this.app.vault.read(file);
                const mismatch = new Error(`Created ${file.path}; note changed before content save.`);
                await this.app.vault.process(file, (current) => {
                  if (this.app.vault.getAbstractFileByPath(file.path) !== file || sourceEditorOpen() || current !== before) throw mismatch;
                  return `${current}\n${text}\n`;
                });
                if (this.app.vault.getAbstractFileByPath(file.path) !== file ||
                  await this.app.vault.read(file) !== `${before}\n${text}\n`)
                  throw new Error(`Created ${file.path}; content persistence was not verified.`);
              }
              report.imported++;
            } catch (error) { report.failures.push(`${entry.url}: ${error instanceof Error ? error.message : String(error)}`); }
          }
        } catch (error) { report.failures.push(`${subscription.path}: ${error instanceof Error ? error.message : String(error)}`); }
      }
      return report;
    } finally { this.running = false; }
  }
}
