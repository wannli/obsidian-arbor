import { MarkdownView, Modal, Setting } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { readFileclassConfiguration } from './schema-loading.ts';

export interface Field { name: string; id: string; type: string; path: string; options?: { required?: boolean | string; baseFile?: string; viewName?: string; [key: string]: unknown } }
export interface Schema { fields: Field[] }
export interface FieldInfo { name: string; owner: string; type: string; path: string; isRoot: boolean }
interface Api {
  getSchema(name: string): Promise<Schema | null>;
  explain(path: string): Promise<{ fileClasses: string[] } | null>;
  getFields(path: string): Promise<FieldInfo[]>;
  getValue(path: string, name: string): Promise<unknown>;
  allowedValues(path: string, name: string): Promise<string[]>;
  fileCandidates(path: string, name: string): Promise<{ display: string; link: string }[]>;
  setValue(path: string, name: string, value: unknown): Promise<{ ok: boolean; message?: string }>;
}
const missing = (value: unknown): boolean => value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
const pause = () => new Promise(resolve => setTimeout(resolve, 50));

/** Do not let a YAML operation overwrite an unsaved native editor buffer. */
export async function assertSavedBuffers(app: App, file: TFile): Promise<void> {
  const saved = await app.vault.read(file);
  let dirty = false;
  app.workspace.iterateAllLeaves?.(leaf => {
    if (leaf.view instanceof MarkdownView && leaf.view.file === file && leaf.view.getMode() === 'source'
      && leaf.view.editor.getValue() !== saved) dirty = true;
  });
  if (dirty) throw new Error('Unsaved edits are open for this note. Let them save, then reopen this action.');
}

/** Pins plugin/API/config identity; all inspection calls are bounded, writes are never retried. */
export async function clippingFileclass(app: App, getPlugin: () => unknown, className: string, signal: AbortSignal) {
  const token = getPlugin() as { api?: Api };
  const api = token?.api;
  const { bindingProperty } = readFileclassConfiguration(getPlugin);
  const check = () => {
    if (signal.aborted || getPlugin() !== token || token.api !== api
      || readFileclassConfiguration(getPlugin).bindingProperty !== bindingProperty)
      throw new Error('Clipping stopped because Fileclass or its configuration changed.');
  };
  if (!api || ['getSchema', 'explain', 'getFields', 'getValue', 'allowedValues', 'fileCandidates', 'setValue']
    .some(key => typeof api[key as keyof Api] !== 'function')) throw new Error('Enable Fileclass public API v1 with field editing support.');
  const read = async <T>(operation: () => Promise<T>): Promise<T> => {
    check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([operation(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Fileclass inspection timed out.')), 2500);
      })]);
      check();
      return value;
    } finally { clearTimeout(timer); }
  };
  if (!await read(() => api.getSchema(className))) throw new Error('Load the clipping Fileclass schema first.');
  const target = (file: TFile) => {
    check();
    if (app.vault.getAbstractFileByPath(file.path) !== file) throw new Error('The clipping was deleted or replaced.');
    return file.path;
  };
  const inspect = async <T>(file: TFile, operation: (path: string) => Promise<T>): Promise<T> => {
    const path = target(file);
    const value = await read(() => operation(path));
    if (target(file) !== path) throw new Error('The clipping moved during inspection. Its content was kept.');
    return value;
  };
  const verify = async (file: TFile) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const path = target(file);
      const explanation = await read(() => api.explain(path));
      if (target(file) === path && explanation?.fileClasses?.includes(className)) return;
      await pause();
    }
    throw new Error('The saved clipping was not recognised by Fileclass.');
  };
  const required = async (file: TFile) => {
    const fields = await inspect(file, path => api.getFields(path));
    const schema = await read(() => api.getSchema(className));
    if (!schema || schema.fields.some(field => !fields.some(info => info.name === field.name && info.path === field.path)))
      throw new Error('Fileclass effective fields are not ready. The saved clipping was kept.');
    const result: { info: FieldInfo; field: Field }[] = [];
    for (const info of fields) {
      const schema = await read(() => api.getSchema(info.owner));
      const field = schema?.fields.find(field => field.name === info.name && field.path === info.path);
      if (!field || field.type !== info.type) throw new Error('Fileclass field definitions changed.');
      if (field.options?.required !== true && field.options?.required !== 'true') continue;
      // Nested fields cannot be addressed safely by v1's name-only setter. Never claim completion.
      if (!info.isRoot || info.path || missing(await inspect(file, path => api.getValue(path, info.name))))
        result.push({ info, field });
    }
    return result;
  };
  return {
    bindingProperty, check, verify, inspect, read, api, target, required,
    isMember: async (file: TFile, name: string): Promise<boolean> => {
      const explanation = await inspect(file, path => api.explain(path));
      if (explanation === null) return false;
      if (!Array.isArray(explanation.fileClasses)) throw new Error('Source Fileclass membership is unknown.');
      return explanation.fileClasses.includes(name);
    },
    complete: async (file: TFile): Promise<boolean> => {
      if (!(await required(file)).length) return true;
      return new Promise(resolve => {
        const modal = new RequiredClippingModal(app, file, {
          required: () => required(file),
          choices: async (info) => ['File', 'MultiFile'].includes(info.type)
            ? (await inspect(file, path => api.fileCandidates(path, info.name))).map(value => ({ label: value.display, value: value.link }))
            : (await inspect(file, path => api.allowedValues(path, info.name))).map(value => ({ label: value, value })),
          save: async (info, definition, value) => {
            const fresh = (await required(file)).find(row => row.info.name === info.name && row.info.owner === info.owner && row.info.path === info.path);
            if (!fresh || JSON.stringify(fresh.field) !== JSON.stringify(definition)) throw new Error('This field was filled or its schema changed. Close and inspect the note.');
            const effective = await inspect(file, path => api.getFields(path));
            if (effective.filter(field => field.name === info.name).length !== 1)
              throw new Error('This field name is ambiguous. Complete it in Fileclass.');
            await assertSavedBuffers(app, file);
            const path = target(file);
            const result = await read(() => api.setValue(path, info.name, value));
            // A rejected write may still have succeeded; never automatically resubmit it.
            if (!result.ok) throw new Error(result.message ?? 'Fileclass did not confirm the write.');
            target(file);
            for (let attempt = 0; attempt < 40; attempt++) {
              const saved = await inspect(file, path => api.getValue(path, info.name));
              if (JSON.stringify(saved) === JSON.stringify(value)) return;
              await pause();
            }
            throw new Error('Field write readback was not confirmed. Inspect the saved note before editing again.');
          },
        }, complete => { signal.removeEventListener('abort', abort); resolve(complete); });
        const abort = () => modal.close();
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) modal.close(); else modal.open();
      });
    },
  };
}

