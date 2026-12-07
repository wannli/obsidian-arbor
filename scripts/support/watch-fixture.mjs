import { isMap, isScalar, parseDocument } from 'yaml';

// Node-only: erase only supported owned progress entries, never reserialize YAML.
// Unsafe inputs retain all their bytes and cannot authorize fixture cleanup.
export function normalizeWatchFixture(source) {
  const unsafe = () => ({ safe: false, normalized: source });
  const opening = /^---\r?\n/u.exec(source);
  if (!opening) return unsafe();
  const boundary = /^---(?:\r?\n|$)/gmu;
  boundary.lastIndex = opening[0].length;
  const closing = boundary.exec(source);
  if (!closing) return unsafe();
  const offset = opening[0].length;
  const head = source.slice(offset, closing.index);
  try {
    const doc = parseDocument(head, { keepSourceTokens: true, strict: true, uniqueKeys: true });
    if (
      doc.errors.length ||
      doc.warnings.length ||
      !isMap(doc.contents) ||
      doc.contents.flow ||
      doc.contents.tag ||
      doc.contents.anchor
    )
      return unsafe();
    doc.toJS({ maxAliasCount: 100 }); // Reject unresolved/unsafe aliases without rewriting any source.
    const edits = [];
    let hasProgress = false;
    for (const { key, value } of doc.contents.items) {
      if (!isScalar(key) || typeof key.value !== 'string') return unsafe();
      if (key.value !== 'playback_seconds' && key.value !== 'bookmark') continue;
      if (!isScalar(value) || key.anchor || key.tag || value.anchor || value.tag) return unsafe();
      if (key.value === 'playback_seconds') {
        if (typeof value.value !== 'number' || !Number.isFinite(value.value)) return unsafe();
        hasProgress = true;
      } else if (typeof value.value !== 'string') return unsafe();
      const start = key.range?.[0],
        endKey = key.range?.[1];
      const [startValue, endValue, endNode] = value.range ?? [];
      if (
        ![start, endKey, startValue, endValue, endNode].every(Number.isInteger) ||
        start < 0 ||
        endKey < start ||
        startValue < endKey ||
        endValue < startValue ||
        endNode < endValue ||
        endNode > head.length
      )
        return unsafe();
      if (
        (start !== 0 && head[start - 1] !== '\n') ||
        head.slice(start, endKey).includes('\n') ||
        !/^:[ \t]+$/u.test(head.slice(endKey, startValue))
      )
        return unsafe();
      const token = value.srcToken;
      let end = endNode,
        replacement = '';
      if (token?.type === 'block-scalar') {
        const props = token.props;
        if (
          props[0]?.type !== 'block-scalar-header' ||
          props.slice(1).some((part) => !['space', 'comment', 'newline'].includes(part.type)) ||
          endValue !== endNode
        )
          return unsafe();
        // A folded header's inline comment is inside the scalar range. Retain
        // its exact whitespace/comment/newline bytes instead of erasing it.
        if (props.some((part) => part.type === 'comment'))
          replacement = props
            .slice(1)
            .map((part) => part.source)
            .join('');
      } else if (['scalar', 'single-quoted-scalar', 'double-quoted-scalar'].includes(token?.type)) {
        const tail = token.end ?? [];
        if (tail.some((part) => !['space', 'comment', 'newline'].includes(part.type)))
          return unsafe();
        if (tail.some((part) => part.type === 'comment')) end = endValue;
        else if (tail.some((part) => part.type === 'space')) return unsafe();
      } else return unsafe();
      edits.push({ start, end, replacement });
    }
    if (!hasProgress) return unsafe();
    edits.sort((a, b) => a.start - b.start);
    if (edits.some((edit, index) => index > 0 && edit.start < edits[index - 1].end))
      return unsafe();
    let normalized = head;
    for (const { start, end, replacement } of edits.reverse())
      normalized = normalized.slice(0, start) + replacement + normalized.slice(end);
    return {
      safe: true,
      normalized: source.slice(0, offset) + normalized + source.slice(closing.index),
    };
  } catch {
    return unsafe();
  }
}

export function sameWatchFixture(expected, current) {
  const before = normalizeWatchFixture(expected);
  const after = normalizeWatchFixture(current);
  return before.safe && after.safe && before.normalized === after.normalized;
}
