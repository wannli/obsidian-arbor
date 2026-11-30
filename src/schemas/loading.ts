import { pinFileclass, fileclassDelay } from '../platform/fileclass.ts';
import { errorMessage as message } from '../platform/async.ts';
import { relationshipBasePath, suppliedRelationshipBase } from './relationship-base.ts';

export interface SchemaField {
  name: string;
  id: string;
  type: string;
  path: string;
  options?: { baseFile?: string; viewName?: string };
}

export interface SchemaAsset {
  name: string;
  markdown: string;
  fields: readonly SchemaField[];
}

export interface SchemaVault {
  kind(path: string): Promise<'file' | 'folder' | null>;
  read?(path: string): Promise<string>;
  createFolder(path: string): Promise<void>;
  /** Must fail if the destination is occupied; never overwrite. */
  create(path: string, markdown: string): Promise<void>;
}

export interface SchemaEnvironment {
  vault: SchemaVault;
  getFileclass(): unknown;
}

export interface SchemaFileResult {
  kind?: 'base';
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

async function ensureFolder(vault: SchemaVault, path: string, check: () => void): Promise<void> {
  let parent = '';
  for (const segment of path.split('/')) {
    check();
    parent = parent ? `${parent}/${segment}` : segment;
    const kind = await vault.kind(parent);
    check();
    if (kind === 'folder') continue;
    if (kind) throw new Error(`Folder path is occupied by a file: ${parent}`);
    try {
      await vault.createFolder(parent);
    } catch (error) {
      if ((await vault.kind(parent)) !== 'folder') throw error;
    }
  }
}

/** Explicit create-only operation. No startup writes, settings mutation, reconciliation, or rollback. */
export async function loadSuppliedSchemas(
  environment: SchemaEnvironment,
  bundle: readonly SchemaAsset[],
  signal?: AbortSignal,
  includeRelationshipBase = false,
): Promise<SchemaLoadReport> {
  const report: SchemaLoadReport = { files: [] };
  try {
    const current = pinFileclass(
      environment.getFileclass,
      ['listFileClasses', 'getSchema'],
      signal,
    );
    const check = () => {
      if (signal?.aborted) throw new Error('Loading cancelled. Saved schema files were kept.');
      current.check();
    };
    check();
    report.folder = current.folder;
    if (includeRelationshipBase) {
      const read = environment.vault.read?.bind(environment.vault);
      if (!read) throw new Error('Relationship Base loading requires exact saved-file readback.');
      const path = relationshipBasePath;
      if (await environment.vault.kind(path)) {
        report.files.push({ kind: 'base', name: path, path, outcome: 'occupied', ready: false });
      } else {
        check();
        const content = suppliedRelationshipBase(current.bindingProperty);
        try {
          await environment.vault.create(path, content);
          check();
          const saved = await current.read(() => read(path));
          if (saved !== content || (await environment.vault.kind(path)) !== 'file')
            throw new Error('Relationship Base readback differs.');
          check();
          report.files.push({ kind: 'base', name: path, path, outcome: 'created', ready: true });
        } catch (error) {
          report.files.push({
            kind: 'base',
            name: path,
            path,
            outcome: 'failed',
            ready: false,
            message: `${message(error)} Any saved Base was kept; inspect it before retrying.`,
          });
        }
      }
    }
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
        report.files.push({
          name: asset.name,
          path,
          outcome: 'failed',
          ready: false,
          message: `${message(error)}. Creation was not confirmed; any file at this path was kept.`,
        });
      }
    }
    const deadline = Date.now() + 5_000;
    while (report.files.some((file) => file.outcome === 'created' && !file.ready)) {
      check();
      const names = await current.read(
        () => current.api.listFileClasses(),
        Math.max(0, deadline - Date.now()),
      );
      check();
      for (const file of report.files) {
        if (
          file.outcome !== 'created' ||
          file.ready ||
          !names.some(({ name }) => name === file.name)
        )
          continue;
        const schema = await current.read(
          () => current.api.getSchema(file.name),
          Math.max(0, deadline - Date.now()),
        );
        check();
        const expected = bundle.find(({ name }) => name === file.name)!;
        file.ready =
          (await environment.vault.kind(file.path)) === 'file' &&
          schema?.name === file.name &&
          schema.fields.length === expected.fields.length &&
          expected.fields.every((field) =>
            schema.fields.some(
              (actual) =>
                actual.id === field.id &&
                actual.name === field.name &&
                actual.type === field.type &&
                actual.path === field.path &&
                (!field.options?.baseFile || actual.options?.baseFile === field.options.baseFile) &&
                (!field.options?.viewName || actual.options?.viewName === field.options.viewName),
            ),
          );
      }
      if (report.files.every((file) => file.outcome !== 'created' || file.ready)) break;
      if (Date.now() >= deadline) break;
      await fileclassDelay(100, signal);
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
