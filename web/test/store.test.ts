import { createHash } from 'node:crypto';
import { keys, type MetaFile, type PlanetFile, type TableChunk } from '@solarsystem/shared';
import { describe, expect, it, vi } from 'vitest';
import type { Fetcher } from '../src/data/fetch.js';
import { createStore } from '../src/data/store.js';
import { REPLAY_MAX_BYTES } from '../src/data/validate.js';
import { addr, arrival, arrivals, body, chunk, company, meta, moons, planetEntry, replayCoin, replayState, row, system, T0 } from './data-fixtures.js';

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
  /** The replay state file meta names; none when absent. */
  replay?: unknown;
  meta?: Partial<MetaFile>;
}

/** A fake origin: files by key, and every key asked for. */
function origin() {
  const files = new Map<string, string>();
  const asked: string[] = [];
  /** The byte cap each request carried, by key (the last one asked). */
  const limits = new Map<string, number | undefined>();
  const down = new Set<string>();
  const gates = new Map<string, Promise<void>>();
  let hanging = false;
  const fetcher: Fetcher = async (url, limit) => {
    const key = url.slice(BASE.length);
    asked.push(key);
    limits.set(key, limit?.maxBytes);
    if (hanging) return new Promise(() => {});
    const body = files.get(key);
    const gate = gates.get(key);
    if (gate !== undefined) {
      // Answers later with the file as it was when asked for.
      gates.delete(key);
      await gate;
    }
    if (down.has(key) || body === undefined) return { ok: false, status: down.has(key) ? 503 : 404, bytes: new Uint8Array() };
    return { ok: true, status: 200, bytes: new TextEncoder().encode(body) };
  };
  /** The next request for `key` waits until `release()`. */
  const hold = (key: string): (() => void) => {
    let release = (): void => {};
    gates.set(key, new Promise<void>((r) => (release = r)));
    return () => release();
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
      replay: r.replay === undefined ? null : { state: put(keys.replayState, r.replay), builtAt: r.generatedAt - 60 },
    };
    const m: Record<string, unknown> = { ...meta({ generatedAt: r.generatedAt, ...r.meta }), files };
    if (r.moons === undefined) delete (m['files'] as Record<string, unknown>)['moons'];
    // A recorder-v6 meta has no replay field at all.
    if (r.replay === undefined) delete (m['files'] as Record<string, unknown>)['replay'];
    put(keys.meta, m);
  };
  return { files, asked, limits, down, fetcher, put, publish, hold, hang: (h: boolean) => (hanging = h) };
}

const POLL = 30_000;
const CLOCK = 15_000;
const DEADLINE = 60_000;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