interface Completion {
  required(): Promise<{ info: FieldInfo; field: Field }[]>;
  choices(info: FieldInfo): Promise<{ label: string; value: string }[]>;
  save(info: FieldInfo, field: Field, value: unknown): Promise<void>;
}

class RequiredClippingModal extends Modal {
  private completed = false;
  private closed = false;
  private busy = false;
  private unsafe = false;
  constructor(app: App, private readonly file: TFile, private readonly provider: Completion,
    private readonly finish: (complete: boolean) => void) { super(app); }
  onOpen(): void { void this.render(); }
  private async render(): Promise<void> {
    this.setTitle('Complete required fields');
    this.contentEl.empty();
    this.contentEl.createEl('p', { text: `${this.file.path} is saved. Closing keeps the note and all saved values.` });
    const errorEl = this.contentEl.createEl('p', { attr: { role: 'status' } });
    try {
      const rows = await this.provider.required();
      if (this.closed) return;
      if (!rows.length) { this.completed = true; this.close(); return; }
      for (const { info, field } of rows) {
        const setting = new Setting(this.contentEl).setName(info.name);
        if (!info.isRoot || info.path || !['Input', 'Date', 'Number', 'Boolean', 'Select', 'Cycle', 'File', 'Multi', 'MultiFile', 'MultiInput'].includes(info.type)) {
          setting.setDesc('Complete this nested or unsupported field in Fileclass.');
          continue;
        }
        let draft: unknown = '';
        const choices = ['Select', 'Cycle', 'File', 'Multi', 'MultiFile'].includes(info.type) ? await this.provider.choices(info) : [];
        if (this.closed) return;
        if (['File', 'MultiFile'].includes(info.type)) {
          setting.setDesc('Fileclass choices may fall back to all files. Filtering and target membership are not verified. Check the destination before saving.');
        }
        if (['Select', 'Cycle', 'File'].includes(info.type)) {
          setting.addDropdown(dropdown => {
            dropdown.addOption('', 'Choose…');
            choices.forEach((choice, index) => dropdown.addOption(String(index + 1), choice.label));
            dropdown.onChange(value => { draft = value ? choices[Number(value) - 1].value : ''; });
          });
        } else if (info.type === 'Boolean') {
          setting.addDropdown(dropdown => dropdown.addOption('', 'Choose…').addOption('true', 'True').addOption('false', 'False')
            .onChange(value => { draft = value === '' ? '' : value === 'true'; }));
        } else if (['Multi', 'MultiFile'].includes(info.type)) {
          const selected = new Set<string>();
          for (const choice of choices) new Setting(this.contentEl).setName(choice.label)
            .addToggle(toggle => toggle.onChange(value => { if (value) selected.add(choice.value); else selected.delete(choice.value); draft = [...selected]; }));
        } else {
          setting.addText(text => text.onChange(value => {
            draft = info.type === 'Number' ? (value.trim() ? Number(value) : '')
              : info.type === 'MultiInput' ? value.split(',').map(value => value.trim()).filter(Boolean) : value;
          }));
          if (info.type === 'MultiInput') setting.setDesc('Separate values with commas.');
        }
        setting.addButton(button => button.setButtonText('Save').onClick(async () => {
          if (this.busy || this.unsafe || this.closed) return;
          if (missing(draft) || (typeof draft === 'number' && !Number.isFinite(draft))) { errorEl.setText('Enter a required value.'); return; }
          this.busy = true;
          button.setDisabled(true);
          try {
            await this.provider.save(info, field, draft);
            if (!this.closed) await this.render();
          } catch (error) {
            this.unsafe = true;
            errorEl.setText(`${error instanceof Error ? error.message : String(error)} The note and saved values were kept. Close and inspect them before retrying.`);
          } finally { this.busy = false; }
        }));
      }
    } catch (error) { if (!this.closed) errorEl.setText(`${error instanceof Error ? error.message : String(error)} The clipping was kept.`); }
  }
  onClose(): void { this.closed = true; this.contentEl.empty(); this.finish(this.completed); }
}
