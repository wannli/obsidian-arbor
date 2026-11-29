import { parseDocument, stringify } from 'yaml';

export interface Frontmatter {
  exists: boolean;
  /** Exact opening/frontmatter/closing bytes, including BOM and line endings. */
  prefix: string;
  yaml: string;
  body: string;
  contentStart: number;
}

/** Split without changing a single byte of the body or the original YAML. */
export function splitFrontmatter(markdown: string): Frontmatter {
  const match = /^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/u.exec(markdown);
  if (!match) return { exists: false, prefix: '', yaml: '', body: markdown, contentStart: 0 };
  return {
    exists: true,
    prefix: match[0],
    yaml: match[1] ?? '',
    body: markdown.slice(match[0].length),
    contentStart: match[0].length,
  };
}

/** Strict mutation/deduplication reads must not guess when YAML is ambiguous. */
export function frontmatterProperties(markdown: string): Record<string, unknown> {
  const frontmatter = splitFrontmatter(markdown);
  if (!frontmatter.exists) {
    if (/^\uFEFF?---\r?\n/u.test(markdown)) throw new Error('Unterminated YAML frontmatter.');
    return {};
  }
  if (!frontmatter.yaml.trim()) return {};
  const parsed = parseDocument(frontmatter.yaml, { uniqueKeys: true });
  if (parsed.errors.length) throw new Error('Invalid or duplicate YAML properties.');
  if (parsed.contents === null) return {};
  const value: unknown = parsed.toJS();
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    throw new Error('YAML frontmatter must be a mapping.');
  }
  return value as Record<string, unknown>;
}

/** Display/index reads may fail closed, but must opt into this policy explicitly. */
export function tryFrontmatterProperties(markdown: string): Record<string, unknown> | null {
  try {
    return frontmatterProperties(markdown);
  } catch {
    return null;
  }
}

/** Use only when creating notes; existing note updates retain their original bytes. */
export function createFrontmatter(properties: Record<string, unknown>): string {
  return `---\n${stringify(properties)}---\n`;
}

export function reservedProperty(name: string): boolean {
  return ['__proto__', 'prototype', 'constructor'].includes(name);
}
