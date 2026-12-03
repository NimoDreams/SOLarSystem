import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, createCgClient } from '../src/cg.js';
import { createGovernor } from '../src/governor.js';

const KEY = 'SECRET-KEY-VALUE';

function res(status: number, body: string = '{"ok":true}'): Response {
  return new Response(body, { status });
}

function setup(responses: Array<Response | Error>) {
  const db = openDb(':memory:');
  const governor = createGovernor({ db, dailyCap: 1000, now: () => 1_800_000_000 });
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  let i = 0;
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const r = responses[Math.min(i++, responses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
  const cg = createCgClient({
    apiKey: KEY,
    governor,
    fetch: fetchFn,
    sleep: async (ms) => void sleeps.push(ms),
    log: (l) => void logs.push(l),
  });
  return { cg, governor, calls, sleeps, logs };
}

describe('cg client', () => {
  it('builds the URL, sends the key header and counts the call', async () => {
    const { cg, calls, governor } = setup([res(200, '{"a":1}')]);
    await expect(cg.get('/onchain/pools/megafilter', { page: 2, q: 'a b' })).resolves.toEqual({ a: 1 });
    expect(calls[0]!.url).toBe('https://pro-api.coingecko.com/api/v3/onchain/pools/megafilter?page=2&q=a%20b');
    const h = calls[0]!.init!.headers as Record<string, string>;
    expect(h['x-cg-pro-api-key']).toBe(KEY);
    expect(h['accept']).toBe('application/json');
    expect(governor.usedToday()).toBe(1);
  });
  it('never follows redirects and sets a request timeout', async () => {
    const { cg, calls } = setup([res(200)]);
    await cg.get('/x');
    expect(calls[0]!.init!.redirect).toBe('error');
    expect(calls[0]!.init!.signal).toBeInstanceOf(AbortSignal);
  });
  it('treats a timeout like a network error', async () => {
    const t = new DOMException('The operation timed out', 'TimeoutError');
    const { cg, sleeps, governor } = setup([t as unknown as Error, t as unknown as Error, res(200)]);
    await expect(cg.get('/x')).resolves.toEqual({ ok: true });
    expect(sleeps).toEqual([2000, 4000]);
    expect(governor.usedToday()).toBe(3);
  });
  it('cancels the body of non-200 responses', async () => {
    let cancelled = false;
    const body = new ReadableStream({ cancel() { cancelled = true; } });
    const { cg } = setup([new Response(body, { status: 401 })]);
    await expect(cg.get('/x')).rejects.toBeInstanceOf(AccessEndedError);
    expect(cancelled).toBe(true);
  });
  it('retries 429 with 2s then 4s waits', async () => {
    const { cg, sleeps, governor } = setup([res(429), res(429), res(200)]);
    await expect(cg.get('/x')).resolves.toEqual({ ok: true });
    expect(sleeps).toEqual([2000, 4000]);
    expect(governor.usedToday()).toBe(3);
  });
  it('gives up on persistent 500 after 4 retries', async () => {
    const { cg, sleeps, calls } = setup([res(500)]);
    await expect(cg.get('/boom')).rejects.toThrow(/\/boom.*HTTP 500/);
    expect(sleeps).toEqual([2000, 4000, 8000, 16000]);
    expect(calls).toHaveLength(5);
  });
  it('401 and 403 throw AccessEndedError without retry', async () => {
    for (const s of [401, 403]) {
      const { cg, calls } = setup([res(s)]);
      await expect(cg.get('/x')).rejects.toBeInstanceOf(AccessEndedError);
      expect(calls).toHaveLength(1);
    }
  });
  it('retries network errors', async () => {
    const { cg } = setup([new Error('down'), new Error('down'), res(200)]);
    await expect(cg.get('/x')).resolves.toEqual({ ok: true });
  });
  it('retries when the body read fails mid-stream', async () => {
    const broken = new Response(
      new ReadableStream({ start: (c) => c.error(new DOMException('timed out', 'TimeoutError')) }),
      { status: 200 },
    );
    const { cg, sleeps, governor } = setup([broken, res(200)]);
    await expect(cg.get('/x')).resolves.toEqual({ ok: true });
    expect(sleeps).toEqual([2000]);
    expect(governor.usedToday()).toBe(2);
  });
  it('rejects a non-JSON 200 naming the path, without retry', async () => {
    const { cg, sleeps, governor } = setup([res(200, 'not json')]);
    await expect(cg.get('/html')).rejects.toThrow(/\/html.*non-JSON/);
    expect(sleeps).toEqual([]);
    expect(governor.usedToday()).toBe(1);
  });
  it('never leaks the key in logs or errors', async () => {
    const leaky = new Error(`fetch failed: GET https://x/?k=${KEY} headers {"x-cg-pro-api-key":"${KEY}"}`);
    const msgs: string[] = [];
    const a = setup([leaky, leaky, res(200)]);
    await a.cg.get('/x');
    msgs.push(...a.logs);
    expect(a.logs.length).toBeGreaterThan(0);
    const b = setup([leaky]);
    const e1 = await b.cg.get('/x').catch((e: Error) => e);
    msgs.push(...b.logs, (e1 as Error).message);
    const c = setup([res(500)]);
    const e2 = await c.cg.get('/x').catch((e: Error) => e);
    msgs.push(...c.logs, (e2 as Error).message);
    const d = setup([res(401)]);
    const e3 = await d.cg.get('/x').catch((e: Error) => e);
    expect(e3).toBeInstanceOf(AccessEndedError);
    msgs.push((e3 as Error).message);
    expect(msgs.length).toBeGreaterThan(4);
    for (const m of msgs) expect(m).not.toContain(KEY);
    expect(String((e1 as Error).message)).toContain('[redacted]');
  });
  it('tolerates an empty key without mangling messages', async () => {
    const db = openDb(':memory:');
    const governor = createGovernor({ db, dailyCap: 10, now: () => 0 });
    const cg = createCgClient({
      apiKey: '',
      governor,
      fetch: (async () => { throw new Error('plain message'); }) as typeof fetch,
      sleep: async () => {},
      log: () => {},
    });
    await expect(cg.get('/x')).rejects.toThrow(/plain message/);
  });

  describe('abort signal', () => {
    function withSignal(responses: Array<Response | Error>, ac: AbortController, onSleep?: () => void) {
      const db = openDb(':memory:');
      const governor = createGovernor({ db, dailyCap: 1000, now: () => 1_800_000_000 });
      let calls = 0;
      let seen: AbortSignal | null | undefined;
      const fetchFn = (async (_u: string | URL | Request, init?: RequestInit) => {
        calls++;
        seen = init?.signal;
        const r = responses[Math.min(calls - 1, responses.length - 1)]!;
        if (r instanceof Error) throw r;
        return r;
      }) as typeof fetch;
      const cg = createCgClient({ apiKey: KEY, governor, fetch: fetchFn, sleep: async () => onSleep?.(), signal: ac.signal });
      return { cg, governor, calls: () => calls, seen: () => seen };
    }

    it('rejects with AbortedError after a retry sleep without sending another request', async () => {
      const ac = new AbortController();
      const t = withSignal([res(500), res(200)], ac, () => ac.abort());
      const err = (await t.cg.get('/x').catch((e: unknown) => e)) as Error;
      expect(err).toBeInstanceOf(AbortedError);
      expect(String(err.message)).not.toContain(KEY);
      expect(t.calls()).toBe(1);
      expect(t.governor.usedToday()).toBe(1);
    });

    it('rejects with AbortedError, without retrying, when the fetch fails because the signal aborted', async () => {
      const ac = new AbortController();
      const t = withSignal([new Error(`aborted ${KEY}`)], ac);
      const p = t.cg.get('/x');
      ac.abort();
      await expect(p).rejects.toBeInstanceOf(AbortedError);
      expect(t.calls()).toBe(1);
    });

    it('does not start a request once the signal is aborted, and passes a combined signal to fetch', async () => {
      const ac = new AbortController();
      const t = withSignal([res(200)], ac);
      await t.cg.get('/x');
      expect(t.seen()).toBeInstanceOf(AbortSignal);
      ac.abort();
      await expect(t.cg.get('/x')).rejects.toBeInstanceOf(AbortedError);
      expect(t.calls()).toBe(1);
    });
  });
});
