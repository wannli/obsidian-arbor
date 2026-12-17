import { Menu, Modal, Notice, Setting, SuggestModal } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { relationshipActions, relationshipLabel } from './typed-notes.ts';
import { resolveNoteLink, typedNoteService } from './typed-note-service.ts';
import type { NoteChoice, NoteField, TypedNoteService } from './typed-note-service.ts';

import { errorMessage as errorText } from '../platform/async.ts';
import { TypeSuggest } from './type-suggest.ts';
import { renderFieldControls } from './field-controls.ts';
import { FieldAutosave } from './field-autosave.ts';
import { nativeNoteLink } from './native-note-links.ts';

/** Own every modal/picker for plugin-unload cleanup, including in-flight async continuations. */
export class TypedNoteUI {
  private modals = new Set<Modal>();
  private activeMenu?: Menu;
  private menuTurn = 0;
  constructor(
    private readonly app: App,
    private readonly getPlugin: () => unknown,
    private readonly clipping: () => string,
    readonly signal: AbortSignal,
    private readonly changed: () => void,
  ) {
    signal.addEventListener(
      'abort',
      () => {
        this.menuTurn++;
        this.activeMenu?.hide();
        for (const modal of this.modals) modal.close();
        this.modals.clear();
      },
      { once: true },
    );
  }
  show<T extends Modal>(modal: T): T {
    if (this.signal.aborted) return modal;
    const close = modal.onClose.bind(modal);
    modal.onClose = () => {
      this.modals.delete(modal);
      close();
    };
    this.modals.add(modal);
    modal.open();
    return modal;
  }
  notice(text: string): void {
    if (!this.signal.aborted) new Notice(`Arbor: ${text}`, 12000);
  }
  async service(): Promise<TypedNoteService> {
    return typedNoteService(this.app, this.getPlugin, this.clipping(), this.signal);
  }
  async edit(path: string): Promise<void> {
    try {
      const file = this.app.vault.getFileByPath(path);
      if (!file) throw new Error('The captured note was moved or deleted. Refresh the passage.');
      const service = await this.service();
      await service.assertCaptured(file);
      this.show(new CapturedNoteModal(this.app, this, service, file, this.changed));
    } catch (error) {
      this.notice(errorText(error));
    }
  }
  /** Small native action menu; the full editor remains available for less frequent edits. */
  async menu(path: string, anchor: HTMLElement): Promise<void> {
    const turn = ++this.menuTurn;
    this.activeMenu?.hide();
    try {
      const file = this.app.vault.getFileByPath(path);
      if (!file) throw new Error('The captured note was moved or deleted. Refresh the passage.');
      const service = await this.service();
      const fields = await service.fields(file),
        preset = await service.preset(file);
      if (turn !== this.menuTurn || this.signal.aborted || !anchor.isConnected) return;
      const check = () => {
        if (this.signal.aborted) throw new Error('Arbor was unloaded.');
        if (file.path !== path || this.app.vault.getFileByPath(path) !== file)
          throw new Error('The captured owner moved or changed. Reopen this action.');
        service.check();
      };
      const run = async (operation: () => Promise<unknown>) => {
        try {
          check();
          await operation();
        } catch (error) {
          this.notice(errorText(error));
        }
      };
      check();
      const menu = new Menu();
      this.activeMenu = menu;
      menu.onHide(() => {
        if (this.activeMenu === menu) this.activeMenu = undefined;
      });
      menu.addItem((item) =>
        item
          .setTitle('Change type…')
          .setIcon('tags')
          .onClick(() =>
            run(async () => {
              const primary = await service.primary(file);
              check();
              this.show(
                new CapturedTypePicker(this.app, service.classes, primary, (type) => {
                  if (type === primary) return;
                  void run(async () => {
                    const complete = await service.classify(file, type);
                    this.changed();
                    if (!complete)
                      this.notice('Required fields incomplete; saved type and values retained.');
                  });
                }),
              );
            }),
          ),
      );
      const actions = relationshipActions(
        fields.map((field) => field.info),
        preset,
      );
      const addRelationship = (info: NoteField['info']) => {
        const field = fields.find((field) => field.info === info)!;
        menu.addItem((item) =>
          item
            .setTitle(relationshipLabel(info.name) + '…')
            .setIcon('link')
            .onClick(() =>
              run(async () => {
                const choices = await service.choices(file, field);
                check();
                await this.chooseDestination(
                  service,
                  file,
                  field,
                  (choice) => {
                    void run(async () => {
                      if (
                        this.app.vault.getFileByPath(choice.file.path) !== choice.file ||
                        (choice.link &&
                          resolveNoteLink(this.app, choice.link, file.path) !== choice.file)
                      )
                        throw new Error(
                          'The destination moved or changed. Reopen this action. Any created note was kept.',
                        );
                      const link =
                        choice.link ??
                        this.app.fileManager.generateMarkdownLink(choice.file, file.path);
                      const save = () =>
                        run(async () => {
                          await service.relationship(
                            file,
                            field,
                            link,
                            field.info.type === 'File' && !!field.value ? 'replace' : 'add',
                            choice.file,
                          );
                          this.changed();
                        });
                      if (field.info.type === 'File' && field.value && field.value !== link)
                        this.show(
                          new ConfirmModal(
                            this.app,
                            `Replace ${relationshipLabel(info.name)}?`,
                            `Current: ${String(field.value)}\nNew: ${link}`,
                            'Replace link',
                            () => {
                              void save();
                            },
                          ),
                        );
                      else await save();
                    });
                  },
                  choices.values,
                );
              }),
            ),
        );
      };
      if (actions.foreground.length || actions.other.length) menu.addSeparator();
      actions.foreground.forEach(addRelationship);
      if (actions.foreground.length && actions.other.length) menu.addSeparator();
      actions.other.forEach(addRelationship);
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle('Edit details…')
          .setIcon('sliders-horizontal')
          .onClick(() => run(() => this.edit(path))),
      );
      const rect = anchor.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom }, anchor.ownerDocument);
    } catch (error) {
      if (turn === this.menuTurn) this.notice(errorText(error));
    }
  }
  async chooseDestination(
    service: TypedNoteService,
    owner: TFile,
    field: NoteField,
    choose: (choice: NoteChoice) => void,
    candidates: { label: string; value: string }[],
    valid = () => true,
  ): Promise<void> {
    if (!field.info.isRoot || field.info.path || !['File', 'MultiFile'].includes(field.info.type))
      throw new Error('Choose a supported named relationship on the captured note.');
    await service.assertCaptured(owner);
    const notes = await service.notes();
    if (!valid() || this.signal.aborted) return;
    const context = `${owner.basename} → ${relationshipLabel(field.info.name)}`;
    const rows = candidates.flatMap((candidate) => {
      const file = resolveNoteLink(this.app, candidate.value, owner.path);
      if (!file) return [];
      const known = notes.find((note) => note.file === file);
      return [
        {
          file,
          types: known?.types ?? [],
          aliases: known?.aliases ?? [],
          display: candidate.label,
          link: candidate.value,
        },
      ];
    });
    this.show(
      new NotePicker(this.app, context, rows, choose, (name) => {
        if (!valid() || this.signal.aborted) return;
        const finish = (choice: NoteChoice) => {
          this.changed();
          choose(choice);
        };
        this.show(
          name
            ? new CreateNoteTypePicker(this.app, this, service, owner, name, finish)
            : new CreateNoteModal(this.app, this, service, owner, context, finish),
        );
      }),
    );
  }
}

