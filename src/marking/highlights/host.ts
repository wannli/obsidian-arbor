import { notify as notifyUser } from '../../platform/notice.ts';
import { MarkdownRenderChild, MarkdownView, SuggestModal, editorInfoField } from 'obsidian';
import { errorMessage as describeError } from '../../platform/async.ts';
import { frontmatterProperties, splitFrontmatter } from '../../platform/note/frontmatter.ts';
import { readWatchCacheMetadata } from '../../platform/note/watch-cache-metadata.ts';
import { lineOffset } from '../../platform/note/offsets.ts';
import { transcriptPresentation } from '../../platform/transcript.ts';
import {
  pinFileclass,
  fileclassMembership,
  fileclassConfigurationIdentity,
} from '../../platform/fileclass.ts';
import { HighlightCache } from './cache.ts';
import { HighlightScheduler } from './scheduler.ts';
import type { MarkdownPostProcessorContext, Plugin, TFile } from 'obsidian';
import { ClippingHighlightIndex } from './index.ts';
import { clippingHighlights } from './derive.ts';
import { renderedClippingProse } from '../rendered-text.ts';
import { clippingEditorExtension } from './editor.ts';
import { notePillCss } from './note-pills.ts';
import type { NotePillProvider } from './note-pills.ts';
import {
  decorateClippingParagraph,
  hasClippingSelection,
  sameClippingParagraphText,
} from './preview.ts';

interface Section {
  element: HTMLElement;
  context: MarkdownPostProcessorContext;
  clean: (() => void)[];
  turn: number;
  pendingSelection: boolean;
  pillCount: number;
  stopWatching?: () => void;
}

interface TranscriptParagraph {
  element: HTMLElement;
  lineStart: number;
  lineEnd: number;
}
interface TranscriptMount {
  file: TFile;
  path: string;
  snapshot: string;
  paragraphs: readonly TranscriptParagraph[];
  clean: (() => void)[];
  turn: number;
  pendingSelection: boolean;
  dispose(): void;
}

/** Reading-position/cache metadata may change without invalidating source passages or link resolution. */
function sameClippingSource(previous: string, next: string): boolean {
  if (previous === next) return true;
  const before = splitFrontmatter(previous),
    after = splitFrontmatter(next);
  if (!before.exists || !after.exists || before.body !== after.body) return false;
  try {
    const a: unknown = frontmatterProperties(previous),
      b: unknown = frontmatterProperties(next);
    if (
      !a ||
      !b ||
      typeof a !== 'object' ||
      typeof b !== 'object' ||
      Array.isArray(a) ||
      Array.isArray(b)
    )
      return false;
    const entries = (value: object, ignored: readonly string[]) =>
      Object.entries(value)
        .filter(([key]) => !ignored.includes(key))
        .sort(([a], [b]) => a.localeCompare(b));
    const readingPosition = ['bookmark', 'dog_ear', 'playback_seconds'];
    const samePositionOnly =
      JSON.stringify(entries(a, readingPosition)) === JSON.stringify(entries(b, readingPosition));
    const cacheKeys = ['video_cache_status', 'video_cache_error'];
    const cacheValuesSame = cacheKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(a, key) ===
          Object.prototype.hasOwnProperty.call(b, key) &&
        JSON.stringify((a as Record<string, unknown>)[key]) ===
          JSON.stringify((b as Record<string, unknown>)[key]),
    );
    // Preserve the legacy position-only path without imposing new YAML restrictions
    // when cache metadata is unchanged (including authored anchors and tags).
    if (cacheValuesSame) return samePositionOnly;
    // Validate cache keys only when their drift needs the new exception.
    readWatchCacheMetadata(previous);
    readWatchCacheMetadata(next);
    const operational = [...readingPosition, ...cacheKeys];
    return JSON.stringify(entries(a, operational)) === JSON.stringify(entries(b, operational));
  } catch {
    return false;
  }
}

