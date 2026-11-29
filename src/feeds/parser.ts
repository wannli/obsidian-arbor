import { articleIdentityUrl } from '../platform/urls.ts';
import { assertContentSize, assertBoundedTree, MAX_CONTENT_BYTES } from '../platform/limits.ts';

export type FeedEntry = { url: string; title: string; published?: string; text: string };
export type ParsedFeed = { title: string; entries: FeedEntry[] };

/** Shared HTTP identity: keep query strings, discard fragments, reject credentials. */
export function feedUrl(input: string, base?: string): string {
  return articleIdentityUrl(input, base);
}

const child = (element: Element, name: string): Element | undefined =>
  [...element.children].find((node) => node.localName === name);
const value = (element: Element, name: string): string =>
  child(element, name)?.textContent?.trim() ?? '';
const clean = (value: string): string => value.replace(/\s+/gu, ' ').trim().slice(0, 500);

/** Bounded, inert RSS/Atom parsing. Entries are occurrences; the refresh window precedes dedup. */
export function parseFeed(xml: string, source: string): ParsedFeed {
  assertContentSize(xml, 'Feed is too large.');
  if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error('DTD and entity feeds are not supported.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Invalid XML feed.');
  assertBoundedTree(doc.documentElement, 'Feed XML is too complex.');
  const root = doc.documentElement;
  const atom = root.localName === 'feed';
  const channel = atom ? root : root.localName === 'rss' ? child(root, 'channel') : undefined;
  if (!channel) throw new Error('Expected RSS or Atom.');
  const entries: FeedEntry[] = [];
  for (const entry of [...channel.children]
    .filter((node) => node.localName === (atom ? 'entry' : 'item'))
    .slice(0, 500)) {
    try {
      const link = atom
        ? [...entry.children]
            .find(
              (node) =>
                node.localName === 'link' &&
                ['', 'alternate'].includes(node.getAttribute('rel') ?? ''),
            )
            ?.getAttribute('href')
        : value(entry, 'link');
      if (!link) continue;
      const url = feedUrl(link, source);
      const content = atom
        ? (child(entry, 'content') ?? child(entry, 'summary'))
        : (child(entry, 'encoded') ?? child(entry, 'description'));
      const raw = content?.textContent ?? '';
      if (raw.length > MAX_CONTENT_BYTES) continue;
      // Feed text is displayed as literal text, never interpreted as publisher HTML/Markdown.
      const text = content?.getAttribute('type') === 'xhtml' ? (content.textContent ?? '') : raw;
      const date = Date.parse(
        value(entry, atom ? 'published' : 'pubDate') || value(entry, 'updated'),
      );
      entries.push({
        url,
        title: clean(value(entry, 'title')) || new URL(url).hostname,
        published: Number.isFinite(date) ? new Date(date).toISOString() : undefined,
        text,
      });
    } catch {
      /* One malformed entry must not discard the whole feed. */
    }
  }
  return { title: clean(value(channel, 'title')) || new URL(feedUrl(source)).hostname, entries };
}

export function recentEntries(feed: ParsedFeed, now: Date): FeedEntry[] {
  const cutoff = new Date(now);
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 1);
  const last = new Date(
    Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0),
  ).getUTCDate();
  cutoff.setUTCDate(Math.min(day, last));
  return feed.entries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        (Date.parse(b.entry.published ?? '') || 0) - (Date.parse(a.entry.published ?? '') || 0) ||
        a.index - b.index,
    )
    .slice(0, 20)
    .map(({ entry }) => entry)
    .filter((entry) => !entry.published || Date.parse(entry.published) >= cutoff.getTime());
}

/** Never allow publisher input to become executable Obsidian syntax or YAML. */
export function safeFeedText(input: string): string {
  if (!input) return '';
  assertContentSize(input, 'Entry text is too large.');
  const html = document.createElement('template');
  html.innerHTML = input;
  assertBoundedTree(html.content, 'Entry text is too complex.', { includeTemplates: true });
  for (const node of html.content.querySelectorAll(
    'script,style,iframe,object,embed,form,svg,math,template,noscript,[hidden],[aria-hidden="true"]',
  ))
    node.remove();
  const plain = (html.content.textContent ?? '').replace(/\r\n?/gu, '\n').trim();
  if (plain.length > 200_000) throw new Error('Entry text is too large.');
  // Code fences keep untrusted content literal, but backticks inside could terminate a fence.
  // Instead encode Markdown syntax at the start of each line and all inline link/template triggers.
  return plain
    .split('\n')
    .map((line) =>
      line.replace(/[\\`*_[\]<>!=#~{}%]/gu, '\\$&').replace(/^(\s*)([-+]|\d+[.)]|>)/u, '$1\\$2'),
    )
    .join('\n');
}
