export interface SchemaField {
  name: string;
  id: string;
  type: string;
  path: string;
}

export interface SchemaAsset {
  name: string;
  markdown: string;
  fields: readonly SchemaField[];
}

export interface SchemaVault {
  kind(path: string): Promise<'file' | 'folder' | null>;
  createFolder(path: string): Promise<void>;
  /** Must fail if the destination is occupied; never overwrite. */
  create(path: string, markdown: string): Promise<void>;
}

export interface SchemaEnvironment {
  vault: SchemaVault;
  getFileclass(): unknown;
}

interface FileclassApi {
  version: string;
  listFileClasses(): Promise<{ name: string }[]>;
  getSchema(name: string): Promise<{ name: string; fields: SchemaField[] } | null>;
}

export interface SchemaFileResult {
  name: string;
  path: string;
  outcome: 'created' | 'occupied' | 'failed';
  ready: boolean;
  message?: string;
}

export interface SchemaLoadReport {
  folder?: string;
  files: SchemaFileResult[];
  error?: string;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function session(getPlugin: () => unknown) {
  const plugin = getPlugin() as { api?: unknown; settings?: Record<string, unknown> } | null;
  const api = plugin?.api as Partial<FileclassApi> | undefined;
  if (!api || typeof api.version !== 'string' || !/^1\.\d+(?:\.\d+)?(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(api.version)
    || typeof api.listFileClasses !== 'function' || typeof api.getSchema !== 'function') {
    throw new Error('Enable Fileclass with public API v1 before loading schemas.');
  }
  const rawFolder = plugin?.settings?.classFilesPath;
  const bindingProperty = plugin?.settings?.fileClassAlias;
  if (typeof rawFolder !== 'string' || !rawFolder.trim()) {
    throw new Error('Choose a class-files folder in Fileclass settings first. Arbor will not change it.');
  }
  const folder = rawFolder.trim().replace(/\/+$/u, '');
  if (!folder || folder.startsWith('/') || /[\\:]/u.test(folder)
    || folder.split('/').some((part) => !part || part.startsWith('.') || part.trim() !== part)) {
    throw new Error('Fileclass class-files folder must be a normal vault-relative folder, not a root, hidden, or traversal path.');
  }
  if (typeof bindingProperty !== 'string' || !bindingProperty.trim()
    || ['__proto__', 'prototype', 'constructor'].includes(bindingProperty)) {
    throw new Error('Check Fileclass’s binding alias in its settings. Arbor will not invent or change it.');
  }
  return {
    api: api as FileclassApi,
    folder,
    bindingProperty,
    check() {
      if (getPlugin() !== plugin || plugin?.api !== api
        || plugin?.settings?.classFilesPath !== rawFolder
        || plugin?.settings?.fileClassAlias !== bindingProperty) {
        throw new Error('Fileclass or its configuration changed. Existing writes were kept; run loading again.');
      }
    },
  };
}

/** Narrow, read-only compatibility access: Fileclass v1 has no configuration getters. */
export function readFileclassConfiguration(getPlugin: () => unknown): { folder: string; bindingProperty: string } {
  const { folder, bindingProperty } = session(getPlugin);
  return { folder, bindingProperty };
}

async function ensureFolder(vault: SchemaVault, path: string, check: () => void): Promise<void> {
  let parent = '';
  for (const segment of path.split('/')) {
    check();
    parent = parent ? `${parent}/${segment}` : segment;
    const kind = await vault.kind(parent);
    check();
    if (kind === 'folder') continue;
    if (kind) throw new Error(`Folder path is occupied by a file: ${parent}`);
    try { await vault.createFolder(parent); }
    catch (error) { if (await vault.kind(parent) !== 'folder') throw error; }
  }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new Error('Loading cancelled. Saved schema files were kept.'));
    };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { signal.removeEventListener('abort', abort); abort(); }
  });
}

/** Bound external inspection calls too: a disconnected Fileclass must not leave the action hung. */
function inspect<T>(operation: () => Promise<T>, deadline: number, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    const abort = () => { cleanup(); reject(new Error('Loading cancelled. Saved schema files were kept.')); };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Fileclass recognition timed out. Saved schema files were kept.'));
    }, Math.max(0, deadline - Date.now()));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    Promise.resolve().then(operation).then(
      (value) => { cleanup(); resolve(value); },
      (error: unknown) => { cleanup(); reject(error); },
    );
  });
}

/** Explicit create-only operation. No startup writes, settings mutation, reconciliation, or rollback. */
export async function loadSuppliedSchemas(
  environment: SchemaEnvironment,
  bundle: readonly SchemaAsset[],
  signal?: AbortSignal,
): Promise<SchemaLoadReport> {
  const report: SchemaLoadReport = { files: [] };
  try {
    const current = session(environment.getFileclass);
    const check = () => {
      if (signal?.aborted) throw new Error('Loading cancelled. Saved schema files were kept.');
      current.check();
    };
    check();
    report.folder = current.folder;
    await ensureFolder(environment.vault, current.folder, check);
    check();
    for (const asset of bundle) {
      check();
      const path = `${current.folder}/${asset.name}.md`;
      if (await environment.vault.kind(path)) {
        report.files.push({ name: asset.name, path, outcome: 'occupied', ready: false });
        continue;
      }
      check();
      try {
        await environment.vault.create(path, asset.markdown);
        report.files.push({ name: asset.name, path, outcome: 'created', ready: false });
      } catch (error) {
        // A provider can write and then reject. Do not claim a newly appeared file was untouched.
        report.files.push({ name: asset.name, path, outcome: 'failed', ready: false,
          message: `${message(error)}. Creation was not confirmed; any file at this path was kept.` });
      }
    }
    const deadline = Date.now() + 5_000;
    while (report.files.some((file) => file.outcome === 'created' && !file.ready)) {
      check();
      const names = await inspect(() => current.api.listFileClasses(), deadline, signal);
      check();
      for (const file of report.files) {
        if (file.outcome !== 'created' || file.ready || !names.some(({ name }) => name === file.name)) continue;
        const schema = await inspect(() => current.api.getSchema(file.name), deadline, signal);
        check();
        const expected = bundle.find(({ name }) => name === file.name)!;
        file.ready = await environment.vault.kind(file.path) === 'file'
          && schema?.name === file.name && schema.fields.length === expected.fields.length
          && expected.fields.every((field) => schema.fields.some((actual) =>
            actual.id === field.id && actual.name === field.name && actual.type === field.type && actual.path === field.path));
      }
      if (report.files.every((file) => file.outcome !== 'created' || file.ready)) break;
      if (Date.now() >= deadline) break;
      await delay(100, signal);
    }
    check();
    for (const file of report.files) {
      if (file.outcome === 'created' && !file.ready) {
        file.message = 'Saved, but Fileclass recognition was not confirmed. The file was kept.';
      }
    }
  } catch (error) {
    report.error = message(error);
  }
  return report;
}
