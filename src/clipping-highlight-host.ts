import { MarkdownRenderChild, MarkdownView, Notice, SuggestModal, editorInfoField, getFrontMatterInfo, parseYaml } from 'obsidian';
import type { MarkdownPostProcessorContext, Plugin, TFile } from 'obsidian';
import { ClippingHighlightIndex } from './clipping-highlight-index.ts';
import { clippingHighlights } from './clipping-highlights.ts';
import { renderNotePills, notePillCss } from './note-pills.ts';
import type { NotePillProvider } from './note-pills.ts';
import { clippingEditorExtension } from './clipping-highlight-editor.ts';
import { clippingPreviewCss, decorateClippingParagraph, hasClippingSelection, sameClippingParagraphText } from './clipping-highlight-preview.ts';

interface Section { element: HTMLElement; context: MarkdownPostProcessorContext; clean: (() => void)[]; turn: number }

/** Only reading-position metadata may change without invalidating source passages or link resolution. */
function sameClippingSource(previous: string, next: string): boolean {
  if (previous === next) return true;
  const before = getFrontMatterInfo(previous), after = getFrontMatterInfo(next);
  if (!before.exists || !after.exists || previous.slice(before.contentStart) !== next.slice(after.contentStart)) return false;
  try {
    const a: unknown = parseYaml(before.frontmatter), b: unknown = parseYaml(after.frontmatter);
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
    const entries = (value: object) => Object.entries(value).filter(([key]) => key !== 'bookmark' && key !== 'dog_ear').sort(([a], [b]) => a.localeCompare(b));
    return JSON.stringify(entries(a)) === JSON.stringify(entries(b));
  } catch { return false; }
}