/** A clock and a timer queue the test drives by hand. */
function harness(o = origin(), sample = false) {
  let nowSec = T0 + 5;
  let hidden = false;
  const timers: Array<{ fn: () => void; ms: number; fired: boolean }> = [];
  const setTimer = ((fn: () => void, ms: number) => {
    timers.push({ fn, ms, fired: false });
    return timers.length;
  }) as unknown as typeof setTimeout;
  const warn = vi.fn();
  const store = createStore({ fetcher: o.fetcher, base: BASE, now: () => nowSec * 1000, sample, setTimer, isHidden: () => hidden, warn });
  /** The poll timers scheduled so far: one more each time a poll ends. */
  const polls = () => timers.filter((t) => t.ms === POLL);
  /** Fires the timers of one kind that have not fired yet. */
  const fire = (ms: number): number => {
    const due = timers.filter((t) => t.ms === ms && !t.fired);
    for (const t of due) {
      t.fired = true;
      t.fn();
    }
    return due.length;
  };
  /** Waits until the store has scheduled its next poll. */
  const settled = async (count: number): Promise<void> => {
    await vi.waitFor(() => expect(polls().length).toBe(count));
  };
  const start = async (): Promise<void> => {
    store.start();
    await settled(1);
  };
  /** Fires the pending poll timer and waits for the poll it starts to finish. */
  const poll = async (): Promise<void> => {
    const n = polls().length;
    nowSec += 30;
    fire(POLL);
    await settled(n + 1);
  };
  return {
    o,
    store,
    timers,
    polls,
    fire,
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
    expect(h.polls()).toHaveLength(1);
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

  it('without a moons file, moons are the live moons of the merged rows once the tables are loaded', async () => {
    const h = harness();
    const moon = row({ mint: addr('moon'), tier: 'moon', liquidityUsd: 90000 });
    // A chunk row of tier moon that is in no body this minute: possibly a former moon.
    const exMoon = row({ mint: addr('exmoon'), tier: 'moon' });
    const { moons: _m, ...noMoons } = v1();
    const s = system([company({ planet: planetEntry({ bodies: [body(addr('moon'), 0, 90000, 10), body(addr('coin'), 1, 3000, 500)] }) })]);
    h.o.publish({ ...noMoons, system: s, chunks: [chunk([moon, exMoon, row()])] });
    await h.start();
    expect(h.store.get().moons).toEqual([]);
    expect(h.o.asked).not.toContain(keys.moons);
    h.store.needTables();
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    expect(h.store.get().moons.map((m) => m.mint)).toEqual([addr('moon')]);
    expect(h.store.get().coins.map((c) => c.mint)).toContain(addr('exmoon'));
  });

  it('with a moons file, moons are exactly its rows, before and after the tables load', async () => {
    const h = harness();
    const moon = row({ mint: addr('moon'), tier: 'moon', liquidityUsd: 90000 });
    const exMoon = row({ mint: addr('exmoon'), tier: 'moon' });
    const s = system([company({ planet: planetEntry({ bodies: [body(addr('moon'), 0, 90000, 10), body(addr('coin'), 1, 3000, 500)] }) })]);
    h.o.publish({ ...v1(), system: s, moons: moons([moon]), chunks: [chunk([moon, exMoon, row()])] });
    await h.start();
    const before = h.store.get().moons;
    expect(before.map((m) => m.mint)).toEqual([addr('moon')]);
    h.store.needTables();
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    expect(h.store.get().moons).toEqual(before);
  });

  it('hands subscribers the same views when a poll changed no file', async () => {
    const h = harness();
    h.o.publish({ ...v1(), chunks: [chunk([row({ mint: addr('one') })])] });
    await h.start();
    h.store.needTables();
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    const first = h.store.get();
    h.o.publish({ ...v1(), generatedAt: T0 + 60, chunks: [chunk([row({ mint: addr('one') })])] });
    await h.poll();
    const second = h.store.get();
    expect(second.meta?.generatedAt).toBe(T0 + 60);
    expect(second.companies).toBe(first.companies);
    expect(second.coins).toBe(first.coins);
    expect(second.moons).toBe(first.moons);
    expect(second.rules).toBe(first.rules);
    // New rule values do merge again.
    h.o.publish({ ...v1(), generatedAt: T0 + 120, chunks: [chunk([row({ mint: addr('one') })])], meta: { rules: { ...meta().rules, surgeRatio: 2 } } });
    await h.poll();
    expect(h.store.get().companies).not.toBe(first.companies);
    expect(h.store.get().rules.surgeRatio.value).toBe(2);
  });

  it('dates each applied file by the first meta that named it; a poll changing only arrivals moves only arrivals', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    expect(h.store.get().publishedAt).toEqual({ system: T0, moons: T0, arrivals: T0 });
    // Same files, newer meta: nothing moves.
    h.o.publish({ ...v1(), generatedAt: T0 + 60 });
    await h.poll();
    expect(h.store.get().meta?.generatedAt).toBe(T0 + 60);
    expect(h.store.get().publishedAt).toEqual({ system: T0, moons: T0, arrivals: T0 });
    // New rule values alone re-merge the same files: they keep their time.
    h.o.publish({ ...v1(), generatedAt: T0 + 90, meta: { rules: { ...meta().rules, surgeRatio: 2 } } });
    await h.poll();
    expect(h.store.get().publishedAt).toEqual({ system: T0, moons: T0, arrivals: T0 });
    // Only arrivals.json changes.
    h.o.publish({ ...v1(), generatedAt: T0 + 120, arrivals: arrivals([arrival({ name: 'Later' })]) });
    await h.poll();
    expect(h.store.get().publishedAt).toEqual({ system: T0, moons: T0, arrivals: T0 + 120 });
  });

  it('keeps the first time a hash was named when its fetch first failed', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    h.o.publish(v2());
    h.o.down.add(keys.system);
    await h.poll();
    expect(h.store.get().publishedAt.system).toBe(T0);
    h.o.down.delete(keys.system);
    h.o.publish({ ...v2(), generatedAt: T0 + 120 });
    await h.poll();
    // v2's system.json was first named at T0 + 60, though it could only be applied at T0 + 120.
    expect(h.store.get().publishedAt.system).toBe(T0 + 60);
  });

  it('a planet file comes with the time its hash was first named, on a fetch, a cache hit and a failed refetch', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    // Named at T0, first loaded two polls later: still T0.
    h.o.publish({ ...v1(), generatedAt: T0 + 30 });
    await h.poll();
    h.o.publish({ ...v1(), generatedAt: T0 + 60 });
    await h.poll();
    const first = await h.store.loadPlanet('nvidia');
    expect(first?.publishedAt).toBe(T0);
    // A cache hit two polls later: the cached file's own time, no fetch.
    h.o.publish({ ...v1(), generatedAt: T0 + 90 });
    await h.poll();
    h.o.asked.length = 0;
    expect((await h.store.loadPlanet('nvidia'))?.publishedAt).toBe(T0);
    expect(h.o.asked).toEqual([]);
    // A new file named at T0 + 120 that cannot be fetched: the old file, with its own time.
    const r = v1();
    r.planets = { nvidia: { version: 1, companyId: 'nvidia', memecoins: [row({ mint: addr('newer') })] } };
    h.o.publish({ ...r, generatedAt: T0 + 120 });
    h.o.down.add(keys.planet('nvidia'));
    await h.poll();
    const failed = await h.store.loadPlanet('nvidia');
    expect(failed?.file).toEqual(first?.file);
    expect(failed?.publishedAt).toBe(T0);
    // Once it can be fetched, the new file with the time its hash was first named.
    h.o.down.delete(keys.planet('nvidia'));
    h.o.publish({ ...r, generatedAt: T0 + 150 });
    await h.poll();
    const later = await h.store.loadPlanet('nvidia');
    expect(later?.file.memecoins[0]?.mint).toBe(addr('newer'));
    expect(later?.publishedAt).toBe(T0 + 120);
  });

  it('turns LIVE into Delayed at 301 s on its own clock, with no poll ending', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    const seen = vi.fn();
    h.store.subscribe(seen);
    h.setNow(T0 + 300);
    expect(h.fire(CLOCK)).toBe(1);
    expect(h.store.get().freshness.label).toBe('LIVE');
    expect(seen).not.toHaveBeenCalled();
    h.setNow(T0 + 301);
    expect(h.fire(CLOCK)).toBe(1);
    expect(h.store.get().freshness.label).toBe('Delayed: data is 5 minutes old');
    expect(seen).toHaveBeenCalledTimes(1);
    expect(h.polls()).toHaveLength(1);
  });

  it('abandons a poll whose fetch never settles, says Delayed, and keeps polling', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    h.o.hang(true);
    h.setNow(T0 + 35);
    h.fire(POLL);
    await tick();
    expect(h.polls()).toHaveLength(1);
    expect(h.fire(DEADLINE)).toBeGreaterThan(0);
    expect(h.store.get().freshness.label).toBe('Delayed: data is 1 minute old');
    expect(h.polls()).toHaveLength(2);
    // The clock keeps the age true while polls hang.
    h.setNow(T0 + 600);
    h.fire(CLOCK);
    expect(h.store.get().freshness.label).toBe('Delayed: data is 10 minutes old');
    h.o.asked.length = 0;
    h.fire(POLL);
    await tick();
    expect(h.o.asked).toEqual([keys.meta]);
    h.fire(DEADLINE);
    expect(h.polls()).toHaveLength(3);
  });

  it('a poll abandoned by its deadline applies nothing when its fetch finally answers', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    h.o.publish(v2());
    const release = h.o.hold(keys.system);
    h.o.asked.length = 0;
    h.fire(POLL);
    await vi.waitFor(() => expect(h.o.asked).toContain(keys.system));
    h.fire(DEADLINE);
    expect(h.polls()).toHaveLength(2);
    release();
    await tick();
    expect(h.store.get().meta?.generatedAt).toBe(T0);
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA');
    // The next poll fetches it again and applies it.
    await h.poll();
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA two');
  });

  it('a poll abandoned by its deadline starts no table load when its fetch finally answers', async () => {
    const h = harness();
    const one = row({ mint: addr('one') });
    h.o.publish({ ...v1(), chunks: [chunk([one])] });
    await h.start();
    h.store.needTables();
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    // Poll A reads a meta naming a new table version and waits on its system file until abandoned.
    const version = T0 + 60;
    const newChunk = keys.table(version, 0);
    h.o.publish({ ...v2(), tableVersion: version, chunks: [chunk([one], { tableVersion: version })] });
    const releaseA = h.o.hold(keys.system);
    h.o.asked.length = 0;
    h.fire(POLL);
    await vi.waitFor(() => expect(h.o.asked).toContain(keys.system));
    h.fire(DEADLINE);
    // Poll B applies the new meta; the new chunk is not there yet, so the old set stays.
    h.o.down.add(newChunk);
    await h.poll();
    expect(h.store.get().meta?.generatedAt).toBe(T0 + 60);
    expect(h.store.get().tablesAsOf).toBe(T0 - 1200);
    h.o.down.clear();
    // A ends now. A table load it started would hang here and shut out the live polls' loads.
    const releaseChunk = h.o.hold(newChunk);
    h.o.asked.length = 0;
    releaseA();
    await tick();
    expect(h.o.asked).not.toContain(newChunk);
    releaseChunk();
    await h.poll();
    expect(h.store.get().tablesAsOf).toBe(version);
  });

  it('a poll from before stop() and start() applies nothing over the newer poll', async () => {
    const h = harness();
    h.o.publish(v1());
    await h.start();
    // Poll A reads v2's meta and waits on v2's system file.
    h.o.publish(v2());
    const release = h.o.hold(keys.system);
    h.o.asked.length = 0;
    h.fire(POLL);
    await vi.waitFor(() => expect(h.o.asked).toContain(keys.system));
    h.store.stop();
    // v3 is published; poll B of the new start applies it.
    const v3: Release = { ...v2(), generatedAt: T0 + 120, system: system([company({ name: 'NVIDIA three' })]) };
    h.o.publish(v3);
    h.store.start();
    await h.settled(2);
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA three');
    // A resumes with v2's system file.
    release();
    await tick();
    expect(h.store.get().meta?.generatedAt).toBe(T0 + 120);
    expect(h.store.get().companies[0]?.name).toBe('NVIDIA three');
    expect(h.polls()).toHaveLength(2);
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
    expect(p?.file.companyId).toBe('nvidia');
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
    h.fire(POLL);
    await tick();
    expect(h.o.asked).toEqual([]);
    expect(h.polls()).toHaveLength(1);
    h.store.visibilityChanged();
    await tick();
    expect(h.o.asked).toEqual([]);
    h.setHidden(false);
    h.store.visibilityChanged();
    await h.settled(2);
    expect(h.o.asked).toEqual([keys.meta]);
    // A second wake while a round is pending does not start another.
    h.store.visibilityChanged();
    await tick();
    expect(h.polls()).toHaveLength(2);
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
    h.fire(POLL);
    h.fire(CLOCK);
    await tick();
    expect(h.o.asked).toEqual([]);
    expect(h.polls()).toHaveLength(2);
  });
});

