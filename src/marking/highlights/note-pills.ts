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
  edit(path: string, anchor: HTMLElement): void;
}

export const notePillTheme = {
  '.arbor-note-pills': {
    display: 'inline-flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: '0.35em',
    rowGap: 'max(0px, calc(1lh - var(--tag-size, 1em)))',
    marginInlineStart: '0.35em',
    marginInlineEnd: '0.25em',
    maxWidth: '100%',
    whiteSpace: 'normal',
    userSelect: 'none',
    fontFamily: 'inherit',
    fontSize: 'inherit',
    fontWeight: 'normal',
    verticalAlign: 'baseline',
  },
  '.arbor-note-group': {
    display: 'inline-flex',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: '0.2em',
    rowGap: 'max(0px, calc(1lh - var(--tag-size, 1em)))',
    minWidth: '0',
    maxWidth: '100%',
  },
  '.arbor-note-row': {
    display: 'contents',
  },
  'a.arbor-note-pill, button.arbor-note-pill': {
    display: 'inline-block',
    maxWidth: '100%',
    boxSizing: 'border-box',
    backgroundColor: 'var(--tag-background)',
    border: 'var(--tag-border-width, 0px) solid var(--tag-border-color)',
    borderRadius: 'var(--tag-radius, 1em)',
    color: 'var(--tag-color)',
    fontFamily: 'inherit',
    fontSize: 'var(--tag-size, 1em)',
    fontWeight: 'var(--tag-weight)',
    textDecoration: 'var(--tag-decoration, none)',
    padding: 'var(--tag-padding-y, 0.15em) var(--tag-padding-x, 0.6em)',
    // Like native inline tags, painted vertical padding must not enlarge the prose line box.
    marginBlock: 'calc(-1 * var(--tag-padding-y, 0.15em))',
    minHeight: '0',
    overflowWrap: 'anywhere',
    whiteSpace: 'normal',
    cursor: 'pointer',
    height: 'auto',
    lineHeight: '1',
    boxShadow: 'none',
  },
  'a.arbor-note-pill:hover, button.arbor-note-pill:hover': {
    backgroundColor: 'var(--tag-background-hover)',
    color: 'var(--tag-color-hover)',
  },
  'a.arbor-note-relationship': {
    backgroundColor: 'var(--background-modifier-hover)',
    color: 'var(--text-muted)',
    borderColor: 'var(--background-modifier-border)',
  },
  'a.arbor-note-relationship:hover': {
    backgroundColor: 'var(--background-modifier-active-hover)',
    color: 'var(--text-normal)',
  },
  '.arbor-note-pill:focus-visible': {
    outline: '2px solid var(--interactive-accent)',
    outlineOffset: '2px',
  },
  '.arbor-note-relations': {
    display: 'contents',
  },
};
const kebab = (name: string) => name.replace(/[A-Z]/gu, (letter) => '-' + letter.toLowerCase());
export const notePillCss = Object.entries({
  ...notePillTheme,
  // Preview pills may be nested in source emphasis; editor widgets have separate styling.
  '.markdown-preview-view .arbor-note-pill': { fontStyle: 'normal' },
})
  .map(
    ([selector, rules]) =>
      `${selector}{${Object.entries(rules)
        .map(([name, value]) => `${kebab(name)}:${value}`)
        .join(';')}}`,
  )
  .join('\n');

/** Inline owner controls; relationships remain nested under their captured owner, never the article. */
export function renderNotePills(
  doc: Document,
  paths: readonly string[],
  provider: NotePillProvider,
): HTMLElement {
  const root = doc.createElement('span');
  root.className = 'arbor-note-pills';
  root.dataset.arborDecoration = 'notes';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Captured passage notes');
  const activate = (event: MouseEvent | KeyboardEvent, action: () => void, button = false) => {
    if (
      event.type === 'keydown' &&
      !(
        (event as KeyboardEvent).key === 'Enter' ||
        (button && (event as KeyboardEvent).key === ' ')
      )
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const selection = doc.getSelection();
    if (selection && !selection.isCollapsed) return;
    action();
  };
  const link = (parent: HTMLElement, text: string, path?: string) => {
    const pill = doc.createElement('a');
    pill.className = 'arbor-note-pill arbor-note-relationship';
    pill.textContent = text;
    if (path) {
      pill.setAttribute('href', path);
      pill.tabIndex = 0;
      const open = (event: MouseEvent | KeyboardEvent) =>
        activate(event, () =>
          provider.open(path, event.ctrlKey || event.metaKey || event.shiftKey),
        );
      pill.addEventListener('click', open);
      pill.addEventListener('keydown', open);
    } else {
      pill.title = 'Unresolved saved relationship; inspect this link in the captured note';
      pill.classList.add('is-unresolved');
    }
    parent.append(pill);
  };
  for (const path of new Set(paths)) {
    const note = provider.note(path);
    if (!note) continue;
    const group = doc.createElement('span');
    group.className = 'arbor-note-group';
    group.dataset.notePath = path;
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', `Captured ${note.type}: ${note.name} (${path})`);
    const type = doc.createElement('button');
    type.type = 'button';
    type.className = 'arbor-note-pill arbor-note-type';
    type.textContent = note.type;
    type.title = `Edit captured ${note.type}: ${note.name} (${path})`;
    type.setAttribute('aria-label', type.title);
    type.setAttribute('aria-haspopup', 'menu');
    const edit = (event: MouseEvent | KeyboardEvent) =>
      activate(event, () => provider.edit(path, type), true);
    type.addEventListener('click', edit);
    type.addEventListener('keydown', edit);
    group.append(type);
    const relations = doc.createElement('span');
    relations.className = 'arbor-note-relations';
    relations.setAttribute('aria-label', `Relationships of ${note.name} (${path})`);
    for (const field of note.relationships) {
      if (!field.links.length) continue;
      const values = doc.createElement('span');
      values.className = 'arbor-note-row';
      values.dataset.relationship = field.name;
      field.links.forEach((value) =>
        link(values, `${field.label.toLocaleLowerCase()} ${value.text}`, value.path),
      );
      relations.append(values);
    }
    if (relations.childElementCount) group.append(relations);
    root.append(group);
  }
  return root;
}
