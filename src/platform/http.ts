import { requestUrl } from 'obsidian';

/** Host transport only. Fetch/parse policy and write authorization stay in their features. */
export async function httpGet(url: string, accept: string) {
  const response = await requestUrl({ url, headers: { Accept: accept }, throw: false });
  return { text: response.text, status: response.status, headers: response.headers };
}