class CapturedTypePicker extends SuggestModal<string> {
  constructor(
    app: App,
    private readonly types: string[],
    private readonly primary: string,
    private readonly choose: (type: string) => void,
  ) {
    super(app);
    this.setPlaceholder('Change captured note type…');
  }
  getSuggestions(query: string): string[] {
    return this.types.filter((type) =>
      type.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    );
  }
  renderSuggestion(type: string, element: HTMLElement): void {
    element.setText(type === this.primary ? type + ' (current)' : type);
  }
  onChooseSuggestion(type: string): void {
    this.choose(type);
  }
}

class NotePicker extends SuggestModal<NoteChoice | 'create'> {
  constructor(
    app: App,
    context: string,
    private readonly choices: NoteChoice[],
    private readonly choose: (choice: NoteChoice) => void,
    private readonly create?: (name: string) => void,
  ) {
    super(app);
    this.setPlaceholder(`${context}: find destination by name or alias; creation is explicit.`);
  }
  getSuggestions(query: string): (NoteChoice | 'create')[] {
    const words = query.toLocaleLowerCase().trim().split(/\s+/u);
    return [
      ...this.choices.filter((note) =>
        words.every((word) =>
          [note.file.basename, note.file.path, note.display ?? '', ...note.aliases].some((text) =>
            text.toLocaleLowerCase().includes(word),
          ),
        ),
      ),
      ...(this.create ? ['create' as const] : []),
    ];
  }
  renderSuggestion(choice: NoteChoice | 'create', element: HTMLElement): void {
    if (choice === 'create') {
      const name = this.inputEl.value.trim();
      element.createEl('div', {
        text: name ? `Create “${name}”…` : 'Create new typed note…',
      });
      return;
    }
    element.createEl('div', {
      text: `${choice.display ?? choice.file.basename} · ${choice.types.join(', ') || 'No recognised Fileclass'}`,
    });
    element.createEl('small', {
      text: `${choice.file.path}${choice.aliases.length ? ` — ${choice.aliases.join(', ')}` : ''}`,
    });
  }
  onChooseSuggestion(choice: NoteChoice | 'create'): void {
    if (choice === 'create') this.create?.(this.inputEl.value.trim());
    else this.choose(choice);
  }
}

