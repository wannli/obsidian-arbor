import { readFileclassConfiguration } from '../schema-loading.ts';

type Explanation = { fileClasses?: unknown } | null;
type ArticleApi = { version?: unknown; explain?: (path: string) => Promise<Explanation> };

/** No folder or legacy YAML `type` inference: Fileclass owns membership. */
export async function isArticle(getFileclass: () => unknown, path: string, articleClass = 'article'): Promise<boolean> {
  try {
    readFileclassConfiguration(getFileclass);
    const plugin = getFileclass() as { api?: ArticleApi } | null;
    const api = plugin?.api;
    if (!api || typeof api.explain !== 'function' || typeof api.version !== 'string'
      || !/^1\.\d+(?:\.\d+)?(?:-[\w.-]+)?(?:\+[\w.-]+)?$/u.test(api.version)) return false;
    const explanation = await api.explain(path);
    if (getFileclass() !== plugin || plugin.api !== api) return false;
    return Array.isArray(explanation?.fileClasses) && explanation.fileClasses.includes(articleClass);
  } catch {
    // Unknown membership must leave native Markdown alone, not guess from a path or YAML key.
    return false;
  }
}
