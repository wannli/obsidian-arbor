import type { Plugin, TFile } from 'obsidian';
import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import type { ClippingStore } from '../clipping.ts';
import type { clippingFileclass } from '../clipping-fileclass.ts';
import { clippingOriginLink } from '../clipping-highlight-index.ts';

/** Native vault adapter. Keep capture's editor and relocation policies beside its writes. */
export function createClippingStore(plugin: Plugin, source: TFile,
  provider: Awaited<ReturnType<typeof clippingFileclass>>, check: () => void,
  articleClass: () => string, retain: (file: TFile) => Promise<void>): ClippingStore<TFile> {
  const sourcePath = source.path;
  const sourceStore = guardedNoteStore(plugin.app, source, { editorPolicy: 'matching', check });
  let originId = '';
  return {
        source, check,
        read: file => plugin.app.vault.read(file),
        processSource: async update => {
          const expected = await sourceStore.read();
          const replacement = update(expected);
          if (!await sourceStore.replaceIfUnchanged(expected, replacement))
            throw new Error('The source changed before its anchor could be saved.');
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
          const savedOrigin: unknown = frontmatterProperties(content).origin;
          if (typeof savedOrigin !== 'string') throw new Error('The saved origin is unavailable.');
          const parsed = clippingOriginLink(savedOrigin);
          if (!parsed || parsed.blockId !== originId || plugin.app.metadataCache.getFirstLinkpathDest(parsed.path, file.path) !== source)
            throw new Error('The clipping origin no longer resolves to the source paragraph after relocation.');
        }, complete: provider.complete,
      };
}
