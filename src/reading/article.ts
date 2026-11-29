import { pinFileclass, fileclassMembership } from '../platform/fileclass.ts';

/** No folder or legacy YAML `type` inference: Fileclass owns membership. */
export async function isArticle(
  getFileclass: () => unknown,
  path: string,
  articleClass = 'article',
): Promise<boolean> {
  try {
    const session = pinFileclass(getFileclass, ['explain']);
    const explanation = await session.read(() => session.api.explain(path));
    return fileclassMembership(explanation, articleClass) === 'member';
  } catch {
    // Unknown membership must leave native Markdown alone, not guess from a path or YAML key.
    return false;
  }
}
