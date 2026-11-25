// THROWAWAY experiment. Never imported by src/main.ts or included in the Arbor build.
import { Plugin, MarkdownView, MarkdownRenderChild, Notice, apiVersion } from 'obsidian';
import type { MarkdownPostProcessorContext } from 'obsidian';

const article = '_Arbor proof/Article.md';

type Section = { element: HTMLElement; context: MarkdownPostProcessorContext };
export default class NativeReadingProof extends Plugin {
  version = apiVersion;
  sections: Section[] = [];
  touched = new Set<HTMLElement>();

  onload() {
    this.registerMarkdownPostProcessor((element, context) => {
      if (!context.sourcePath.startsWith('_Arbor proof/')) return;
      // Native processing can precede DOM attachment. Filter at use, not during its render batch.
      this.sections = this.sections.filter(section => section.element !== element);
      const record = { element, context };
      this.sections.push(record);
      const owner = this;
      context.addChild(new class extends MarkdownRenderChild {
        onunload() { owner.sections = owner.sections.filter(section => section !== record); }
      }(element));
    });
    this.registerEvent(this.app.workspace.on('file-open', file => { if (file?.path !== article) this.flow(); }));
    this.addCommand({ id: 'public-columns', name: 'PROOF: try columns on public preview container', callback: () => this.columns('public') });
    this.addCommand({ id: 'internal-columns', name: 'PROOF: try internal-wrapper columns (unsupported)', callback: () => this.columns('internal') });
    this.addCommand({ id: 'native-flow', name: 'PROOF: restore native flow', callback: () => this.flow() });
  }

