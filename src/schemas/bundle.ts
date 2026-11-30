import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import article from '../../schemas/article.md';
import feed from '../../schemas/feed.md';
import clipping from '../../schemas/clipping.md';
import person from '../../schemas/person.md';
import entity from '../../schemas/entity.md';
import location from '../../schemas/location.md';
import topic from '../../schemas/topic.md';
import claim from '../../schemas/claim.md';
import ground from '../../schemas/ground.md';
import warrant from '../../schemas/warrant.md';
import backing from '../../schemas/backing.md';
import question from '../../schemas/question.md';
import type { SchemaAsset } from './loading.ts';

/** Isolate trusted Markdown assets from the pure schema loader. */
export function suppliedSchemas(): readonly SchemaAsset[] {
  return Object.entries({
    article,
    feed,
    clipping,
    person,
    entity,
    location,
    topic,
    claim,
    ground,
    warrant,
    backing,
    question,
  }).map(([name, markdown]) => {
    if (!splitFrontmatter(markdown).exists)
      throw new Error(`Bundled schema has no frontmatter: ${name}`);
    const definition = frontmatterProperties(markdown);
    if (!Array.isArray(definition.fields)) throw new Error(`Bundled schema has no fields: ${name}`);
    return { name, markdown, fields: definition.fields as SchemaAsset['fields'] };
  });
}
