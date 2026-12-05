import { createHash } from 'node:crypto';
import { keys, type MetaFile, type PlanetFile, type TableChunk } from '@solarsystem/shared';
import { describe, expect, it, vi } from 'vitest';
import type { Fetcher } from '../src/data/fetch.js';
import { createStore } from '../src/data/store.js';
import { addr, arrival, arrivals, body, chunk, company, meta, moons, planetEntry, row, system, T0 } from './data-fixtures.js';

const BASE = '/data/v1/';
const sha16 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16);

interface Release {
  generatedAt: number;
  system: unknown;
  arrivals: unknown;
  moons?: unknown;
  planets?: Record<string, PlanetFile>;
  chunks?: TableChunk[];
  tableVersion?: number;
  meta?: Partial<MetaFile>;
}

/** A fake origin: files by key, and every key asked for. */
function origin() {
  const files = new Map<string, string>();
  const asked: string[] = [];
  const down = new Set<string>();
  const fetcher: Fetcher = async (url) => {
    const key = url.slice(BASE.length);
    asked.push(key);
    const body = files.get(key);
    if (down.has(key) || body === undefined) return { ok: false, status: down.has(key) ? 503 : 404, bytes: new Uint8Array() };
    return { ok: true, status: 200, bytes: new TextEncoder().encode(body) };
  };
  /** Puts a file in place and returns its hash. */
  const put = (key: string, value: unknown): string => {
    const text = JSON.stringify(value);
    files.set(key, text);
    return sha16(text);
  };
  /** What the publisher does each minute: data files first, then meta naming their hashes. */
  const publish = (r: Release): void => {
    const planets: Record<string, string> = {};
    for (const [id, p] of Object.entries(r.planets ?? {})) planets[id] = put(keys.planet(id), p);
    const version = r.tableVersion ?? T0 - 1200;
    for (const c of r.chunks ?? []) put(keys.table(version, c.chunk), c);
    const files: MetaFile['files'] = {
      system: put(keys.system, r.system),
      arrivals: put(keys.arrivals, r.arrivals),
      moons: r.moons === undefined ? '' : put(keys.moons, r.moons),
      planets,
      tables: r.chunks === undefined ? null : { version, chunks: r.chunks[0]?.chunks ?? 0 },
    };
    const m: Record<string, unknown> = { ...meta({ generatedAt: r.generatedAt, ...r.meta }), files };
    if (r.moons === undefined) delete (m['files'] as Record<string, unknown>)['moons'];
    put(keys.meta, m);
  };
  return { files, asked, down, fetcher, put, publish };
}

/** A clock and a timer queue the test drives by hand. */
function harness(o = origin(), sample = false) {
  let nowSec = T0 + 5;
  let hidden = false;
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const setTimer = ((fn: () => void, ms: number) => {
    timers.push({ fn, ms });
    return timers.length;
  }) as unknown as typeof setTimeout;
  const warn = vi.fn();
  const store = createStore({ fetcher: o.fetcher, base: BASE, now: () => nowSec * 1000, sample, setTimer, isHidden: () => hidden, warn });
  /** Waits until the store has scheduled its next round. */
  const settled = async (count: number): Promise<void> => {
    await vi.waitFor(() => expect(timers.length).toBe(count));
  };
  const start = async (): Promise<void> => {
    store.start();
    await settled(1);
  };
  /** Fires the pending timer and waits for the round it starts to finish. */
  const poll = async (): Promise<void> => {
    const n = timers.length;
    nowSec += 30;
    timers[n - 1]!.fn();
    await settled(n + 1);
  };
  return {
    o,
    store,
    timers,
    warn,
    start,
    poll,
    settled,
    setNow: (s: number) => (nowSec = s),
    setHidden: (h: boolean) => (hidden = h),
  };
}

const v1 = (): Release => ({
  generatedAt: T0,
  system: system([company({ planet: planetEntry({ bodies: [body(addr('coin'), 1, 3000, 500)] }) })]),
  arrivals: arrivals([arrival()]),
  moons: moons([]),
  planets: { nvidia: { version: 1, companyId: 'nvidia', memecoins: [] } },
});
const v2 = (): Release => ({
  ...v1(),
  generatedAt: T0 + 60,
  system: system([company({ name: 'NVIDIA two', planet: planetEntry({ bodies: [body(addr('coin'), 0, 70000, 900)] }) })]),
  arrivals: arrivals([arrival({ name: 'Second' }), arrival()]),
  moons: moons([row({ tier: 'moon', liquidityUsd: 70000 })]),
});

