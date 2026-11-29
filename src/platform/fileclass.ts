import { delay, withTimeout } from './async.ts';

/** Fileclass v1 access. Read-only compatibility settings are never mutated by Arbor. */
export interface FileclassField {
  name: string;
  id: string;
  type: string;
  path: string;
  options?: {
    required?: boolean | string;
    baseFile?: string;
    viewName?: string;
    [key: string]: unknown;
  };
}
export interface FileclassApi {
  listFileClasses(): Promise<{ name: string }[]>;
  getSchema(name: string): Promise<{ name: string; fields: FileclassField[] } | null>;
  explain(path: string): Promise<{
    fileClasses?: unknown;
    fields?: { name: string; type: string; value?: unknown }[];
  } | null>;
  listNotes(
    name: string,
    options: { columns: string[] },
  ): Promise<{ path: string; values: Record<string, unknown> }[]>;
  getFields(
    path: string,
  ): Promise<{ name: string; owner: string; type: string; path: string; isRoot: boolean }[]>;
  getValue(path: string, name: string): Promise<unknown>;
  allowedValues(path: string, name: string): Promise<string[]>;
  fileCandidates(path: string, name: string): Promise<{ display: string; link: string }[]>;
  setValue(path: string, name: string, value: unknown): Promise<{ ok: boolean; message?: string }>;
}
export type Membership = 'member' | 'nonmember' | 'unknown';
export function fileclassNames(explanation: unknown): string[] {
  if (explanation === null) return [];
  const classes = (explanation as { fileClasses?: unknown } | undefined)?.fileClasses;
  if (!Array.isArray(classes) || !classes.every((value) => typeof value === 'string'))
    throw new Error('Fileclass membership is unknown.');
  return classes;
}
/** Null is Fileclass's authoritative result for untyped notes and schema definitions. */
export function fileclassMembership(explanation: unknown, className: string): Membership {
  if (explanation === null) return 'nonmember';
  const classes = (explanation as { fileClasses?: unknown } | undefined)?.fileClasses;
  if (!Array.isArray(classes) || !classes.every((value) => typeof value === 'string'))
    return 'unknown';
  return classes.includes(className.trim()) ? 'member' : 'nonmember';
}

type Plugin = {
  api?: { version?: unknown } & Partial<FileclassApi>;
  settings?: Record<string, unknown>;
};

/** Obsidian's plugin registry is not declared in its public App type. Keep that host seam here. */
export function getFileclassPlugin(host: unknown): unknown {
  const registry = (
    host as {
      plugins?: {
        getPlugin?: (id: string) => unknown;
        plugins?: Record<string, unknown>;
      };
    } | null
  )?.plugins;
  return typeof registry?.getPlugin === 'function'
    ? registry.getPlugin('fileclass')
    : registry?.plugins?.fileclass;
}

/** Non-authorizing snapshot for change watchers, including unavailable/invalid dependencies.
 * Compare entries by identity; use pinFileclass before performing any operation.
 */
export function fileclassConfigurationIdentity(getPlugin: () => unknown): readonly unknown[] {
  const plugin = getPlugin() as Plugin | null | undefined;
  const api = plugin?.api;
  return [
    plugin,
    api,
    api?.version,
    plugin?.settings?.classFilesPath,
    plugin?.settings?.fileClassAlias,
    plugin?.settings?.globalFileClass,
    api?.listFileClasses,
    api?.getSchema,
    api?.explain,
    api?.listNotes,
    api?.getFields,
    api?.getValue,
    api?.allowedValues,
    api?.fileCandidates,
    api?.setValue,
  ];
}

function configuration(plugin: Plugin | null | undefined) {
  const rawFolder = plugin?.settings?.classFilesPath;
  const bindingProperty = plugin?.settings?.fileClassAlias;
  if (typeof rawFolder !== 'string' || !rawFolder.trim())
    throw new Error(
      'Choose a class-files folder in Fileclass settings first. Arbor will not change it.',
    );
  const folder = rawFolder.trim().replace(/\/+$/u, '');
  if (
    !folder ||
    folder.startsWith('/') ||
    /[\\:]/u.test(folder) ||
    folder.split('/').some((part) => !part || part.startsWith('.') || part.trim() !== part)
  )
    throw new Error(
      'Fileclass class-files folder must be a normal vault-relative folder, not a root, hidden, or traversal path.',
    );
  if (
    typeof bindingProperty !== 'string' ||
    !bindingProperty.trim() ||
    ['__proto__', 'prototype', 'constructor'].includes(bindingProperty.trim())
  )
    throw new Error(
      'Check Fileclass’s binding alias in its settings. Arbor will not invent or change it.',
    );
  return { folder, bindingProperty, rawFolder };
}

