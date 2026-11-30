export type NoteNameOptions = {
  maxLength: number;
  fallback: string;
  reservedPrefix?: string;
  replacement?: string;
  forbidden?: RegExp;
};

/** Portable note stems. The caller keeps feature-specific naming policy explicit. */
export function sanitizeNoteName(input: string, options: NoteNameOptions): string {
  const stem =
    input
      .replace(options.forbidden ?? /[<>:"/\\|?*\u0000-\u001f\u007f]/gu, options.replacement ?? '-')
      .replace(/\s+/gu, ' ')
      .replace(/^[. ]+|[. ]+$/gu, '')
      .slice(0, options.maxLength)
      .replace(/[. ]+$/gu, '') || options.fallback;
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(stem)
    ? `${options.reservedPrefix ?? options.fallback} ${stem}`
    : stem;
}

/** Allocate a candidate only. A racing or uncertain create is never retried here. */
export function freeNotePath(
  stem: string,
  pathForName: (name: string) => string,
  occupied: (path: string) => boolean,
  attempts = 1000,
): string {
  for (let index = 1; index <= attempts; index++) {
    const path = pathForName(index === 1 ? stem : `${stem} ${index}`);
    if (!occupied(path)) return path;
  }
  throw new Error('No unoccupied note name is available.');
}
