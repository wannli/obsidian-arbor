import { parseLinktext } from 'obsidian';
import type { App, TFile } from 'obsidian';

/** Native wiki/Markdown syntax shared by origins, relationships and source references. */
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

/** Retention also accepts legacy plain paths, never URLs, fragments alone or malformed markup. */
export function retentionLinkPath(link: unknown): string | undefined {
  if (typeof link !== 'string' || !link.trim()) return;
  const native = nativeNoteLink(link);
  if (native) return native.path || undefined;
  if (/[\[\]\r\n]/u.test(link) || /^(?:[a-z][\w+.-]*:|\/\/|#)/iu.test(link.trim())) return;
  return parseLinktext(link.trim()).path || undefined;
}

/** A destructive action may not adopt the host's arbitrary winner among same-name notes. */
export function resolveUniqueNoteLink(app: App, link: unknown, from: string): TFile | null {
  const path = retentionLinkPath(link);
  if (!path) return null;
  const resolved = app.metadataCache.getFirstLinkpathDest(path, from);
  if (!resolved || app.vault.getAbstractFileByPath(resolved.path) !== resolved) return null;
  const exact =
    app.vault.getAbstractFileByPath(path) ?? app.vault.getAbstractFileByPath(`${path}.md`);
  if (exact === resolved && path.includes('/') && !/^\.\.?\//u.test(path)) return resolved;
  if (/^\.\.?\//u.test(path)) {
    const parts = from.split('/').slice(0, -1);
    for (const part of path.split('/')) {
      if (part === '..') parts.pop();
      else if (part !== '.') parts.push(part);
    }
    const relative = parts.join('/');
    return (app.vault.getAbstractFileByPath(relative) ??
      app.vault.getAbstractFileByPath(`${relative}.md`)) === resolved
      ? resolved
      : null;
  }
  const suffix = path.replace(/\.md$/iu, '').normalize('NFC').toLowerCase() + '.md';
  const candidates = app.vault.getMarkdownFiles().filter((file) => {
    const name = file.path.normalize('NFC').toLowerCase();
    return name === suffix || name.endsWith(`/${suffix}`);
  });
  return candidates.length === 1 && candidates[0] === resolved ? resolved : null;
}
