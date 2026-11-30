import { validateMetadata } from './release-support.mjs';

const tag =
  process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== 'dev'
    ? process.env.GITHUB_REF_NAME
    : undefined;
await validateMetadata(new URL('../', import.meta.url), tag);