/** Bounded observation only: timing out does not cancel the underlying operation. Never wrap writes. */
export function fileclassRead<T>(
  operation: () => Promise<T>,
  milliseconds: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted)
    return Promise.reject(new Error('Fileclass inspection cancelled. Saved files were kept.'));
  return withTimeout(
    Promise.resolve().then(() => {
      if (signal?.aborted) throw new Error('Fileclass inspection cancelled.');
      return operation();
    }),
    milliseconds,
    'Fileclass inspection timed out. Saved files were kept.',
    signal,
  ).catch((error) => {
    if (signal?.aborted) throw new Error('Fileclass inspection cancelled. Saved files were kept.');
    throw error;
  });
}

export const fileclassDelay = delay;

export type FileclassSession<K extends keyof FileclassApi> = ReturnType<typeof pinFileclass<K>>;
/** Require only the capabilities a feature uses, not unrelated schema-loading methods. */
export function pinFileclass<K extends keyof FileclassApi>(
  getPlugin: () => unknown,
  capabilities: readonly K[],
  signal?: AbortSignal,
) {
  const plugin = getPlugin() as Plugin | null | undefined;
  const candidate = plugin?.api;
  const version = candidate?.version;
  if (
    !candidate ||
    typeof version !== 'string' ||
    !/^1\.\d+(?:\.\d+)?(?:-[\w.-]+)?(?:\+[\w.-]+)?$/u.test(version) ||
    capabilities.some((key) => typeof candidate[key] !== 'function')
  )
    throw new Error('Enable Fileclass with public API v1 and the required capabilities.');
  const config = configuration(plugin);
  const methods = capabilities.map((key) => candidate[key]);
  const check = () => {
    if (signal?.aborted) throw new Error('Fileclass inspection cancelled. Saved files were kept.');
    if (
      getPlugin() !== plugin ||
      plugin?.api !== candidate ||
      candidate.version !== version ||
      plugin?.settings?.classFilesPath !== config.rawFolder ||
      plugin?.settings?.fileClassAlias !== config.bindingProperty ||
      capabilities.some((key, index) => candidate[key] !== methods[index])
    )
      throw new Error('Fileclass or its configuration changed. Existing writes were kept.');
  };
  check();
  return {
    api: candidate as Pick<FileclassApi, K>,
    folder: config.folder,
    bindingProperty: config.bindingProperty,
    check,
    async read<T>(
      operation: () => Promise<T>,
      milliseconds = 2500,
      readSignal = signal,
    ): Promise<T> {
      check();
      const activeSignal =
        signal && readSignal && signal !== readSignal
          ? AbortSignal.any([signal, readSignal])
          : (readSignal ?? signal);
      const value = await fileclassRead(
        () => {
          check();
          return operation();
        },
        milliseconds,
        activeSignal,
      );
      check();
      return value;
    },
  };
}

export function readFileclassConfiguration(getPlugin: () => unknown): {
  folder: string;
  bindingProperty: string;
} {
  const { folder, bindingProperty } = pinFileclass(getPlugin, []);
  return { folder, bindingProperty };
}

/** Retries inspection only. Unknown stays explicit; callers decide whether to wait for nonmembers. */
export async function waitForFileclassMembership(
  session: FileclassSession<'explain'>,
  path: () => string,
  className: string,
  options: {
    milliseconds: number;
    interval?: number;
    signal?: AbortSignal;
    check?: () => void;
    retryNonmember?: boolean;
    retryNull?: boolean;
    /** Marking retains its historical attempt/per-inspection budgets. */
    attempts?: number;
    readMilliseconds?: number;
  },
): Promise<Membership> {
  const deadline = Date.now() + options.milliseconds;
  let attempts = 0;
  do {
    if (options.signal?.aborted)
      throw new Error('Fileclass inspection cancelled. Saved files were kept.');
    session.check();
    options.check?.();
    const target = path();
    const explanation = await session.read(
      () => session.api.explain(target),
      Math.min(options.readMilliseconds ?? Infinity, Math.max(1, deadline - Date.now())),
      options.signal,
    );
    options.check?.();
    if (path() !== target) throw new Error('The note moved during Fileclass inspection.');
    const membership =
      explanation === null && options.retryNull
        ? 'unknown'
        : fileclassMembership(explanation, className);
    if (membership === 'member' || (membership === 'nonmember' && !options.retryNonmember))
      return membership;
    const remaining = deadline - Date.now();
    if (remaining <= 0 || ++attempts >= (options.attempts ?? Infinity)) return membership;
    await fileclassDelay(Math.min(options.interval ?? 50, remaining), options.signal);
  } while (Date.now() <= deadline);
  return 'unknown';
}
