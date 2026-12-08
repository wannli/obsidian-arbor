import assert from 'node:assert/strict';
import test from 'node:test';
import { frontmatterProperties } from '../src/platform/note/frontmatter.ts';
import {
  patchWatchCacheMetadata,
  readWatchCacheMetadata,
  cacheMetadataOnlyChange,
} from '../src/platform/note/watch-cache-metadata.ts';

test('insertion and removal change only owned lines while retaining inline comments and body lookalikes', () => {
  const original =
    '---\nkind: article\n# authored tail\n---\nvideo_cache_status: body text, not YAML\n';
  const added = patchWatchCacheMetadata(original, {
    status: 'failed',
    error: 'Provider unavailable',
  });
  assert.equal(
    added,
    original.replace(
      '# authored tail\n---',
      '# authored tail\nvideo_cache_status: "failed"\nvideo_cache_error: "Provider unavailable"\n---',
    ),
  );
  assert.equal(cacheMetadataOnlyChange(original, added), true);
  assert.equal(patchWatchCacheMetadata(added, {}), original);
  const commented =
    '---\nkind: article\n"video_cache_status": cached # keep status comment\nvideo_cache_error: "obsolete" # keep error comment\n---\nBody\n';
  const removed = patchWatchCacheMetadata(commented, {});
  assert.equal(
    removed,
    '---\nkind: article\n# keep status comment\n# keep error comment\n---\nBody\n',
  );
  assert.equal(cacheMetadataOnlyChange(commented, removed), true);
  assert.equal(
    cacheMetadataOnlyChange(commented, commented.replace('keep error', 'edited error')),
    false,
  );
});

for (const style of ['|', '>', '|-', '>-']) {
  test(`clearing inline cache comments cannot become unowned ${style} block-scalar content`, () => {
    for (const newline of ['\n', '\r\n']) {
      for (const description of ['', '  Authored description.\n']) {
        const owned = 'video_cache_error: "obsolete" # authored error comment';
        const original = (
          `---\nkind : article # unchanged formatting\nvideo_cache_status: failed\ndescription: ${style}\n` +
          description +
          owned +
          '\n---  \n## Transcript\n[00:01] Source **bytes**.\nvideo_cache_error: body-only\n'
        ).replaceAll('\n', newline);
        const updated = patchWatchCacheMetadata(original, { status: 'failed' });
        assert.equal(updated, original.replace(owned, '# authored error comment'));
        assert.equal(
          frontmatterProperties(updated).description,
          frontmatterProperties(original).description,
          'the comment remains a YAML comment, not description text',
        );
        assert.equal(cacheMetadataOnlyChange(original, updated), true);
        const unsafe = original.replace(owned, ' # authored error comment');
        assert.equal(
          cacheMetadataOnlyChange(original, unsafe),
          false,
          'an indented comment that changes an unowned block scalar is not cache-only',
        );
      }
    }
  });
}

test('error strings are bounded single-line inert scalars, never YAML injection', () => {
  const original = '---\nkind: article\n---\nSource bytes\n';
  const updated = patchWatchCacheMetadata(original, {
    status: 'failed',
    error: '\u001b[31m403\u001b[0m\nnew: value\t\u0000' + 'x'.repeat(600),
  });
  const value = readWatchCacheMetadata(updated).error;
  assert.equal(value.length, 512);
  assert.match(value, /^403 new: value /);
  assert.doesNotMatch(value, /[\u0000-\u001f\u007f]/);
  assert.equal(cacheMetadataOnlyChange(original, updated), true);
  assert.equal(
    cacheMetadataOnlyChange(updated, updated.replace('kind: article', "kind: 'article'")),
    false,
  );
});

for (const yaml of [
  'video_cache_status: queued\nvideo_cache_status: cached',
  'unknown: one\nunknown: two',
  'video_cache_status: [cached]',
  'video_cache_status:\n  nested: cached',
  'video_cache_status: >\n  cached',
  'video_cache_status: "cache\n  d"',
  'video_cache_error: null',
  'video_cache_status: future_version',
  'video_cache_status: &owned cached',
  'other: &source { video_cache_status: cached }\n<<: *source',
  '{ kind: article, video_cache_status: cached }',
  '  kind: article',
  'broken: [unterminated',
]) {
  test(`unsupported YAML fails closed without semantic normalization: ${JSON.stringify(yaml)}`, () => {
    const original = `---\n${yaml}\n---\nBody\n`;
    assert.throws(() => patchWatchCacheMetadata(original, { status: 'queued' }));
    assert.equal(cacheMetadataOnlyChange(original, original.replace('Body', 'Changed')), false);
    assert.equal(
      cacheMetadataOnlyChange(original, original),
      true,
      'identical bytes do not authorize any mutation',
    );
  });
}

test('missing and unterminated frontmatter cannot be invented by an operational update', () => {
  for (const original of ['Body\n', '---\nkind: article\n']) {
    assert.throws(() => patchWatchCacheMetadata(original, { status: 'queued' }));
    assert.equal(cacheMetadataOnlyChange(original, original + 'different'), false);
  }
});

test('cache metadata patches preserve every unowned byte, comments, BOM and CRLF', () => {
  const original =
    '\uFEFF---\r\n# authored preface\r\nkind : article # keep\r\nunknown: [a,  b]\r\nvideo_cache_status: queued # operational comment\r\n# body boundary\r\n---  \r\n## Transcript\r\n\r\nAuthored **words**.\r\n';
  const updated = patchWatchCacheMetadata(original, { status: 'cached' });
  assert.equal(
    updated,
    original.replace('video_cache_status: queued', 'video_cache_status: "cached"'),
  );
  assert.deepEqual(readWatchCacheMetadata(updated), { status: 'cached' });
  assert.equal(cacheMetadataOnlyChange(original, updated), true);
  assert.equal(patchWatchCacheMetadata(updated, { status: 'cached' }), updated);
  assert.equal(cacheMetadataOnlyChange(updated, updated), true);
  assert.equal(cacheMetadataOnlyChange(original, updated.replace('kind :', 'kind:')), false);
  assert.equal(cacheMetadataOnlyChange(original, updated.replace('Authored', 'Changed')), false);
});
