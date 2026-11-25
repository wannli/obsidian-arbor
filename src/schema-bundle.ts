import { parseYaml } from 'obsidian';
import article from '../schemas/article.md';
import feed from '../schemas/feed.md';
import clipping from '../schemas/clipping.md';
import type { SchemaAsset } from './schema-loading.ts';

/** Only trusted bundled assets; Obsidian owns YAML parsing in the runtime. */
export function suppliedSchemas(): readonly SchemaAsset[] {
  return Object.entries({ article, feed, clipping }).map(([name, markdown]) => {
    const frontmatter = /^---\n([\s\S]*?)\n---(?:\n|$)/u.exec(markdown);
    if (!frontmatter) throw new Error(`Bundled schema has no frontmatter: ${name}`);
    const definition = parseYaml(frontmatter[1]) as { fields: SchemaAsset['fields'] };
    return { name, markdown, fields: definition.fields };
  });
}
