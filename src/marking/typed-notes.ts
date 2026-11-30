import { createFrontmatter, reservedProperty } from '../platform/note/frontmatter.ts';
import { sanitizeNoteName } from '../platform/note/filenames.ts';
import { errorMessage } from '../platform/async.ts';

export interface TypedField {
  name: string;
  id: string;
  type: string;
  path: string;
  options?: unknown;
}
export interface TypedSchema {
  fields: TypedField[];
}
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, entry]) => [key, canonical(entry)]),
        )
      : value;
export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** Identity is local to each schema. Compare semantics, not generated field IDs or object-key order. */
export function classificationConflicts(
  schemas: { name: string; schema: TypedSchema }[],
): string[] {
  const seen = new Map<string, { owner: string; field: TypedField }>();
  const conflicts: string[] = [];
  for (const { name, schema } of schemas)
    for (const field of schema.fields) {
      const key = JSON.stringify([field.path, field.name]),
        previous = seen.get(key);
      if (
        previous &&
        (previous.field.type !== field.type ||
          !sameValue(previous.field.options ?? {}, field.options ?? {}))
      )
        conflicts.push(
          `${field.path ? `${field.path}/` : ''}${field.name}: ${previous.owner} (${previous.field.type}) conflicts with ${name} (${field.type})`,
        );
      else seen.set(key, { owner: name, field });
    }
  return conflicts;
}

export function classificationBinding(
  value: unknown,
  semantic: string,
  clipping: string,
  global: string,
): string[] {
  const old =
    value == null
      ? []
      : typeof value === 'string'
        ? [value]
        : Array.isArray(value) && value.every((v) => typeof v === 'string')
          ? value
          : undefined;
  if (!old)
    throw new Error(
      'The Fileclass binding is not a name or list of names. Inspect it in Fileclass.',
    );
  if (global && global !== semantic && !old.includes(global))
    throw new Error(
      `Global Fileclass “${global}” would precede “${semantic}”. Change the binding in Fileclass before classifying here.`,
    );
  return [...new Set([semantic, ...old, clipping])];
}

export const relationshipLabel = (name: string): string => {
  const words = name.replace(/[_-]+/gu, ' ');
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
};

/** Presets order actions only. They never filter saved values, declare fields or constrain targets. */
export function relationshipActions<
  T extends { name: string; type: string; path: string; isRoot: boolean },
>(fields: readonly T[], preset: readonly string[]) {
  const supported = fields.filter(
    (field) => field.isRoot && !field.path && ['File', 'MultiFile'].includes(field.type),
  );
  const foreground = [...new Set(preset)].flatMap((name) =>
    supported.filter((field) => field.name === name),
  );
  return {
    foreground: preset.length ? foreground : supported,
    other: preset.length ? supported.filter((field) => !preset.includes(field.name)) : [],
  };
}

/** A single occupied link is never implicitly replaced. Lists retain every unrelated value. */
export function relationshipValue(
  kind: string,
  current: unknown,
  link: string,
  action: 'add' | 'replace' | 'remove',
): unknown {
  if (kind === 'File') {
    if (current != null && typeof current !== 'string')
      throw new Error('This single-link value is not supported. Inspect it in Fileclass.');
    if (action === 'remove') {
      if (current !== link) throw new Error('The saved relationship changed.');
      return '';
    }
    if (current && current !== link && action !== 'replace')
      throw new Error('This field already has a link. Choose Replace explicitly.');
    return link;
  }
  if (
    kind !== 'MultiFile' ||
    (current != null &&
      (!Array.isArray(current) || current.some((value) => typeof value !== 'string')))
  )
    throw new Error('This list value is not supported. Inspect it in Fileclass.');
  const values: string[] = current == null ? [] : (current as string[]);
  return action === 'remove'
    ? values.filter((value) => value !== link)
    : values.includes(link)
      ? [...values]
      : [...values, link];
}

export interface TypedCreationStore<F> {
  check(): void;
  destinationPath(name: string): string;
  occupied(path: string): boolean;
  create(path: string, content: string): Promise<F>;
  read(file: F): Promise<string>;
  verify(file: F): Promise<void>;
  complete(file: F): Promise<boolean>;
}
export interface TypedCreationResult<F> {
  outcome: 'complete' | 'incomplete' | 'uncertain';
  file?: F;
  attemptedPath?: string;
  message?: string;
}

/** Uses Arbor's existing create-only mechanism on API v1; no dependency on Fileclass 1.2. */
export async function createTypedNote<F>(
  name: string,
  binding: { property: string; className: string },
  store: TypedCreationStore<F>,
): Promise<TypedCreationResult<F>> {
  store.check();
  if (
    !name.trim() ||
    sanitizeNoteName(name, {
      maxLength: 80,
      fallback: 'Note',
      replacement: '',
      forbidden: /[\\/:*?"<>|\[\]#^\p{Cc}]/gu,
    }) !== name
  )
    throw new Error(
      'Use a plain note name of at most 80 characters without path or Markdown punctuation.',
    );
  if (!binding.property || !binding.className || reservedProperty(binding.property))
    throw new Error('Invalid Fileclass binding.');
  const path = store.destinationPath(name.trim());
  if (store.occupied(path))
    throw new Error(
      'That path is occupied. Choose the existing note explicitly or use another name.',
    );
  const content = createFrontmatter({ [binding.property]: binding.className }) + '\n';
  let file: F | undefined;
  try {
    store.check();
    file = await store.create(path, content);
    store.check();
    if ((await store.read(file)) !== content) throw new Error('Created-note readback differs.');
    await store.verify(file);
    const complete = await store.complete(file);
    store.check();
    await store.verify(file);
    return { outcome: complete ? 'complete' : 'incomplete', file, attemptedPath: path };
  } catch (error) {
    return {
      outcome: 'uncertain',
      file,
      attemptedPath: path,
      message: `${errorMessage(error)} Any saved note and field values were kept. Inspect ${path} before creating again.`,
    };
  }
}
