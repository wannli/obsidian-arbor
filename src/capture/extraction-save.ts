import { isScalar, parseDocument } from 'yaml';
import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import { normalizeHttpUrl } from '../platform/urls.ts';
import { errorMessage } from '../platform/async.ts';
import { extractArticle } from './extraction.ts';
import type { ArticleGetter } from './extraction.ts';

/** A store bound to one verified pending article's identity, not a reusable path. */
export interface CreatedArticleStore {
  read(): Promise<string>;
  /** Atomically compare current bytes and replace them; false means no write occurred. */
  replaceIfUnchanged(expected: string, replacement: string): Promise<boolean>;
}

export interface NewArticlePlaceholder {
  /** Exact inspected bytes of an empty pending article or pending feed article. */
  initial: string;
  /** Fileclass's configured binding property, not an Arbor-owned type field. */
  bindingProperty: string;
  /** Configured Fileclass role for articles (initially `article`). */
  articleClass: string;
  url: string;
  store: CreatedArticleStore;
  /** Only the exact new-import snapshot may opt into page-title enrichment. */
  updateImportedTitle?: boolean;
}

/** A transport failure leaves an offline-capable placeholder pending. */
export class ArticleRetrievalUnavailable extends Error {}

export type NewArticleExtractionResult =
  | { outcome: 'deferred'; reason: string }
  | { outcome: 'complete'; title: string }
  | { outcome: 'failed'; reason: string }
  | { outcome: 'conflict'; reason: string }
  | { outcome: 'uncertain'; reason: string };