describe('the data store', () => {
  it('loads meta, system, arrivals and moons, then polls every 30 s', async () => {
    const h = harness();
    h.o.publish(v1());
    const seen = vi.fn();
    h.store.subscribe(seen);
    await h.start();
    const d = h.store.get();
    expect(d.meta?.generatedAt).toBe(T0);
    expect(d.companies.map((c) => c.name)).toEqual(['NVIDIA']);
    expect(d.arrivals).toHaveLength(1);
    expect(d.freshness.label).toBe('LIVE');
    expect(d.tablesState).toBe('idle');
    expect(d.coins).toEqual([]);
    expect(h.timers[0]!.ms).toBe(30_000);
    expect(seen).toHaveBeenCalled();
    expect(h.warn).not.toHaveBeenCalled();
  });

  it('applies system, arrivals and moons together or not at all', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    const before = h.store.get();
    h.o.publish(v2());
    // The edge still serves the old arrivals file.
    h.o.put(keys.arrivals, v1().arrivals);
    await h.poll();
    const mid = h.store.get();
    expect(mid.meta?.generatedAt).toBe(T0);
    expect(mid.companies).toEqual(before.companies);
    expect(mid.arrivals).toEqual(before.arrivals);
    expect(mid.moons).toEqual([]);
    h.o.put(keys.arrivals, v2().arrivals);
    await h.poll();
    const after = h.store.get();
    expect(after.meta?.generatedAt).toBe(T0 + 60);
    expect(after.companies[0]?.name).toBe('NVIDIA two');
    expect(after.arrivals[0]?.name).toBe('Second');
    expect(after.moons.map((m) => m.liquidityUsd)).toEqual([70000]);
  });

  it('keeps the last good data and reports delay when meta cannot be fetched', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    const good = h.store.get();
    h.o.down.add(keys.meta);
    await h.poll();
    expect(h.store.get().companies).toEqual(good.companies);
    expect(h.store.get().meta).toEqual(good.meta);
    expect(h.store.get().freshness.label).toBe('Delayed: data is 1 minute old');
    // A meta that is not a meta file is the same as none.
    h.o.down.clear();
    h.o.put(keys.meta, { version: 2 });
    await h.poll();
    expect(h.store.get().companies).toEqual(good.companies);
    expect(h.store.get().freshness.label).toMatch(/^Delayed/);
    expect(h.warn).toHaveBeenCalledTimes(1);
    // A data file that fails keeps the last good data and says so too.
    h.o.publish(v2());
    h.o.down.add(keys.system);
    await h.poll();
    expect(h.store.get().companies).toEqual(good.companies);
    expect(h.store.get().freshness.label).toMatch(/^Delayed/);
    h.o.down.clear();
    await h.poll();
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA two');
    expect(h.store.get().freshness.label).toBe('LIVE');
  });

  it('does not go back to an older meta that a cache still serves', async () => {
    const h = harness();
    h.o.publish(v2());
    await h.start();
    h.o.publish(v1());
    await h.poll();
    expect(h.store.get().meta?.generatedAt).toBe(T0 + 60);
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA two');
  });

  it('does not fetch a file whose hash did not change', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    expect(h.o.asked.sort()).toEqual([keys.arrivals, keys.meta, keys.moons, keys.system].sort());
    h.o.asked.length = 0;
    h.o.publish({ ...v1(), generatedAt: T0 + 60 });
    await h.poll();
    expect(h.o.asked).toEqual([keys.meta]);
    expect(h.store.get().meta?.generatedAt).toBe(T0 + 60);
  });

  it('retries a stale file on the next poll and then applies it', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    h.o.publish(v2());
    h.o.put(keys.system, v1().system);
    await h.poll();
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA');
    h.o.put(keys.system, v2().system);
    h.o.asked.length = 0;
    await h.poll();
    expect(h.o.asked).toContain(keys.system);
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA two');
  });

  it('marks tables unavailable when a chunk is missing and there is no earlier set', async () => {
    const h = harness();
    const rows = [row({ mint: addr('one') }), row({ mint: addr('two') })];
    h.o.publish({ ...v1(), chunks: [chunk([rows[0]!], { chunk: 0, chunks: 2 }), chunk([rows[1]!], { chunk: 1, chunks: 2 })] });
    h.o.files.delete(keys.table(T0 - 1200, 0));
    await h.start();
    h.store.needTables();
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('unavailable'));
    expect(h.store.get().coins).toEqual([]);
  });

  it('loads every chunk when tables are needed, and keeps the last good set when a new version fails', async () => {
    const h = harness();
    const one = row({ mint: addr('one') });
    const two = row({ mint: addr('two') });
    h.o.publish({ ...v1(), chunks: [chunk([one], { chunk: 0, chunks: 2 }), chunk([two], { chunk: 1, chunks: 2 })] });
    await h.start();
    h.store.needTables();
    expect(h.store.get().tablesState).toBe('loading');
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    const d = h.store.get();
    expect(d.tablesAsOf).toBe(T0 - 1200);
    // The chunk rows, and the coin system.json has that no chunk has yet.
    expect(d.coins.map((c) => c.mint).sort()).toEqual([addr('coin'), addr('one'), addr('two')].sort());
    expect(d.coins.find((c) => c.mint === addr('coin'))).toMatchObject({ live: true, nameFrom: null });
    // A new version whose second chunk has the wrong number is refused as a whole.
    h.o.publish({
      ...v1(),
      generatedAt: T0 + 60,
      tableVersion: T0 + 60,
      chunks: [chunk([two], { tableVersion: T0 + 60, chunk: 0, chunks: 2 }), chunk([one], { tableVersion: T0 + 60, chunk: 0, chunks: 2 })],
    });
    await h.poll();
    expect(h.store.get().tablesState).toBe('ready');
    expect(h.store.get().tablesAsOf).toBe(T0 - 1200);
    expect(h.store.get().meta?.generatedAt).toBe(T0 + 60);
  });

  it('without a moons file, moons come from the merged rows once the tables are loaded', async () => {
    const h = harness();
    const moon = row({ mint: addr('moon'), tier: 'moon', liquidityUsd: 90000 });
    const { moons: _m, ...noMoons } = v1();
    h.o.publish({ ...noMoons, chunks: [chunk([moon, row()])] });
    await h.start();
    expect(h.store.get().moons).toEqual([]);
    expect(h.o.asked).not.toContain(keys.moons);
    h.store.needTables();
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    expect(h.store.get().moons.map((m) => m.mint)).toEqual([addr('moon')]);
  });

  it('refuses to load a planet that meta does not list', async () => {
    const h = harness();
    h.o.publish(v1());
    h.o.put(keys.planet('apple'), { version: 1, companyId: 'apple', memecoins: [] });
    expect(await h.store.loadPlanet('nvidia')).toBeNull();
    await h.start();
    h.o.asked.length = 0;
    expect(await h.store.loadPlanet('apple')).toBeNull();
    expect(await h.store.loadPlanet('__proto__')).toBeNull();
    expect(await h.store.loadPlanet('toString')).toBeNull();
    expect(h.o.asked).toEqual([]);
    const p = await h.store.loadPlanet('nvidia');
    expect(p?.companyId).toBe('nvidia');
    // Reopening a card does not fetch an unchanged file again.
    expect(await h.store.loadPlanet('nvidia')).toEqual(p);
    expect(h.o.asked).toEqual([keys.planet('nvidia')]);
  });

  it('refuses a planet file that is stale or names another company', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    h.o.put(keys.planet('nvidia'), { version: 1, companyId: 'nvidia', memecoins: [row()] });
    expect(await h.store.loadPlanet('nvidia')).toBeNull();
    const r = v1();
    r.planets = { nvidia: { version: 1, companyId: 'apple', memecoins: [] } };
    h.o.publish({ ...r, generatedAt: T0 + 60 });
    await h.poll();
    expect(await h.store.loadPlanet('nvidia')).toBeNull();
  });

  it('stops polling while hidden and fetches at once when shown', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    h.setHidden(true);
    h.o.asked.length = 0;
    h.timers[0]!.fn();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.o.asked).toEqual([]);
    expect(h.timers).toHaveLength(1);
    h.store.visibilityChanged();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.o.asked).toEqual([]);
    h.setHidden(false);
    h.store.visibilityChanged();
    await h.settled(2);
    expect(h.o.asked).toEqual([keys.meta]);
    // A second wake while a round is pending does not start another.
    h.store.visibilityChanged();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.timers).toHaveLength(2);
  });

  it('stop cancels polling, and a round that throws does not end the loop', async () => {
    const h = harness();
    h.o.publish(v1());
    let calls = 0;
    h.store.subscribe(() => {
      calls += 1;
      if (calls === 1) throw new Error('listener failed');
    });
    await h.start();
    h.o.publish(v2());
    await h.poll();
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA two');
    h.store.stop();
    h.o.asked.length = 0;
    h.timers[h.timers.length - 1]!.fn();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.o.asked).toEqual([]);
    expect(h.timers).toHaveLength(2);
  });
});
