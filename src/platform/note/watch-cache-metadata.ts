import { isAlias, isMap, isNode, isScalar, parseDocument, visit } from 'yaml';
import { splitFrontmatter } from './frontmatter.ts';

export type WatchCacheStatus =
  'queued' | 'downloading' | 'encoding' | 'cached' | 'failed' | 'not_cached';

/** Complete operational state: an omitted property removes its owned YAML key. */
export interface WatchCacheMetadata {
  status?: WatchCacheStatus;
  error?: string;
}

const keys = ['video_cache_status', 'video_cache_error'] as const;
const statuses = new Set<string>([
  'queued',
  'downloading',
  'encoding',
  'cached',
  'failed',
  'not_cached',
]);
type OwnedKey = (typeof keys)[number];
type OwnedLine = { from: number; to: number; valueFrom: number; valueTo: number; comment: string };

function sanitizeError(error: string): string {
  const sanitized = error
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, '')
    .replace(/[\r\n\t\u2028\u2029]+/gu, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, '')
    .trim()
    .slice(0, 512);
  // Do not store a dangling UTF-16 surrogate when truncation splits an emoji.
  return sanitized.replace(/[\ud800-\udbff]$/u, '');
}

function inspect(snapshot: string) {
  const frontmatter = splitFrontmatter(snapshot);
  const opening = /^\uFEFF?---\r?\n/u.exec(snapshot);
  if (!frontmatter.exists || !opening)
    throw new Error('Cache metadata requires existing, closed YAML frontmatter.');
  const closing = /\n---[ \t]*(?:\r?\n|$)$/u.exec(frontmatter.prefix);
  if (!closing) throw new Error('Cache metadata frontmatter delimiters are unsupported.');
  const start = opening[0].length;
  const end = closing.index + 1;
  const yaml = snapshot.slice(start, end);
  const document = parseDocument(yaml, { uniqueKeys: true, keepSourceTokens: true });
  if (document.errors.length || document.warnings.length)
    throw new Error(
      'Cache metadata requires valid YAML without duplicate or unsupported properties.',
    );
  if (document.contents && (!isMap(document.contents) || document.contents.flow))
    throw new Error('Cache metadata requires a block YAML mapping.');
  visit(document, (_key, node) => {
    if (isAlias(node) || (isNode(node) && (node.anchor || node.tag)))
      throw new Error(
        'Cache metadata cannot safely inspect YAML aliases, anchors or explicit tags.',
      );
  });
  const lines = new Map<OwnedKey, OwnedLine>();
  const metadata: WatchCacheMetadata = {};
  if (isMap(document.contents)) {
    for (const pair of document.contents.items) {
      const key = pair.key;
      if (!isScalar(key) || typeof key.value !== 'string' || !key.range)
        throw new Error('Cache metadata requires simple top-level property names.');
      const lineStart = yaml.lastIndexOf('\n', key.range[0] - 1) + 1;
      if (key.range[0] !== lineStart || key.value === '<<')
        throw new Error(
          'Cache metadata cannot safely patch indented or merged top-level properties.',
        );
      if (!keys.includes(key.value as OwnedKey)) continue;
      const value = pair.value;
      if (
        !isScalar(value) ||
        typeof value.value !== 'string' ||
        !value.range ||
        !['PLAIN', 'QUOTE_DOUBLE', 'QUOTE_SINGLE'].includes(value.type ?? '') ||
        /[\r\n]/u.test(yaml.slice(key.range[0], value.range[1])) ||
        !/^[ \t]*:[ \t]*$/u.test(yaml.slice(key.range[1], value.range[0]))
      )
        throw new Error('Cache metadata properties must be flat, single-line string scalars.');
      const newline = yaml.indexOf('\n', value.range[1]);
      const lineEnd = newline < 0 ? yaml.length : newline + 1;
      const suffix = yaml.slice(value.range[1], lineEnd);
      if (!/^[ \t]*(?:#[^\r\n]*)?\r?\n?$/u.test(suffix))
        throw new Error('Cache metadata property has an unsupported trailing value.');
      const name = key.value as OwnedKey;
      if (name === 'video_cache_status') {
        if (!statuses.has(value.value))
          throw new Error('Unknown video_cache_status; preserving it.');
        metadata.status = value.value as WatchCacheStatus;
      } else {
        if (value.value.length > 512)
          throw new Error('Saved video_cache_error exceeds its supported 512-character limit.');
        metadata.error = value.value;
      }
      lines.set(name, {
        from: start + lineStart,
        to: start + lineEnd,
        valueFrom: start + value.range[0],
        valueTo: start + value.range[1],
        // A retained inline comment must not become indented block-scalar content.
        comment: suffix.includes('#') ? suffix.slice(suffix.indexOf('#')) : '',
      });
    }
  }
  return { metadata, lines, end, newline: opening[0].endsWith('\r\n') ? '\r\n' : '\n' };
}

function withoutOwnedLines(snapshot: string, lines: Map<OwnedKey, OwnedLine>): string {
  let result = snapshot;
  for (const line of [...lines.values()].sort((a, b) => b.from - a.from))
    result = result.slice(0, line.from) + line.comment + result.slice(line.to);
  return result;
}

export function readWatchCacheMetadata(snapshot: string): WatchCacheMetadata {
  return inspect(snapshot).metadata;
}

/** Surgical scalar edits only; no YAML serialization or creation of a new frontmatter envelope. */
export function patchWatchCacheMetadata(snapshot: string, desired: WatchCacheMetadata): string {
  if (
    !desired ||
    Object.keys(desired).some((key) => !['status', 'error'].includes(key)) ||
    (desired.status !== undefined && !statuses.has(desired.status)) ||
    (desired.error !== undefined && typeof desired.error !== 'string')
  )
    throw new Error('Invalid Watch cache metadata.');
  const parsed = inspect(snapshot);
  const values = new Map<OwnedKey, string | undefined>([
    ['video_cache_status', desired.status],
    [
      'video_cache_error',
      desired.error === undefined ? undefined : sanitizeError(desired.error) || undefined,
    ],
  ]);
  const edits: { from: number; to: number; text: string }[] = [];
  let append = '';
  for (const [key, value] of values) {
    const line = parsed.lines.get(key);
    const previous = key === 'video_cache_status' ? parsed.metadata.status : parsed.metadata.error;
    if (value === previous) continue;
    if (line) {
      edits.push(
        value === undefined
          ? { from: line.from, to: line.to, text: line.comment }
          : { from: line.valueFrom, to: line.valueTo, text: JSON.stringify(value) },
      );
    } else if (value !== undefined) append += `${key}: ${JSON.stringify(value)}${parsed.newline}`;
  }
  if (append) edits.push({ from: parsed.end, to: parsed.end, text: append });
  let result = snapshot;
  for (const edit of edits.sort((a, b) => b.from - a.from))
    result = result.slice(0, edit.from) + edit.text + result.slice(edit.to);
  if (!cacheMetadataOnlyChange(snapshot, result))
    throw new Error('Cache metadata patch would change bytes outside its two owned properties.');
  return result;
}

/** This is a byte-level allowance, not general YAML semantic equivalence or write authorization. */
export function cacheMetadataOnlyChange(snapshot: string, current: string): boolean {
  if (snapshot === current) return true;
  try {
    const before = inspect(snapshot);
    const after = inspect(current);
    return withoutOwnedLines(snapshot, before.lines) === withoutOwnedLines(current, after.lines);
  } catch {
    return false;
  }
}
