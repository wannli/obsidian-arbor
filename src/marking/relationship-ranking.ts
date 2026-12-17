import type { App, TFile } from 'obsidian';
import { splitFrontmatter } from '../platform/note/frontmatter.ts';
import { clippingSnapshot } from './highlights/derive.ts';
import { resolveNoteLink } from './native-note-links.ts';
import type { NoteChoice, NoteField, TypedNoteService } from './typed-note-service.ts';

function strings(value: unknown): string[] {
  return typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.filter((v): v is string => typeof v === 'string')
      : [];
}

const normalize = (value: string) =>
  value.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
const tokens = (value: string) => value.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
function mentions(text: string, name: string) {
  let start = 0;
  while ((start = text.indexOf(name, start)) !== -1) {
    const end = start + name.length;
    if (
      !/[\p{L}\p{M}\p{N}]$/u.test(text.slice(0, start)) &&
      !/^[\p{L}\p{M}\p{N}]/u.test(text.slice(end))
    )
      return true;
    start++;
  }
  return false;
}

interface Entry {
  file: TFile;
  aliases: string[];
  names: string[];
  path: string;
  meta?: Record<string, unknown>;
  origin?: string;
}
type Evidence = { score: number; reason: string; quick: boolean };
export type RankedChoice = NoteChoice & {
  reason?: string;
  names: string[];
  path: string;
};
type Candidates = Awaited<ReturnType<TypedNoteService['choices']>>['values'];

