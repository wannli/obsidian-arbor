import { Setting } from 'obsidian';
import type { TFile } from 'obsidian';
import { relationshipLabel } from './typed-notes.ts';
import type { NoteField, TypedNoteService } from './typed-note-service.ts';

/** Inline non-relationship fields, using Fileclass's choices and the caller's guarded save path. */
export async function renderFieldControls(
  container: HTMLElement,
  fields: readonly NoteField[],
  service: TypedNoteService,
  file: TFile,
  save: (field: NoteField, value: unknown) => void,
  valid: () => boolean,
): Promise<void> {
  for (const field of fields.filter((row) => !['File', 'MultiFile'].includes(row.info.type))) {
    const { info } = field;
    const row = new Setting(container).setName(relationshipLabel(info.name));
    if (
      !info.isRoot ||
      info.path ||
      fields.filter((row) => row.info.name === info.name).length !== 1 ||
      !['Input', 'Date', 'Number', 'Boolean', 'Select', 'Cycle', 'Multi', 'MultiInput'].includes(
        info.type,
      )
    ) {
      row.setDesc('Edit this field in Fileclass.');
      continue;
    }
    let draft = field.value;
    if (['Select', 'Cycle', 'Multi'].includes(info.type)) {
      const choices = await service.choices(file, field);
      if (!valid()) return;
      if (info.type === 'Multi') {
        const selected = new Set(Array.isArray(field.value) ? (field.value as string[]) : []);
        for (const choice of choices.values)
          new Setting(container).setName(choice.label).addToggle((toggle) =>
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
    } else if (info.type === 'Boolean') {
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
    } else
      row.addText((text) => {
        text.inputEl.dataset.arborFocus = 'field:' + info.name;
        text.inputEl.setAttribute('aria-label', relationshipLabel(info.name));
        text
          .setValue(Array.isArray(draft) ? draft.join(', ') : draft == null ? '' : String(draft))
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
          });
      });
    row.addButton((button) => {
      button.setButtonText('Save').onClick(() => {
        if (valid()) save(field, draft);
      });
      button.buttonEl.dataset.arborFocus = 'save:' + info.name;
    });
  }
}
