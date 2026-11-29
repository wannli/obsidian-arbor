import assert from 'node:assert/strict';
import { connect } from './support/host.mjs';

const host = await connect({ timeout: 12_000 });
const { evaluate } = host;
try {
  const result = await evaluate(`(async () => {
    const original = app.workspace.activeLeaf;
    const arbor = app.plugins.plugins.arbor;
    const alias = app.plugins.plugins.fileclass?.settings?.fileClassAlias;
    if (!arbor || !alias || !/^[-\\w]+$/.test(alias)) throw new Error('Fixture plugins are unavailable.');
    const path = 'Arbor button proof ' + Date.now() + '.md';
    if (app.vault.getAbstractFileByPath(path)) throw new Error('Synthetic fixture path occupied.');
    const markdown = '---\\n' + alias + ': ' + JSON.stringify(arbor.articleClass) + '\\n---\\n\\n' +
      Array.from({ length: 160 }, (_, i) => 'Paragraph ' + i + ' ' + 'reading passage '.repeat(22)).join('\\n\\n');
    const file = await app.vault.create(path, markdown);
    let leaf;
    try {
      leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(file);
      const waitFor = async (check) => {
        for (let i = 0; i < 40; i++) {
          const value = check();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error('The new article did not enter native reading mode with rendered text.');
      };
      const view = await waitFor(() => leaf.view?.file === file && leaf.view.getMode?.() === 'preview'
        && leaf.view.previewMode?.containerEl?.textContent?.length > 100 ? leaf.view : null);
      const root = view.previewMode.containerEl;
      const actions = () => [...view.containerEl.querySelectorAll('[aria-label]')];
      const button = (name) => actions().find((element) => element.getAttribute('aria-label') === name);
      await waitFor(() => button('Next screenful') && button('Previous screenful'));
      if (button('Next screenful').hidden || button('Previous screenful').hidden)
        throw new Error('Page controls are unexpectedly hidden.');
      const viewport = await waitFor(() => [root, ...root.querySelectorAll('*')].find((element) =>
          /auto|scroll/.test(getComputedStyle(element).overflowY)
          && element.clientHeight > 100 && element.scrollHeight > element.clientHeight));
        let next = 0, previous = 0;
        for (let i = 0; i < 35; i++) {
          const before = viewport.scrollTop, end = viewport.scrollHeight - viewport.clientHeight;
          button('Next screenful')?.click();
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (before < end - 2 && viewport.scrollTop <= before)
            throw new Error('Next screenful stopped before the end of the article.');
          next++;
        }
        for (let i = 0; i < 35; i++) {
          const before = viewport.scrollTop;
          button('Previous screenful')?.click();
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (before > 2 && viewport.scrollTop >= before)
            throw new Error('Previous screenful did not move back.');
          previous++;
        }
        return { next, previous, finalTop: viewport.scrollTop, mode: view.getMode() };
    } finally {
      const wasActive = app.workspace.activeLeaf === leaf;
      leaf?.detach();
      if (wasActive && original) app.workspace.setActiveLeaf(original);
      if (app.vault.getAbstractFileByPath(file.path) === file && file.path === path)
        await app.vault.delete(file);
    }
  })()`);
  console.log(JSON.stringify(result));
} finally {
  host.close();
}
