import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserFetcher, FETCH_TIMEOUT_MS, hashOf, loadJson, type Fetcher } from '../src/data/fetch.js';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const sha16 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16);
const serve =
  (body: string, status = 200): Fetcher =>
  async () => ({ ok: status >= 200 && status < 300, status, bytes: bytes(body) });

describe('loading a published file', () => {
  it('hashes as the publisher does: the first 16 hex characters of SHA-256', async () => {
    expect(await hashOf(bytes('{"version":1}'))).toBe(sha16('{"version":1}'));
  });

  it('asks for the file under the base and returns its JSON', async () => {
    const fetcher = vi.fn(serve('{"version":1}'));
    const out = await loadJson(fetcher, '/data/v1/', 'planets/nvidia.json', sha16('{"version":1}'));
    expect(fetcher).toHaveBeenCalledWith('/data/v1/planets/nvidia.json');
    expect(out).toEqual({ json: { version: 1 } });
  });

  it('a file whose bytes do not match the expected hash is stale', async () => {
    const out = await loadJson(serve('{"version":1}'), '/d/', 'system.json', sha16('{"version":1,"x":2}'));
    expect(out).toEqual({ error: 'stale' });
  });

  it('a 404 is http with its status; a rejected fetch is network; bad JSON is parse', async () => {
    expect(await loadJson(serve('missing', 404), '/d/', 'meta.json')).toEqual({ error: 'http', status: 404 });
    const rejecting: Fetcher = () => Promise.reject(new TypeError('Failed to fetch'));
    expect(await loadJson(rejecting, '/d/', 'meta.json')).toEqual({ error: 'network' });
    expect(await loadJson(serve('{"version":'), '/d/', 'meta.json')).toEqual({ error: 'parse' });
    const invalidUtf8: Fetcher = async () => ({ ok: true, status: 200, bytes: new Uint8Array([0x7b, 0xff, 0x7d]) });
    expect(await loadJson(invalidUtf8, '/d/', 'meta.json')).toEqual({ error: 'parse' });
  });
});

describe('the browser fetcher', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('revalidates with the server and returns the body bytes', async () => {
    const fetchSpy = vi.fn(async () => new Response('{"version":1}', { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    const got = await browserFetcher('/data/v1/meta.json');
    expect(got.ok).toBe(true);
    expect(new TextDecoder().decode(got.bytes)).toBe('{"version":1}');
    expect(fetchSpy.mock.calls[0]).toMatchObject(['/data/v1/meta.json', { cache: 'no-cache' }]);
  });

  it('aborts a request that never settles after 20 s, which loadJson reports as network', async () => {
    vi.useFakeTimers();
    // A fetch that only ever ends by its abort signal.
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const out = loadJson(browserFetcher, '/d/', 'meta.json');
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS - 1);
    let settled = false;
    void out.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await out).toEqual({ error: 'network' });
    expect(FETCH_TIMEOUT_MS).toBe(20_000);
  });
});
