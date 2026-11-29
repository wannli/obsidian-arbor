import { parseLinktext } from 'obsidian';
import type { App, TFile } from 'obsidian';

export function resolveNoteLink(app: App, link: string, from: string): TFile | null {
  const wiki = /^\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/u.exec(link.trim());
  const markdown = /^\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))\)$/u.exec(link.trim());
  const raw = wiki?.[1] ?? markdown?.[1] ?? markdown?.[2];
  if (!raw || /^(?:[a-z][\w+.-]*:|\/\/)/iu.test(raw)) return null;
  try {
    return app.metadataCache.getFirstLinkpathDest(
      parseLinktext(wiki ? raw : decodeURIComponent(raw)).path,
      from,
    );
  } catch {
    return null;
  }
}