class CreateNoteTypePicker extends SuggestModal<string> {
  private busy = false;
  constructor(
    app: App,
    private readonly ui: TypedNoteUI,
    private readonly service: TypedNoteService,
    private readonly owner: TFile,
    private readonly name: string,
    private readonly finish: (choice: NoteChoice) => void,
  ) {
    super(app);
    this.setPlaceholder(`Create “${name}”: choose a type…`);
  }
  getSuggestions(query: string): string[] {
    return this.service.classes.filter((type) =>
      type.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    );
  }
  renderSuggestion(type: string, element: HTMLElement): void {
    element.setText(type);
  }
  async onChooseSuggestion(type: string): Promise<void> {
    if (this.busy || this.ui.signal.aborted) return;
    // Selection explicitly creates once; never retry an uncertain write in this picker.
    this.busy = true;
    try {
      const result = await this.service.create(this.owner, this.name, type);
      this.ui.notice(
        `Note creation ${result.outcome}${result.file ? ` — ${result.file.path}` : ''}. ${result.message ?? 'Closing required fields keeps saved values.'}`,
      );
      if (result.outcome !== 'uncertain' && result.file && !this.ui.signal.aborted)
        this.finish({ file: result.file, types: [type], aliases: [] });
    } catch (error) {
      this.ui.notice(`${errorText(error)} Close and inspect files before retrying.`);
    }
  }
}

class CreateNoteModal extends Modal {
  private closed = false;
  private busy = false;
  constructor(
    app: App,
    private readonly ui: TypedNoteUI,
    private readonly service: TypedNoteService,
    private readonly owner: TFile,
    private readonly context: string,
    private readonly finish: (choice: NoteChoice) => void,
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle('Create relationship destination');
    this.contentEl.createEl('p', { text: `Captured owner and relationship: ${this.context}` });
    let name = '',
      type = '';
    new Setting(this.contentEl).setName('Fileclass').addDropdown((dropdown) => {
      dropdown.addOption('', 'Choose a type…');
      this.service.classes.forEach((name) => dropdown.addOption(name, name));
      dropdown.onChange((value) => {
        type = value;
      });
    });
    new Setting(this.contentEl).setName('Name').addText((text) =>
      text.onChange((value) => {
        name = value;
      }),
    );
    const status = this.contentEl.createEl('p', {
      attr: { role: 'status', 'aria-live': 'polite' },
    });
    new Setting(this.contentEl).addButton((button) =>
      button
        .setButtonText('Create note')
        .setCta()
        .onClick(async () => {
          if (this.busy || this.closed || this.ui.signal.aborted) return;
          if (!type || !name.trim()) {
            status.setText('Choose a type and name before creating.');
            return;
          }
          this.busy = true;
          button.setDisabled(true);
          try {
            const result = await this.service.create(this.owner, name, type);
            this.ui.notice(
              `Note creation ${result.outcome}${result.file ? ` — ${result.file.path}` : ''}. ${result.message ?? 'Closing required fields keeps saved values.'}`,
            );
            if (result.outcome === 'uncertain' || !result.file) {
              status.setText(
                result.message ?? 'Creation uncertain. Inspect saved files before retrying.',
              );
              return;
            }
            if (!this.closed && !this.ui.signal.aborted) {
              this.close();
              this.finish({ file: result.file, types: [type], aliases: [] });
            }
          } catch (error) {
            status.setText(`${errorText(error)} Close and inspect files before retrying.`);
          }
          // Never enable another creation after an attempted write. A new deliberate flow is required.
        }),
    );
  }
  onClose(): void {
    this.closed = true;
    this.contentEl.empty();
  }
}

