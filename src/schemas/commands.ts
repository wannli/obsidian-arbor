import { notify } from '../platform/notice.ts';
import { TFolder } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import type { App, Plugin } from 'obsidian';
import { suppliedSchemas } from './bundle.ts';
import { loadSuppliedSchemas } from './loading.ts';
import type { SchemaEnvironment } from './loading.ts';
import { SchemaResults } from './modals.ts';

export class SchemaCommands {
  private loading = false;
  private resultModal?: SchemaResults;

  constructor(
    private readonly app: App,
    private readonly getFileclass: () => unknown,
    private readonly signal: AbortSignal,
  ) {}

  register(plugin: Plugin): void {
    plugin.addCommand({
      id: 'load-supplied-schemas',
      name: 'Load supplied Fileclass schemas',
      callback: () => this.loadSchemas(),
    });
  }

  dispose(): void {
    this.resultModal?.close();
  }

  async loadSchemas(): Promise<void> {
    if (this.loading || this.signal.aborted) return;
    this.loading = true;
    const environment: SchemaEnvironment = {
      getFileclass: this.getFileclass,
      vault: {
        read: async (path) => {
          const file = this.app.vault.getFileByPath(path);
          if (!file) throw new Error('The saved Base is unavailable.');
          return this.app.vault.read(file);
        },
        kind: async (path) => {
          const entry = this.app.vault.getAbstractFileByPath(path);
          return entry ? (entry instanceof TFolder ? 'folder' : 'file') : null;
        },
        createFolder: async (path) => {
          await this.app.vault.createFolder(path);
        },
        create: async (path, markdown) => {
          await this.app.vault.create(path, markdown);
        },
      },
    };
    const notice = notify('loading supplied schemas…', 0);
    try {
      const report = await loadSuppliedSchemas(environment, suppliedSchemas(), this.signal, true);
      if (!this.signal.aborted) {
        this.resultModal?.close();
        const modal = new SchemaResults(this.app, report, () => {
          if (this.resultModal === modal) this.resultModal = undefined;
        });
        this.resultModal = modal;
        modal.open();
      }
    } catch (error) {
      if (!this.signal.aborted) notify(`${errorMessage(error)}`);
    } finally {
      notice.hide();
      this.loading = false;
    }
  }
}
