import { Modal, Notice, Setting, SuggestModal } from 'obsidian';
import type { App, TFile } from 'obsidian';
import type { ClippingSelection } from './selection.ts';
import { relationshipActions, relationshipLabel } from './typed-notes.ts';
import { resolveNoteLink, typedNoteService } from './typed-note-service.ts';
import type { NoteChoice, TypedNoteService } from './typed-note-service.ts';

import { errorMessage as errorText } from '../platform/async.ts';

/** Own every modal/picker for plugin-unload cleanup, including in-flight async continuations. */
export class TypedNoteUI {
  private modals = new Set<Modal>();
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
      this.show(new CapturedNoteModal(this.app, this, service, file, this.changed));
    } catch (error) {
      this.notice(errorText(error));
    }
  }
  async link(
    source: TFile,
    selection: ClippingSelection,
    guard: () => void,
    defaultLink: boolean,
  ): Promise<void> {
    try {
      const service = await this.service();
      this.show(
        new LinkPassageModal(
          this.app,
          this,
          service,
          source,
          selection,
          guard,
          defaultLink,
          this.changed,
        ),
      );
    } catch (error) {
      this.notice(errorText(error));
    }
  }
  async choose(
    service: TypedNoteService,
    source: TFile,
    choose: (choice: NoteChoice) => void,
    candidates?: { label: string; value: string }[],
    canCreate = true,
    valid = () => true,
  ): Promise<void> {
    const notes = await service.notes();
    if (!valid() || this.signal.aborted) return;
    const rows = candidates
      ? candidates.flatMap((candidate) => {
          const file = resolveNoteLink(this.app, candidate.value, source.path);
          if (!file) return [];
          const known = notes.find((note) => note.file === file);
          // Relationship candidates come from Fileclass, including its untyped candidates.
          return [
            {
              file,
              types: known?.types ?? [],
              aliases: known?.aliases ?? [],
              display: candidate.label,
              link: candidate.value,
            },
          ];
        })
      : notes;
    this.show(
      new NotePicker(
        this.app,
        rows,
        choose,
        canCreate
          ? () => {
              if (!valid() || this.signal.aborted) return;
              this.show(
                new CreateNoteModal(this.app, this, service, source, (choice) => {
                  this.changed();
                  choose(choice);
                }),
              );
            }
          : undefined,
      ),
    );
  }
}

class NotePicker extends SuggestModal<NoteChoice | 'create'> {
  constructor(
    app: App,
    private readonly choices: NoteChoice[],
    private readonly choose: (choice: NoteChoice) => void,
    private readonly create?: () => void,
  ) {
    super(app);
    this.setPlaceholder('Find by name or alias; type is shown. Creation is explicit.');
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
      element.createEl('div', { text: 'Create new typed note…' });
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
    if (choice === 'create') this.create?.();
    else this.choose(choice);
  }
}

