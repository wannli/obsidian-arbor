import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isArticle } from '../src/reading/article.ts';
import { nextScreenPosition } from '../src/reading/screenful.ts';

function fileclass(classes = ['article']) {
  return {
    settings: { classFilesPath: 'Classes', fileClassAlias: 'kind' },
    api: {
      version: '1.1',
      async listFileClasses() {
        return [];
      },
      async getSchema() {
        return null;
      },
      async explain() {
        return { fileClasses: classes };
      },
    },
  };
}

test('Fileclass membership, not a legacy type or folder name, selects articles', async () => {
  const plugin = fileclass();
  assert.equal(await isArticle(() => plugin, 'Anywhere/An article.md'), true);
  assert.equal(await isArticle(() => fileclass(['feed']), 'Articles/article.md'), false);
  const essays = fileclass(['essay']);
  assert.equal(await isArticle(() => essays, 'Anywhere/An article.md', 'essay'), true);
  assert.equal(
    await isArticle(() => fileclass(['article']), 'Anywhere/An article.md', 'essay'),
    false,
  );
  assert.equal(await isArticle(() => null, 'Articles/article.md'), false);
});

test('unavailable, reloaded and incomplete Fileclass leave Markdown untouched', async () => {
  const plugin = fileclass();
  plugin.api.explain = async () => {
    throw Error('offline');
  };
  assert.equal(await isArticle(() => plugin, 'a.md'), false);
  const changed = fileclass();
  let current = changed;
  changed.api.explain = async () => {
    current = fileclass();
    return { fileClasses: ['article'] };
  };
  assert.equal(await isArticle(() => current, 'a.md'), false);
  assert.equal(
    await isArticle(() => ({ ...fileclass(), settings: { fileClassAlias: '' } }), 'a.md'),
    false,
  );
});

test('screenful buttons step with overlap and clamp without article navigation', () => {
  assert.equal(nextScreenPosition(0, 800, 2400, 1), 768);
  assert.equal(nextScreenPosition(768, 800, 2400, 1), 1536);
  assert.equal(nextScreenPosition(1536, 800, 2400, 1), 1600);
  assert.equal(nextScreenPosition(1600, 800, 2400, 1), 1600);
  assert.equal(nextScreenPosition(1600, 800, 2400, -1), 832);
  assert.equal(nextScreenPosition(0, 800, 2400, -1), 0);
  assert.equal(nextScreenPosition(0, 800, 200, 1), 0);
  assert.equal(nextScreenPosition(5, 0, 100, 1), 0);
});