/** Reading-session index, not an authority on eligibility. No candidate lists survive a menu/editor. */
export class RelationshipIndex {
  private entries = new Map<TFile, Entry>();
  private starts = new Map<string, Set<Entry>>();
  private origins = new Set<Entry>();
  private byArticle?: Map<TFile, Set<TFile>>;
  private recent = new Map<string, TFile[]>();
  private ready = false;
  constructor(
    private app: App,
    private quotation?: (source: TFile, owner: TFile) => string | undefined,
  ) {}
  update(file: TFile, deleted = false) {
    if (!this.ready) return;
    const old = this.entries.get(file);
    if (!old || deleted || old.path !== file.path.toLowerCase() || old.origin)
      this.byArticle = undefined;
    if (old) {
      this.origins.delete(old);
      for (const name of old.names) {
        const key = tokens(name)[0];
        if (!key) continue;
        const bucket = this.starts.get(key);
        bucket?.delete(old);
        if (!bucket?.size) this.starts.delete(key);
      }
      this.entries.delete(file);
    }
    if (deleted || file.extension !== 'md') return;
    const meta = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const aliases = strings(meta?.aliases ?? meta?.alias);
    const names = [file.basename, ...aliases].map(normalize);
    const entry = {
      file,
      aliases,
      names,
      path: file.path.toLowerCase(),
      meta,
      origin: strings(meta?.origin)[0],
    };
    this.entries.set(file, entry);
    if (entry.origin) {
      this.origins.add(entry);
      this.byArticle = undefined;
    }
    for (const name of names) {
      const key = tokens(name)[0];
      if (!key || name.length < 3) continue;
      let bucket = this.starts.get(key);
      if (!bucket) this.starts.set(key, (bucket = new Set()));
      bucket.add(entry);
    }
  }
  remember(name: string, file: TFile) {
    this.recent.set(
      name,
      [file, ...(this.recent.get(name) ?? []).filter((f) => f !== file)].slice(0, 8),
    );
  }
  async context(owner: TFile, service: TypedNoteService) {
    if (!this.ready) {
      this.ready = true;
      for (const file of this.app.vault.getMarkdownFiles()) this.update(file);
    }
    const source = resolveNoteLink(this.app, this.entries.get(owner)?.origin ?? '', owner.path);
    let quotation = source ? this.quotation?.(source, owner) : undefined;
    if (quotation === undefined) {
      const vault = this.app.vault;
      const content = await (vault.cachedRead?.(owner) ?? vault.read(owner)).catch(() => '');
      service.check();
      quotation = clippingSnapshot(splitFrontmatter(content).body)?.quotation;
    }
    const text = normalize(quotation ?? '');
    const hits = new Map<TFile, string>();
    for (const token of new Set(tokens(text))) {
      for (const entry of this.starts.get(token) ?? []) {
        if (entry.file === owner) continue;
        for (const name of entry.names) {
          if (
            name.length >= 3 &&
            name.length > (hits.get(entry.file)?.length ?? 0) &&
            mentions(text, name)
          )
            hits.set(entry.file, name);
        }
      }
    }
    // Only compare names sharing a token. A surname inside a longer
    // name, or a shared alias, isn't enough to offer a direct write.
    const matchedByToken = new Map<string, TFile[]>();
    for (const [file, matched] of hits)
      for (const token of new Set(tokens(matched))) {
        let files = matchedByToken.get(token);
        if (!files) matchedByToken.set(token, (files = []));
        files.push(file);
      }
    const unambiguous = new Set<TFile>();
    for (const [file, matched] of hits) {
      const peers = matchedByToken.get(tokens(matched)[0] ?? '') ?? [];
      if (!peers.some((other) => other !== file && mentions(hits.get(other)!, matched)))
        unambiguous.add(file);
    }
    if (!this.byArticle) {
      this.byArticle = new Map();
      for (const entry of this.origins) {
        const article = resolveNoteLink(this.app, entry.origin ?? '', entry.file.path);
        if (!article) continue;
        let group = this.byArticle.get(article);
        if (!group) this.byArticle.set(article, (group = new Set()));
        group.add(entry.file);
      }
    }
    const siblings = source
      ? [...(this.byArticle.get(source) ?? [])].filter((f) => f !== owner)
      : [];
    const links = (file: TFile, key: string) =>
      strings(this.app.metadataCache.getFileCache(file)?.frontmatter?.[key])
        .map((link) => resolveNoteLink(this.app, link, file.path))
        .filter((f): f is TFile => !!f);
    const resolved = new Map<string, TFile | null>();
    const resolve = (link: string) => {
      if (!resolved.has(link)) resolved.set(link, resolveNoteLink(this.app, link, owner.path));
      return resolved.get(link);
    };
    return (field: NoteField) => {
      const name = field.info.name;
      const saved = new Set(strings(field.value).map(resolve));
      const signals = new Map<TFile, Evidence>();
      const add = (file: TFile, score: number, reason: string, quick = false) => {
        if (file === owner || saved.has(file)) return;
        const prev = signals.get(file);
        signals.set(file, {
          score: score + (prev?.score ?? 0),
          reason: prev?.reason ?? reason,
          quick: quick || !!prev?.quick,
        });
      };
      for (const file of hits.keys()) {
        const clear = unambiguous.has(file);
        add(file, clear ? 100 : 45, 'In this passage', clear);
      }
      const counts = new Map<TFile, number>();
      for (const sibling of siblings)
        for (const file of new Set(links(sibling, name)))
          counts.set(file, (counts.get(file) ?? 0) + 1);
      for (const [file, count] of counts)
        add(file, 70 + Math.min(count, 5) * 9, 'Used here · ' + count, true);
      if (source) for (const file of links(source, name)) add(file, 40, 'Article metadata', true);
      for (const file of siblings) add(file, 25, 'From this article');
      this.recent.get(name)?.forEach((file, i) => add(file, 10 - i, 'Recently used'));
      // Fileclass usually displays the basename. Avoid resolving/materialising the
      // full graph for a handful of shortcuts. Custom displays still get native resolution.
      const quickNames = new Set(
        [...signals].filter(([, s]) => s.quick).map(([file]) => file.basename),
      );
      const rank = (values: Candidates, quickOnly = false) => {
        const top: RankedChoice[] = [],
          rest: RankedChoice[] = [];
        const seen = new Set<TFile>();
        for (const { label, value } of values) {
          if (
            quickOnly &&
            !quickNames.has(label) &&
            (value === '[[' + label + ']]' || value.endsWith('/' + label + ']]'))
          )
            continue;
          const file = resolve(value);
          if (!file || seen.has(file) || (quickOnly && !signals.get(file)?.quick)) continue;
          seen.add(file);
          const evidence = signals.get(file);
          const entry = this.entries.get(file);
          const names = entry?.names ?? [normalize(file.basename)];
          const display = label.toLowerCase();
          const choice = {
            file,
            link: value,
            display: label,
            names: names.includes(display) ? names : [...names, display],
            path: entry?.path ?? file.path.toLowerCase(),
            aliases: entry?.aliases ?? [],
            types: strings(entry?.meta?.[service.bindingProperty]),
            reason: evidence?.reason,
          };
          (evidence ? top : rest).push(choice);
        }
        top.sort((a, b) => signals.get(b.file)!.score - signals.get(a.file)!.score);
        return top.concat(rest);
      };
      return { rank, hasQuick: quickNames.size > 0 };
    };
  }
}
