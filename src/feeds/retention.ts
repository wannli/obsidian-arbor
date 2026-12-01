import { Lexer, marked } from 'marked';
import { isSeq, parseDocument } from 'yaml';
import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import { feedUrl } from './parser.ts';

const vaultTarget = (value: string) =>
  !!value.trim() && !/^(?:[a-z][\w+.-]*:|\/\/|#)/iu.test(value.trim());

/** Authored vault links/highlights count; publisher URLs and literal code/comments do not. */
function annotations(text: string, highlights = true): boolean {
  let linked = false;
  let eligible = '';
  marked.walkTokens(Lexer.lex(text), (token) => {
    if ((token.type === 'link' || token.type === 'image') && vaultTarget(token.href)) linked = true;
    if (
      highlights &&
      token.type === 'html' &&
      /<mark(?:\s|>)/iu.test(token.text.replace(/<!--[\s\S]*?-->/gu, ''))
    )
      linked = true;
    if (token.type === 'text' && !('tokens' in token)) eligible += token.text;
  });
  return (
    linked ||
    (highlights && /==[^=]+==/u.test(eligible)) ||
    [...eligible.matchAll(/\[\[([^\]\r\n]+)\]\]/gu)].some((match) =>
      vaultTarget(match[1].split('|')[0]),
    )
  );
}

export function retainedArticle(
  body: string,
  properties: Record<string, unknown>,
  binding: string,
): boolean {
  const topics = properties.topics;
  if (
    topics !== undefined &&
    topics !== null &&
    topics !== '' &&
    (!Array.isArray(topics) || topics.length)
  )
    return true;
  if (annotations(body)) return true;
  const sourceFields = new Set([
    binding,
    'feed',
    'url',
    'title',
    'published',
    'reading',
    'extraction',
    'error',
    'bookmark',
    'dog_ear',
  ]);
  const pending = Object.entries(properties)
    .filter(([key]) => !sourceFields.has(key))
    .map(([, value]) => value);
  const seen = new Set<object>();
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string') {
      // YAML strings are values, not Markdown code: native wiki links remain references.
      if (
        [...value.matchAll(/\[\[([^\]\r\n]+)\]\]/gu)].some((match) =>
          vaultTarget(match[1].split('|')[0]),
        ) ||
        annotations(value, false)
      )
        return true;
    } else if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value);
      pending.push(...Object.values(value));
    }
  }
  return false;
}

/** Append suppression without replacing the subscription body or dropping YAML comments. */
export function rememberDeletedUrl(raw: string, url: string): string {
  const frontmatter = splitFrontmatter(raw);
  if (!frontmatter.exists) throw new Error('The subscription has no YAML frontmatter.');
  const properties = frontmatterProperties(raw);
  const previous = properties.deleted_urls;
  if (
    previous !== undefined &&
    (!Array.isArray(previous) || !previous.every((value) => typeof value === 'string'))
  )
    throw new Error('The subscription deleted_urls must be a list of HTTP(S) URLs.');
  const values = (previous ?? []) as string[];
  const normalized = feedUrl(url);
  const normalizedPrevious = values.map((value) => feedUrl(value));
  if (normalizedPrevious.includes(normalized)) return raw;
  const yaml = parseDocument(frontmatter.yaml, { uniqueKeys: true });
  const sequence = yaml.get('deleted_urls', true);
  if (sequence === undefined) yaml.set('deleted_urls', [normalized]);
  else if (isSeq(sequence)) sequence.add(normalized);
  else throw new Error('The subscription suppression list must be a direct YAML sequence.');
  const opening = /^\uFEFF?---\r?\n/u.exec(frontmatter.prefix)![0];
  const closing = frontmatter.prefix.slice(frontmatter.prefix.lastIndexOf('\n---') + 1);
  const serialized = yaml.toString();
  return (
    opening +
    (opening.endsWith('\r\n') ? serialized.replace(/\n/gu, '\r\n') : serialized) +
    closing +
    frontmatter.body
  );
}
