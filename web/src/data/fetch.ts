// Fetching a published file and checking it is the one meta.json names.

/**
 * What the data layer needs of `fetch`; injected so tests never touch the network. With `maxBytes`, a body longer
 * than that may be answered as `tooLarge` without being read in full.
 */
export type Fetcher = (
  url: string,
  limit?: { maxBytes: number },
) => Promise<{ ok: boolean; status: number; bytes: Uint8Array; tooLarge?: boolean }>;

/** `size`: the body is longer than the caller's maxBytes; it was neither hashed nor parsed. */
export type LoadError = { error: 'http' | 'network' | 'stale' | 'parse' | 'size'; status?: number };

/** How long one request may take, body included. */
export const FETCH_TIMEOUT_MS = 20_000;

/**
 * The browser's fetcher. `cache: 'no-cache'` makes the browser revalidate with the server on every
 * request (a cheap 304 when nothing changed) instead of reusing its own copy for the file's
 * `max-age`: meta.json must reflect what the edge has now, and a data file kept from a minute ago
 * would only fail its hash check until it expired. `no-store` would throw away the 304 savings for
 * the immutable table chunks. A stale copy at the edge itself is caught by the hash check.
 */
export const browserFetcher: Fetcher = async (url, limit) => {
  // A request that never settles would hold a poll for ever: it is aborted, which loadJson reports as `network`.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { cache: 'no-cache', signal: abort.signal });
    // The body is the decompressed file, the bytes the publisher hashed. The abort covers reading it too.
    if (limit === undefined || response.body === null) {
      return { ok: response.ok, status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
    }
    const tooLarge = { ok: response.ok, status: response.status, bytes: new Uint8Array(), tooLarge: true };
    // Content-Length counts the bytes on the wire (gzipped at the edge): more than the cap there is more decoded.
    const declared = Number(response.headers.get('content-length') ?? '');
    if (Number.isFinite(declared) && declared > limit.maxBytes) {
      abort.abort();
      return tooLarge;
    }
    // Read decoded bytes only up to the cap, whatever the header said or did not say.
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit.maxBytes) {
        abort.abort();
        return tooLarge;
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(length);
    let at = 0;
    for (const p of parts) {
      bytes.set(p, at);
      at += p.byteLength;
    }
    return { ok: response.ok, status: response.status, bytes };
  } finally {
    clearTimeout(timer);
  }
};

/** The first 16 hex characters of the SHA-256 of the bytes, as the publisher names its files. */
export async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Fetches `base + key` and parses it. With `expectedHash`, bytes that hash to anything else are
 * `stale` (an edge still serving the previous file): the caller keeps what it has and asks again next poll.
 * With `maxBytes`, a longer body is `size`, refused before it is hashed or parsed.
 */
export async function loadJson(
  fetcher: Fetcher,
  base: string,
  key: string,
  expectedHash?: string,
  maxBytes?: number,
): Promise<{ json: unknown } | LoadError> {
  let got: Awaited<ReturnType<Fetcher>>;
  try {
    got = await (maxBytes === undefined ? fetcher(base + key) : fetcher(base + key, { maxBytes }));
  } catch {
    return { error: 'network' };
  }
  if (!got.ok) return { error: 'http', status: got.status };
  if (maxBytes !== undefined && (got.tooLarge === true || got.bytes.byteLength > maxBytes)) return { error: 'size' };
  if (expectedHash !== undefined && (await hashOf(got.bytes)) !== expectedHash) return { error: 'stale' };
  try {
    return { json: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(got.bytes)) as unknown };
  } catch {
    return { error: 'parse' };
  }
}
