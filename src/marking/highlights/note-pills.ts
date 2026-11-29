export interface PillNote {
  path: string;
  name: string;
  type: string;
  relationships: {
    name: string;
    label: string;
    links: { text: string; path?: string; link: string }[];
  }[];
}
export interface NotePillProvider {
  note(path: string): PillNote | undefined;
  open(path: string, newTab: boolean): void;
  edit(path: string): void;
}

export const notePillTheme = {
  '.arbor-note-pills': {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25em',
    margin: '0.3em 0 0.65em',
    maxWidth: '100%',
    whiteSpace: 'normal',
    userSelect: 'none',
    fontFamily: 'var(--font-interface)',
    fontSize: 'var(--font-ui-small)',
  },
  '.arbor-note-group': { display: 'flex', flexDirection: 'column', gap: '0.2em', minWidth: '0' },
  '.arbor-note-row': {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: '0.25em 0.5em',
    minWidth: '0',
  },
  'a.arbor-note-pill': {
    display: 'inline-block',
    maxWidth: '100%',
    boxSizing: 'border-box',
    backgroundColor: 'var(--tag-background)',
    border: 'var(--tag-border-width, 0px) solid var(--tag-border-color)',
    borderRadius: 'var(--tag-radius, 1em)',
    color: 'var(--tag-color)',
    fontSize: 'var(--tag-size, 1em)',
    fontWeight: 'var(--tag-weight)',
    textDecoration: 'var(--tag-decoration, none)',
    padding: 'var(--tag-padding-y, 0.15em) var(--tag-padding-x, 0.6em)',
    overflowWrap: 'anywhere',
    whiteSpace: 'normal',
    cursor: 'pointer',
  },
  'a.arbor-note-pill:hover': {
    backgroundColor: 'var(--tag-background-hover)',
    color: 'var(--tag-color-hover)',
  },
  '.arbor-note-pill:focus-visible, .arbor-note-edit:focus-visible': {
    outline: '2px solid var(--interactive-accent)',
    outlineOffset: '2px',
  },
  '.arbor-note-relations': {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.2em',
    paddingInlineStart: '1em',
    minWidth: '0',
  },
  '.arbor-relationship-label, .arbor-note-type': {
    color: 'var(--text-muted)',
    fontSize: 'var(--font-ui-smaller)',
    overflowWrap: 'anywhere',
  },
  '.arbor-note-edit': {
    fontSize: 'var(--font-ui-smaller)',
    padding: '0.1em 0.4em',
    height: 'auto',
    whiteSpace: 'normal',
  },
};
const kebab = (name: string) => name.replace(/[A-Z]/gu, (letter) => '-' + letter.toLowerCase());
export const notePillCss = Object.entries(notePillTheme)
  .map(
    ([selector, rules]) =>
      `${selector}{${Object.entries(rules)
        .map(([name, value]) => `${kebab(name)}:${value}`)
        .join(';')}}`,
  )
  .join('\n');

/** Presentation only: values belong to the captured note, never to an article association store. */
export function renderNotePills(
  doc: Document,
  paths: readonly string[],
  provider: NotePillProvider,
): HTMLElement {
  const root = doc.createElement('div');
  root.className = 'arbor-note-pills';
  root.dataset.arborDecoration = 'notes';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Passage notes');
  const link = (parent: HTMLElement, text: string, path?: string) => {
    const pill = doc.createElement('a');
    pill.className = 'arbor-note-pill';
    pill.textContent = text;
    if (path) {
      pill.setAttribute('href', path);
      pill.setAttribute('role', 'link');
      pill.tabIndex = 0;
      const activate = (event: MouseEvent | KeyboardEvent) => {
        if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Enter') return;
        const selection = doc.getSelection();
        if (selection && !selection.isCollapsed) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        provider.open(path, event.ctrlKey || event.metaKey || event.shiftKey);
      };
      pill.addEventListener('click', activate);
      pill.addEventListener('keydown', activate);
    } else {
      pill.title = 'Unresolved saved relationship; inspect this link in the captured note';
      pill.classList.add('is-unresolved');
    }
    parent.append(pill);
  };
  for (const path of new Set(paths)) {
    const note = provider.note(path);
    if (!note) continue;
    const group = doc.createElement('div');
    group.className = 'arbor-note-group';
    group.dataset.notePath = path;
    const row = doc.createElement('div');
    row.className = 'arbor-note-row';
    group.append(row);
    link(row, note.name, note.path);
    const type = doc.createElement('span');
    type.className = 'arbor-note-type';
    type.textContent = note.type;
    row.append(type);
    const edit = doc.createElement('button');
    edit.className = 'arbor-note-edit';
    edit.textContent = 'Edit…';
    edit.setAttribute('aria-label', `Edit captured note ${note.name}`);
    edit.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      provider.edit(path);
    });
    row.append(edit);
    const relations = doc.createElement('div');
    relations.className = 'arbor-note-relations';
    for (const field of note.relationships) {
      if (!field.links.length) continue;
      const values = doc.createElement('div');
      values.className = 'arbor-note-row';
      values.dataset.relationship = field.name;
      const label = doc.createElement('span');
      label.className = 'arbor-relationship-label';
      label.textContent = `${field.label}:`;
      values.append(label);
      field.links.forEach((value) => link(values, value.text, value.path));
      relations.append(values);
    }
    if (relations.childElementCount) group.append(relations);
    root.append(group);
  }
  return root;
}
