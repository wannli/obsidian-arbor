import DOMPurify from 'dompurify';
import Defuddle from 'defuddle/full';
import { assertContentSize, assertBoundedTree } from '../platform/limits.ts';
import { tryHttpUrl } from '../platform/urls.ts';
// Defuddle's CJS export attaches the Markdown converter to its default constructor.
const createMarkdownContent = (
  Defuddle as typeof Defuddle & {
    createMarkdownContent: (content: string, url: string) => string;
  }
).createMarkdownContent;

/** Retrieval is supplied by the host; this module never writes a note or changes extraction status. */
export type ArticleResponse = { status: number; headers: Record<string, string>; text: string };
export type ArticleGetter = (url: string, accept: string) => Promise<ArticleResponse>;
export type ExtractedArticle = { title: string; markdown: string };

const FORBIDDEN = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'link',
  'meta',
  'base',
  'video',
  'audio',
  'source',
  'svg',
  'math',
  'template',
  'noscript',
];

function bounded(value: string): void {
  assertContentSize(value, 'Article content is too large.');
}

function boundTree(root: Node): void {
  assertBoundedTree(root, 'Article DOM is too large.', { includeTemplates: true });
}

function safeUrl(value: string, base: string): string | null {
  return tryHttpUrl(value, base);
}

/** Restore only an unambiguous, empty React streamed boundary; never run its scripts. */
function restoreStreamedContent(doc: Document): void {
  const ids = new Map<string, Element | null>();
  for (const element of doc.querySelectorAll('[id]'))
    ids.set(element.id, ids.has(element.id) ? null : element);
  for (const boundary of doc.querySelectorAll<HTMLTemplateElement>('template[id]')) {
    const suffix = /^B:([\da-z]+)$/i.exec(boundary.id)?.[1];
    if (
      !suffix ||
      ids.get(boundary.id) !== boundary ||
      boundary.parentNode !== doc.body ||
      boundary.attributes.length !== 1 ||
      boundary.content.childNodes.length
    )
      continue;
    const segment = ids.get(`S:${suffix}`);
    if (
      boundary.previousSibling?.nodeType !== 8 ||
      boundary.previousSibling.nodeValue !== '$?' ||
      boundary.nextSibling?.nodeType !== 8 ||
      boundary.nextSibling.nodeValue !== '/$' ||
      segment?.tagName !== 'DIV' ||
      segment.parentNode !== doc.body ||
      segment.getAttribute('hidden') !== '' ||
      [...segment.attributes].some((attr) => !['id', 'hidden'].includes(attr.name))
    )
      continue;
    const start = boundary.previousSibling;
    const end = boundary.nextSibling;
    while (segment.firstChild) boundary.before(segment.firstChild);
    segment.remove();
    start.remove();
    end.remove();
    boundary.remove();
  }
  boundTree(doc.documentElement);
}

function sanitized(html: string, base: string): DocumentFragment {
  bounded(html);
  const template = document.createElement('template');
  template.innerHTML = html;
  boundTree(template.content);
  for (const node of template.content.querySelectorAll<HTMLElement>(
    '[hidden],[aria-hidden],[style]',
  )) {
    const style = node.getAttribute('style') ?? '';
    if (
      node.hasAttribute('hidden') ||
      node.getAttribute('aria-hidden')?.toLowerCase() === 'true' ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|content-visibility\s*:\s*hidden)(?:\s*!important)?\s*(?:;|$)/i.test(
        style,
      )
    )
      node.remove();
  }
  const fragment = DOMPurify.sanitize(template.content, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: FORBIDDEN,
    FORBID_ATTR: ['style', 'srcset', 'sizes', 'poster', 'ping'],
    ALLOW_DATA_ATTR: false,
  });
  for (const node of fragment.querySelectorAll('a[href],img[src]')) {
    const attribute = node.tagName === 'A' ? 'href' : 'src';
    const absolute = safeUrl(node.getAttribute(attribute) ?? '', base);
    if (absolute) node.setAttribute(attribute, absolute);
    else node.removeAttribute(attribute);
  }
  return fragment;
}

async function fetchHtml(url: string, get: ArticleGetter): Promise<string> {
  const response = await get(url, 'text/html, application/xhtml+xml');
  if (response.status < 200 || response.status >= 300)
    throw new Error(`Article returned HTTP ${response.status}.`);
  const type = Object.entries(response.headers)
    .find(([key]) => key.toLowerCase() === 'content-type')?.[1]
    .split(';')[0]
    ?.trim()
    .toLowerCase();
  if (type !== 'text/html' && type !== 'application/xhtml+xml')
    throw new Error('The URL did not return an HTML article.');
  bounded(response.text);
  return response.text;
}

