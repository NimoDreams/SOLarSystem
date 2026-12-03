import { AbortedError } from './aborted.js';
import type { Governor } from './governor.js';

const BASE_URL = 'https://pro-api.coingecko.com/api/v3';
const REQUEST_TIMEOUT_MS = 30_000;
const RETRY_WAITS_MS = [2000, 4000, 8000, 16000];

export class AccessEndedError extends Error {}

export interface CgClient {
  get(path: string, params?: Record<string, string | number>): Promise<unknown>;
}

export function createCgClient(o: {
  apiKey: string;
  governor: Governor;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  /** Aborting stops retries at once and rejects with AbortedError. */
  signal?: AbortSignal;
}): CgClient {
  const doFetch = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = o.log ?? (() => {});
  // Replace every occurrence of the key; an empty key matches nowhere.
  const redact = (s: string): string => (o.apiKey === '' ? s : s.split(o.apiKey).join('[redacted]'));

  return {
    async get(path, params = {}) {
      const query = Object.entries(params)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&');
      const url = `${BASE_URL}${path}${query ? `?${query}` : ''}`;
      let lastFailure = '';
      for (let attempt = 0; attempt <= RETRY_WAITS_MS.length; attempt++) {
        if (attempt > 0) {
          const wait = RETRY_WAITS_MS[attempt - 1]!;
          log(`GET ${path} retry ${attempt} in ${wait}ms after ${lastFailure}`);
          await sleep(wait);
        }
        if (o.signal?.aborted) throw new AbortedError();
        o.governor.record();
        let res: Response;
        try {
          res = await doFetch(url, {
            headers: { 'x-cg-pro-api-key': o.apiKey, accept: 'application/json' },
            // never follow redirects: a custom header would be forwarded to another host
            redirect: 'error',
            signal: o.signal ? AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), o.signal]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
        } catch (e) {
          if (o.signal?.aborted) throw new AbortedError();
          lastFailure = `network error: ${redact(e instanceof Error ? e.message : String(e))}`;
          continue;
        }
        if (res.status !== 200) {
          try {
            await res.body?.cancel();
          } catch {
            // a failed cancel must never mask the real error
          }
        }
        if (res.status === 401 || res.status === 403) {
          throw new AccessEndedError(`GET ${path} refused with HTTP ${res.status}: CoinGecko access has ended`);
        }
        if (res.status === 429 || res.status >= 500) {
          lastFailure = `HTTP ${res.status}`;
          continue;
        }
        if (res.status !== 200) throw new Error(`GET ${path} failed: HTTP ${res.status}`);
        let text: string;
        try {
          text = await res.text();
        } catch (e) {
          if (o.signal?.aborted) throw new AbortedError();
          lastFailure = `network error: ${redact(e instanceof Error ? e.message : String(e))}`;
          continue;
        }
        try {
          return JSON.parse(text) as unknown;
        } catch {
          throw new Error(`GET ${path} returned a non-JSON body`);
        }
      }
      throw new Error(`GET ${path} failed after ${RETRY_WAITS_MS.length} retries: ${lastFailure}`);
    },
  };
}