/** Compose a read-only reverse index with native editors, previews and trusted text projections. */
export function registerClippingHighlights(
  plugin: Plugin,
  getFileclass: () => unknown,
  getClass: () => string,
  signal: AbortSignal,
  edit?: (path: string, anchor: HTMLElement) => void,
  activeSource?: () => TFile | undefined,
): {
  refresh(): void;
  quotation(source: TFile, owner: TFile): string | undefined;
  dispose(): void;
  decorateTranscript(
    file: TFile,
    snapshot: string,
    paragraphs: readonly TranscriptParagraph[],
  ): () => void;
} {
  const index = new ClippingHighlightIndex(plugin.app, getFileclass, getClass, signal);
  const sections = new Set<Section>();
  const transcripts = new Set<TranscriptMount>();
  const editorSubscribers = new Set<() => void>();
  const documents = new Map<Document, { dispose(): void; users: number }>();
  let stopped = false,
    revision = 0;
  let errorMessage = '';
  const configuration = () => [...fileclassConfigurationIdentity(getFileclass), getClass()];
  let lastConfiguration = configuration();
  const cache = new HighlightCache(
    (path) => plugin.app.vault.getFileByPath(path),
    (file) => plugin.app.vault.read(file),
  );
  const valid = () => !stopped && !signal.aborted;
  const configurationCurrent = () =>
    configuration().every((value, at) => value === lastConfiguration[at]);
  const open = (paths: string[], newTab: boolean) => {
    if (!valid()) return;
    const files = [...new Set(paths)]
      .filter((path) => index.has(path))
      .map((path) => plugin.app.vault.getFileByPath(path))
      .filter((file): file is TFile => !!file);
    const choose = async (file: TFile) => {
      try {
        if (!valid() || !index.has(file.path) || plugin.app.vault.getFileByPath(file.path) !== file)
          throw new Error('The clipping is no longer available.');
        await plugin.app.workspace.getLeaf(newTab).openFile(file);
      } catch (error) {
        if (valid()) notifyUser(describeError(error));
      }
    };
    if (files.length === 1) void choose(files[0]);
    else if (files.length > 1) {
      const picker = new ClippingPicker(plugin.app, files, (file) => {
        void choose(file);
      });
      pickers.add(picker);
      picker.closed = () => pickers.delete(picker);
      picker.open();
    } else notifyUser('No matching clipping is available.');
  };
  const pills: NotePillProvider | undefined = edit
    ? {
        note: (path) => index.presentation(path),
        edit: (path, anchor) => {
          if (valid() && index.has(path)) edit(path, anchor);
          else if (valid()) notifyUser('The captured owner changed. Refresh the passage.');
        },
        open: (path, newTab) => {
          const file = index.destination(path);
          if (!valid() || !file) {
            if (valid()) notifyUser('This saved note link changed. Refresh the passage.');
            return;
          }
          void plugin.app.workspace
            .getLeaf(newTab)
            .openFile(file)
            .catch((error) => {
              if (valid()) notifyUser(`Arbor: ${String(error)}`);
            });
        },
      }
    : undefined;
  const pickers = new Set<ClippingPicker>();
  const paint = async (section: Section) => {
    const turn = ++section.turn;
    const currentRevision = revision;
    if (
      !valid() ||
      !section.element.isConnected ||
      section.element.closest('.internal-embed, .markdown-embed')
    )
      return;
    if (hasClippingSelection(section.element)) {
      section.pendingSelection = true;
      return;
    }
    section.pendingSelection = false;
    section.pillCount = 0;
    for (const clean of section.clean) clean();
    section.clean = [];
    const references = index.forSource(section.context.sourcePath);
    if (!references.length) return;
    try {
      const content = await cache.snapshot(section.context.sourcePath);
      if (
        !valid() ||
        section.turn !== turn ||
        revision !== currentRevision ||
        !sections.has(section) ||
        !section.element.isConnected
      )
        return;
      if (hasClippingSelection(section.element)) {
        section.pendingSelection = true;
        return;
      }
      const info = section.context.getSectionInfo(section.element);
      if (!info || info.text !== content) return;
      const from = lineOffset(content, info.lineStart);
      const to = lineOffset(content, info.lineEnd + 1);
      const ranges = cache
        .ranges(section.context.sourcePath, content, references)
        .filter((range) => range.paragraphFrom >= from && range.paragraphTo <= to);
      const paragraphs = [...section.element.querySelectorAll<HTMLElement>('p')].filter(
        // Quote paragraphs still require exact source-derived ranges below. Lists,
        // footnotes and unsupported quote structures never gain guessed indicators.
        (paragraph) => !paragraph.closest('li, .footnotes, .footnote'),
      );
      if (section.element.matches('p')) paragraphs.unshift(section.element);
      // Equal paragraphs within one rendered section cannot establish which occurrence owns a DOM node.
      for (const paragraph of paragraphs) {
        if (
          paragraphs.filter((candidate) =>
            sameClippingParagraphText(
              renderedClippingProse(candidate).text,
              renderedClippingProse(paragraph).text,
            ),
          ).length !== 1
        )
          continue;
        const matches = ranges.filter((range) =>
          sameClippingParagraphText(renderedClippingProse(paragraph).text, range.paragraphText),
        );
        if (new Set(matches.map((range) => range.paragraphFrom)).size !== 1) continue;
        section.clean.push(decorateClippingParagraph(paragraph, matches, open, pills));
      }
      section.pillCount = section.element.querySelectorAll('.arbor-note-pills').length;
    } catch {
      /* Stale/missing source contexts have no indicators; never recover by global text search. */
    }
  };
  const transcriptSelected = (mount: TranscriptMount) =>
    mount.paragraphs.some(({ element }) => hasClippingSelection(element));
  const paintTranscript = async (mount: TranscriptMount) => {
    const turn = ++mount.turn,
      currentRevision = revision;
    if (!valid() || !transcripts.has(mount)) return;
    if (transcriptSelected(mount)) {
      mount.pendingSelection = true;
      return;
    }
    mount.pendingSelection = false;
    mount.clean.splice(0).forEach((clean) => clean());
    const references = index.forSource(mount.path);
    if (!references.length) return;
    try {
      if (
        mount.file.path !== mount.path ||
        plugin.app.vault.getFileByPath(mount.path) !== mount.file
      )
        return;
      const saved = await plugin.app.vault.read(mount.file);
      if (
        !valid() ||
        !transcripts.has(mount) ||
        mount.turn !== turn ||
        revision !== currentRevision ||
        !sameClippingSource(mount.snapshot, saved) ||
        mount.file.path !== mount.path ||
        plugin.app.vault.getFileByPath(mount.path) !== mount.file
      )
        return;
      if (transcriptSelected(mount)) {
        mount.pendingSelection = true;
        return;
      }
      cache.positionUpdated(mount.path, saved);
      const ranges = clippingHighlights(mount.snapshot, references);
      const byLines = new Map<string, typeof ranges>();
      for (const range of ranges) {
        const start = mount.snapshot.slice(0, range.paragraphFrom).split('\n').length - 1,
          end = mount.snapshot.slice(0, range.paragraphTo).split('\n').length - 1,
          key = `${start}:${end}`;
        const group = byLines.get(key) ?? [];
        group.push(range);
        byLines.set(key, group);
      }
      const elements = new Map<HTMLElement, number>(),
        bounds = new Map<string, number>();
      for (const { element, lineStart, lineEnd } of mount.paragraphs) {
        const key = `${lineStart}:${lineEnd}`;
        elements.set(element, (elements.get(element) ?? 0) + 1);
        bounds.set(key, (bounds.get(key) ?? 0) + 1);
      }
      for (const { element, lineStart, lineEnd } of mount.paragraphs) {
        const key = `${lineStart}:${lineEnd}`;
        if (!element.isConnected || elements.get(element) !== 1 || bounds.get(key) !== 1) continue;
        const matches = (byLines.get(key) ?? []).flatMap((range) => {
          const presentation = transcriptPresentation(range.paragraphText);
          if (element.textContent !== presentation.text) return [];
          const textFrom = Math.max(0, range.textFrom - presentation.prefixLength),
            textTo = Math.min(presentation.text.length, range.textTo - presentation.prefixLength);
          return textTo > textFrom
            ? [{ ...range, paragraphText: presentation.text, textFrom, textTo }]
            : [];
        });
        if (new Set(matches.map((range) => range.paragraphFrom)).size !== 1) continue;
        const mounted = () =>
          valid() &&
          transcripts.has(mount) &&
          mount.file.path === mount.path &&
          plugin.app.vault.getFileByPath(mount.path) === mount.file;
        mount.clean.push(
          decorateClippingParagraph(
            element,
            matches,
            (paths, newTab) => {
              if (mounted()) open(paths, newTab);
            },
            pills && {
              note: pills.note,
              edit: (path, anchor) => {
                if (mounted()) pills.edit(path, anchor);
              },
              open: (path, newTab) => {
                if (mounted()) pills.open(path, newTab);
              },
            },
          ),
        );
      }
    } catch {
      // A failed current paint owns only its annotations, not a newer turn's DOM.
      // Never unwrap a live Range or recover through global text matching.
      if (mount.turn !== turn || !transcripts.has(mount)) return;
      if (transcriptSelected(mount)) mount.pendingSelection = true;
      else mount.clean.splice(0).forEach((clean) => clean());
    }
  };
  const notify = () => {
    if (!valid()) return;
    revision++;
    cache.clear();
    for (const update of editorSubscribers) update();
    for (const section of sections) void paint(section);
    for (const mount of transcripts) void paintTranscript(mount);
  };
  const scheduler = new HighlightScheduler({
    valid,
    revision: () => revision,
    clear: () => index.clear(),
    publish: notify,
    refresh: () => index.refresh(),
    recovered: () => {
      errorMessage = '';
      // Inspection fails closed temporarily. Newly mounted views still need a paint
      // when an identical index becomes usable again; leave existing marks intact.
      for (const update of editorSubscribers) update();
      for (const mount of transcripts)
        if (!mount.paragraphs.some(({ element }) => element.querySelector('.arbor-clipped')))
          void paintTranscript(mount);
      for (const section of sections)
        if (section.element.isConnected && !section.element.querySelector('.arbor-clipped'))
          void paint(section);
    },
    report: (error) => {
      const message = describeError(error);
      if (message !== errorMessage) {
        errorMessage = message;
        notifyUser(`clipping highlights unavailable — ${message}`);
      }
    },
  });
  const { request, refresh } = scheduler;
  const changes = new Map<TFile, number>();
  let changeTurn = 0;
  const fileChanged = async (file?: TFile) => {
    const previous = file && cache.peek(file.path);
    if (!file || !configurationCurrent() || index.has(file.path)) {
      request();
      return;
    }
    // Modifying a file cannot change native path resolution. Only a positively
    // verified nonmember with no source references can be irrelevant.
    if (!previous && index.forSource(file.path).length) {
      request();
      return;
    }
    const path = file.path,
      turn = ++changeTurn,
      currentRevision = revision;
    changes.set(file, turn);
    try {
      const session = pinFileclass(getFileclass, ['explain'], signal);
      // Schema definitions may be authoritative nonmembers yet affect every clipping.
      if (path === session.folder || path.startsWith(`${session.folder}/`)) {
        request();
        return;
      }
      if (!previous) {
        const membership = await session.read(() => session.api.explain(path));
        session.check();
        if (!valid() || changes.get(file) !== turn || revision !== currentRevision) return;
        if (
          !configurationCurrent() ||
          file.path !== path ||
          plugin.app.vault.getFileByPath(path) !== file ||
          fileclassMembership(membership, getClass().trim()) !== 'nonmember'
        )
          request();
        return;
      }
      const [before, after] = await Promise.all([previous, plugin.app.vault.read(file)]);
      session.check();
      if (!valid() || changes.get(file) !== turn || revision !== currentRevision) return;
      if (
        !configurationCurrent() ||
        file.path !== path ||
        plugin.app.vault.getFileByPath(path) !== file ||
        !sameClippingSource(before, after)
      ) {
        request();
        return;
      }
      // Native preview retains its paragraph nodes for position-only updates. Keep their marks too.
      // New sections and editor offsets must still use the latest frontmatter length.
      cache.positionUpdated(path, after);
      for (const section of sections)
        if (section.context.sourcePath === path && !section.clean.length) void paint(section);
      for (const update of editorSubscribers) update();
    } catch {
      if (valid() && changes.get(file) === turn) request();
    } finally {
      if (changes.get(file) === turn) changes.delete(file);
    }
  };
  const installDocument = (doc: Document) => {
    const existing = documents.get(doc);
    if (existing) {
      existing.users++;
      return () => {
        if (--existing.users === 0) existing.dispose();
      };
    }
    const style = doc.createElement('style');
    style.dataset.arborNotePills = '';
    style.textContent = notePillCss;
    doc.head.appendChild(style);
    let wasSelecting = !!doc.getSelection() && !doc.getSelection()!.isCollapsed;
    const selected = () => {
      const selecting = !!doc.getSelection() && !doc.getSelection()!.isCollapsed;
      if (!selecting) {
        for (const section of sections)
          if (section.element.ownerDocument === doc && (wasSelecting || section.pendingSelection))
            void paint(section);
        for (const mount of transcripts)
          if (
            mount.paragraphs.some(({ element }) => element.ownerDocument === doc) &&
            mount.pendingSelection
          )
            void paintTranscript(mount);
      }
      wasSelecting = selecting;
    };
    let cleaned = false;
    const clean = () => {
      if (cleaned) return;
      cleaned = true;
      style.remove();
      doc.removeEventListener('selectionchange', selected);
      doc.defaultView?.removeEventListener('pagehide', clean);
      if (documents.get(doc) === installed) documents.delete(doc);
    };
    doc.addEventListener('selectionchange', selected);
    doc.defaultView?.addEventListener('pagehide', clean);
    const installed = { dispose: clean, users: 1 };
    documents.set(doc, installed);
    return () => {
      if (--installed.users === 0) installed.dispose();
    };
  };
  const decorateTranscript = (
    file: TFile,
    snapshot: string,
    paragraphs: readonly TranscriptParagraph[],
  ): (() => void) => {
    if (!valid()) return () => {};
    const mount: TranscriptMount = {
      file,
      path: file.path,
      snapshot,
      paragraphs: [...paragraphs],
      clean: [],
      turn: 0,
      pendingSelection: false,
      dispose: () => {},
    };
    const ownerDocuments = [...new Set(paragraphs.map(({ element }) => element.ownerDocument))];
    const releaseDocuments = ownerDocuments.map(installDocument);
    transcripts.add(mount);
    void paintTranscript(mount);
    mount.dispose = () => {
      if (!transcripts.delete(mount)) return;
      mount.turn++;
      // Retiring a projection must not unwrap nodes under a live native Range.
      // Remove its subscription now; finish DOM teardown on collapse or page exit.
      const finish = () => {
        if (transcriptSelected(mount)) return;
        forceFinish();
      };
      const forceFinish = () => {
        ownerDocuments.forEach((doc) => {
          doc.removeEventListener('selectionchange', finish);
          doc.defaultView?.removeEventListener('pagehide', forceFinish);
        });
        mount.clean.splice(0).forEach((clean) => clean());
        releaseDocuments.forEach((release) => release());
      };
      if (!transcriptSelected(mount)) forceFinish();
      else
        ownerDocuments.forEach((doc) => {
          doc.addEventListener('selectionchange', finish);
          doc.defaultView?.addEventListener('pagehide', forceFinish, { once: true });
        });
    };
    return mount.dispose;
  };
  plugin.registerEditorExtension(
    clippingEditorExtension({
      path: (state) => state.field(editorInfoField, false)?.file?.path,
      ranges: (path, content) =>
        valid() ? clippingHighlights(content, index.forSource(path)) : [],
      open,
      pills,
      subscribe: (update) => {
        editorSubscribers.add(update);
        return () => editorSubscribers.delete(update);
      },
    }),
  );
  plugin.registerMarkdownPostProcessor((element, context) => {
    if (!valid()) return;
    const releaseDocument = installDocument(element.ownerDocument);
    const section: Section = {
      element,
      context,
      clean: [],
      turn: 0,
      pendingSelection: false,
      pillCount: 0,
    };
    sections.add(section);
    const child = new MarkdownRenderChild(element);
    child.register(() => {
      sections.delete(section);
      section.turn++;
      section.stopWatching?.();
      for (const clean of section.clean) clean();
      releaseDocument();
    });
    context.addChild(child);
    // Native preview can replace inline controls without rebuilding its section or the index.
    // Watch only sections that actually had pills; our own repaint updates the expected count.
    const Observer = element.ownerDocument.defaultView?.MutationObserver;
    const observer =
      pills && Observer
        ? new Observer(() => {
            if (
              valid() &&
              sections.has(section) &&
              section.pillCount > element.querySelectorAll('.arbor-note-pills').length
            )
              void paint(section);
          })
        : undefined;
    observer?.observe(element, { childList: true, subtree: true });
    section.stopWatching = () => observer?.disconnect();
    if (element.isConnected) void paint(section);
    else {
      // Native reading mode post-processes detached sections before attaching them.
      // Index equality is not a render event: paint once attachment makes offsets usable.
      const Observer = element.ownerDocument.defaultView?.MutationObserver;
      if (!Observer) return;
      const observer = new Observer(() => {
        if (!valid() || !sections.has(section)) {
          observer.disconnect();
          return;
        }
        if (!element.isConnected) return;
        observer.disconnect();
        void paint(section);
      });
      observer.observe(element.ownerDocument, { childList: true, subtree: true });
      section.clean.push(() => observer.disconnect());
    }
  }, 100);
  plugin.registerEvent(plugin.app.vault.on('create', request));
  plugin.registerEvent(
    plugin.app.vault.on('modify', (file) => {
      void fileChanged(plugin.app.vault.getFileByPath(file.path) ?? undefined);
    }),
  );
  plugin.registerEvent(plugin.app.vault.on('delete', request));
  plugin.registerEvent(plugin.app.vault.on('rename', request));
  plugin.registerEvent(
    plugin.app.metadataCache.on('changed', (file) => {
      void fileChanged(file);
    }),
  );
  // Resolution is not evidence that a saved quotation changed. Publish only a changed reverse index.
  plugin.registerEvent(
    plugin.app.metadataCache.on('resolved', () => {
      void refresh();
    }),
  );
  plugin.registerEvent(plugin.app.workspace.on('file-open', request));
  plugin.addCommand({
    id: 'refresh-clipping-highlights',
    name: 'Refresh clipping highlights',
    callback: request,
  });
  plugin.addCommand({
    id: 'open-clippings-in-note',
    name: 'Open clippings in current note',
    callback: () => {
      const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
      if (view?.file) {
        open(
          clippingHighlights(view.getViewData(), index.forSource(view.file.path)).flatMap(
            (range) => range.paths,
          ),
          false,
        );
        return;
      }
      const file = activeSource?.();
      if (!file || !valid()) return;
      const path = file.path;
      void plugin.app.vault
        .read(file)
        .then((snapshot) => {
          if (
            !valid() ||
            activeSource?.() !== file ||
            file.path !== path ||
            plugin.app.vault.getFileByPath(path) !== file
          )
            return;
          open(
            clippingHighlights(snapshot, index.forSource(path)).flatMap((range) => range.paths),
            false,
          );
        })
        .catch((error) => {
          if (valid()) notifyUser(describeError(error));
        });
    },
  });
  const poll = setInterval(() => {
    // v1 has no public plugin/settings lifecycle event. Poll identity only, not all clipping bodies.
    const current = configuration();
    if (current.some((value, at) => value !== lastConfiguration[at])) {
      lastConfiguration = current;
      request();
    }
  }, 1500);
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    scheduler.dispose();
    clearInterval(poll);
    signal.removeEventListener('abort', dispose);
    index.clear();
    for (const update of editorSubscribers) update();
    editorSubscribers.clear();
    for (const section of sections) {
      section.turn++;
      section.stopWatching?.();
      for (const clean of section.clean) clean();
    }
    sections.clear();
    for (const mount of transcripts) mount.dispose();
    cache.clear();
    changes.clear();
    for (const installed of documents.values()) installed.dispose();
    documents.clear();
    for (const picker of pickers) picker.close();
    pickers.clear();
  };
  plugin.register(dispose);
  signal.addEventListener('abort', dispose, { once: true });
  if (signal.aborted) dispose();
  plugin.app.workspace.onLayoutReady(() => {
    if (valid()) request();
  });
  return {
    refresh: request,
    dispose,
    decorateTranscript,
    quotation: (source, owner) =>
      index.forSource(source.path).find((ref) => ref.path === owner.path)?.quotation,
  };
}

class ClippingPicker extends SuggestModal<TFile> {
  closed?: () => void;
  constructor(
    app: Plugin['app'],
    private readonly files: TFile[],
    private readonly choose: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder('Choose a clipping');
  }
  getSuggestions(query: string): TFile[] {
    return this.files.filter((file) =>
      file.path.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    );
  }
  renderSuggestion(file: TFile, element: HTMLElement): void {
    element.createEl('div', { text: file.basename });
    element.createEl('small', { text: file.path });
  }
  onChooseSuggestion(file: TFile): void {
    this.choose(file);
  }
  onClose(): void {
    super.onClose();
    this.closed?.();
  }
}