function readableContent(html: string, url: string) {
  // DOMParser creates an inert document. No publisher scripts are executed or attached to the vault.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  boundTree(doc.documentElement);
  restoreStreamedContent(doc);
  const pageTitle =
    doc.querySelector('title')?.textContent?.replace(/\s+/g, ' ').trim() || new URL(url).hostname;
  const safe = sanitized(doc.body.innerHTML, url);
  if (safe.textContent?.includes('<%') || pageTitle.includes('<%'))
    throw new Error('Cannot extract publisher template syntax.');
  const extractionDoc = document.implementation.createHTMLDocument(pageTitle);
  extractionDoc.body.append(safe);
  const result = new Defuddle(extractionDoc, {
    url: url,
    useAsync: false,
    markdown: false,
    removeSmallImages: false,
    fetch: async () => {
      throw new Error('Extractor background requests are disabled.');
    },
  }).parse();
  const extracted = sanitized(result.content || '', url);
  return { pageTitle, title: result.title || pageTitle, extracted };
}

function rejectRestricted(extracted: DocumentFragment, pageTitle: string, title: string): void {
  const readable = extracted.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const normal = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const words = normal(readable);
  if (
    [pageTitle, title].some((candidate) => {
      const heading = normal(candidate || '');
      return heading && words && words.split(heading).every((part) => !part.trim());
    })
  )
    throw new Error('Only the page title was found, not the article.');
  if (readable.length < 40 || (readable.match(/\p{L}/gu)?.length ?? 0) < 20)
    throw new Error('No readable article found. The page may be blocked or require JavaScript.');
  const opening = readable.slice(0, 1000).replace(/[’‘]/gu, "'");
  const networkChallenge =
    /(?:unusual activity|unusual traffic) from (?:your|this) computer network/iu.test(opening) &&
    /not a robot|javascript and cookies|browser supports javascript/iu.test(opening);
  const browserChallenge =
    /^(?:just a moment|security (?:check|verification)|checking your browser)[.!…\s]*$/iu.test(
      pageTitle.trim(),
    ) &&
    /checking your browser|verify you are human|javascript and cookies|security verification/iu.test(
      opening,
    );
  if (
    networkChallenge ||
    browserChallenge ||
    /captcha|verify (?:that )?you are human|access denied|subscribe to (?:continue|read)|let us know you're not a robot/iu.test(
      opening,
    )
  )
    throw new Error('The page appears restricted. Arbor does not bypass access controls.');
}

function toSafeMarkdown(extracted: DocumentFragment, url: string): string {
  const container = document.createElement('template');
  container.content.append(extracted);
  // Do not return active Obsidian plugin syntax from untrusted publisher content.
  for (const code of container.content.querySelectorAll('code')) {
    if (!code.closest('pre') && /^\s*\$?=/.test(code.textContent ?? ''))
      throw new Error('Cannot extract publisher Dataview expressions.');
  }
  for (const pre of container.content.querySelectorAll('pre')) {
    for (const attr of [...pre.attributes]) pre.removeAttribute(attr.name);
    for (const code of pre.querySelectorAll('code'))
      for (const attr of [...code.attributes]) code.removeAttribute(attr.name);
  }
  const markdown = createMarkdownContent(container.innerHTML, url).trim();
  bounded(markdown);
  if (
    !markdown ||
    markdown.includes('<%') ||
    markdown.includes('[[') ||
    markdown.includes('==') ||
    /(?:^|\n)[ \t]*\^[a-z\d-]+[ \t]*(?:\n|$)/i.test(markdown) ||
    /```[ \t]*[^\s`~]/.test(markdown) ||
    /<\/?[a-z][^>]*>/i.test(markdown)
  )
    throw new Error('Cannot safely extract publisher content as Markdown.');
  return markdown;
}

/** Extract content only. A separate authorized save operation verifies note persistence. */
export async function extractArticle(url: string, get: ArticleGetter): Promise<ExtractedArticle> {
  const normalized = safeUrl(url, url);
  if (!normalized) throw new Error('An HTTP(S) article URL without credentials is required.');
  const html = await fetchHtml(normalized, get);
  const { extracted, pageTitle, title: extractedTitle } = readableContent(html, normalized);
  rejectRestricted(extracted, pageTitle, extractedTitle);
  const markdown = toSafeMarkdown(extracted, normalized);
  const title = extractedTitle.replace(/\s+/g, ' ').trim();
  if (title.includes('<%')) throw new Error('Cannot extract publisher template syntax in title.');
  return { title, markdown };
}
