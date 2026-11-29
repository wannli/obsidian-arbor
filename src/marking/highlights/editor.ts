import { StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { clippingSegments } from './derive.ts';
import { notePillTheme, renderNotePills } from './note-pills.ts';
import type { NotePillProvider } from './note-pills.ts';

export interface ClippingEditorProvider {
  path(state: EditorState): string | undefined;
  ranges(
    path: string,
    snapshot: string,
  ): { from: number; to: number; paths: string[]; paragraphTo?: number; pillPaths?: string[] }[];
  open(paths: string[], newTab: boolean): void;
  pills?: NotePillProvider;
  subscribe(update: () => void): () => void;
}

const changed = StateEffect.define<null>();
class NoteWidget extends WidgetType {
  private readonly signature: string;
  constructor(
    private readonly paths: string[],
    private readonly provider: NotePillProvider,
  ) {
    super();
    this.signature = JSON.stringify(paths.map((path) => provider.note(path)));
  }
  eq(other: NoteWidget): boolean {
    return this.signature === other.signature;
  }
  toDOM(view: EditorView): HTMLElement {
    return renderNotePills(view.dom.ownerDocument, this.paths, this.provider);
  }
  ignoreEvent(): boolean {
    return true;
  }
}

/** CM6 direct StateField decorations allow block widgets in both Live Preview and source mode.
 * All widgets/marks are read-only presentation; editing never dispatches document changes.
 */
export function clippingEditorExtension(provider: ClippingEditorProvider): Extension {
  const build = (state: EditorState): DecorationSet => {
    const path = provider.path(state),
      content = state.doc.toString();
    const ranges = path ? provider.ranges(path, content) : [];
    const marks = clippingSegments(ranges)
      .filter((range) => range.from >= 0 && range.to <= state.doc.length && range.to > range.from)
      .map((range) =>
        Decoration.mark({
          class: 'arbor-clipped',
          attributes: {
            'data-arbor-clippings': JSON.stringify(range.paths),
            role: 'link',
            tabindex: '0',
            title: 'Clipped passage — Ctrl/Cmd-click to open clipping',
            'aria-label':
              range.paths.length === 1
                ? 'Open clipping'
                : `Choose from ${range.paths.length} clippings`,
          },
        }).range(range.from, range.to),
      );
    if (provider.pills) {
      const rows = new Map<number, Set<string>>();
      for (const range of ranges) {
        const end = range.paragraphTo ?? range.to;
        if (end < 0 || end > state.doc.length) continue;
        const at = state.doc.lineAt(end).to,
          paths = rows.get(at) ?? new Set<string>();
        for (const path of range.pillPaths ?? range.paths)
          if (provider.pills.note(path)) paths.add(path);
        rows.set(at, paths);
      }
      for (const [at, paths] of rows)
        if (paths.size)
          marks.push(
            Decoration.widget({
              widget: new NoteWidget([...paths], provider.pills),
              block: true,
              side: 1,
            }).range(at),
          );
    }
    return Decoration.set(marks, true);
  };
  const field = StateField.define<DecorationSet>({
    create: build,
    update: (value, transaction) =>
      transaction.docChanged ||
      provider.path(transaction.startState) !== provider.path(transaction.state) ||
      transaction.effects.some((effect) => effect.is(changed))
        ? build(transaction.state)
        : value,
    provide: (field) => EditorView.decorations.from(field),
  });
  const subscription = ViewPlugin.fromClass(
    class {
      private readonly stop: () => void;
      constructor(view: EditorView) {
        this.stop = provider.subscribe(() => view.dispatch({ effects: changed.of(null) }));
      }
      destroy(): void {
        this.stop();
      }
    },
  );
  const activate = (event: MouseEvent | KeyboardEvent, view: EditorView): boolean => {
    const node = event.target as Node | null;
    const target = node?.nodeType === 1 ? (node as HTMLElement) : node?.parentElement;
    const mark = target?.closest<HTMLElement>('.arbor-clipped[data-arbor-clippings]');
    if (
      !mark ||
      !view.dom.contains(mark) ||
      target?.closest('a, .cm-link, .cm-url, .cm-hmd-internal-link')
    )
      return false;
    if (
      event.type === 'click' &&
      (!(event.ctrlKey || event.metaKey) ||
        view.state.selection.ranges.some((range) => !range.empty))
    )
      return false;
    if (event.type === 'keydown' && ((event as KeyboardEvent).key !== 'Enter' || target !== mark))
      return false;
    event.preventDefault();
    provider.open(
      JSON.parse(mark.dataset.arborClippings!) as string[],
      event.type === 'click' || event.ctrlKey || event.metaKey,
    );
    return true;
  };
  return [
    field,
    subscription,
    EditorView.domEventHandlers({ click: activate, keydown: activate }),
    EditorView.baseTheme({
      ...notePillTheme,
      '.arbor-clipped': {
        backgroundColor:
          'var(--highlight-background, var(--text-highlight-bg, rgba(255, 208, 0, .25)))',
        textDecoration: 'underline',
        textDecorationColor: 'var(--text-accent)',
        textUnderlineOffset: '0.15em',
      },
      '.arbor-clipped:focus-visible': {
        outline: '2px solid var(--interactive-accent)',
        outlineOffset: '2px',
      },
    }),
  ];
}
