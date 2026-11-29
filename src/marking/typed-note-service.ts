import type { App, TFile } from 'obsidian';
import { stringify } from 'yaml';
import { assertSavedBuffers, clippingFileclass } from './fileclass.ts';
import type { Field, FieldInfo } from './fileclass.ts';
import { pinFileclass, fileclassNames } from '../platform/fileclass.ts';
import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { delay } from '../platform/async.ts';
import {
  classificationBinding,
  classificationConflicts,
  createTypedNote,
  relationshipValue,
  sameValue,
} from './typed-notes.ts';
import { addPassageReference } from './passage-references.ts';
import type { ClippingSelection } from './selection.ts';

export interface NoteChoice {
  file: TFile;
  types: string[];
  aliases: string[];
  link?: string;
  display?: string;
}
export interface NoteField {
  info: FieldInfo;
  definition: Field;
  value: unknown;
}
export interface NotePresentation {
  path: string;
  name: string;
  type: string;
  relationships: {
    name: string;
    label: string;
    links: { text: string; path?: string; link: string }[];
  }[];
}

export { resolveNoteLink } from './native-note-links.ts';
import { resolveNoteLink } from './native-note-links.ts';
/** Public Fileclass inspection/field writes plus Arbor's existing create-only note mechanism. */
export async function typedNoteService(
  app: App,
  getPlugin: () => unknown,
  clippingClass: string,
  signal: AbortSignal,
) {
  const token = getPlugin() as {
    api?: { listFileClasses(): Promise<{ name: string }[]> };
    settings?: { globalFileClass?: unknown };
  };
  if (!token?.api || typeof token.api.listFileClasses !== 'function')
    throw new Error('Enable Fileclass public API v1.');
  // Configuration validation precedes even the first read. The provider pins identity for later calls.
  const config = pinFileclass(getPlugin, ['listFileClasses'], signal);
  const classes = await config.read(() => config.api.listFileClasses());
  if (!classes.length) throw new Error('Fileclass has no loaded schemas.');
  const provider = await clippingFileclass(app, getPlugin, classes[0].name, signal);
  const check = () => {
    config.check();
    provider.check();
  };
  const inspect = async <T>(file: TFile, operation: (path: string) => Promise<T>) => {
    check();
    const value = await provider.inspect(file, operation);
    check();
    return value;
  };
  const fields = async (file: TFile): Promise<NoteField[]> => {
    const result: NoteField[] = [];
    for (const info of await inspect(file, (path) => provider.api.getFields(path))) {
      const schema = await provider.read(() => provider.api.getSchema(info.owner));
      const definition = schema?.fields.find(
        (field) => field.name === info.name && field.path === info.path,
      );
      if (!definition || definition.type !== info.type)
        throw new Error('Fileclass fields changed. Reopen this action.');
      // v1's setter is name-only: nested/ambiguous fields remain visible but are not editable here.
      const value =
        info.isRoot && !info.path
          ? await inspect(file, (path) => provider.api.getValue(path, info.name))
          : undefined;
      result.push({ info, definition, value });
    }
    return result;
  };
  const save = async (file: TFile, field: NoteField, value: unknown, guard = () => {}) => {
    check();
    await assertSavedBuffers(app, file);
    const current = await fields(file);
    const fresh = current.find(
      (row) =>
        row.info.name === field.info.name &&
        row.info.path === field.info.path &&
        row.info.owner === field.info.owner,
    );
    if (
      !field.info.isRoot ||
      field.info.path ||
      current.filter((row) => row.info.name === field.info.name).length !== 1 ||
      !fresh ||
      !sameValue(fresh.definition, field.definition) ||
      !sameValue(fresh.value, field.value)
    )
      throw new Error(
        'The field value or definition changed, or its name is ambiguous. Reopen this action.',
      );
    await assertSavedBuffers(app, file);
    check();
    const path = provider.target(file);
    guard();
    const result = await provider.api.setValue(path, field.info.name, value);
    if (!result.ok)
      throw new Error(
        `${result.message ?? 'Fileclass did not confirm the write.'} Inspect the saved note before retrying.`,
      );
    for (let attempt = 0; attempt < 40; attempt++) {
      const saved = await inspect(file, (path) => provider.api.getValue(path, field.info.name));
      if (sameValue(saved, value)) {
        guard();
        return;
      }
      await delay(50, signal);
    }
    throw new Error(
      'Write readback is uncertain. The note and successful writes were kept; inspect before retrying.',
    );
  };
  const notes = async (): Promise<NoteChoice[]> => {
    const choices: NoteChoice[] = [];
    for (const file of app.vault.getMarkdownFiles()) {
      if (file.path.startsWith(config.folder + '/')) continue;
      const explanation = await inspect(file, (path) => provider.api.explain(path));
      const types = fileclassNames(explanation);
      if (!types.length) continue;
      const metadata = app.metadataCache.getFileCache(file)?.frontmatter;
      const raw: unknown = metadata?.aliases ?? metadata?.alias;
      choices.push({
        file,
        types,
        aliases:
          typeof raw === 'string'
            ? [raw]
            : Array.isArray(raw)
              ? raw.filter((v): v is string => typeof v === 'string')
              : [],
      });
    }
    return choices;
  };
  const preset = async (file: TFile): Promise<string[]> => {
    const explanation = await inspect(file, (path) => provider.api.explain(path));
    const result: string[] = [];
    for (const name of fileclassNames(explanation)) {
      const schemaFile = app.vault.getFileByPath(`${config.folder}/${name}.md`);
      if (!schemaFile) continue;
      const text = await provider.read(() => app.vault.read(schemaFile));
      const data: unknown = frontmatterProperties(text);
      const value =
        data && typeof data === 'object'
          ? (data as Record<string, unknown>).arbor_relationships
          : undefined;
      if (value === undefined) continue;
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string'))
        throw new Error(
          `Invalid arbor_relationships on ${schemaFile.path}: use a flat list of field names.`,
        );
      result.push(...value);
    }
    check();
    return [...new Set(result)];
  };
  const verifyDestination = async (file: TFile): Promise<string[]> => {
    const names = fileclassNames(await inspect(file, (path) => provider.api.explain(path)));
    if (!names.length) throw new Error('The destination is no longer recognised as a typed note.');
    return names;
  };
  return {
    check,
    verifyDestination,
    classes: classes.map((row) => row.name),
    fields,
    save,
    notes,
    preset,
    value: (file: TFile, info: FieldInfo) =>
      inspect(file, (path) => provider.api.getValue(path, info.name)),
    choices: async (file: TFile, field: NoteField) => {
      if (['File', 'MultiFile'].includes(field.info.type)) {
        const options = field.definition.options;
        const base =
          options && !Array.isArray(options) && typeof options.baseFile === 'string'
            ? options.baseFile.trim()
            : '';
        const candidates = await inspect(file, (path) =>
          provider.api.fileCandidates(path, field.info.name),
        );
        return {
          values: candidates.map((c) => ({ label: c.display, value: c.link })),
          warning: base
            ? `Fileclass candidates for ${base}${options?.viewName ? ` / ${options.viewName}` : ''}. Filtering is unverified: this API may silently fall back to all files. Target membership is not enforced. Confirm each destination.`
            : 'No Base filter is configured. Fileclass offers unrestricted candidates; target membership is not enforced.',
          unverified: !!base,
        };
      }
      return {
        values: (
          await inspect(file, (path) => provider.api.allowedValues(path, field.info.name))
        ).map((value) => ({ label: value, value })),
        warning: '',
        unverified: false,
      };
    },
    relationship: async (
      file: TFile,
      field: NoteField,
      link: string,
      action: 'add' | 'replace' | 'remove',
      destination?: TFile,
    ) => {
      const destinationPath = destination?.path;
      const guard = () => {
        if (
          destination &&
          (provider.target(destination) !== destinationPath ||
            resolveNoteLink(app, link, file.path) !== destination)
        )
          throw new Error(
            'The relationship destination moved or changed. Inspect the owner before retrying; any saved link was kept.',
          );
      };
      guard();
      return save(
        file,
        field,
        relationshipValue(field.info.type, field.value, link, action),
        guard,
      );
    },
    create: async (source: TFile, name: string, className: string) => {
      const creator = await clippingFileclass(app, getPlugin, className, signal);
      return createTypedNote(
        name,
        { property: creator.bindingProperty, className },
        {
          check: () => {
            check();
            creator.check();
            provider.target(source);
          },
          destinationPath: (name) => {
            const parent = app.fileManager.getNewFileParent(source.path, `${name}.md`);
            if (app.vault.getAbstractFileByPath(parent.path) !== parent)
              throw new Error('The configured new-note folder is unavailable.');
            return parent.path ? `${parent.path}/${name}.md` : `${name}.md`;
          },
          occupied: (path) => !!app.vault.getAbstractFileByPath(path),
          create: (path, content) => app.vault.create(path, content),
          read: (file) => app.vault.read(file),
          verify: creator.verify,
          complete: creator.complete,
        },
      );
    },
    classify: async (file: TFile, semantic: string) => {
      check();
      await assertSavedBuffers(app, file);
      const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
      const snapshot = await store.read(),
        fm = splitFrontmatter(snapshot);
      const data = frontmatterProperties(snapshot);
      const originSource =
        typeof data.origin === 'string' ? resolveNoteLink(app, data.origin, file.path) : null;
      const verifyOrigin = async () => {
        if (!originSource) return;
        const saved = frontmatterProperties(await app.vault.read(file));
        if (
          app.vault.getFileByPath(originSource.path) !== originSource ||
          typeof saved.origin !== 'string' ||
          resolveNoteLink(app, saved.origin, file.path) !== originSource
        )
          throw new Error(
            'Classification was saved but the clipping origin no longer resolves to its original source. Inspect the saved note before retrying.',
          );
      };
      if (!data || typeof data !== 'object' || Array.isArray(data))
        throw new Error('Invalid note properties.');
      const explanation = await inspect(file, (path) => provider.api.explain(path));
      if (!fileclassNames(explanation).includes(clippingClass))
        throw new Error('This note is no longer recognised as a clipping.');
      const global = token.settings?.globalFileClass;
      if (global != null && typeof global !== 'string')
        throw new Error('Global Fileclass configuration is unknown.');
      const binding = classificationBinding(
        data[provider.bindingProperty],
        semantic,
        clippingClass,
        global ?? '',
      );
      const names = [...new Set([...fileclassNames(explanation), ...binding])];
      const schemas = [];
      for (const name of names) {
        const schema = await provider.read(() => provider.api.getSchema(name));
        if (!schema) throw new Error(`Fileclass schema unavailable: ${name}`);
        schemas.push({ name, schema });
      }
      const conflicts = classificationConflicts(schemas);
      if (conflicts.length)
        throw new Error(`Classification blocked. Conflicting fields: ${conflicts.join('; ')}`);
      for (const { name, schema } of schemas)
        if (!sameValue(schema, await provider.read(() => provider.api.getSchema(name))))
          throw new Error('A schema changed before classification.');
      await assertSavedBuffers(app, file);
      check();
      if (token.settings?.globalFileClass !== global)
        throw new Error('The global Fileclass changed.');
      if (
        !(await store.replaceIfUnchanged(
          snapshot,
          `---\n${stringify({ ...data, [provider.bindingProperty]: binding })}---\n${fm.body}`,
        ))
      )
        throw new Error('The note changed before classification.');
      // Binding YAML order is not proof of actual primary presentation.
      for (let attempt = 0; attempt < 40; attempt++) {
        const actual = await inspect(file, (path) => provider.api.explain(path));
        if (
          fileclassNames(actual)[0] === semantic &&
          fileclassNames(actual).includes(clippingClass)
        ) {
          const saved = frontmatterProperties(await app.vault.read(file));
          if (!sameValue(saved[provider.bindingProperty], binding))
            throw new Error('Saved classification differs; inspect the note.');
          const completion = await clippingFileclass(app, getPlugin, semantic, signal);
          const complete = await completion.complete(file);
          const final = await inspect(file, (path) => provider.api.explain(path));
          if (
            fileclassNames(final)[0] !== semantic ||
            !fileclassNames(final).includes(clippingClass)
          )
            throw new Error(
              'Primary Fileclass recognition changed after completion. Saved values were kept.',
            );
          await verifyOrigin();
          return complete;
        }
        await delay(50, signal);
      }
      throw new Error(
        'The binding was saved but Fileclass did not confirm semantic primary presentation. Inspect the note before retrying.',
      );
    },
    linkPassage: async (
      source: TFile,
      destination: TFile,
      selection: ClippingSelection,
      guard: () => void,
    ) => {
      check();
      provider.target(destination);
      await verifyDestination(destination);
      provider.target(source);
      await assertSavedBuffers(app, source);
      guard();
      const sourcePath = source.path,
        destinationPath = destination.path;
      const link = app.fileManager.generateMarkdownLink(destination, source.path);
      const content = addPassageReference(
        selection,
        link,
        `arbor-${crypto.randomUUID().replace(/-/gu, '').slice(0, 12)}`,
      );
      const store = guardedNoteStore(app, source, {
        editorPolicy: 'matching',
        check: () => {
          check();
          provider.target(source);
          provider.target(destination);
          if (source.path !== sourcePath || destination.path !== destinationPath)
            throw new Error('Source or destination moved. Select the passage again.');
        },
      });
      guard();
      if (!(await store.replaceIfUnchanged(selection.snapshot, content)))
        throw new Error('Source or destination changed. Select the passage again.');
      if (
        (await app.vault.read(source)) !== content ||
        resolveNoteLink(app, link, source.path) !== destination
      )
        throw new Error(
          'Source-reference readback is uncertain. Saved writes were kept; inspect the source before retrying.',
        );
    },
  };
}
export type TypedNoteService = Awaited<ReturnType<typeof typedNoteService>>;
