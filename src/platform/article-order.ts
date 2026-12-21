/** Shared queue/return ordering. Dates are existing article data, never triage timestamps. */
export function articleTimestamp(path: string, published: unknown): number {
  const timestamp = (value: unknown): number | undefined => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/u.test(value)) return;
    const parsed = Date.parse(value);
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day));
    if (
      Number.isFinite(parsed) &&
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month! - 1 &&
      date.getUTCDate() === day
    )
      return parsed;
  };
  const match = /^(\d{2})(\d{2})(\d{2}) /u.exec(path.slice(path.lastIndexOf('/') + 1));
  return (
    timestamp(published) ??
    (match ? timestamp(`20${match[1]}-${match[2]}-${match[3]}`) : undefined) ??
    0
  );
}

export function articleTitle(path: string, title: unknown): string {
  return typeof title === 'string' && title.trim()
    ? title.trim()
    : path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/u, '');
}

export function compareArticles(
  a: { path: string; title: string; published?: unknown },
  b: { path: string; title: string; published?: unknown },
): number {
  return (
    articleTimestamp(b.path, b.published) - articleTimestamp(a.path, a.published) ||
    a.title.localeCompare(b.title) ||
    a.path.localeCompare(b.path)
  );
}

/** Reorder only occupied slots of a single edition, preserving date ordering of other notes. */
export function orderEditionArticles<T extends { editionId?: string; sequence?: number }>(
  articles: T[],
): T[] {
  const groups = new Map<string, number[]>();
  articles.forEach((article, index) => {
    if (!article.editionId || article.sequence === undefined) return;
    const indexes = groups.get(article.editionId) ?? [];
    indexes.push(index);
    groups.set(article.editionId, indexes);
  });
  const result = [...articles];
  for (const indexes of groups.values()) {
    const ordered = indexes
      .map((index) => articles[index]!)
      .sort((a, b) => a.sequence! - b.sequence!);
    indexes.forEach((index, i) => {
      result[index] = ordered[i]!;
    });
  }
  return result;
}
