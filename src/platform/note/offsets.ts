/** Native section line numbers count LF separators, including CR in CRLF source bytes. */
export function lineOffset(source: string, line: number): number {
  if (!Number.isInteger(line) || line < 0) throw new Error('Invalid source line.');
  let offset = 0;
  for (let index = 0; index < line; index++) {
    const newline = source.indexOf('\n', offset);
    if (newline < 0) return source.length;
    offset = newline + 1;
  }
  return offset;
}
