import assert from 'node:assert/strict';
import { connect } from './support/host.mjs';

// Requires an eligible article open in the owned sandbox. No note writes or config changes.
const host = await connect();
try {
  const result = await host.evaluate(`(async () => {
    let footer, backlinks;
    for (let i = 0; i < 50; i++) {
      const view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
      footer = view?.containerEl.querySelector('.arbor-queue-footer');
      backlinks = footer?.nextElementSibling;
      if (backlinks?.classList.contains('embedded-backlinks')) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!backlinks?.classList.contains('embedded-backlinks'))
      throw new Error('Open a queued article with native backlinks to verify footer spacing.');
    const top = footer.closest('.markdown-preview-view').querySelector('.arbor-queue-topbar');
    const lastRow = footer.querySelector('.arbor-queue-controls');
    const buttons = [...lastRow.querySelectorAll('button')];
    const bottom = Math.max(...buttons.map(button => button.getBoundingClientRect().bottom));
    const tabs = [...document.querySelectorAll('.arbor-queue-tabs')]
      .map(tab => [...tab.children].map(button => button.getAttribute('aria-label')));
    return {
      footerParent: footer.parentElement.className,
      topParent: top?.parentElement.className ?? null,
      topBeforeProperties: top?.nextElementSibling?.classList.contains('metadata-container') ?? false,
      controls: [...footer.closest('.markdown-preview-view').querySelectorAll('.arbor-queue-bar')].map(bar => ({labels:[...bar.querySelectorAll('button')].map(button => button.getAttribute('aria-label')),rows:[...new Set([...bar.querySelectorAll('button')].map(button => button.getBoundingClientRect().top))].length,text:bar.textContent})),
      trashButtons: [...footer.closest('.markdown-preview-view').querySelectorAll('.arbor-queue-bar button')].filter(button => button.getAttribute('aria-label')?.startsWith('Trash article')).map(button => ({disabled:button.disabled,icon:!!button.querySelector('.arbor-queue-icon')})),
      afterButtons: backlinks.getBoundingClientRect().top - bottom,
      tabs,
      refreshButtons: document.querySelectorAll('.arbor-queue-refresh').length,
      nativePadding: getComputedStyle(footer.closest('.markdown-preview-sizer')).paddingBottom,
    };
  })()`);
  assert.equal(result.footerParent, 'mod-footer mod-ui');
  // The native header, and therefore its bar, can be virtualized away at the end.
  if (result.topParent !== null) {
    assert.equal(result.topParent, 'mod-header mod-ui');
    assert.equal(result.topBeforeProperties, true);
  }
  assert.equal(result.trashButtons.length, result.topParent === null ? 1 : 2);
  assert.ok(result.trashButtons.every((button) => button.icon));
  for (const bar of result.controls) {
    assert.deepEqual(bar.labels.slice(0, 3), ['Previous article', 'Later', 'Done']);
    assert.ok(bar.labels[3].startsWith('Trash article'));
    assert.equal(bar.labels[4], 'Re-extract article');
    assert.equal(bar.labels[5], 'Next article');
    assert.equal(bar.rows, 1);
    assert.equal(bar.text, 'LaterDone');
  }
  assert.ok(
    result.afterButtons >= 8 && result.afterButtons <= 24,
    `Expected a compact 8–24px gap after the buttons, got ${result.afterButtons}px`,
  );
  assert.equal(result.refreshButtons, 0);
  assert.ok(result.tabs.length, 'Open the reading queue alongside the article.');
  for (const labels of result.tabs) {
    assert.deepEqual(labels.slice(0, 2), ['Inbox', 'Stream']);
    assert.match(labels[2], /^Later \(\d+\)$/u);
    assert.equal(labels[3], 'Done');
  }
  assert.equal(host.errors.length, 0);
  await host.save('queue-navigation-compact-layout.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally {
  host.close();
}
