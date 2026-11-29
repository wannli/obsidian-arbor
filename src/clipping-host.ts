import { MarkdownRenderChild, MarkdownView, Notice, getFrontMatterInfo, parseYaml, parseLinktext } from 'obsidian';
import type { MarkdownPostProcessorContext, Plugin, TFile } from 'obsidian';
import { clippingParagraphs, editorClipping, previewClipping } from './clipping-selection.ts';
import type { ClippingSelection } from './clipping-selection.ts';
import { keepClipping } from './clipping.ts';
import { clippingFileclass } from './clipping-fileclass.ts';

interface Section { element: HTMLElement; context: MarkdownPostProcessorContext }

/** Native entry points only collect context; both modes use keepClipping and the same Fileclass provider. */
export function registerClipping(plugin: Plugin, getFileclass: () => unknown, getClass: () => string,
  articleClass: () => string, retain: (file: TFile) => Promise<void>, signal: AbortSignal): void {
  const sections = new Set<Section>();
  const controls = new Map<MarkdownView, HTMLElement>();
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
    const unsupported = 'img, input, button, .internal-embed, .math, .footnote-ref, hr';
    const reject = () => new Error('Select text within one ordinary prose paragraph. Embedded and generated content is not supported.');
    if (original.cloneContents().querySelector(unsupported)) throw reject();
    // Browser paragraph selection may use the parent element's child offsets, or
    // end at offset zero in the next paragraph. Inspect selected text, not the
    // endpoint containers, without expanding into any unselected words.
    const walker = root.ownerDocument.createTreeWalker(root, 4);
    let paragraph: HTMLParagraphElement | null = null;
    let first: { node: Text; offset: number } | undefined;
    let last: { node: Text; offset: number } | undefined;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!original.intersectsNode(node)) continue;
      const text = node as Text;
      const from = original.startContainer === text ? original.startOffset : 0;
      const to = original.endContainer === text ? original.endOffset : text.length;
      // intersectsNode can include a node touched only at its endpoint.
      if (original.comparePoint(text, text.length) < 0 || original.comparePoint(text, 0) > 0
        || to <= from || !text.data.slice(from, to).trim()) continue;
      const owner = text.parentElement?.closest<HTMLParagraphElement>('p');
      if (!owner || (paragraph && paragraph !== owner)) throw reject();
      paragraph = owner;
      first ??= { node: text, offset: from };
      last = { node: text, offset: to };
    }
    if (!paragraph || !first || !last || !root.contains(paragraph) || paragraph.querySelector(unsupported)) throw reject();
    const range = root.ownerDocument.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset);
    const owning = (node: Node) => [...sections].filter(section => section.element.isConnected
      && root.contains(section.element) && section.element.contains(node))
      .sort((a, b) => a.element.contains(b.element) ? 1 : -1)[0];
    const start = owning(range.startContainer), end = owning(range.endContainer);
    if (!start || !end || start.context.sourcePath !== view.file.path || end.context.sourcePath !== view.file.path
      || start.context.docId !== end.context.docId
      || [...sections].some(section => section.context.sourcePath !== view.file!.path && section.element.isConnected
        && root.contains(section.element) && original.intersectsNode(section.element)))
      throw new Error('The selection has foreign or unavailable source provenance.');
    const info = start.context.getSectionInfo(paragraph), endInfo = end.context.getSectionInfo(paragraph);
    const snapshot = view.previewMode.get();
    if (!info || !endInfo || info.text !== snapshot || endInfo.text !== snapshot
      || info.lineStart !== endInfo.lineStart || info.lineEnd !== endInfo.lineEnd)
      throw new Error('The preview is stale or its source section is unavailable.');
    const before = range.cloneRange();
    before.selectNodeContents(paragraph);
    before.setEnd(range.startContainer, range.startOffset);
    const from = before.toString().length;
    return previewClipping(snapshot, info.lineStart, info.lineEnd, paragraph.textContent ?? '', from, from + range.toString().length);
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
  plugin.registerEvent(plugin.app.workspace.on('editor-menu', (menu, _editor, info) => {
    if (!(info instanceof MarkdownView) || info.getMode() !== 'source') return;
    let selection: ClippingSelection;
    try { selection = collect(info); } catch { return; }
    menu.addItem(item => item.setTitle('Keep clipping').setIcon('scissors').onClick(() => { void run(info, selection); }));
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
        controls.set(view, action);
      }
    });
    for (const [view, action] of controls) if (!live.has(view)) { action.remove(); controls.delete(view); }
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
  plugin.register(() => { for (const action of controls.values()) action.remove(); controls.clear(); sections.clear(); });
}
