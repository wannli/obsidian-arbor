import { normalizeHttpUrl } from '../platform/urls.ts';

/** A complete Share Sheet link, never surrounding prose, images or annotations.
 * Multiline plain labels occur in social share captures. Keep URL bytes (including fragments).
 */
export function sourceLink(body: string): string | undefined {
  const match = /^\[([^\[\]]+)\]\((https?:\/\/[^\s()<>]+)\)$/u.exec(body.trim());
  if (!match || /[=<>`\\]/u.test(match[1]) || !match[1].trim()) return;
  try {
    normalizeHttpUrl(match[2]);
    return match[2];
  } catch {
    return;
  }
}
