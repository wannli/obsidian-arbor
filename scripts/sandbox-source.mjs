import { execFileSync } from 'node:child_process';

/** Sandbox artifacts always come from the local dev checkout. */
export function assertDevBranch(repository) {
  const branch = execFileSync('git', ['branch', '--show-current'], {
    cwd: repository,
    encoding: 'utf8',
  }).trim();
  if (branch !== 'dev')
    throw new Error(
      'Generate the local sandbox vault/plugins only from the dev branch. Switch to dev first.',
    );
}
