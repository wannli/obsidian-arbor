import { MarkdownRenderChild, MarkdownView, Notice, getFrontMatterInfo, parseYaml, parseLinktext } from 'obsidian';
import type { MarkdownPostProcessorContext, Plugin, TFile } from 'obsidian';
import { clippingParagraphs, editorClipping, previewClippingPassage } from './clipping-selection.ts';
import type { ClippingSelection } from './clipping-selection.ts';
import { keepClipping } from './clipping.ts';
import { clippingFileclass } from './clipping-fileclass.ts';

interface Section { element: HTMLElement; context: MarkdownPostProcessorContext }

/** Native entry points only collect context; both modes use keepClipping and the same Fileclass provider. */
export function registerClipping(plugin: Plugin, getFileclass: () => unknown, getClass: () => string,
  articleClass: () => string, retain: (file: TFile) => Promise<void>, signal: AbortSignal,
  linking?: { open(source: TFile, selection: ClippingSelection, guard: () => void): void }): void {
  const sections = new Set<Section>();
  const controls = new Map<MarkdownView, HTMLElement[]>();
  const attempted = new WeakMap<TFile, Set<string>>();
  let busy = false;
  const collect = (view: MarkdownView): ClippingSelection => {
    if (!view.file) throw new Error('Open a Markdown note and select a passage first.');
    if (view.getMode() === 'source') {
      const editor = view.editor;
      if (editor.listSelections().length !== 1) throw new Error('Use a single selection.');
      return editorClipping(editor.getValue(), editor.posToOffset(editor.getCursor('from')), editor.posToOffset(editor.getCursor('to')));
    }
    const root = view.previewMode.containerEl;
    const selection = root.ownerDocument.getSelection();
    if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) throw new Error('Select a passage first.');
    const original = selection.getRangeAt(0);
    if (!root.contains(original.commonAncestorContainer)) throw new Error('Select a passage in the current note.');
    const unsupported = 'img, input, button, .arbor-note-pills, .internal-embed, .math, .footnote-ref, hr';
    const reject = () => new Error('Select text within ordinary prose paragraphs. Embedded and generated content is not supported.');
    if (original.cloneContents().querySelector(unsupported)) throw reject();
    // Browser paragraph selection may use the parent element's child offsets, or
    // end at offset zero in the next paragraph. Inspect selected text, not the
    // endpoint containers, without expanding into any unselected words.
    const walker = root.ownerDocument.createTreeWalker(root, 4);
    type Point = { node: Text; offset: number };
    const paragraphs = new Map<HTMLParagraphElement, { first: Point; last: Point }>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!original.intersectsNode(node)) continue;
      const text = node as Text;
      const from = original.startContainer === text ? original.startOffset : 0;
      const to = original.endContainer === text ? original.endOffset : text.length;
      // intersectsNode can include a node touched only at its endpoint.
      if (original.comparePoint(text, text.length) < 0 || original.comparePoint(text, 0) > 0
        || to <= from || !text.data.slice(from, to).trim()) continue;
      const paragraph = text.parentElement?.closest<HTMLParagraphElement>('p');
      if (!paragraph || !root.contains(paragraph) || paragraph.querySelector(unsupported)) throw reject();
      const selected = paragraphs.get(paragraph);
      if (selected) selected.last = { node: text, offset: to };
      else paragraphs.set(paragraph, { first: { node: text, offset: from }, last: { node: text, offset: to } });
    }
    if (!paragraphs.size) throw reject();
    const owning = (node: Node) => [...sections].filter(section => section.element.isConnected
      && root.contains(section.element) && section.element.contains(node))
      .sort((a, b) => a.element.contains(b.element) ? 1 : -1)[0];
    if ([...sections].some(section => section.context.sourcePath !== view.file!.path && section.element.isConnected
      && root.contains(section.element) && original.intersectsNode(section.element)))
      throw new Error('The selection has foreign or unavailable source provenance.');
    const snapshot = view.previewMode.get();
    const docId = owning(paragraphs.values().next().value!.first.node)?.context.docId;
    return previewClippingPassage(snapshot, [...paragraphs].map(([paragraph, { first, last }]) => {
      const start = owning(first.node), end = owning(last.node);
      if (!start || !end || start.context.sourcePath !== view.file!.path || end.context.sourcePath !== view.file!.path
        || start.context.docId !== docId || end.context.docId !== docId)
        throw new Error('The selection has foreign or unavailable source provenance.');
      const info = start.context.getSectionInfo(paragraph), endInfo = end.context.getSectionInfo(paragraph);
      if (!info || !endInfo || info.text !== snapshot || endInfo.text !== snapshot
        || info.lineStart !== endInfo.lineStart || info.lineEnd !== endInfo.lineEnd)
        throw new Error('The preview is stale or its source section is unavailable.');
      const range = root.ownerDocument.createRange();
      range.setStart(first.node, first.offset); range.setEnd(last.node, last.offset);
      const before = range.cloneRange();
      before.selectNodeContents(paragraph); before.setEnd(first.node, first.offset);
      const from = before.toString().length;
      return { lineStart: info.lineStart, lineEnd: info.lineEnd, rendered: paragraph.textContent ?? '',
        from, to: from + range.toString().length };
    }));
  };
  const run = async (view: MarkdownView, selection: ClippingSelection): Promise<void> => {
    if (busy || signal.aborted || !view.file) return;
    busy = true;
    const source = view.file;
    const key = `${clippingParagraphs(selection.snapshot).findIndex(p => p.from === selection.paragraphFrom)}:${selection.markdown}`;
    const seen = attempted.get(source) ?? new Set<string>();
    if (seen.has(key)) { new Notice('Arbor: this capture was already attempted in this session. Inspect the saved note and source before capturing again.'); busy = false; return; }
    try {
      const className = getClass().trim();
      const provider = await clippingFileclass(plugin.app, getFileclass, className, signal);
      const check = () => {
        provider.check();
        if (getClass().trim() !== className || plugin.app.vault.getAbstractFileByPath(source.path) !== source)
          throw new Error('Clipping configuration or source identity changed.');
      };
      check();
      // Wait for any pending native editor save without forcing or overwriting it.
      for (let attempt = 0; await plugin.app.vault.read(source) !== selection.snapshot; attempt++) {
        if (attempt >= 20) throw new Error('The editor/preview and saved Markdown differ. Let the note save, then select again.');
        await new Promise(resolve => setTimeout(resolve, 50));
        check();
      }
      if (view.file !== source || (view.getMode() === 'source' && view.editor.getValue() !== selection.snapshot))
        throw new Error('The source view changed. Select the passage again.');
      seen.add(key); attempted.set(source, seen);
      const sourcePath = source.path;
      let originId = '';
      const result = await keepClipping(selection, { property: provider.bindingProperty, className }, {
        source, check,
        read: file => plugin.app.vault.read(file),
        processSource: async update => {
          await plugin.app.vault.process(source, current => {
            check();
            if (view.file === source && view.getMode() === 'source' && view.editor.getValue() !== current)
              throw new Error('Unsaved source edits appeared.');
            return update(current);
          });
        },
        retainSource: async () => {
          if (await provider.isMember(source, articleClass())) await retain(source);
        },
        origin: (id, destinationPath) => {
          originId = id;
          return plugin.app.fileManager.generateMarkdownLink(source, destinationPath, `#^${id}`);
        },
        destinationPath: name => {
          const parent = plugin.app.fileManager.getNewFileParent(source.path, `${name}.md`);
          if (plugin.app.vault.getAbstractFileByPath(parent.path) !== parent) throw new Error('The new-note folder is unavailable.');
          return parent.path ? `${parent.path}/${name}.md` : `${name}.md`;
        },
        occupied: path => !!plugin.app.vault.getAbstractFileByPath(path),
        create: async (path, content) => {
          check();
          if (source.path !== sourcePath) {
            // The origin was generated before destination selection. A late source move must not save a stale link.
            throw new Error('The source moved during capture. Its anchor was kept.');
          }
          return plugin.app.vault.create(path, content);
        },
        verify: async file => {
          await provider.verify(file);
          // A mover may relocate the destination before Obsidian updates relative links.
          // Never report a complete clipping whose saved origin resolves somewhere else.
          const content = await plugin.app.vault.read(file);
          const frontmatter = getFrontMatterInfo(content);
          const properties = frontmatter.exists ? parseYaml(frontmatter.frontmatter) : {};
          const savedOrigin: unknown = properties?.origin;
          if (typeof savedOrigin !== 'string') throw new Error('The saved origin is unavailable.');
          const wiki = /^\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/u.exec(savedOrigin);
          const markdown = /^\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))\)$/u.exec(savedOrigin);
          const link = wiki?.[1] ?? markdown?.[1] ?? markdown?.[2];
          if (!link) throw new Error('The generated native origin link could not be verified.');
          const parsed = parseLinktext(wiki ? link : decodeURIComponent(link));
          if (parsed.subpath !== `#^${originId}` || plugin.app.metadataCache.getFirstLinkpathDest(parsed.path, file.path) !== source)
            throw new Error('The clipping origin no longer resolves to the source paragraph after relocation.');
        }, complete: provider.complete,
      }, () => `arbor-${crypto.randomUUID().replace(/-/gu, '').slice(0, 12)}`);
      new Notice(`Arbor: clipping ${result.outcome}${result.file ? ` — ${result.file.path}` : ''}.${result.message ? ` ${result.message}` : ''}`, result.outcome === 'complete' ? 5000 : 12000);
    } catch (error) { new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`, 10000); }
    finally { busy = false; }
  };
  const link = (view: MarkdownView, selection = collect(view)) => {
    const source = view.file;
    if (!source || !linking || signal.aborted) return;
    linking.open(source, selection, () => {
      if (signal.aborted || view.file !== source || plugin.app.vault.getFileByPath(source.path) !== source
        || (view.getMode() === 'source' && view.editor.getValue() !== selection.snapshot))
        throw new Error('The source selection or buffer changed. Any created destination was kept. Select again.');
    });
  };
  const capture = (view: MarkdownView) => {
    try { const selection = collect(view); void run(view, selection); }
    catch (error) { new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`); }
  };
  plugin.registerMarkdownPostProcessor((element, context) => {
    const section = { element, context };
    sections.add(section);
    const child = new MarkdownRenderChild(element);
    child.register(() => sections.delete(section));
    context.addChild(child);
  });
  plugin.addCommand({ id: 'keep-clipping', name: 'Keep clipping', callback: () => {
    const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (view) capture(view); else new Notice('Open a Markdown note and select a passage first.');
  } });
  if (linking) plugin.addCommand({ id: 'link-or-create-note', name: 'Link or create note…', callback: () => {
    const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
    try { if (view) link(view); else new Notice('Open a Markdown note and select a passage first.'); }
    catch (error) { new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`); }
  } });
  plugin.registerEvent(plugin.app.workspace.on('editor-menu', (menu, _editor, info) => {
    if (!(info instanceof MarkdownView) || info.getMode() !== 'source') return;
    let selection: ClippingSelection;
    try { selection = collect(info); } catch { return; }
    menu.addItem(item => item.setTitle('Keep clipping').setIcon('scissors').onClick(() => { void run(info, selection); }));
    if (linking) menu.addItem(item => item.setTitle('Link or create note…').setIcon('link').onClick(() => link(info, selection)));
  }));
  const refresh = () => {
    const live = new Set<MarkdownView>();
    plugin.app.workspace.iterateAllLeaves(leaf => {
      if (!(leaf.view instanceof MarkdownView)) return;
      const view = leaf.view;
      live.add(view);
      if (!controls.has(view)) {
        const action = view.addAction('scissors', 'Keep clipping', () => capture(view));
        plugin.registerDomEvent(action, 'mousedown', event => event.preventDefault());
        const actions = [action];
        if (linking) {
          const linkAction = view.addAction('link', 'Link or create note…', () => {
            try { link(view); } catch (error) { new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`); }
          });
          plugin.registerDomEvent(linkAction, 'mousedown', event => event.preventDefault());
          actions.push(linkAction);
        }
        controls.set(view, actions);
      }
    });
    for (const [view, actions] of controls) if (!live.has(view)) { actions.forEach(action => action.remove()); controls.delete(view); }
  };
  plugin.registerEvent(plugin.app.workspace.on('layout-change', refresh));
  plugin.app.workspace.onLayoutReady(() => {
    if (signal.aborted) return;
    refresh();
    // Existing previews may predate postprocessor registration after a plugin reload.
    plugin.app.workspace.iterateAllLeaves(leaf => {
      if (leaf.view instanceof MarkdownView && leaf.view.getMode() === 'preview') leaf.view.previewMode.rerender(true);
    });
  });
  plugin.register(() => { for (const actions of controls.values()) actions.forEach(action => action.remove()); controls.clear(); sections.clear(); });
}