/** Compose a read-only reverse index with the two native presentation adapters. */
export function registerClippingHighlights(plugin: Plugin, getFileclass: () => unknown, getClass: () => string,
  signal: AbortSignal, edit?: (path: string) => void): { refresh(): void; dispose(): void } {
  const index = new ClippingHighlightIndex(plugin.app, getFileclass, getClass, signal);
  const sections = new Set<Section>();
  const editorSubscribers = new Set<() => void>();
  const documents = new Map<Document, () => void>();
  let stopped = false, revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let errorMessage = '';
  let refreshing = false, queued = false;
  const configuration = () => {
    const current = getFileclass() as { api?: unknown; settings?: { fileClassAlias?: unknown; classFilesPath?: unknown } } | null;
    return [current, current?.api, getClass(), current?.settings?.fileClassAlias, current?.settings?.classFilesPath];
  };
  let lastConfiguration = configuration();
  const snapshots = new Map<string, Promise<string>>();
  const derived = new Map<string, ReturnType<typeof clippingHighlights>>();
  const valid = () => !stopped && !signal.aborted;
  const snapshot = (path: string) => {
    if (!snapshots.has(path)) {
      const file = plugin.app.vault.getFileByPath(path);
      snapshots.set(path, file ? plugin.app.vault.read(file).then(content => {
        if (file.path !== path || plugin.app.vault.getFileByPath(path) !== file) throw new Error('Source identity changed.');
        return content;
      }) : Promise.reject(new Error('Source is unavailable.')));
    }
    return snapshots.get(path)!;
  };
  const open = (paths: string[], newTab: boolean) => {
    if (!valid()) return;
    const files = [...new Set(paths)].filter(path => index.has(path)).map(path => plugin.app.vault.getFileByPath(path)).filter((file): file is TFile => !!file);
    const choose = async (file: TFile) => {
      try {
        if (!valid() || !index.has(file.path) || plugin.app.vault.getFileByPath(file.path) !== file) throw new Error('The clipping is no longer available.');
        await plugin.app.workspace.getLeaf(newTab).openFile(file);
      } catch (error) { if (valid()) new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`); }
    };
    if (files.length === 1) void choose(files[0]);
    else if (files.length > 1) {
      const picker = new ClippingPicker(plugin.app, files, file => { void choose(file); });
      pickers.add(picker); picker.closed = () => pickers.delete(picker); picker.open();
    } else new Notice('No matching clipping is available.');
  };
  const pills: NotePillProvider | undefined = edit ? {
    note: path => index.presentation(path), edit,
    open: (path, newTab) => {
      const file = index.destination(path);
      if (!valid() || !file) { if (valid()) new Notice('This saved note link changed. Refresh the passage.'); return; }
      void plugin.app.workspace.getLeaf(newTab).openFile(file).catch(error => { if (valid()) new Notice(`Arbor: ${String(error)}`); });
    },
  } : undefined;
  const pickers = new Set<ClippingPicker>();
  const paint = async (section: Section) => {
    const turn = ++section.turn;
    const currentRevision = revision;
    if (!valid() || !section.element.isConnected || section.element.closest('.internal-embed, .markdown-embed')) return;
    if (hasClippingSelection(section.element)) return;
    for (const clean of section.clean) clean();
    section.clean = [];
    const references = index.forSource(section.context.sourcePath);
    if (!references.length) return;
    try {
      const content = await snapshot(section.context.sourcePath);
      if (!valid() || section.turn !== turn || revision !== currentRevision || !sections.has(section) || !section.element.isConnected) return;
      if (hasClippingSelection(section.element)) return;
      const info = section.context.getSectionInfo(section.element);
      if (!info || info.text !== content) return;
      const lines = content.split('\n');
      const from = lines.slice(0, info.lineStart).reduce((sum, line) => sum + line.length + 1, 0);
      const to = lines.slice(0, info.lineEnd + 1).reduce((sum, line) => sum + line.length + 1, 0);
      if (!derived.has(section.context.sourcePath)) derived.set(section.context.sourcePath, clippingHighlights(content, references));
      const ranges = derived.get(section.context.sourcePath)!.filter(range => range.paragraphFrom >= from && range.paragraphTo <= to);
      const paragraphs = [...section.element.querySelectorAll<HTMLElement>('p')].filter(paragraph => !paragraph.closest('blockquote, li, .footnotes, .footnote'));
      if (section.element.matches('p')) paragraphs.unshift(section.element);
      // Equal paragraphs within one rendered section cannot establish which occurrence owns a DOM node.
      for (const paragraph of paragraphs) {
        if (paragraphs.filter(candidate => sameClippingParagraphText(candidate.textContent, paragraph.textContent ?? '')).length !== 1) continue;
        const matches = ranges.filter(range => sameClippingParagraphText(paragraph.textContent, range.paragraphText));
        if (new Set(matches.map(range => range.paragraphFrom)).size !== 1) continue;
        section.clean.push(decorateClippingParagraph(paragraph, matches, open));
        if (pills) {
          const paths = [...new Set(matches.flatMap(match => match.pillPaths ?? []))];
          const element = renderNotePills(paragraph.ownerDocument, paths, pills);
          if (element.childElementCount) { paragraph.after(element); section.clean.push(() => element.remove()); }
        }
      }
    } catch { /* Stale/missing source contexts have no indicators; never recover by global text search. */ }
  };
  const notify = () => {
    if (!valid()) return;
    revision++; snapshots.clear(); derived.clear();
    for (const update of editorSubscribers) update();
    for (const section of sections) void paint(section);
  };
  const refresh = async () => {
    if (!valid()) return;
    if (refreshing) { queued = true; return; }
    refreshing = true;
    const turn = revision;
    try {
      const changed = await index.refresh();
      if (valid() && turn === revision) { errorMessage = ''; if (changed) notify(); }
    } catch (error) {
      if (!valid() || turn !== revision) return;
      index.clear(); notify();
      const message = error instanceof Error ? error.message : String(error);
      if (message !== errorMessage) { errorMessage = message; new Notice(`Arbor: clipping highlights unavailable — ${message}`); }
    } finally {
      refreshing = false;
      if (queued) { queued = false; void refresh(); }
    }
  };
  const request = () => {
    if (!valid()) return;
    clearTimeout(timer); clearTimeout(retry);
    index.clear(); notify();
    timer = setTimeout(() => { void refresh(); }, 100);
    // Fileclass may recognise a newly-created/reclassified clipping after its native metadata event.
    retry = setTimeout(() => { void refresh(); }, 1000);
  };
  const changes = new Map<TFile, number>();
  let changeTurn = 0;
  const fileChanged = async (file?: TFile) => {
    const previous = file && snapshots.get(file.path);
    if (!file || !previous || index.has(file.path)) { request(); return; }
    const path = file.path, turn = ++changeTurn, currentRevision = revision;
    changes.set(file, turn);
    try {
      const [before, after] = await Promise.all([previous, plugin.app.vault.read(file)]);
      if (!valid() || changes.get(file) !== turn || revision !== currentRevision) return;
      if (file.path !== path || plugin.app.vault.getFileByPath(path) !== file || !sameClippingSource(before, after)) { request(); return; }
      // Native preview retains its paragraph nodes for position-only updates. Keep their marks too.
      // New sections and editor offsets must still use the latest frontmatter length.
      snapshots.set(path, Promise.resolve(after)); derived.delete(path);
      for (const section of sections) if (section.context.sourcePath === path && !section.clean.length) void paint(section);
      for (const update of editorSubscribers) update();
    } catch { if (valid() && changes.get(file) === turn) request(); }
    finally { if (changes.get(file) === turn) changes.delete(file); }
  };
  const installDocument = (doc: Document) => {
    if (documents.has(doc)) return;
    const style = doc.createElement('style'); style.dataset.arborClippingHighlights = ''; style.textContent = clippingPreviewCss + notePillCss; doc.head.appendChild(style);
    let wasSelecting = !!doc.getSelection() && !doc.getSelection()!.isCollapsed;
    const selected = () => {
      const selecting = !!doc.getSelection() && !doc.getSelection()!.isCollapsed;
      if (wasSelecting && !selecting) for (const section of sections) if (section.element.ownerDocument === doc) void paint(section);
      wasSelecting = selecting;
    };
    const clean = () => { style.remove(); doc.removeEventListener('selectionchange', selected); doc.defaultView?.removeEventListener('pagehide', clean); documents.delete(doc); };
    doc.addEventListener('selectionchange', selected);
    doc.defaultView?.addEventListener('pagehide', clean);
    documents.set(doc, clean);
  };
  plugin.registerEditorExtension(clippingEditorExtension({
    path: state => state.field(editorInfoField, false)?.file?.path,
    ranges: (path, content) => valid() ? clippingHighlights(content, index.forSource(path)) : [], open, pills,
    subscribe: update => { editorSubscribers.add(update); return () => editorSubscribers.delete(update); },
  }));
  plugin.registerMarkdownPostProcessor((element, context) => {
    if (!valid()) return;
    installDocument(element.ownerDocument);
    const section: Section = { element, context, clean: [], turn: 0 };
    sections.add(section);
    const child = new MarkdownRenderChild(element);
    child.register(() => { sections.delete(section); section.turn++; for (const clean of section.clean) clean(); });
    context.addChild(child); void paint(section);
  }, 100);
  plugin.registerEvent(plugin.app.vault.on('create', request));
  plugin.registerEvent(plugin.app.vault.on('modify', file => { void fileChanged(plugin.app.vault.getFileByPath(file.path) ?? undefined); }));
  plugin.registerEvent(plugin.app.vault.on('delete', request));
  plugin.registerEvent(plugin.app.vault.on('rename', request));
  plugin.registerEvent(plugin.app.metadataCache.on('changed', file => { void fileChanged(file); }));
  // Resolution is not evidence that a saved quotation changed. Publish only a changed reverse index.
  plugin.registerEvent(plugin.app.metadataCache.on('resolved', () => { void refresh(); }));
  plugin.registerEvent(plugin.app.workspace.on('file-open', request));
  plugin.addCommand({ id: 'refresh-clipping-highlights', name: 'Refresh clipping highlights', callback: request });
  plugin.addCommand({ id: 'open-clippings-in-note', name: 'Open clippings in current note', callback: () => {
    const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view?.file) return;
    open(clippingHighlights(view.getViewData(), index.forSource(view.file.path)).flatMap(range => range.paths), false);
  } });
  const poll = setInterval(() => {
    // v1 has no public plugin/settings lifecycle event. Poll identity only, not all clipping bodies.
    const current = configuration();
    if (current.some((value, at) => value !== lastConfiguration[at])) {
      lastConfiguration = current; request();
    }
  }, 1500);
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer); clearTimeout(retry); clearInterval(poll);
    signal.removeEventListener('abort', dispose);
    index.clear();
    for (const update of editorSubscribers) update();
    editorSubscribers.clear();
    for (const section of sections) { section.turn++; for (const clean of section.clean) clean(); }
    sections.clear(); snapshots.clear(); derived.clear(); changes.clear();
    for (const clean of documents.values()) clean(); documents.clear();
    for (const picker of pickers) picker.close(); pickers.clear();
  };
  plugin.register(dispose);
  signal.addEventListener('abort', dispose, { once: true });
  if (signal.aborted) dispose();
  plugin.app.workspace.onLayoutReady(() => { if (valid()) request(); });
  return { refresh: request, dispose };
}

class ClippingPicker extends SuggestModal<TFile> {
  closed?: () => void;
  constructor(app: Plugin['app'], private readonly files: TFile[], private readonly choose: (file: TFile) => void) {
    super(app); this.setPlaceholder('Choose a clipping');
  }
  getSuggestions(query: string): TFile[] { return this.files.filter(file => file.path.toLocaleLowerCase().includes(query.toLocaleLowerCase())); }
  renderSuggestion(file: TFile, element: HTMLElement): void { element.createEl('div', { text: file.basename }); element.createEl('small', { text: file.path }); }
  onChooseSuggestion(file: TFile): void { this.choose(file); }
  onClose(): void { super.onClose(); this.closed?.(); }
}
