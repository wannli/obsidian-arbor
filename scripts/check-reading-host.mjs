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
    const path = 'Arbor hardware paging proof ' + Date.now() + '.md';
    if (app.vault.getAbstractFileByPath(path)) throw new Error('Synthetic fixture path occupied.');
    const markdown = '---\\n' + alias + ': ' + JSON.stringify(arbor.articleClass) + '\\n---\\n\\n' +
      Array.from({ length: 160 }, (_, i) => 'Paragraph ' + i + ' ' + 'reading passage '.repeat(22)).join('\\n\\n');
    const file = await app.vault.create(path, markdown);
    let leaf;
    try {
      leaf = app.workspace.getLeaf('tab');
      // This check exercises hardware controls; request preview explicitly so a focused
      // source editor (which routing intentionally preserves) is not a false prerequisite failure.
      await leaf.openFile(file, { state: { mode: 'preview' }, active: true });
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
      if (view.containerEl.querySelector('[aria-label="Page down"], [aria-label="Page up"], .arbor-reading-page-controls'))
        throw new Error('Obsolete on-screen pagination controls are mounted.');
      const viewport = await waitFor(() => [root, ...root.querySelectorAll('*')].find((element) =>
        /auto|scroll/.test(getComputedStyle(element).overflowY)
        && element.clientHeight > 100 && element.scrollHeight > element.clientHeight));
      app.workspace.setActiveLeaf(leaf, { focus: true });
      const press = (key) => view.containerEl.dispatchEvent(new KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
      }));
      let next = 0, previous = 0;
      // Stop at the boundary: a fresh subsequent press belongs to queue navigation.
      while (viewport.scrollTop < viewport.scrollHeight - viewport.clientHeight - 2 && next < 200) {
        const before = viewport.scrollTop;
        press(next % 2 ? 'ArrowDown' : 'PageDown');
        await new Promise(resolve => setTimeout(resolve, 100));
        if (viewport.scrollTop <= before) throw new Error('Hardware paging stopped before the end.');
        next++;
      }
      while (viewport.scrollTop > 2 && previous < 200) {
        const before = viewport.scrollTop;
        press(previous % 2 ? 'ArrowUp' : 'PageUp');
        await new Promise(resolve => setTimeout(resolve, 100));
        if (viewport.scrollTop >= before) throw new Error('Hardware paging did not move back.');
        previous++;
      }
      if (!next || !previous || viewport.scrollTop > 2) throw new Error('Hardware paging did not traverse the article.');
      return { next, previous, finalTop: viewport.scrollTop, mode: view.getMode(), paginationButtons: 0 };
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
