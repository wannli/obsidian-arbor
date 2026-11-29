import assert from 'node:assert/strict';
import test from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const { ArborConfiguration } = await bundleTest(
  "export {ArborConfiguration} from './src/settings.ts';",
  {
    obsidian: 'export class PluginSettingTab {} export class Setting {}',
  },
);

function fixture(initial) {
  let saved = initial;
  let fail = false;
  const events = [];
  const storage = {
    async loadData() {
      return saved;
    },
    async saveData(next) {
      events.push(['save', next]);
      if (fail) {
        fail = false;
        throw new Error('settings write failed');
      }
      saved = next;
    },
  };
  const settings = new ArborConfiguration(storage, {
    beforeArticleClassChange: () => events.push(['reset-position']),
    articleClassChanged: () => events.push(['refresh-article-views']),
    clippingClassChanged: () => events.push(['refresh-highlights']),
  });
  return {
    settings,
    events,
    saved: () => saved,
    failNext: () => {
      fail = true;
    },
  };
}

test('settings load trims known names without inventing values from invalid saved data', async () => {
  for (const initial of [undefined, null, 42, [], { articleClass: '', clippingClass: false }]) {
    const f = fixture(initial);
    await f.settings.load();
    assert.equal(f.settings.articleClass, 'article');
    assert.equal(f.settings.clippingClass, 'clipping');
    assert.deepEqual(f.events, []);
  }
  const f = fixture({ articleClass: ' essay ', clippingClass: ' quotation ', unrelated: true });
  await f.settings.load();
  assert.equal(f.settings.articleClass, 'essay');
  assert.equal(f.settings.clippingClass, 'quotation');
  assert.equal(f.saved().unrelated, true);
});

test('retired source-link preferences are inert and are not automatically deleted from saved configuration', async () => {
  const f = fixture({ linkPassageByDefault: true, unrelated: 'keep' });
  await f.settings.load();
  assert.equal('linkPassageByDefault' in f.settings, false);
  await f.settings.setClippingClass('clipping');
  assert.deepEqual(f.saved(), {
    linkPassageByDefault: true,
    unrelated: 'keep',
    clippingClass: 'clipping',
  });
});

test('concurrent settings writes merge unrelated data and preserve side-effect ordering', async () => {
  const f = fixture({ unrelated: { keep: true } });
  await Promise.all([
    f.settings.setArticleClass(' essay '),
    f.settings.setClippingClass(' quotation '),
  ]);
  assert.deepEqual(f.saved(), {
    unrelated: { keep: true },
    articleClass: 'essay',
    clippingClass: 'quotation',
  });
  const reset = f.events.findIndex(([event]) => event === 'reset-position');
  const save = f.events.findIndex(([event]) => event === 'save');
  const refresh = f.events.findIndex(([event]) => event === 'refresh-article-views');
  assert.ok(reset < save && save < refresh);
  assert.equal(f.events.filter(([event]) => event === 'refresh-highlights').length, 1);
  const count = f.events.length;
  await f.settings.setArticleClass('   ');
  await f.settings.setClippingClass('');
  assert.equal(f.events.length, count);
});

test('a failed settings write is reported and does not poison later serialized saves', async () => {
  const f = fixture({ unrelated: true });
  f.failNext();
  await assert.rejects(f.settings.setArticleClass('essay'), /settings write failed/);
  assert.equal(
    f.events.some(([event]) => event === 'refresh-article-views'),
    false,
  );
  await f.settings.setClippingClass('quotation');
  assert.deepEqual(f.saved(), { unrelated: true, clippingClass: 'quotation' });
});
