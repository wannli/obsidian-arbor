/** Validation shared by note identities and publisher links; their fragment policies differ. */
export function normalizeHttpUrl(
  input: string,
  base?: string,
  options: { stripFragment?: boolean } = {},
): string {
  const url = new URL(input.trim(), base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Enter an HTTP(S) URL without credentials.');
  }
  if (options.stripFragment) url.hash = '';
  return url.href;
}

/** A fragment selects a location in an article, not a different captured article. */
export function articleIdentityUrl(input: string, base?: string): string {
  return normalizeHttpUrl(input, base, { stripFragment: true });
}

export function tryHttpUrl(input: string, base?: string): string | null {
  try {
    return normalizeHttpUrl(input, base);
  } catch {
    return null;
  }
}