describe('the replay state file', () => {
  const withReplay = (o: Partial<Release> = {}): Release => ({ ...v1(), chunks: [chunk([row()])], replay: replayState(), ...o });

  it('needReplay loads the tables and the state file meta names; status goes idle, loading, ready', async () => {
    const h = harness();
    h.o.publish(withReplay());
    await h.start();
    expect(h.store.get().replay).toEqual({ status: 'idle', state: null });
    expect(h.store.get().tablesState).toBe('idle');
    h.store.needReplay();
    expect(h.store.get().replay.status).toBe('loading');
    await vi.waitFor(() => expect(h.store.get().replay.status).toBe('ready'));
    expect(h.store.get().replay.state).toEqual(replayState());
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    expect(h.o.asked.filter((k) => k === keys.replayState)).toHaveLength(1);
    // An unchanged hash is not fetched again, and the held file keeps its identity.
    const held = h.store.get().replay;
    await h.poll();
    expect(h.o.asked.filter((k) => k === keys.replayState)).toHaveLength(1);
    expect(h.store.get().replay).toBe(held);
    // A new file is fetched by the next poll after meta names it.
    const next = replayState({ builtAt: T0, coins: [replayCoin(1, addr('next'))] });
    h.o.publish(withReplay({ generatedAt: T0 + 60, replay: next }));
    await h.poll();
    expect(h.store.get().replay).toEqual({ status: 'ready', state: next });
    expect(h.warn).not.toHaveBeenCalled();
  });

  it('a meta without files.replay gives status none and asks for no state file', async () => {
    const h = harness();
    h.o.publish({ ...v1(), chunks: [chunk([row()])] });
    await h.start();
    h.store.needReplay();
    await vi.waitFor(() => expect(h.store.get().replay.status).toBe('none'));
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    await h.poll();
    expect(h.store.get().replay).toEqual({ status: 'none', state: null });
    expect(h.o.asked).not.toContain(keys.replayState);
    // A server rolled back to one that names no state file: the held file is let go, as the moons file is.
    h.o.publish(withReplay({ generatedAt: T0 + 60 }));
    await h.poll();
    expect(h.store.get().replay.status).toBe('ready');
    h.o.publish({ ...v1(), generatedAt: T0 + 120, chunks: [chunk([row()])] });
    await h.poll();
    expect(h.store.get().replay).toEqual({ status: 'none', state: null });
    expect(h.warn).not.toHaveBeenCalled();
  });

  it('a state file that fails to load gives unavailable; a later good one gives ready', async () => {
    const h = harness();
    h.o.publish(withReplay());
    h.o.down.add(keys.replayState);
    await h.start();
    h.store.needReplay();
    await vi.waitFor(() => expect(h.store.get().replay.status).toBe('unavailable'));
    expect(h.store.get().replay.state).toBeNull();
    // The rest of the data is not disturbed.
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    expect(h.store.get().freshness.label).toBe('LIVE');
    // An edge still serving another file's bytes under the named hash is no better.
    h.o.down.delete(keys.replayState);
    h.o.files.set(keys.replayState, JSON.stringify(replayState({ builtAt: 1 })));
    await h.poll();
    expect(h.store.get().replay).toEqual({ status: 'unavailable', state: null });
    h.o.put(keys.replayState, replayState());
    await h.poll();
    expect(h.store.get().replay).toEqual({ status: 'ready', state: replayState() });
  });

  it('a new state file that does not validate keeps the held one', async () => {
    const h = harness();
    h.o.publish(withReplay());
    await h.start();
    h.store.needReplay();
    await vi.waitFor(() => expect(h.store.get().replay.status).toBe('ready'));
    h.o.publish(withReplay({ generatedAt: T0 + 60, replay: { ...replayState(), stepSec: 0 } }));
    await h.poll();
    expect(h.store.get().meta?.generatedAt).toBe(T0 + 60);
    expect(h.store.get().replay).toEqual({ status: 'ready', state: replayState() });
    expect(h.warn).toHaveBeenCalledWith(`${keys.replayState} was refused`);
    // And a new one that fails to load keeps it too.
    h.o.publish(withReplay({ generatedAt: T0 + 120, replay: replayState({ builtAt: T0 }) }));
    h.o.down.add(keys.replayState);
    await h.poll();
    expect(h.store.get().replay).toEqual({ status: 'ready', state: replayState() });
  });

  it('a state file over REPLAY_MAX_BYTES is refused before it is hashed or parsed; a later good one gives ready', async () => {
    const h = harness();
    // A 50 MB body that is well formed and named by its true hash: only its size can refuse it.
    const huge = { ...replayState(), pad: 'x'.repeat(50 * 1024 * 1024) };
    h.o.publish(withReplay({ replay: huge }));
    const parse = vi.spyOn(JSON, 'parse');
    const digest = vi.spyOn(crypto.subtle, 'digest');
    try {
      await h.start();
      h.store.needReplay();
      await vi.waitFor(() => expect(h.store.get().replay.status).toBe('unavailable'));
      expect(h.store.get().replay.state).toBeNull();
      expect(h.o.limits.get(keys.replayState)).toBe(REPLAY_MAX_BYTES);
      // Neither hashed nor parsed: no call saw a body anywhere near the cap.
      expect(parse.mock.calls.every(([text]) => String(text).length < REPLAY_MAX_BYTES)).toBe(true);
      expect(digest.mock.calls.every(([, data]) => (data as ArrayBufferView).byteLength < REPLAY_MAX_BYTES)).toBe(true);
      expect(h.warn).toHaveBeenCalledWith(`${keys.replayState} was refused: over its size cap`);
      // The other files carry no cap, as before.
      expect(h.o.limits.get(keys.meta)).toBeUndefined();
      expect(h.o.limits.get(keys.system)).toBeUndefined();
    } finally {
      parse.mockRestore();
      digest.mockRestore();
    }
    h.o.publish(withReplay({ generatedAt: T0 + 60 }));
    await h.poll();
    expect(h.store.get().replay).toEqual({ status: 'ready', state: replayState() });
  });

  it('without needReplay no state file is ever requested', async () => {
    const h = harness();
    h.o.publish(withReplay());
    await h.start();
    h.store.needTables();
    await vi.waitFor(() => expect(h.store.get().tablesState).toBe('ready'));
    h.o.publish(withReplay({ generatedAt: T0 + 60, replay: replayState({ builtAt: T0 }) }));
    await h.poll();
    await h.poll();
    expect(h.o.asked).not.toContain(keys.replayState);
    expect(h.store.get().replay).toEqual({ status: 'idle', state: null });
  });
});
