import { lstat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

/** Refuse caller-selected locations and pre-existing symlinks before sandbox reads/writes. */
export async function assertSandboxPath(repository, path) {
  const base = resolve(repository, '.sandbox');
  const target = resolve(path);
  if (target !== base && !target.startsWith(`${base}${sep}`)) {
    throw new Error(`Not an Arbor sandbox path: ${path}`);
  }
  let current = resolve(repository);
  for (const segment of relative(current, target).split(sep)) {
    current = join(current, segment);
    try {
      if ((await lstat(current)).isSymbolicLink())
        throw new Error(`Refusing sandbox symlink: ${current}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}