class CreateNoteModal extends Modal {
  private closed = false;
  private busy = false;
  constructor(
    app: App,
    private readonly ui: TypedNoteUI,
    private readonly service: TypedNoteService,
    private readonly source: TFile,
    private readonly finish: (choice: NoteChoice) => void,
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle('Create typed note');
    let name = '',
      type = '';
    this.contentEl.createEl('p', {
      text: 'Choose the type explicitly. Base filters do not declare a creation type. The new note uses Obsidian’s new-note folder. No template or inferred defaults are applied.',
    });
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
            const result = await this.service.create(this.source, name, type);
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

class LinkPassageModal extends Modal {
  private closed = false;
  private busy = false;
  constructor(
    app: App,
    private readonly ui: TypedNoteUI,
    private readonly service: TypedNoteService,
    private readonly source: TFile,
    private readonly passageSelection: ClippingSelection,
    private readonly guard: () => void,
    private linkSource: boolean,
    private readonly changed: () => void,
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle('Link or create note');
    this.contentEl.createEl('p', {
      text: 'Existing notes keep their body, properties and origin. Source linking is a separate write after choosing or creating the destination.',
    });
    new Setting(this.contentEl)
      .setName('Link this passage in the source')
      .setDesc(
        'Adds a native footnote, a quotation snapshot and a paragraph reference without replacing selected words.',
      )
      .addToggle((toggle) =>
        toggle.setValue(this.linkSource).onChange((value) => {
          this.linkSource = value;
        }),
      );
    const status = this.contentEl.createEl('p', {
      attr: { role: 'status', 'aria-live': 'polite' },
    });
    new Setting(this.contentEl).addButton((button) =>
      button.setButtonText('Find or create note…').onClick(async () => {
        if (this.closed || this.busy) return;
        try {
          await this.ui.choose(
            this.service,
            this.source,
            (choice) => {
              void (async () => {
                if (this.closed || this.ui.signal.aborted || this.busy) return;
                this.busy = true;
                button.setDisabled(true);
                try {
                  this.service.check();
                  if (this.app.vault.getFileByPath(choice.file.path) !== choice.file)
                    throw new Error('The destination was deleted or replaced.');
                  await this.service.verifyDestination(choice.file);
                  if (this.closed || this.ui.signal.aborted) return;
                  if (this.linkSource) {
                    await this.service.linkPassage(
                      this.source,
                      choice.file,
                      this.passageSelection,
                      this.guard,
                    );
                    this.ui.notice(
                      `Source reference saved — ${this.source.path}. Destination retained — ${choice.file.path}.`,
                    );
                    this.changed();
                  } else
                    this.ui.notice(
                      `Destination selected — ${choice.file.path}. No source reference was requested; the selection has no durable association.`,
                    );
                  this.close();
                } catch (error) {
                  const message = `${errorText(error)} Destination and successful source writes were kept. Inspect before retrying.`;
                  status.setText(message);
                  if (this.closed) this.ui.notice(message);
                }
              })();
            },
            undefined,
            true,
            () => !this.closed,
          );
        } catch (error) {
          status.setText(errorText(error));
        }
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
  constructor(
    app: App,
    private readonly ui: TypedNoteUI,
    private readonly service: TypedNoteService,
    private readonly file: TFile,
    private readonly changed: () => void,
  ) {
    super(app);
  }
  onOpen(): void {
    void this.render();
  }
  private async render(): Promise<void> {
    this.setTitle(this.file.basename);
    this.contentEl.empty();
    const status = this.contentEl.createEl('p', {
      attr: { role: 'status', 'aria-live': 'polite' },
    });
    const run = async (operation: () => Promise<unknown>) => {
      if (this.busy || this.unsafe || this.closed || this.ui.signal.aborted) return;
      this.busy = true;
      try {
        await operation();
        this.changed();
        if (!this.closed) await this.render();
      } catch (error) {
        this.unsafe = true;
        const message = `${errorText(error)} Saved values were kept. Close and inspect the note before retrying.`;
        status.setText(message);
        if (this.closed) this.ui.notice(message);
      } finally {
        this.busy = false;
      }
    };
    try {
      const fields = await this.service.fields(this.file),
        preset = await this.service.preset(this.file);
      if (this.closed) return;
      new Setting(this.contentEl).addButton((button) =>
        button.setButtonText('Open note').onClick(() => {
          void this.app.workspace.getLeaf(false).openFile(this.file);
          this.close();
        }),
      );
      let semantic = '';
      new Setting(this.contentEl)
        .setName('Classify captured note')
        .setDesc(
          'Keeps clipping membership, quotation and origin. Conflicting fields or global-primary bindings block classification.',
        )
        .addDropdown((dropdown) => {
          dropdown.addOption('', 'Choose a semantic type…');
          this.service.classes.forEach((name) => dropdown.addOption(name, name));
          dropdown.onChange((value) => {
            semantic = value;
          });
        })
        .addButton((button) =>
          button.setButtonText('Classify').onClick(() => {
            if (!semantic) {
              status.setText('Choose a semantic Fileclass.');
              return;
            }
            void run(async () => {
              const complete = await this.service.classify(this.file, semantic);
              this.ui.notice(
                `Classification recognised. Required fields ${complete ? 'complete' : 'incomplete; saved note and values retained'}.`,
              );
            });
          }),
        );
      const actions = relationshipActions(
        fields.map((row) => row.info),
        preset,
      );
      const relationshipGroup = (title: string, infos: typeof actions.foreground) => {
        if (!infos.length) return;
        let name = '';
        new Setting(this.contentEl)
          .setName(title)
          .addDropdown((dropdown) => {
            dropdown.addOption('', 'Choose a field…');
            infos.forEach((info) => dropdown.addOption(info.name, relationshipLabel(info.name)));
            dropdown.onChange((value) => {
              name = value;
            });
          })
          .addButton((button) =>
            button.setButtonText('Find or create destination…').onClick(async () => {
              if (this.busy || this.unsafe || this.closed) return;
              const field = fields.find(
                (row) => row.info.name === name && row.info.isRoot && !row.info.path,
              );
              if (!field) {
                status.setText('Choose a relationship field.');
                return;
              }
              try {
                const ownerPath = this.file.path;
                const choices = await this.service.choices(this.file, field);
                if (this.closed || this.ui.signal.aborted) return;
                const proceed = () => {
                  if (this.closed || this.ui.signal.aborted) return;
                  void this.ui
                    .choose(
                      this.service,
                      this.file,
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
                          void run(() =>
                            this.service.relationship(
                              this.file,
                              field,
                              link,
                              field.info.type === 'File' && !!field.value ? 'replace' : 'add',
                              choice.file,
                            ),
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
                      true,
                      () => !this.closed,
                    )
                    .catch((error) => {
                      if (!this.closed) status.setText(errorText(error));
                    });
                };
                // API v1 cannot distinguish Base success from fallback. Make that limitation actionable.
                this.ui.show(
                  new ConfirmModal(
                    this.app,
                    'Relationship destinations',
                    `${choices.warning} Newly created destinations use an explicit type and are not proven to match the Base.`,
                    'I will check the destination',
                    proceed,
                  ),
                );
              } catch (error) {
                status.setText(errorText(error));
              }
            }),
          );
      };
      relationshipGroup('Add relationship…', actions.foreground);
      relationshipGroup('Other relationships…', actions.other);
      for (const field of fields.filter(
        (row) => ['File', 'MultiFile'].includes(row.info.type) && row.info.isRoot && !row.info.path,
      )) {
        const values = Array.isArray(field.value)
          ? field.value
          : typeof field.value === 'string' && field.value
            ? [field.value]
            : [];
        for (const value of values)
          if (typeof value === 'string')
            new Setting(this.contentEl)
              .setName(`${relationshipLabel(field.info.name)}: ${value}`)
              .addButton((button) =>
                button.setButtonText('Remove').onClick(() => {
                  this.ui.show(
                    new ConfirmModal(this.app, 'Remove relationship?', value, 'Remove link', () => {
                      void run(() => this.service.relationship(this.file, field, value, 'remove'));
                    }),
                  );
                }),
              );
      }
      new Setting(this.contentEl).setName('Other fields…').addButton((button) =>
        button.setButtonText('Other fields…').onClick(() => {
          this.ui.show(
            new OtherFieldsModal(this.app, this.ui, this.service, this.file, this.changed),
          );
        }),
      );
      this.contentEl.createEl('p', {
        text: 'Add or configure relationship definitions in Fileclass. Presets order actions only; every saved relationship is shown.',
      });
    } catch (error) {
      if (!this.closed) status.setText(errorText(error));
    }
  }
  onClose(): void {
    this.closed = true;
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

class OtherFieldsModal extends Modal {
  private closed = false;
  private busy = false;
  private unsafe = false;
  constructor(
    app: App,
    private readonly ui: TypedNoteUI,
    private readonly service: TypedNoteService,
    private readonly file: TFile,
    private readonly changed: () => void,
  ) {
    super(app);
  }
  onOpen(): void {
    void this.render();
  }
  private async render(): Promise<void> {
    this.setTitle('Other fields');
    this.contentEl.empty();
    this.contentEl.createEl('p', {
      text: 'Each Save uses Fileclass validation. Closing keeps every successful write. Nested and unsupported fields must be edited in Fileclass.',
    });
    const status = this.contentEl.createEl('p', { attr: { role: 'status' } });
    try {
      const fields = await this.service.fields(this.file);
      if (this.closed) return;
      for (const field of fields.filter((row) => !['File', 'MultiFile'].includes(row.info.type))) {
        const { info } = field;
        const row = new Setting(this.contentEl).setName(relationshipLabel(info.name));
        if (
          !info.isRoot ||
          info.path ||
          fields.filter((row) => row.info.name === info.name).length !== 1 ||
          ![
            'Input',
            'Date',
            'Number',
            'Boolean',
            'Select',
            'Cycle',
            'Multi',
            'MultiInput',
          ].includes(info.type)
        ) {
          row.setDesc('Edit this field in Fileclass.');
          continue;
        }
        let draft = field.value;
        if (['Select', 'Cycle', 'Multi'].includes(info.type)) {
          const choices = await this.service.choices(this.file, field);
          if (this.closed) return;
          if (info.type === 'Multi') {
            const selected = new Set(Array.isArray(field.value) ? (field.value as string[]) : []);
            for (const choice of choices.values)
              new Setting(this.contentEl).setName(choice.label).addToggle((toggle) =>
                toggle.setValue(selected.has(choice.value)).onChange((on) => {
                  if (on) selected.add(choice.value);
                  else selected.delete(choice.value);
                  draft = [...selected];
                }),
              );
          } else
            row.addDropdown((dropdown) => {
              dropdown.addOption('', 'Choose…');
              choices.values.forEach((choice) => dropdown.addOption(choice.value, choice.label));
              dropdown.setValue(typeof draft === 'string' ? draft : '').onChange((value) => {
                draft = value;
              });
            });
        } else if (info.type === 'Boolean')
          row.addDropdown((dropdown) =>
            dropdown
              .addOption('', 'Unset')
              .addOption('true', 'True')
              .addOption('false', 'False')
              .setValue(draft === true ? 'true' : draft === false ? 'false' : '')
              .onChange((value) => {
                draft = value === '' ? null : value === 'true';
              }),
          );
        else
          row.addText((text) =>
            text
              .setValue(
                Array.isArray(draft) ? draft.join(', ') : draft == null ? '' : String(draft),
              )
              .onChange((value) => {
                draft =
                  info.type === 'Number'
                    ? value.trim()
                      ? Number(value)
                      : null
                    : info.type === 'MultiInput'
                      ? value
                          .split(',')
                          .map((v) => v.trim())
                          .filter(Boolean)
                      : value;
              }),
          );
        row.addButton((button) =>
          button.setButtonText('Save').onClick(async () => {
            if (this.closed || this.busy || this.unsafe || this.ui.signal.aborted) return;
            this.busy = true;
            button.setDisabled(true);
            try {
              await this.service.save(this.file, field, draft);
              this.changed();
              if (!this.closed) await this.render();
            } catch (error) {
              this.unsafe = true;
              status.setText(
                `${errorText(error)} Saved values were kept. Close and inspect before retrying.`,
              );
            } finally {
              this.busy = false;
            }
          }),
        );
      }
    } catch (error) {
      if (!this.closed) status.setText(errorText(error));
    }
  }
  onClose(): void {
    this.closed = true;
    this.contentEl.empty();
  }
}
