import { parseLinktext } from 'obsidian';
import type { App, TFile } from 'obsidian';

/** Bounded native wiki/Markdown syntax shared by origins, relationships and source references. */
export function nativeNoteLink(link: unknown): { path: string; subpath: string } | undefined {
  if (typeof link !== 'string') return;
  const wiki = /^\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/u.exec(link.trim());
  const markdown = /^\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))\)$/u.exec(link.trim());
  const raw = wiki?.[1] ?? markdown?.[1] ?? markdown?.[2];
  if (!raw || /^(?:[a-z][\w+.-]*:|\/\/)/iu.test(raw)) return;
  try {
    const parsed = parseLinktext(wiki ? raw : decodeURIComponent(raw));
    return /^(?:[a-z][\w+.-]*:|\/\/)/iu.test(parsed.path) ? undefined : parsed;
  } catch {
    return;
  }
}

export function resolveNoteLink(app: App, link: string, from: string): TFile | null {
  const parsed = nativeNoteLink(link);
  if (!parsed) return null;
  try {
    return app.metadataCache.getFirstLinkpathDest(parsed.path, from);
  } catch {
    return null;
  }
}
