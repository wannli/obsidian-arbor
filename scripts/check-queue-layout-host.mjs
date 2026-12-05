import assert from 'node:assert/strict';
import { connect } from './support/host.mjs';

// Requires an eligible article open in the owned sandbox. No note writes or config changes.
const host = await connect();
try {
  const result = await host.evaluate(`(async () => {
    let view, footer, backlinks;
    for (let i = 0; i < 50; i++) {
      view = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view;
      footer = view?.containerEl.querySelector('.arbor-queue-footer');
      backlinks = footer?.nextElementSibling;
      if (backlinks?.classList.contains('embedded-backlinks')) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!backlinks?.classList.contains('embedded-backlinks'))
      throw new Error('Open a queued article with native backlinks to verify footer spacing.');
    const top = [...view.containerEl.querySelectorAll('.arbor-queue-native-action')];
    const bottomButtons = [...footer.querySelectorAll('button')];
    const bottom = Math.max(...bottomButtons.map(button => button.getBoundingClientRect().bottom));
    const inspect = (buttons, position) => ({
      position, labels: buttons.map(button => button.getAttribute('aria-label')),
      rows: new Set(buttons.map(button => button.getBoundingClientRect().top)).size,
      text: buttons.map(button => button.textContent).join(''),
      trash: buttons.filter(button => button.getAttribute('aria-label')?.startsWith('Trash article')).map(button => ({disabled:button.disabled,icon:!!button.querySelector('svg.svg-icon')})),
    });
    return {
      footerParent: footer.parentElement.className,
      nativeParent: top[0]?.parentElement.className ?? null,
      nativeOverflowX: top[0] ? getComputedStyle(top[0].parentElement).overflowX : null,
      obsoleteTopBars: view.containerEl.querySelectorAll('.arbor-queue-topbar').length,
      obsoleteMenuLaunchers: view.containerEl.querySelectorAll('[aria-label="Article queue actions"]').length,
      controls: [inspect(top,'native'), inspect(bottomButtons,'footer')],
      afterButtons: backlinks.getBoundingClientRect().top - bottom,
      tabs: [...document.querySelectorAll('.arbor-queue-tabs')].map(tab => [...tab.children].map(button => button.getAttribute('aria-label'))),
      refreshButtons: document.querySelectorAll('.arbor-queue-refresh').length,
      nativePadding: getComputedStyle(footer.closest('.markdown-preview-sizer')).paddingBottom,
    };
  })()`);
  assert.equal(result.footerParent, 'mod-footer mod-ui');
  assert.match(result.nativeParent, /view-actions/u);
  assert.equal(result.nativeOverflowX, 'auto');
  assert.equal(result.obsoleteTopBars, 0);
  assert.equal(result.obsoleteMenuLaunchers, 0);
  for (const controls of result.controls) {
    assert.deepEqual(controls.labels.slice(0, 3), ['Previous article', 'Later', 'Done']);
    assert.ok(controls.labels[3].startsWith('Trash article'));
    assert.equal(controls.labels[4], 'Re-extract article');
    assert.equal(controls.labels[5], 'Next article');
    assert.equal(controls.labels.length, 6);
    assert.equal(controls.rows, 1);
    assert.equal(controls.text, controls.position === 'native' ? '' : 'LaterDone');
    assert.equal(controls.trash.length, 1);
    assert.ok(controls.trash[0].icon);
  }
  assert.ok(
    result.afterButtons >= 8 && result.afterButtons <= 24,
    `Expected a compact 8–24px gap after the buttons, got ${result.afterButtons}px`,
  );
  assert.equal(result.refreshButtons, 0);
  assert.ok(result.tabs.length, 'Open the reading queue alongside the article.');
  for (const labels of result.tabs) {
    assert.deepEqual(labels.slice(0, 2), ['Inbox', 'Watch']);
    assert.equal(labels[2], 'Stream');
    assert.match(labels[3], /^Later \(\d+\)$/u);
    assert.equal(labels[4], 'Done');
  }
  assert.equal(host.errors.length, 0);
  await host.save('queue-navigation-compact-layout.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally {
  host.close();
}
