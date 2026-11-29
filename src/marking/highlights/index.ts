import { parseLinktext } from 'obsidian';
import { splitFrontmatter, tryFrontmatterProperties } from '../../platform/note/frontmatter.ts';
import type { App, TFile } from 'obsidian';
import { pinFileclass, fileclassMembership, fileclassNames } from '../../platform/fileclass.ts';
import type { FileclassApi } from '../../platform/fileclass.ts';
import { passageReferences } from '../passage-references.ts';
import { resolveNoteLink } from '../native-note-links.ts';
import { relationshipLabel } from '../typed-notes.ts';
import type { PillNote } from './note-pills.ts';
import { clippingQuotation } from './derive.ts';
import type { ClippingReference } from './derive.ts';

/** Parse only native paragraph links. No external URLs, fuzzy origins or name-based recovery. */
export function clippingOriginLink(origin: unknown): { path: string; blockId: string } | undefined {
  if (typeof origin !== 'string') return;
  const wiki = /^\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/u.exec(origin.trim());
  const markdown = /^\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))\)$/u.exec(origin.trim());
  const link = wiki?.[1] ?? markdown?.[1] ?? markdown?.[2];
  if (!link) return;
  try {
    const parsed = parseLinktext(wiki ? link : decodeURIComponent(link));
    if (
      !/^#\^[a-zA-Z0-9-]+$/u.test(parsed.subpath) ||
      /^(?:[a-z][\w+.-]*:|\/\/)/iu.test(parsed.path)
    )
      return;
    return { path: parsed.path, blockId: parsed.subpath.slice(2) };
  } catch {
    return;
  }
}

/** Ephemeral reverse index. Fileclass owns membership; ordinary clipping files own quotation and origin. */
export class ClippingHighlightIndex {
  private generation = 0;
  private references = new Map<string, ClippingReference[]>();
  private sources = new Map<string, TFile>();
  private clippings = new Map<string, TFile>();
  private presentations = new Map<string, PillNote>();
  private destinations = new Map<string, TFile>();
  private current = () => false;
  constructor(
    private readonly app: App,
    private readonly getPlugin: () => unknown,
    private readonly getClass: () => string,
    private readonly signal: AbortSignal,
  ) {}

  forSource(path: string): readonly ClippingReference[] {
    if (!this.current() || this.app.vault.getFileByPath(path) !== this.sources.get(path)) return [];
    return (this.references.get(path) ?? []).filter((reference) => this.has(reference.path));
  }
  has(path: string): boolean {
    return (
      this.current() &&
      !!this.clippings.get(path) &&
      this.app.vault.getFileByPath(path) === this.clippings.get(path)
    );
  }
  presentation(path: string): PillNote | undefined {
    if (!this.has(path)) return;
    const note = this.presentations.get(path);
    if (!note) return;
    return {
      ...note,
      relationships: note.relationships.map((field) => ({
        ...field,
        links: field.links.map((link) => ({
          ...link,
          path:
            link.path &&
            this.app.vault.getFileByPath(link.path) === this.destinations.get(link.path)
              ? link.path
              : undefined,
        })),
      })),
    };
  }
  destination(path: string): TFile | undefined {
    const file = this.destinations.get(path) ?? this.clippings.get(path);
    return this.current() && file && this.app.vault.getFileByPath(path) === file ? file : undefined;
  }
  clear(): void {
    this.generation++;
    this.references.clear();
    this.sources.clear();
    this.clippings.clear();
    this.presentations.clear();
    this.destinations.clear();
    this.current = () => false;
  }

