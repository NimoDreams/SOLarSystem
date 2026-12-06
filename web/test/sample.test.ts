import { keys } from '@solarsystem/shared';
import { describe, expect, it, vi } from 'vitest';
import { hashOf, type Fetcher } from '../src/data/fetch.js';
import { createStore } from '../src/data/store.js';
import { readMeta, readReplayState } from '../src/data/validate.js';
import { sampleFiles } from './data-fixtures.js';

const files = sampleFiles();
const BASE = '/data/v1/';

describe('the sample snapshot, end to end', () => {
  it('names in meta the hash of every file the browser receives', async () => {
    const m = readMeta(JSON.parse(files.get(keys.meta)!.toString('utf8')))!;
    const named: Array<[string, string]> = [
      [keys.system, m.files.system],
      [keys.arrivals, m.files.arrivals],
      [keys.moons, m.files.moons],
      ...Object.entries(m.files.planets).map(([id, hash]): [string, string] => [keys.planet(id), hash]),
    ];
    // The replay state file is received too, when meta names one: it is hashed like the rest. The sample holds one.
    expect(m.files.replay).not.toBeNull();
    named.push([keys.replayState, m.files.replay!.state]);
    expect(named).toHaveLength(3 + Object.keys(m.files.planets).length + 1);
    for (const [key, hash] of named) {
      const bytes = files.get(key);
      expect(bytes, key).toBeDefined();
      expect(await hashOf(new Uint8Array(bytes!)), key).toBe(hash);
    }
  });

  it('loads into the store: companies, arrivals, moons, every table row and a planet', async () => {
    const fetcher: Fetcher = async (url) => {
      const bytes = files.get(url.slice(BASE.length));
      return bytes === undefined ? { ok: false, status: 404, bytes: new Uint8Array() } : { ok: true, status: 200, bytes: new Uint8Array(bytes) };
    };
    // Only the poll timers count: one is scheduled when a poll ends.
    const polls: unknown[] = [];
    const setTimer = ((fn: unknown, ms: number) => (ms === 30_000 ? polls.push(fn) : 0)) as unknown as typeof setTimeout;
    const warn = vi.fn();
    const store = createStore({ fetcher, base: BASE, now: () => Date.UTC(2027, 0, 1), sample: true, setTimer, isHidden: () => false, warn });
    store.start();
    await vi.waitFor(() => expect(polls).toHaveLength(1));
    const raw = (key: string): Record<string, unknown[]> => JSON.parse(files.get(key)!.toString('utf8'));
    const d = store.get();
    const when = new Date(d.meta!.generatedAt * 1000);
    const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][when.getUTCMonth()];
    expect(d.freshness.label).toBe(`Sample data from ${when.getUTCDate()} ${month} ${when.getUTCFullYear()} UTC`);
    expect(d.companies).toHaveLength(raw(keys.system)['companies']!.length);
    expect(d.arrivals).toHaveLength(raw(keys.arrivals)['events']!.length);
    expect(d.moons).toHaveLength(raw(keys.moons)['moons']!.length);
    expect(d.companies.filter((c) => c.heatRank !== null).length).toBe(d.meta!.counts.planets);
    // recorder-v6 data: all fourteen rules are in force, and the moon bar is liquidity of $25,000 with a volume half.
    expect(d.rulesInForce.size).toBe(14);
    expect(d.rules.moonLiquidityUsd.value).toBe(25000);
    expect(d.rules.moonVolumeUsd.value).toBe(5000);
    expect(d.rules.moonSilentDays.value).toBe(7);
    store.needTables();
    await vi.waitFor(() => expect(store.get().tablesState).toBe('ready'), { timeout: 5000 });
    const tableRows = [0, 1, 2, 3].reduce((n, i) => n + raw(keys.table(d.meta!.files.tables!.version, i))['rows']!.length, 0);
    const bodies = new Set(d.companies.flatMap((c) => (c.planet?.bodies ?? []).map((b) => `${b[0]}|${c.id}`)));
    const coins = store.get().coins;
    expect(coins.length).toBeGreaterThanOrEqual(tableRows);
    expect(coins.filter((c) => c.live).length).toBe(bodies.size);
    expect(new Set(coins.map((c) => `${c.mint}|${c.companyId}`)).size).toBe(coins.length);
    const nvidia = await store.loadPlanet('nvidia');
    expect(nvidia?.file.memecoins.length).toBe(raw(keys.planet('nvidia'))['memecoins']!.length);
    // The replay state file is read by the store's own reader and holds coins and a start.
    const replay = readReplayState(raw(keys.replayState));
    expect(replay).not.toBeNull();
    expect(replay!.coins.length).toBeGreaterThan(0);
    expect(replay!.from).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
    store.stop();
  });
});