/** Verify explicit pending state; a feed wikilink also permits replacing an existing body. */
export function pendingPlaceholder(
  initial: string,
  bindingProperty: string,
  articleClass: string,
  expectedUrl?: string,
): { url: string; body: string; status: (value: 'failed' | 'complete', body?: string) => string } {
  const frontmatter = splitFrontmatter(initial);
  if (!frontmatter.exists) throw new Error('The new article must have YAML frontmatter.');
  const yaml = frontmatter.yaml;
  const data = frontmatterProperties(initial);
  const url = expectedUrl ?? data.url;
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    typeof bindingProperty !== 'string' ||
    !bindingProperty.trim() ||
    Object.getPrototypeOf(data) !== Object.prototype ||
    !articleClass.trim() ||
    data[bindingProperty] !== articleClass ||
    data.extraction !== 'pending' ||
    typeof url !== 'string' ||
    data.url !== url
  )
    throw new Error('The new note is not a pending Fileclass article for this URL.');
  normalizeHttpUrl(url);
  const feedLink = typeof data.feed === 'string' && /^\[\[([^\[\]\r\n|#]+)\]\]$/u.exec(data.feed);
  const feedArticle =
    feedLink && feedLink[1].trim() && !/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(feedLink[1]);
  if (frontmatter.body.trim() && !feedArticle)
    throw new Error('The article already contains writing and is not a pending feed article.');
  // Do not re-serialize unrelated metadata or guess at nested/complex status declarations.
  const lines = [
    ...yaml.matchAll(/^extraction:[ \t]*(?:pending|"pending"|'pending')[ \t]*(?:#[^\r\n]*)?\r?$/gm),
  ];
  if (lines.length !== 1)
    throw new Error('The pending extraction field must be a simple root YAML property.');
  const prefix = frontmatter.body.trim() ? frontmatter.prefix : initial;
  const body = prefix + (prefix.endsWith('\n') ? '' : '\n') + '\n';
  return {
    url,
    body,
    status(value, body = frontmatter.body) {
      const prefix = frontmatter.prefix.replace(
        /^extraction:[ \t]*(?:pending|"pending"|'pending')(?=[ \t]*(?:#[^\r\n]*)?\r?$)/m,
        `extraction: ${value}`,
      );
      return prefix + body;
    },
  };
}

/**
 * Explicitly confirmed replacement of an existing article. Unlike automatic pending
 * extraction, failure never changes its body or status. Success uses one guarded write.
 */
export async function reextractExistingArticle(
  article: NewArticlePlaceholder,
  get: ArticleGetter,
): Promise<NewArticleExtractionResult> {
  try {
    const frontmatter = splitFrontmatter(article.initial);
    const data = frontmatterProperties(article.initial);
    if (
      !frontmatter.exists ||
      data[article.bindingProperty] !== article.articleClass ||
      data.url !== article.url
    )
      throw new Error('The note is not the inspected article for this URL.');
    normalizeHttpUrl(article.url);
    let prefix = frontmatter.prefix;
    if (Object.prototype.hasOwnProperty.call(data, 'extraction')) {
      const status =
        /^extraction:[ \t]*(?:pending|complete|failed|"pending"|"complete"|"failed"|'pending'|'complete'|'failed')(?=[ \t]*(?:#[^\r\n]*)?\r?$)/gm;
      if ([...prefix.matchAll(status)].length !== 1)
        throw new Error('The extraction status must be a simple root YAML property.');
      prefix = prefix.replace(status, 'extraction: complete');
    } else {
      const closing = prefix.lastIndexOf('\n---') + 1;
      const newline = prefix.includes('\r\n') ? '\r\n' : '\n';
      prefix = prefix.slice(0, closing) + 'extraction: complete' + newline + prefix.slice(closing);
    }
    if ((await article.store.read()) !== article.initial)
      return {
        outcome: 'conflict',
        reason: 'The article changed since confirmation; nothing was replaced.',
      };
    let extracted: Awaited<ReturnType<typeof extractArticle>>;
    try {
      extracted = await extractArticle(article.url, get);
    } catch (error) {
      return {
        outcome: error instanceof ArticleRetrievalUnavailable ? 'deferred' : 'failed',
        reason: `Existing article text was kept: ${errorMessage(error)}`,
      };
    }
    const replacement =
      prefix + (prefix.endsWith('\n') ? '' : '\n') + '\n' + extracted.markdown.trim() + '\n';
    try {
      if (!(await article.store.replaceIfUnchanged(article.initial, replacement)))
        return {
          outcome: 'conflict',
          reason: 'The article changed during retrieval; nothing was replaced.',
        };
      if ((await article.store.read()) !== replacement)
        return {
          outcome: 'uncertain',
          reason:
            'The replacement could not be verified. Inspect the note; do not retry automatically.',
        };
    } catch (error) {
      return {
        outcome: 'uncertain',
        reason: `Replacement write is uncertain: ${errorMessage(error)}`,
      };
    }
    return { outcome: 'complete', title: extracted.title };
  } catch (error) {
    return { outcome: 'conflict', reason: errorMessage(error) };
  }
}

/** Patch only a scalar title's byte range, leaving other properties/comments untouched. */
function importedTitle(markdown: string, extracted: string, url: string): string {
  const title = extracted.replace(/\s+/gu, ' ').trim().slice(0, 500);
  const host = new URL(url).hostname.replace(/^www\./iu, '');
  if (
    !title ||
    /^(?:untitled(?: document)?|https?:\/\/)/iu.test(title) ||
    title.toLowerCase().replace(/^www\./iu, '') === host
  )
    return markdown;
  const frontmatter = splitFrontmatter(markdown);
  const node = parseDocument(frontmatter.yaml, { uniqueKeys: true }).get('title', true);
  const value = JSON.stringify(title);
  if (node === undefined) {
    const closing = frontmatter.prefix.lastIndexOf('\n---') + 1;
    const newline = frontmatter.prefix.includes('\r\n') ? '\r\n' : '\n';
    return markdown.slice(0, closing) + `title: ${value}${newline}` + markdown.slice(closing);
  }
  if (!isScalar(node) || !node.range) return markdown;
  const opening = /^\uFEFF?---\r?\n/u.exec(markdown)![0].length;
  const [from, to] = node.range;
  const trailing = /\r?\n$/u.exec(frontmatter.yaml.slice(from, to))?.[0] ?? '';
  return markdown.slice(0, opening + from) + value + trailing + markdown.slice(opening + to);
}

/**
 * Fill an empty pending article or replace the inspected body of a pending feed article.
 * Every write is conditional on exact bytes and followed by a read; never repeat an uncertain write.
 */
export async function extractIntoNewArticle(
  created: NewArticlePlaceholder,
  get: ArticleGetter,
): Promise<NewArticleExtractionResult> {
  let contract: ReturnType<typeof pendingPlaceholder>;
  try {
    contract = pendingPlaceholder(
      created.initial,
      created.bindingProperty,
      created.articleClass,
      created.url,
    );
  } catch (error) {
    return { outcome: 'conflict', reason: errorMessage(error) };
  }
  let current: string;
  try {
    current = await created.store.read();
  } catch (error) {
    return {
      outcome: 'uncertain',
      reason: `Could not inspect the new article: ${errorMessage(error)}`,
    };
  }
  if (current !== created.initial)
    return {
      outcome: 'conflict',
      reason: 'The pending article changed since inspection; nothing was replaced.',
    };

  let extracted: Awaited<ReturnType<typeof extractArticle>>;
  try {
    extracted = await extractArticle(created.url, get);
  } catch (error) {
    if (error instanceof ArticleRetrievalUnavailable)
      return {
        outcome: 'deferred',
        reason: `Retrieval unavailable; the article remains pending: ${error.message}`,
      };
    // An extraction failure is a verified failure only if the original placeholder is unchanged.
    const failure = contract.status('failed');
    try {
      if (!(await created.store.replaceIfUnchanged(created.initial, failure)))
        return {
          outcome: 'conflict',
          reason: 'The article changed during extraction; failure status was not written.',
        };
      if ((await created.store.read()) !== failure)
        return {
          outcome: 'uncertain',
          reason: 'The extraction failed, but its saved status could not be verified.',
        };
    } catch (writeError) {
      return {
        outcome: 'uncertain',
        reason: `The extraction failed and its status write is uncertain: ${errorMessage(writeError)}`,
      };
    }
    return { outcome: 'failed', reason: errorMessage(error) };
  }

  const savedBody = contract.body + extracted.markdown.trim() + '\n';
  try {
    if (!(await created.store.replaceIfUnchanged(created.initial, savedBody)))
      return {
        outcome: 'conflict',
        reason: 'The article changed during extraction; nothing was replaced.',
      };
    if ((await created.store.read()) !== savedBody)
      return {
        outcome: 'uncertain',
        reason: 'The article body could not be verified after saving; status remains pending.',
      };
  } catch (error) {
    return {
      outcome: 'uncertain',
      reason: `Article body write is uncertain; status was not advanced: ${errorMessage(error)}`,
    };
  }

  // Only advance after confirmed body persistence, and only if the saved body is still unchanged.
  const completed = contract.status('complete', splitFrontmatter(savedBody).body);
  const complete = created.updateImportedTitle
    ? importedTitle(completed, extracted.title, created.url)
    : completed;
  try {
    if (!(await created.store.replaceIfUnchanged(savedBody, complete)))
      return {
        outcome: 'conflict',
        reason: 'The saved article changed; completion status was not written.',
      };
    if ((await created.store.read()) !== complete)
      return {
        outcome: 'uncertain',
        reason: 'The saved article or completion status could not be verified.',
      };
  } catch (error) {
    return {
      outcome: 'uncertain',
      reason: `Completion status write is uncertain: ${errorMessage(error)}`,
    };
  }
  return { outcome: 'complete', title: extracted.title };
}
