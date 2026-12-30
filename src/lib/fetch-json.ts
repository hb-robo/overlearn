/** Tells the sites we read who is calling */
export const USER_AGENT: string = "Overlearn/1.0";

/** An HTTP error answer, with its status for callers that treat some differently */
export class HttpError extends Error {
  readonly status: number;

  constructor(path: string, status: number) {
    super(`${path}: HTTP ${status}`);
    this.name = "HttpError";
    this.status = status;
  }
}

/**
 * Fetches JSON from an API. Throws an HttpError on an HTTP error.
 * Body is the caller's claim about the answer; nothing checks it.
 */
export async function getJson<Body>(
  url: string,
  fetchFn: typeof globalThis.fetch
): Promise<Body> {
  const res: Response = await fetchFn(url, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) throw new HttpError(new URL(url).pathname, res.status);
  return res.json<Body>();
}

/**
 * Fetches a JSON list from an API. Throws on an HTTP error, and on an empty or
 * non-list answer, so a broken source is never mistaken for "nothing there".
 * Item is the caller's claim about the entries; nothing checks it.
 */
export async function getJsonList<Item>(
  url: string,
  fetchFn: typeof globalThis.fetch
): Promise<Array<Item>> {
  const list: unknown = await getJson<unknown>(url, fetchFn);
  if (!Array.isArray(list) || !list.length) {
    throw new Error(`${new URL(url).pathname}: empty answer`);
  }

  return list;
}