  async refresh(): Promise<boolean> {
    // The previous publication is intentionally invalidated while we inspect. Capture
    // its eligibility first; the old closure otherwise sees the new generation.
    const previousCurrent = this.current();
    const generation = ++this.generation;
    const session = pinFileclass(
      this.getPlugin,
      ['getSchema', 'listNotes', 'explain'],
      this.signal,
    );
    const { api } = session;
    const className = this.getClass().trim();
    if (!className) throw new Error('Fileclass clipping lookup is unavailable.');
    const check = () => {
      session.check();
      if (generation !== this.generation || this.getClass().trim() !== className)
        throw new Error('Clipping lookup changed or was cancelled.');
    };
    const inspect = async <T>(operation: () => Promise<T>): Promise<T> => {
      check();
      const value = await session.read(operation);
      check();
      return value;
    };
    const references = new Map<string, ClippingReference[]>();
    const sources = new Map<string, TFile>(),
      clippings = new Map<string, TFile>();
    const presentations = new Map<string, PillNote>(),
      destinations = new Map<string, TFile>();
    const present = (
      file: TFile,
      explanation: NonNullable<Awaited<ReturnType<FileclassApi['explain']>>>,
    ) => {
      const relationships = (explanation.fields ?? [])
        .filter((field) => ['File', 'MultiFile'].includes(field.type))
        .map((field) => {
          const values = Array.isArray(field.value)
            ? field.value
            : typeof field.value === 'string' && field.value
              ? [field.value]
              : [];
          return {
            name: field.name,
            label: relationshipLabel(field.name),
            links: values
              .filter((value): value is string => typeof value === 'string' && !!value)
              .map((link) => {
                const destination = resolveNoteLink(this.app, link, file.path);
                if (destination) destinations.set(destination.path, destination);
                return { text: destination?.basename ?? link, path: destination?.path, link };
              }),
          };
        })
        .filter((field) => field.links.length);
      presentations.set(file.path, {
        path: file.path,
        name: file.basename ?? file.path.replace(/.*\//u, '').replace(/\.md$/u, ''),
        type: fileclassNames(explanation)[0] ?? '',
        relationships,
      });
      clippings.set(file.path, file);
    };
    const current = () => {
      try {
        check();
        return true;
      } catch {
        return false;
      }
    };
    const notes = (await inspect(() => api.getSchema(className)))
      ? await inspect(() => api.listNotes(className, { columns: ['origin'] }))
      : [];
    const seen = new Set<string>();
    for (const note of notes) {
      if (seen.has(note.path)) continue;
      seen.add(note.path);
      const file = this.app.vault.getFileByPath(note.path);
      if (!file || file.extension !== 'md') continue;
      const path = file.path;
      const explanation = await inspect(() => api.explain(path));
      if (!explanation || fileclassMembership(explanation, className) !== 'member') continue;
      const content = await inspect(() => this.app.vault.read(file));
      if (file.path !== path || this.app.vault.getFileByPath(path) !== file)
        throw new Error('A clipping moved during lookup.');
      const properties = tryFrontmatterProperties(content);
      const origin = clippingOriginLink(properties?.origin);
      if (!origin) continue;
      const source = this.app.metadataCache.getFirstLinkpathDest(origin.path, path);
      if (!source || source.extension !== 'md' || source === file) continue;
      const quotation = clippingQuotation(splitFrontmatter(content).body);
      if (!quotation) continue;
      const list = references.get(source.path) ?? [];
      list.push({ path, quotation, blockId: origin.blockId });
      references.set(source.path, list);
      sources.set(source.path, source);
      present(file, explanation);
    }
    // Source-side native references are durable Markdown, not an independent annotation collection.
    // API/metadata events rebuild this ephemeral reverse projection; destinations are never rewritten.
    for (const source of this.app.vault.getMarkdownFiles?.() ?? []) {
      if (
        source.path.startsWith(session.folder + '/') ||
        !this.app.metadataCache
          .getFileCache?.(source)
          ?.footnotes?.some((note) => note.id.startsWith('arbor-'))
      )
        continue;
      const path = source.path;
      const content = await inspect(() => this.app.vault.read(source));
      if (source.path !== path || this.app.vault.getFileByPath(path) !== source)
        throw new Error('A source moved during reference lookup.');
      for (const reference of passageReferences(content)) {
        const file = resolveNoteLink(this.app, reference.link, path);
        if (!file || file === source || file.extension !== 'md') continue;
        const destinationPath = file.path;
        const explanation = await inspect(() => api.explain(destinationPath));
        if (file.path !== destinationPath || this.app.vault.getFileByPath(destinationPath) !== file)
          throw new Error('A destination moved during reference lookup.');
        if (!fileclassNames(explanation).length || !explanation) continue;
        present(file, explanation);
        const list = references.get(path) ?? [];
        list.push({ path: file.path, quotation: reference.quotation, blockId: reference.blockId });
        references.set(path, list);
        sources.set(path, source);
      }
    }
    check();
    const same =
      previousCurrent &&
      JSON.stringify([...this.presentations]) === JSON.stringify([...presentations]) &&
      this.destinations.size === destinations.size &&
      [...destinations].every(([path, file]) => this.destinations.get(path) === file) &&
      this.sources.size === sources.size &&
      this.clippings.size === clippings.size &&
      [...sources].every(([path, file]) => this.sources.get(path) === file) &&
      [...clippings].every(([path, file]) => this.clippings.get(path) === file) &&
      this.references.size === references.size &&
      [...references].every(([path, list]) => {
        const signature = (items: readonly ClippingReference[]) =>
          items.map((item) => JSON.stringify(item)).sort();
        return (
          JSON.stringify(signature(this.references.get(path) ?? [])) ===
          JSON.stringify(signature(list))
        );
      });
    this.references = references;
    this.sources = sources;
    this.clippings = clippings;
    this.presentations = presentations;
    this.destinations = destinations;
    this.current = current;
    return !same;
  }
}
