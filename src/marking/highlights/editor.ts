import { StateEffect } from '@codemirror/state';
import type { EditorState, Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { clippingSegments } from './derive.ts';

export interface ClippingEditorProvider {
  path(state: EditorState): string | undefined;
  ranges(path: string, snapshot: string): { from: number; to: number; paths: string[] }[];
  open(paths: string[], newTab: boolean): void;
  subscribe(update: () => void): () => void;
}

const changed = StateEffect.define<null>();

/** Host-native CM6 decorations: no document transactions, markers or persisted highlight state. */
export function clippingEditorExtension(provider: ClippingEditorProvider): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      private path?: string;
      private stop: () => void;
      constructor(private readonly view: EditorView) {
        this.rebuild();
        this.stop = provider.subscribe(() => view.dispatch({ effects: changed.of(null) }));
      }
      update(update: ViewUpdate): void {
        if (
          update.docChanged ||
          this.path !== provider.path(update.state) ||
          update.transactions.some((transaction) =>
            transaction.effects.some((effect) => effect.is(changed)),
          )
        )
          this.rebuild();
      }
      private rebuild(): void {
        this.path = provider.path(this.view.state);
        const ranges = this.path
          ? clippingSegments(provider.ranges(this.path, this.view.state.doc.toString()))
          : [];
        this.decorations = Decoration.set(
          ranges
            .filter(
              (range) =>
                range.from >= 0 && range.to <= this.view.state.doc.length && range.to > range.from,
            )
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
            ),
          true,
        );
      }
      destroy(): void {
        this.stop();
      }
    },
    { decorations: (instance) => instance.decorations },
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
    plugin,
    EditorView.domEventHandlers({ click: activate, keydown: activate }),
    EditorView.baseTheme({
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
