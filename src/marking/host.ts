import { notify } from '../platform/notice.ts';
import { MarkdownRenderChild, MarkdownView } from 'obsidian';
import type { MarkdownPostProcessorContext, Plugin, TFile } from 'obsidian';
import { clippingParagraphs, editorClipping } from './selection.ts';
import type { ClippingSelection } from './selection.ts';
import { keepClipping } from './clipping.ts';
import { clippingFileclass } from './fileclass.ts';
import { collectPreviewClipping } from './preview-selection.ts';
import { createClippingStore } from './store.ts';
import { delay, errorMessage } from '../platform/async.ts';

interface Section {
  element: HTMLElement;
  context: MarkdownPostProcessorContext;
}

/** Native entry points only collect context; both modes use keepClipping and the same Fileclass provider. */
export function registerClipping(
  plugin: Plugin,
  getFileclass: () => unknown,
  getClass: () => string,
  articleClass: () => string,
  retain: (file: TFile) => Promise<void>,
  signal: AbortSignal,
  linking?: { open(source: TFile, selection: ClippingSelection, guard: () => void): void },
): void {
  const sections = new Set<Section>();
  const controls = new Map<MarkdownView, HTMLElement[]>();
  const attempted = new WeakMap<TFile, Set<string>>();
  let busy = false;
  const collect = (view: MarkdownView): ClippingSelection => {
    if (!view.file) throw new Error('Open a Markdown note and select a passage first.');
    if (view.getMode() === 'source') {
      const editor = view.editor;
      if (editor.listSelections().length !== 1) throw new Error('Use a single selection.');
      return editorClipping(
        editor.getValue(),
        editor.posToOffset(editor.getCursor('from')),
        editor.posToOffset(editor.getCursor('to')),
      );
    }
    return collectPreviewClipping(
      view.previewMode.containerEl,
      view.previewMode.get(),
      view.file.path,
      sections,
    );
  };
  const run = async (view: MarkdownView, selection: ClippingSelection): Promise<void> => {
    if (busy || signal.aborted || !view.file) return;
    busy = true;
    const source = view.file;
    const key = `${clippingParagraphs(selection.snapshot).findIndex((p) => p.from === selection.paragraphFrom)}:${selection.markdown}`;
    const seen = attempted.get(source) ?? new Set<string>();
    if (seen.has(key)) {
      notify(
        'this capture was already attempted in this session. Inspect the saved note and source before capturing again.',
      );
      busy = false;
      return;
    }
    try {
      const className = getClass().trim();
      const provider = await clippingFileclass(plugin.app, getFileclass, className, signal);
      const check = () => {
        provider.check();
        if (
          getClass().trim() !== className ||
          plugin.app.vault.getAbstractFileByPath(source.path) !== source
        )
          throw new Error('Clipping configuration or source identity changed.');
      };
      check();
      // Wait for any pending native editor save without forcing or overwriting it.
      for (
        let attempt = 0;
        (await plugin.app.vault.read(source)) !== selection.snapshot;
        attempt++
      ) {
        if (attempt >= 20)
          throw new Error(
            'The editor/preview and saved Markdown differ. Let the note save, then select again.',
          );
        await delay(50, signal);
        check();
      }
      if (
        view.file !== source ||
        (view.getMode() === 'source' && view.editor.getValue() !== selection.snapshot)
      )
        throw new Error('The source view changed. Select the passage again.');
      seen.add(key);
      attempted.set(source, seen);
      const store = createClippingStore(plugin, source, provider, check, articleClass, retain);
      const result = await keepClipping(
        selection,
        { property: provider.bindingProperty, className },
        store,
        () => `arbor-${crypto.randomUUID().replace(/-/gu, '').slice(0, 12)}`,
      );
      notify(
        `clipping ${result.outcome}${result.file ? ` — ${result.file.path}` : ''}.${result.message ? ` ${result.message}` : ''}`,
        result.outcome === 'complete' ? 5000 : 12000,
      );
    } catch (error) {
      notify(`${errorMessage(error)}`, 10000);
    } finally {
      busy = false;
    }
  };
  const link = (view: MarkdownView, selection = collect(view)) => {
    const source = view.file;
    if (!source || !linking || signal.aborted) return;
    linking.open(source, selection, () => {
      if (
        signal.aborted ||
        view.file !== source ||
        plugin.app.vault.getFileByPath(source.path) !== source ||
        (view.getMode() === 'source' && view.editor.getValue() !== selection.snapshot)
      )
        throw new Error(
          'The source selection or buffer changed. Any created destination was kept. Select again.',
        );
    });
  };
  const capture = (view: MarkdownView) => {
    try {
      const selection = collect(view);
      void run(view, selection);
    } catch (error) {
      notify(`${errorMessage(error)}`);
    }
  };
  plugin.registerMarkdownPostProcessor((element, context) => {
    const section = { element, context };
    sections.add(section);
    const child = new MarkdownRenderChild(element);
    child.register(() => sections.delete(section));
    context.addChild(child);
  });
  plugin.addCommand({
    id: 'keep-clipping',
    name: 'Keep clipping',
    callback: () => {
      const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
      if (view) capture(view);
      else notify('Open a Markdown note and select a passage first.');
    },
  });
  if (linking)
    plugin.addCommand({
      id: 'link-or-create-note',
      name: 'Link or create note…',
      callback: () => {
        const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
        try {
          if (view) link(view);
          else notify('Open a Markdown note and select a passage first.');
        } catch (error) {
          notify(errorMessage(error));
        }
      },
    });
  plugin.registerEvent(
    plugin.app.workspace.on('editor-menu', (menu, _editor, info) => {
      if (!(info instanceof MarkdownView) || info.getMode() !== 'source') return;
      let selection: ClippingSelection;
      try {
        selection = collect(info);
      } catch {
        return;
      }
      menu.addItem((item) =>
        item
          .setTitle('Keep clipping')
          .setIcon('scissors')
          .onClick(() => {
            void run(info, selection);
          }),
      );
      if (linking)
        menu.addItem((item) =>
          item
            .setTitle('Link or create note…')
            .setIcon('link')
            .onClick(() => link(info, selection)),
        );
    }),
  );
  const refresh = () => {
    const live = new Set<MarkdownView>();
    plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      const view = leaf.view;
      live.add(view);
      if (!controls.has(view)) {
        const action = view.addAction('scissors', 'Keep clipping', () => capture(view));
        plugin.registerDomEvent(action, 'mousedown', (event) => event.preventDefault());
        const actions = [action];
        if (linking) {
          const linkAction = view.addAction('link', 'Link or create note…', () => {
            try {
              link(view);
            } catch (error) {
              notify(errorMessage(error));
            }
          });
          plugin.registerDomEvent(linkAction, 'mousedown', (event) => event.preventDefault());
          actions.push(linkAction);
        }
        controls.set(view, actions);
      }
    });
    for (const [view, actions] of controls)
      if (!live.has(view)) {
        actions.forEach((action) => action.remove());
        controls.delete(view);
      }
  };
  plugin.registerEvent(plugin.app.workspace.on('layout-change', refresh));
  plugin.app.workspace.onLayoutReady(() => {
    if (signal.aborted) return;
    refresh();
    // Existing previews may predate postprocessor registration after a plugin reload.
    plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.getMode() === 'preview')
        leaf.view.previewMode.rerender(true);
    });
  });
  plugin.register(() => {
    for (const actions of controls.values()) actions.forEach((action) => action.remove());
    controls.clear();
    sections.clear();
  });
}