class CapturedNoteModal extends Modal {
  private closed = false;
  private busy = false;
  private unsafe = false;
  private choosing = false;
  private typeSuggest?: TypeSuggest;
  private readonly autosave: FieldAutosave;
  constructor(
    app: App,
    private readonly ui: TypedNoteUI,
    private readonly service: TypedNoteService,
    private readonly file: TFile,
    private readonly changed: () => void,
  ) {
    super(app);
    const ownerPath = this.file.path;
    this.autosave = new FieldAutosave(
      async (field, value) => {
        if (this.file.path !== ownerPath || this.app.vault.getFileByPath(ownerPath) !== this.file)
          throw new Error('The captured owner moved or changed. Reopen the editor.');
        await this.service.save(this.file, field, value);
        this.changed();
      },
      (error) => this.fail(error),
      () => !this.ui.signal.aborted && !this.unsafe,
    );
    this.ui.signal.addEventListener('abort', () => this.autosave.cancel(), { once: true });
  }
  private disableControls(): void {
    for (const control of this.contentEl.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLButtonElement
    >('input,select,button'))
      control.disabled = true;
  }
  private fail(error: unknown): void {
    this.unsafe = true;
    this.disableControls();
    const message = `${errorText(error)} Saved values were kept. Close and inspect the note before retrying.`;
    this.contentEl.querySelector<HTMLElement>('[role="status"]')?.setText(message);
    if (this.closed) this.ui.notice(message);
  }
  onOpen(): void {
    void this.render();
  }
  private async render(focus = 'type'): Promise<void> {
    this.typeSuggest?.close();
    this.setTitle(this.file.basename);
    this.contentEl.classList.add('arbor-captured-note');
    this.contentEl.empty();
    const status = this.contentEl.createEl('div', {
      attr: { role: 'status', 'aria-live': 'polite' },
    });
    const run = async (operation: () => Promise<unknown>, nextFocus = 'type') => {
      if (this.busy || this.unsafe || this.closed || this.ui.signal.aborted) return;
      for (const input of this.contentEl.querySelectorAll<HTMLInputElement>('input'))
        if (!input.reportValidity()) return;
      this.busy = true;
      this.disableControls();
      try {
        if (!(await this.autosave.flush())) return;
        await operation();
        this.changed();
        if (!this.closed) await this.render(nextFocus);
      } catch (error) {
        this.fail(error);
      } finally {
        this.busy = false;
      }
    };
    try {
      const fields = await this.service.fields(this.file),
        preset = await this.service.preset(this.file),
        primary = await this.service.primary(this.file);
      if (this.closed || this.ui.signal.aborted) return;
      new Setting(this.contentEl).setName('Type').addText((text) => {
        text.setValue(primary).setPlaceholder('Search types…');
        text.inputEl.dataset.arborType = '';
        text.inputEl.dataset.arborFocus = 'type';
        text.inputEl.setAttribute('aria-label', 'Type');
        this.typeSuggest = new TypeSuggest(
          this.app,
          text.inputEl,
          [primary, ...this.service.classes.filter((name) => name !== primary)].filter(Boolean),
          (value) => {
            if (value === primary) return;
            void run(async () => {
              const complete = await this.service.classify(this.file, value);
              if (!complete)
                this.ui.notice('Required fields incomplete; saved type and values retained.');
            });
          },
        );
      });
      const actions = relationshipActions(
        fields.map((row) => row.info),
        preset,
      );
      if (actions.foreground.length || actions.other.length) {
        const relationships = new Setting(this.contentEl).setName('Relationships');
        for (const info of [...actions.foreground, ...actions.other]) {
          const name = info.name;
          const field = fields.find((row) => row.info === info)!;
          relationships.addButton((button) => {
            button.buttonEl.dataset.arborRelationship = name;
            button.buttonEl.dataset.arborFocus = 'relationship:' + name;
            button.setButtonText(relationshipLabel(name)).onClick(async () => {
              if (
                this.busy ||
                this.unsafe ||
                this.closed ||
                this.choosing ||
                this.ui.signal.aborted
              )
                return;
              this.choosing = true;
              try {
                const ownerPath = this.file.path;
                const choices = await this.service.choices(this.file, field);
                if (this.closed || this.ui.signal.aborted) return;
                await this.ui.chooseDestination(
                  this.service,
                  this.file,
                  field,
                  (choice) => {
                    if (this.closed || this.ui.signal.aborted) return;
                    if (
                      this.file.path !== ownerPath ||
                      this.app.vault.getFileByPath(choice.file.path) !== choice.file ||
                      (choice.link &&
                        resolveNoteLink(this.app, choice.link, this.file.path) !== choice.file)
                    ) {
                      status.setText(
                        'The relationship owner or destination moved or changed. Reopen this action. Any created note was kept.',
                      );
                      return;
                    }
                    const link =
                      choice.link ??
                      this.app.fileManager.generateMarkdownLink(choice.file, this.file.path);
                    const save = () => {
                      void run(
                        () =>
                          this.service.relationship(
                            this.file,
                            field,
                            link,
                            field.info.type === 'File' && !!field.value ? 'replace' : 'add',
                            choice.file,
                          ),
                        'relationship:' + name,
                      );
                    };
                    if (field.info.type === 'File' && field.value && field.value !== link)
                      this.ui.show(
                        new ConfirmModal(
                          this.app,
                          `Replace ${relationshipLabel(name)}?`,
                          `Current: ${String(field.value)}\nNew: ${link}`,
                          'Replace link',
                          save,
                        ),
                      );
                    else save();
                  },
                  choices.values,
                  () => !this.closed,
                );
              } catch (error) {
                if (!this.closed) status.setText(errorText(error));
              } finally {
                this.choosing = false;
              }
            });
          });
        }
      }
      const saved = this.contentEl.createEl('div');
      saved.className = 'arbor-saved-relationships';
      for (const field of fields.filter(
        (row) => ['File', 'MultiFile'].includes(row.info.type) && row.info.isRoot && !row.info.path,
      )) {
        const values = Array.isArray(field.value)
          ? field.value
          : typeof field.value === 'string' && field.value
            ? [field.value]
            : [];
        for (const value of values)
          if (typeof value === 'string') {
            const destination = resolveNoteLink(this.app, value, this.file.path);
            const name =
              destination?.basename ??
              nativeNoteLink(value)?.path.replace(/.*\//u, '').replace(/\.md$/iu, '') ??
              value;
            const label = `${relationshipLabel(field.info.name).toLocaleLowerCase()} ${name}`;
            const chip = saved.createEl('span', { attr: { role: 'group', 'aria-label': label } });
            chip.className = 'arbor-relationship-chip';
            chip.dataset.relationship = field.info.name;
            chip.dataset.relationshipValue = value;
            chip.createEl('span', { text: label });
            const remove = chip.createEl('button', {
              text: '×',
              attr: { type: 'button', 'aria-label': `Remove ${label}`, title: `Remove ${label}` },
            });
            remove.className = 'arbor-relationship-remove';
            remove.addEventListener('click', () => {
              if (this.busy || this.unsafe || this.closed || this.ui.signal.aborted) return;
              this.ui.show(
                new ConfirmModal(this.app, 'Remove relationship?', label, 'Remove link', () => {
                  void run(
                    () => this.service.relationship(this.file, field, value, 'remove'),
                    'relationship:' + field.info.name,
                  );
                }),
              );
            });
          }
      }
      await renderFieldControls(
        this.contentEl,
        fields,
        this.service,
        this.file,
        (field, value) => {
          this.autosave.schedule(field, value);
        },
        () => {
          void this.autosave.flush();
        },
        () => !this.closed && !this.ui.signal.aborted,
      );
      if (!this.closed && !this.ui.signal.aborted) {
        const target = [...this.contentEl.querySelectorAll<HTMLElement>('[data-arbor-focus]')].find(
          (el) => el.dataset.arborFocus === focus,
        );
        // Mobile autofocus opens the soft keyboard and anchored type suggestions over the form.
        // Let the reader choose a field first; preserve keyboard-first focus on desktop.
        if (!(
          focus === 'type' && this.contentEl.ownerDocument.body.classList.contains('is-mobile')
        ))
          target?.focus();
      }
    } catch (error) {
      if (!this.closed) status.setText(errorText(error));
    }
  }
  onClose(): void {
    this.closed = true;
    this.typeSuggest?.close();
    void this.autosave.flush();
    this.contentEl.empty();
  }
}

class ConfirmModal extends Modal {
  constructor(
    app: App,
    private readonly heading: string,
    private readonly message: string,
    private readonly action: string,
    private readonly yes: () => void,
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle(this.heading);
    this.contentEl.createEl('p', { text: this.message });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()))
      .addButton((button) =>
        button.setButtonText(this.action).onClick(() => {
          this.close();
          this.yes();
        }),
      );
  }
  onClose(): void {
    this.contentEl.empty();
  }
}