  current(): MarkdownView {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || view.file?.path !== article || view.getMode() !== 'preview') throw new Error('Open only the synthetic Article in native reading mode.');
    return view;
  }

  flow() {
    for (const element of this.touched) {
      element.classList.remove('arbor-proof-public-columns', 'arbor-proof-internal-columns', 'arbor-proof-constrained');
      element.style.removeProperty('--arbor-proof-width');
      element.style.removeProperty('--arbor-proof-height');
    }
    this.touched.clear();
  }

  columns(candidate: 'public' | 'internal' | 'internal-constrained') {
    this.flow();
    const root = this.current().previewMode.containerEl;
    const element = candidate === 'public' ? root : root.querySelector<HTMLElement>('.markdown-preview-sizer');
    if (!element) throw new Error('Candidate wrapper not present; no replacement renderer will be created.');
    const rect = root.getBoundingClientRect();
    element.style.setProperty('--arbor-proof-width', `${Math.max(100, rect.width - 64)}px`);
    element.style.setProperty('--arbor-proof-height', `${Math.max(100, rect.height - 64)}px`);
    element.classList.add(candidate === 'public' ? 'arbor-proof-public-columns' : 'arbor-proof-internal-columns');
    if (candidate === 'internal-constrained') element.classList.add('arbor-proof-constrained');
    this.touched.add(element);
    new Notice(`THROWAWAY proof: ${candidate} container columns; inspect coverage, not just appearance.`);
  }

  viewport(): HTMLElement {
    const root = this.current().previewMode.containerEl;
    const found = [root, ...root.querySelectorAll<HTMLElement>('*')].find(element =>
      /(auto|scroll)/.test(getComputedStyle(element).overflowY) && element.clientHeight > 100 && (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth));
    if (!found) throw new Error('No native vertical scroll viewport found through browser geometry.');
    return found;
  }

  screenStep(direction: number) {
    const viewport = this.viewport();
    const before = viewport.scrollTop;
    viewport.scrollTo({ top: Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight,
      before + direction * (viewport.clientHeight - 32))), behavior: 'instant' as ScrollBehavior });
    return { before, after: viewport.scrollTop, height: viewport.clientHeight,
      note: 'Native vertical screenful step with overlap, NOT horizontal column pagination.' };
  }

  rangeFor(text: string, occurrence = 0, root: HTMLElement = this.current().previewMode.containerEl): Range | null {
    const nodes: Text[] = [];
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const joined = nodes.map(node => node.data).join('');
    let start = -1;
    for (let index = 0; index <= occurrence; index++) { start = joined.indexOf(text, start + 1); if (start < 0) return null; }
    let offset = 0;
    const range = root.ownerDocument.createRange();
    for (const node of nodes) {
      if (start >= offset && start < offset + node.length) range.setStart(node, start - offset);
      const end = start + text.length;
      if (end > offset && end <= offset + node.length) { range.setEnd(node, end - offset); break; }
      offset += node.length;
    }
    return range;
  }

  select(text: string, occurrence = 0, paragraphPrefix?: string) {
    const paragraph = paragraphPrefix ? this.rangeFor(paragraphPrefix)?.startContainer.parentElement?.closest('p') : undefined;
    if (paragraphPrefix && !paragraph) return { found: false };
    const range = this.rangeFor(text, occurrence, paragraph || undefined);
    if (!range) return { found: false };
    const selection = range.startContainer.ownerDocument!.getSelection()!;
    selection.removeAllRanges(); selection.addRange(range);
    return { found: true, ...this.selectionContext() };
  }

  rangeAtSourceLine(text: string, line: number): Range | null {
    const view = this.current(), root = view.previewMode.containerEl;
    for (const section of this.sections) {
      if (!root.contains(section.element) || section.context.sourcePath !== view.file!.path) continue;
      const info = section.context.getSectionInfo(section.element);
      if (info && info.text === view.previewMode.get() && line >= info.lineStart && line <= info.lineEnd) {
        const range = this.rangeFor(text, 0, section.element);
        if (range) return range;
      }
    }
    return null;
  }

  /** Controlled plain-text fixture anchor, not a generic Markdown anchor implementation. */
  async restore(text: string, displayedText = text) {
    this.current().previewMode.containerEl.ownerDocument.getSelection()?.removeAllRanges();
    const source = await this.app.vault.cachedRead(this.current().file!);
    const at = source.indexOf(text);
    if (at < 0 || source.indexOf(text, at + 1) >= 0) return { restored: false, reason: 'Anchor absent or ambiguous in source' };
    const line = source.slice(0, at).split('\n').length - 1;
    // A native view can render its first section before its initial position restore has finished.
    // Bounded feedback uses the public method only; it does not patch or force the renderer.
    let attempts = 0;
    await new Promise<void>((resolve, reject) => {
      const end = performance.now() + 5000;
      let stable = 0;
      const check = () => {
        if (this.rangeAtSourceLine(displayedText, line)) stable++; else stable = 0;
        if (stable === 3) { resolve(); return; }
        if (performance.now() > end) { reject(new Error('Anchor did not render after bounded public applyScroll attempts')); return; }
        if (!stable && attempts < 8) { attempts++; this.current().previewMode.applyScroll(line); }
        requestAnimationFrame(check);
      };
      check();
    });
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const range = this.rangeAtSourceLine(displayedText, line);
    if (!range) return { restored: false, reason: 'Native rendering replaced the target during layout', line };
    const viewport = this.viewport();
    const rect = range.getBoundingClientRect();
    viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - 24;
    viewport.scrollLeft += rect.left - viewport.getBoundingClientRect().left - 24;
    const finalRange = this.rangeAtSourceLine(displayedText, line);
    if (!finalRange) return { restored: false, reason: 'Native rendering replaced the target during alignment', line };
    return { restored: true, anchor: text, line, attempts, top: finalRange.getBoundingClientRect().top - viewport.getBoundingClientRect().top };
  }

  textVisible(text: string) {
    const bounds = this.current().previewMode.containerEl.getBoundingClientRect();
    return [...(this.rangeFor(text)?.getClientRects() || [])].some(rect =>
      rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1);
  }

  contentObservation() {
    const root = this.current().previewMode.containerEl;
    const bounds = root.getBoundingClientRect();
    const visible = (text: string) => [...(this.rangeFor(text)?.getClientRects() || [])].some(rect =>
      rect.top < bounds.bottom && rect.bottom > bounds.top && rect.left < bounds.right && rect.right > bounds.left);
    const image = root.querySelector<HTMLImageElement>('img[src*="tall.svg"]');
    const rect = image?.getBoundingClientRect();
    const slice = rect && rect.bottom > bounds.top && rect.top < bounds.bottom ?
      {start:Math.max(0,bounds.top-rect.top),end:Math.min(rect.height,bounds.bottom-rect.top),height:rect.height,complete:image!.complete,naturalHeight:image!.naturalHeight}:null;
    const horizontal = (element: HTMLElement | null) => {
      if(!element) return null;
      let viewport:HTMLElement|null=element;
      while(viewport && viewport!==root && !(/(auto|scroll)/.test(getComputedStyle(viewport).overflowX) && viewport.scrollWidth>viewport.clientWidth))viewport=viewport.parentElement;
      if(!viewport)return null;
      const before=viewport.scrollLeft;viewport.scrollLeft=viewport.scrollWidth;
      const result={tag:viewport.tagName,classes:viewport.className,width:viewport.clientWidth,extent:viewport.scrollWidth,reached:viewport.scrollLeft};
      viewport.scrollLeft=before;return result;
    };
    return {imageSlice:slice,codeFirstVisible:visible('LONG_CODE_0 wide'),codeLastVisible:visible('LONG_CODE_89 wide'),
      calloutVisible:visible('Callout text belongs to this article'),footnoteVisible:visible('Native footnote text is generated reading content.'),
      wideCode:horizontal(root.querySelector('pre')),wideTable:horizontal(root.querySelector('table'))};
  }

  async snapshot() {
    const view = this.current();
    const root = view.previewMode.containerEl;
    const rect = root.getBoundingClientRect();
    const geometry = (element: HTMLElement) => ({ tag: element.tagName, classes: element.className,
      clientWidth: element.clientWidth, clientHeight: element.clientHeight, scrollWidth: element.scrollWidth,
      scrollHeight: element.scrollHeight, scrollLeft: element.scrollLeft, scrollTop: element.scrollTop,
      columns: getComputedStyle(element).columnWidth, overflow: getComputedStyle(element).overflow });
    const visible = [...root.querySelectorAll('p')].filter(element => {
      const bounds = element.getBoundingClientRect(); return bounds.bottom > rect.top && bounds.top < rect.bottom && bounds.right > rect.left && bounds.left < rect.right;
    }).map(element => element.textContent?.slice(0, 90));
    const text = root.textContent || '';
    return { type: view.getViewType(), mode: view.getMode(), path: view.file?.path,
      root: geometry(root), children: [...root.children].map(element => geometry(element as HTMLElement)),
      sourceLength: (await this.app.vault.cachedRead(view.file!)).length, previewLength: view.previewMode.get().length,
      nativeScroll: view.previewMode.getScroll(), visible,
      visibleParagraphMarkers: visible.map(value => value?.match(/PROOF_P\d{3}/)?.[0]).filter((id): id is string => !!id && this.textVisible(id)),
      renderedParagraphs: (text.match(/PROOF_P\d{3}/g) || []).length,
      hasFinalText: text.includes('END_OF_NATIVE_READING_FIXTURE'),
      finalVisible: [...(this.rangeFor('END_OF_NATIVE_READING_FIXTURE')?.getClientRects() || [])].some(bounds =>
        bounds.bottom > rect.top && bounds.top < rect.bottom && bounds.right > rect.left && bounds.left < rect.right),
      selection: root.ownerDocument.getSelection()?.toString(),
      liveSections: this.sections.filter(section => section.element.isConnected && root.contains(section.element)).map(section => {
        const info = section.context.getSectionInfo(section.element);
        return { sourcePath: section.context.sourcePath, docId: section.context.docId, start: info?.lineStart, end: info?.lineEnd,
          sourceTextLength: info?.text.length, first: section.element.textContent?.slice(0, 70) };
      }) };
  }

  /** Instrument source provenance using only the current postprocessor context, never cached line numbers. */
  selectionContext() {
    const view = this.current();
    const root = view.previewMode.containerEl;
    const selection = root.ownerDocument.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return { accepted: false, reason: 'No selection' };
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return { accepted: false, reason: 'Outside active preview' };
    const owning = (node: Node) => this.sections.filter(section => section.element.isConnected && root.contains(section.element) && section.element.contains(node))
      .sort((left, right) => left.element.contains(right.element) ? 1 : -1)[0];
    const start = owning(range.startContainer), end = owning(range.endContainer);
    if (!start || !end) return { accepted: false, reason: 'No current public section context' };
    if (start.context.sourcePath !== article || end.context.sourcePath !== article) return { accepted: false, reason: 'Foreign embed', sourcePath: start.context.sourcePath };
    const info = start.context.getSectionInfo(range.startContainer.parentElement!);
    const endInfo = end.context.getSectionInfo(range.endContainer.parentElement!);
    if (!info || !endInfo) return { accepted: false, reason: 'Section context unavailable' };
    if (start.context.docId !== end.context.docId || info.lineStart !== endInfo.lineStart || info.lineEnd !== endInfo.lineEnd)
      return { accepted: false, reason: 'This proof maps only one current source section' };
    if (this.sections.some(section => section.element.isConnected && root.contains(section.element) &&
      section.context.sourcePath !== article && range.intersectsNode(section.element)))
      return { accepted: false, reason: 'Selection crosses foreign rendered content' };
    // Whole-file text is observed in this host, not guaranteed by the declaration: verify rather than assume.
    if (info.text !== view.previewMode.get() || endInfo.text !== info.text)
      return { accepted: false, reason: 'Whole-source context not verified for this host/rendering' };
    return { accepted: true, quote: range.toString(), sourcePath: start.context.sourcePath, lineStart: info.lineStart, lineEnd: info.lineEnd,
      sourceTextLength: info.text.length, sourceExcerpt: info.text.split('\n').slice(info.lineStart, info.lineEnd + 1).join('\n'),
      limitation: 'Section provenance only; this does not prove a generic exact Markdown character-offset map.' };
  }

  onunload() { this.flow(); this.sections = []; }
}
