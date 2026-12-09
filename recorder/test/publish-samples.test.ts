import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { RULES, activity } from '@solarsystem/shared';
import { openSampleStore, type SampleStore } from '../src/publish/samples.js';
import type { Snapshot } from '../src/publish/snapshot.js';

const HOUR = 3600;
const DAY = 86400;
const T = 1_800_000_000 - (1_800_000_000 % HOUR); // on an hour boundary
type Coin = Snapshot['memecoins'][number];

const coin = (mint: string, companyId: string, o: Partial<Coin> = {}): Coin => ({
  mint, companyId, name: mint, symbol: mint, originDex: 'pump-fun', tier: 'dust', tierSince: T - 100,
  firstPoolCreatedAt: T - 1000, lastActiveAt: T - 10, liquidityUsd: 10, volume24hUsd: 5, priceUsd: 1,
  lowLiquidityStreak: 0, lowSince: null, poolCount: 1, topPool: `P-${mint}`,
  change24hPct: null, marketCapUsd: null, fdvUsd: null, quoteMint: 'Q1', dexes: [], details: null, ...o,
});
function snapAt(takenAt: number, memecoins: Coin[] = [coin('M1', 'c')], launches: Array<[string, number]> = []): Snapshot {
  return {
    takenAt, state: 'live', recordingStartedAt: T - 5000, recordingEndedAt: null, lastRecordedAt: takenAt - 30,
    poolCount: 1, apiCallsTotal: 1, companies: [], tokens: [], memecoins, becamePlanetAt: new Map(),
    launches24h: new Map(launches), latestEvents: [],
  };
}
const withVolume = (takenAt: number, volume: number, launches = 0, id = 'c'): Snapshot =>
  snapAt(takenAt, [coin('M1', id, { volume24hUsd: volume })], launches ? [[id, launches]] : []);

let dir: string;
let path: string;
let store: SampleStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'samples-'));
  path = join(dir, 'publisher.db');
  store = openSampleStore(path);
});
afterEach(() => {
  try { store.close(); } catch { /* already closed */ }
  rmSync(dir, { recursive: true, force: true });
});

describe('SampleStore', () => {
  it('writes one sample per planet per hour and not again within the hour', () => {
    expect(store.record(snapAt(T))).toBe(true);
    expect(store.record(snapAt(T + 600))).toBe(false);
    expect(store.record(snapAt(T + HOUR - 1))).toBe(false);
    expect(store.record(snapAt(T + HOUR))).toBe(true);
  });

  it('sums volume and liquidity over non-faded memecoins and records launches', () => {
    store.record(snapAt(T, [
      coin('M1', 'c', { volume24hUsd: 100, liquidityUsd: 10 }),
      coin('M2', 'c', { volume24hUsd: 50, liquidityUsd: 5, tier: 'moon' }),
      coin('M3', 'c', { volume24hUsd: 9999, liquidityUsd: 9999, tier: 'faded' }),
      coin('M4', 'd', { volume24hUsd: null, liquidityUsd: null }),
    ], [['c', 2]]));
    const raw = new Database(path, { readonly: true });
    const rows = raw.prepare('SELECT * FROM planet_samples ORDER BY company_id').all();
    raw.close();
    expect(rows).toEqual([
      { company_id: 'c', hour: T, volume_24h_usd: 150, launches_24h: 2, liquidity_usd: 15 },
      { company_id: 'd', hour: T, volume_24h_usd: 0, launches_24h: 0, liquidity_usd: 0 },
    ]);
  });

  it('norms average the trailing 7 days only', () => {
    const now = T + 9 * DAY;
    for (let h = 0; h < 24; h++) store.record(withVolume(T + h * HOUR, 1000));
    for (let h = 0; h < 24; h++) store.record(withVolume(now - 23 * HOUR + h * HOUR, 5000));
    const n = store.norms(now).get('c')!;
    expect(n.avgDailyVolume7dUsd).toBe(5000);
    expect(n.usualActivityUsd).toBe(5000);
  });

  it('usual activity adds the launch value', () => {
    store.record(withVolume(T, 1000, 3));
    const n = store.norms(T).get('c')!;
    expect(n.usualActivityUsd).toBe(1000 + 3 * RULES.heatLaunchUsd.value);
    expect(n.usualActivityUsd).toBe(activity(1000, 3));
    expect(n.avgDailyVolume7dUsd).toBe(1000);
  });

  it('usual activity is the mean of activity over the samples', () => {
    store.record(withVolume(T, 1000, 0));
    store.record(withVolume(T + HOUR, 3000, 2));
    const n = store.norms(T + HOUR).get('c')!;
    expect(n.avgDailyVolume7dUsd).toBe(2000);
    expect(n.usualActivityUsd).toBe((1000 + 3000 + 2 * RULES.heatLaunchUsd.value) / 2);
  });

  it('daysRecorded grows from 0.0 to 7 and stops', () => {
    store.record(withVolume(T, 1));
    expect(store.norms(T).get('c')!.daysRecorded).toBe(0);
    for (let h = 1; h < 12; h++) store.record(withVolume(T + h * HOUR, 1));
    expect(store.norms(T + 11 * HOUR).get('c')!.daysRecorded).toBe(0.5);
    for (let h = 12; h < 24 * RULES.normDays.value + 48; h++) store.record(withVolume(T + h * HOUR, 1));
    const last = T + (24 * RULES.normDays.value + 47) * HOUR;
    expect(store.norms(last).get('c')!.daysRecorded).toBe(RULES.normDays.value);
    expect(store.norms(T + 2 * HOUR).get('c')!.daysRecorded).toBe(0.1);
  });

  it('a planet with no samples has no norm', () => {
    store.record(withVolume(T, 1));
    expect(store.norms(T).has('other')).toBe(false);
    expect(store.norms(T + 30 * DAY).size).toBe(0);
  });

  it('survives reopening, and drops samples older than 30 days', () => {
    store.record(withVolume(T, 700));
    store.close();
    store = openSampleStore(path);
    expect(store.norms(T).get('c')!.avgDailyVolume7dUsd).toBe(700);
    expect(store.record(withVolume(T + 31 * DAY, 10))).toBe(true);
    const raw = new Database(path, { readonly: true });
    const hours = raw.prepare('SELECT hour FROM planet_samples').all();
    raw.close();
    expect(hours).toEqual([{ hour: T + 31 * DAY }]);
  });

  it('opens in WAL mode', () => {
    const raw = new Database(path, { readonly: true });
    expect(raw.pragma('journal_mode', { simple: true })).toBe('wal');
    raw.close();
  });

  it('a company id with quotes or SQL in it is stored and read back', () => {
    const id = `x'); DROP TABLE planet_samples; --"`;
    store.record(withVolume(T, 42, 0, id));
    expect(store.norms(T).get(id)!.avgDailyVolume7dUsd).toBe(42);
    expect(store.record(withVolume(T + HOUR, 42, 0, id))).toBe(true);
  });
});
