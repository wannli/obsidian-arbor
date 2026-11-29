import { parseDocument } from 'yaml';
import { extractArticle } from './article-extraction.ts';
import type { ArticleGetter } from './article-extraction.ts';

/** A store bound to one verified pending note's identity, not a reusable path. */
export interface CreatedArticleStore {
  read(): Promise<string>;
  /** Atomically compare current bytes and replace them; false means no write occurred. */
  replaceIfUnchanged(expected: string, replacement: string): Promise<boolean>;
}

export interface NewArticlePlaceholder {
  /** Exact inspected bytes of an eligible empty pending article. */
  initial: string;
  /** Fileclass's configured binding property, not an Arbor-owned type field. */
  bindingProperty: string;
  /** Configured Fileclass role for articles (initially `article`). */
  articleClass: string;
  url: string;
  store: CreatedArticleStore;
}

/** A transport failure leaves an offline-capable placeholder pending. */
export class ArticleRetrievalUnavailable extends Error {}

export type NewArticleExtractionResult =
  | { outcome: 'deferred'; reason: string }
  | { outcome: 'complete'; title: string }
  | { outcome: 'failed'; reason: string }
  | { outcome: 'conflict'; reason: string }
  | { outcome: 'uncertain'; reason: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Verify only a simple, explicit YAML placeholder; never infer eligibility from type alone. */
function placeholder(initial: string, bindingProperty: string, articleClass: string, url: string): { body: string; status: (value: 'failed' | 'complete') => string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(initial);
  if (!match) throw new Error('The new article must have YAML frontmatter.');
  const yaml = match[1];
  const parsed = parseDocument(yaml, { uniqueKeys: true });
  if (parsed.errors.length) throw new Error('The new article has invalid or duplicate YAML properties.');
  const data = parsed.toJS();
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
    typeof bindingProperty !== 'string' || !bindingProperty.trim() ||
    Object.getPrototypeOf(data) !== Object.prototype ||
    !articleClass.trim() || data[bindingProperty] !== articleClass ||
    data.extraction !== 'pending' || data.url !== url)
    throw new Error('The new note is not a pending Fileclass article for this URL.');
  if (initial.slice(match[0].length).trim())
    throw new Error('The article already contains writing.');
  // Do not re-serialize unrelated metadata or guess at nested/complex status declarations.
  const lines = [...yaml.matchAll(/^extraction:[ \t]*(?:pending|"pending"|'pending')[ \t]*(?:#.*)?$/gm)];
  if (lines.length !== 1) throw new Error('The pending extraction field must be a simple root YAML property.');
  const body = initial + (initial.endsWith('\n') ? '' : '\n') + '\n';
  return {
    body,
    status(value) {
      const frontmatter = match[0].replace(/^extraction:[ \t]*(?:pending|"pending"|'pending')(?=[ \t]*(?:#.*)?$)/m,
        `extraction: ${value}`);
      return frontmatter + initial.slice(match[0].length);
    },
  };
}

/**
 * Single-use, empty-pending-placeholder save path. No body replacement or uncertain-write retries.
 * Every write is conditional on exact bytes and followed by a read; never repeat an uncertain write.
 */
export async function extractIntoNewArticle(
  created: NewArticlePlaceholder, get: ArticleGetter,
): Promise<NewArticleExtractionResult> {
  let contract: ReturnType<typeof placeholder>;
  try { contract = placeholder(created.initial, created.bindingProperty, created.articleClass, created.url); }
  catch (error) { return { outcome: 'conflict', reason: errorMessage(error) }; }
  let current: string;
  try { current = await created.store.read(); }
  catch (error) { return { outcome: 'uncertain', reason: `Could not inspect the new article: ${errorMessage(error)}` }; }
  if (current !== created.initial)
    return { outcome: 'conflict', reason: 'The pending article changed since inspection; nothing was replaced.' };

  let extracted: Awaited<ReturnType<typeof extractArticle>>;
  try { extracted = await extractArticle(created.url, get); }
  catch (error) {
    if (error instanceof ArticleRetrievalUnavailable)
      return { outcome: 'deferred', reason: `Retrieval unavailable; the article remains pending: ${error.message}` };
    // An extraction failure is a verified failure only if the original placeholder is unchanged.
    const failure = contract.status('failed');
    try {
      if (!await created.store.replaceIfUnchanged(created.initial, failure))
        return { outcome: 'conflict', reason: 'The article changed during extraction; failure status was not written.' };
      if (await created.store.read() !== failure)
        return { outcome: 'uncertain', reason: 'The extraction failed, but its saved status could not be verified.' };
    } catch (writeError) {
      return { outcome: 'uncertain', reason: `The extraction failed and its status write is uncertain: ${errorMessage(writeError)}` };
    }
    return { outcome: 'failed', reason: errorMessage(error) };
  }

  const savedBody = contract.body + extracted.markdown.trim() + '\n';
  try {
    if (!await created.store.replaceIfUnchanged(created.initial, savedBody))
      return { outcome: 'conflict', reason: 'The article changed during extraction; nothing was replaced.' };
    if (await created.store.read() !== savedBody)
      return { outcome: 'uncertain', reason: 'The article body could not be verified after saving; status remains pending.' };
  } catch (error) {
    return { outcome: 'uncertain', reason: `Article body write is uncertain; status was not advanced: ${errorMessage(error)}` };
  }

  // Only advance after confirmed body persistence, and only if the saved body is still unchanged.
  const complete = contract.status('complete') + savedBody.slice(created.initial.length);
  try {
    if (!await created.store.replaceIfUnchanged(savedBody, complete))
      return { outcome: 'conflict', reason: 'The saved article changed; completion status was not written.' };
    if (await created.store.read() !== complete)
      return { outcome: 'uncertain', reason: 'The saved article or completion status could not be verified.' };
  } catch (error) {
    return { outcome: 'uncertain', reason: `Completion status write is uncertain: ${errorMessage(error)}` };
  }
  return { outcome: 'complete', title: extracted.title };
}
