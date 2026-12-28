/**
 * Fetches a JSON list from an API. Throws on an HTTP error, and on an empty or
 * non-list answer, so a broken source is never mistaken for "nothing there".
 * Item is the caller's claim about the entries; nothing checks it.
 */
export async function getJsonList<Item>(
  url: string,
  fetch: typeof globalThis.fetch
): Promise<Array<Item>> {
  const path = new URL(url).pathname;
  const res: Response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`${path}: HTTP ${res.status}`);
  }

  const list: unknown = await res.json();
  if (!Array.isArray(list) || !list.length) {
    throw new Error(`${path}: empty answer`);
  }

  return list;
}
