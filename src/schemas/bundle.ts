import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import article from '../../schemas/article.md';
import feed from '../../schemas/feed.md';
import clipping from '../../schemas/clipping.md';
import type { SchemaAsset } from './loading.ts';

/** Isolate trusted Markdown assets from the pure schema loader. */
export function suppliedSchemas(): readonly SchemaAsset[] {
  return Object.entries({ article, feed, clipping }).map(([name, markdown]) => {
    if (!splitFrontmatter(markdown).exists)
      throw new Error(`Bundled schema has no frontmatter: ${name}`);
    const definition = frontmatterProperties(markdown);
    if (!Array.isArray(definition.fields)) throw new Error(`Bundled schema has no fields: ${name}`);
    return { name, markdown, fields: definition.fields as SchemaAsset['fields'] };
  });
}
