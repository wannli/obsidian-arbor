import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeWatchFixture, sameWatchFixture } from '../scripts/support/watch-fixture.mjs';

const snapshot = (
  progress = 'playback_seconds: 12\n',
  other = 'watch_probe: owned\n',
  body = '\n## Transcript\n\n0:12 · Original prose.\n',
) => `---\ntitle: Synthetic fixture\n${progress}${other}---\n${body}`;
const unchangedUnsafe = (source) =>
  assert.deepEqual(normalizeWatchFixture(source), { safe: false, normalized: source });

test('folded four-line bookmarks and finite progress normalize without losing any unknown property', () => {
  const before = snapshot();
  const after = snapshot(
    'playback_seconds: 27.25\nbookmark: >-\n  0:12 · First part\n  second part\n  third part\n  fourth part\n',
  );
  assert.equal(sameWatchFixture(before, after), true);
  assert.equal(normalizeWatchFixture(after).normalized, snapshot('', 'watch_probe: owned\n'));
});

test('quoted, plain, literal and empty string bookmarks are scalar progress, including zero playback', () => {
  for (const bookmark of [
    '"a: quoted # value"',
    "'single quoted words'",
    'ordinary prose',
    "''",
    '|-\n  literal prose',
  ]) {
    assert.equal(
      sameWatchFixture(snapshot(), snapshot(`playback_seconds: 0\nbookmark: ${bookmark}\n`)),
      true,
      bookmark,
    );
  }
});

test('finite YAML numbers are allowed but quoted, null, boolean, collection and nonfinite progress fail closed unchanged', () => {
  for (const number of ['0', '-0', '27.5', '1e2', '0x10'])
    assert.equal(sameWatchFixture(snapshot(), snapshot(`playback_seconds: ${number}\n`)), true);
  for (const value of ['"12"', 'null', 'false', '.nan', '.inf', '-.inf', '[12]', '{value: 12}', ''])
    unchangedUnsafe(snapshot(`playback_seconds: ${value}\n`));
  unchangedUnsafe(snapshot(''));
});

test('unknown root properties and nested progress-like properties are never normalized', () => {
  const other =
    'watch_probe: owned\nunknown: 1\nnested:\n  playback_seconds: 12\n  bookmark: original\n';
  const before = snapshot(undefined, other);
  const normalized = normalizeWatchFixture(before).normalized;
  assert.match(normalized, /nested:\n  playback_seconds: 12\n  bookmark: original/u);
  for (const changed of [
    other.replace('unknown: 1', 'unknown: 2'),
    other.replace('12', '13'),
    other.replace('original', 'changed'),
    other + 'new_property: untouched\n',
  ]) {
    assert.equal(sameWatchFixture(before, snapshot('playback_seconds: 20\n', changed)), false);
  }
});

test('all unknown styling and comments remain byte-sensitive', () => {
  const other = '# before unknown\nwatch_probe: owned # marker comment\nunknown: "yes"\n';
  const before = snapshot(undefined, other);
  for (const changed of [
    other.replace('"yes"', "'yes'"),
    other.replace('before unknown', 'different'),
    other.replace('marker comment', 'changed'),
    other.replace('unknown:', 'unknown :'),
  ]) {
    assert.equal(sameWatchFixture(before, snapshot('playback_seconds: 20\n', changed)), false);
  }
  assert.ok(normalizeWatchFixture(before).normalized.includes(other));
});

test('comments attached to numeric, quoted and folded owned scalars are preserved, not discarded', () => {
  const before = snapshot(
    'playback_seconds: 12 # numeric comment\nbookmark: "before" # bookmark comment\n',
  );
  const after = snapshot(
    'playback_seconds: 20 # numeric comment\nbookmark: >- # bookmark comment\n  after words\n  more words\n',
  );
  assert.equal(sameWatchFixture(before, after), true);
  const normalized = normalizeWatchFixture(after).normalized;
  assert.match(normalized, / # numeric comment\n # bookmark comment\n/u);
  assert.equal(
    sameWatchFixture(before, after.replace('bookmark comment', 'changed comment')),
    false,
  );
  assert.equal(
    sameWatchFixture(before, after.replace('numeric comment', 'changed comment')),
    false,
  );
});

test('unindented properties after a folded bookmark cannot be swallowed by normalization', () => {
  const before = snapshot(
    'playback_seconds: 12\nbookmark: >-\n  original\n',
    'watch_probe: owned\nextra: original\n',
  );
  const after = snapshot(
    'playback_seconds: 20\nbookmark: >-\n  changed\n  more words\n',
    'watch_probe: owned\nextra: changed\n',
  );
  assert.equal(sameWatchFixture(before, after), false);
  assert.match(normalizeWatchFixture(after).normalized, /extra: changed\n/u);
});

test('body bytes, Markdown fences and progress-like body text are never normalized', () => {
  const body =
    '\n## Transcript\n\nProse.\n```yaml\nplayback_seconds: 12\nbookmark: body words\n```\n---\n';
  const before = snapshot(undefined, undefined, body);
  assert.ok(normalizeWatchFixture(before).normalized.endsWith(body));
  for (const changed of [
    body.replace('12', '13'),
    body.replace('Prose.', 'Other prose.'),
    body + '\n',
    body.replaceAll('\n', '\r\n'),
  ]) {
    assert.equal(
      sameWatchFixture(before, snapshot('playback_seconds: 20\n', undefined, changed)),
      false,
    );
  }
});

test('CRLF framing and folded scalar ranges are supported without changing other line endings', () => {
  const before = snapshot().replaceAll('\n', '\r\n');
  const after = snapshot('playback_seconds: 0\nbookmark: >-\n  words\n  more words\n').replaceAll(
    '\n',
    '\r\n',
  );
  assert.equal(sameWatchFixture(before, after), true);
  assert.equal(sameWatchFixture(before, after.replaceAll('\r\n', '\n')), false);
});

test('malformed YAML, duplicate keys, unsupported root/key styles and unframed sources fail closed unchanged', () => {
  for (const source of [
    snapshot('playback_seconds: 12\nplayback_seconds: 13\n'),
    snapshot('playback_seconds: 12\nbookmark: [unclosed\n'),
    snapshot('playback_seconds: 12\nbookmark: {value: text}\n'),
    snapshot('playback_seconds: 12\nbookmark: false\n'),
    snapshot('playback_seconds: 12\nbookmark: null\n'),
    '---\n{playback_seconds: 12, watch_probe: owned}\n---\nBody',
    '---\n- playback_seconds: 12\n---\nBody',
    '---\n  playback_seconds: 12\n---\nBody',
    '---\nplayback_seconds: 12\nBody',
    'No frontmatter\n',
    snapshot('playback_seconds: 12\nbookmark:\n # intervening comment\n "words"\n'),
    snapshot('playback_seconds: 12\nbookmark: !unknown words\n'),
  ]) {
    unchangedUnsafe(source);
    assert.equal(
      sameWatchFixture(source, source),
      false,
      'even identical unverified/unsupported inputs cannot authorize cleanup',
    );
  }
});

test('owned aliases, anchors and explicit tags cannot hide changes to other properties', () => {
  for (const progress of [
    'playback_seconds: &time 12\n',
    'playback_seconds: !!int 12\n',
    'playback_seconds: 12\nbookmark: &quote words\n',
    'playback_seconds: 12\nbookmark: *quote\n',
    'playback_seconds: 12\nbookmark: !!str words\n',
  ])
    unchangedUnsafe(snapshot(progress));
});
