import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ARRIVALS_LIMIT, RULES } from '@solarsystem/shared';
import { openDb, openDbReadOnly, type Db } from '../src/db.js';
import { ingestPools } from '../src/ingest.js';
import { setMeta } from '../src/meta.js';
import type { PoolRow } from '../src/megafilter.js';
import { takeSnapshot } from '../src/publish/snapshot.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
const DAY = 86400;

function pool(o: Partial<PoolRow> = {}): PoolRow {
  return {
    address: 'P1', createdAt: T - 600, dex: 'pump-fun', baseMint: 'M1', baseSymbol: 'MEME', baseName: 'Meme Coin',
    quoteMint: 'Q1', quoteSymbol: 'TSLAx', liquidityUsd: 3000, volume24hUsd: 50, priceUsd: 0.5, change24hPct: null, ...o,
  };
}

let dir: string;
let file: string;
const open: Db[] = [];
const track = (db: Db): Db => (open.push(db), db);
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'snapshot-'));
  file = join(dir, 'rec.db');
});
afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('openDbReadOnly', () => {
  it('refuses a missing file and creates nothing', () => {
    expect(() => openDbReadOnly(join(dir, 'none.db'))).toThrow();
    expect(existsSync(join(dir, 'none.db'))).toBe(false);
  });
  it('cannot write', () => {
    openDb(file).close();
    const ro = track(openDbReadOnly(file));
    expect(() => ro.prepare("INSERT INTO meta (key, value) VALUES ('x','1')").run()).toThrow(/readonly/i);
  });
  it('refuses a database from a newer recorder', () => {
    openDb(file).close();
    const raw = new Database(file);
    raw.prepare("UPDATE meta SET value = '99' WHERE key = 'schema_version'").run();
    raw.close();
    expect(() => openDbReadOnly(file)).toThrow(/newer/);
  });
});

describe('takeSnapshot', () => {
  it('reads while the recorder holds the database open and keeps writing', () => {
    const rw = track(openDb(file));
    ingestPools(rw, [pool()], { now: T, sweep: 'partial' });
    const ro = track(openDbReadOnly(file));
    expect(takeSnapshot(ro, T + 1).memecoins).toHaveLength(1);
    ingestPools(rw, [pool({ address: 'P2', baseMint: 'M2' })], { now: T + 2, sweep: 'partial' });
    expect(takeSnapshot(ro, T + 3).memecoins).toHaveLength(2);
  });

  it('an empty database gives an empty snapshot in state live', () => {
    openDb(file).close();
    const ro = track(openDbReadOnly(file));
    expect(takeSnapshot(ro, T)).toMatchObject({
      state: 'live', recordingStartedAt: null, recordingEndedAt: null, lastRecordedAt: null, poolCount: 0,
      apiCallsTotal: 0, companies: [], tokens: [], memecoins: [], latestEvents: [],
    });
  });

  it('reports paused and ended from the scheduler keys', () => {
    const rw = track(openDb(file));
    setMeta(rw, 'access_refused_since', T - 100);
    expect(takeSnapshot(rw, T).state).toBe('paused');
    setMeta(rw, 'recording_ended_at', T - 10);
    expect(takeSnapshot(rw, T)).toMatchObject({ state: 'ended', recordingEndedAt: T - 10 });
  });

  it('takes lastRecordedAt from the newest job run and sums the API calls', () => {
    const rw = track(openDb(file));
    setMeta(rw, 'job:newLaunches:last', T - 50);
    setMeta(rw, 'job:fullSweep:last', T - 20);
    setMeta(rw, 'job:mostActive:failures', T);
    rw.prepare("INSERT INTO api_calls (day, calls) VALUES ('2026-12-03', 40), ('2026-12-04', 2)").run();
    ingestPools(rw, [pool()], { now: T - 5, sweep: 'partial' });
    expect(takeSnapshot(rw, T)).toMatchObject({ lastRecordedAt: T - 20, apiCallsTotal: 42, recordingStartedAt: T - 5, poolCount: 1 });
  });

  it('copies companies and tokens', () => {
    const rw = track(openDb(file));
    rw.prepare("INSERT INTO companies (id, symbol, name, unlisted, has_solana, price_usd) VALUES ('tesla', 'TSLA', 'Tesla', 0, 1, 250)").run();
    rw.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol, issuer_id, issuer_name) VALUES ('Q1', 'tesla', 't', 'TSLAx', 'xs', 'xStocks')").run();
    const s = takeSnapshot(rw, T);
    expect(s.companies).toEqual([{ id: 'tesla', symbol: 'TSLA', name: 'Tesla', unlisted: false, hasSolana: true, priceUsd: 250, marketCapUsd: null, volumeUsd: null, marketsUpdatedAt: null }]);
    expect(s.tokens).toEqual([{ mint: 'Q1', companyId: 'tesla', issuerId: 'xs', issuerName: 'xStocks' }]);
  });

  it('gives each memecoin its pool count and deepest pool', () => {
    const rw = track(openDb(file));
    ingestPools(rw, [pool({ address: 'P1', liquidityUsd: 3000 }), pool({ address: 'P2', liquidityUsd: 9000 })], { now: T, sweep: 'partial' });
    expect(takeSnapshot(rw, T).memecoins[0]).toMatchObject({ mint: 'M1', companyId: 'unlisted:Q1', poolCount: 2, topPool: 'P2' });
  });

  it('counts only pools against the memecoin company, mapped or unlisted', () => {
    const rw = track(openDb(file));
    rw.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol) VALUES ('Q1', 'tesla', 't', 'TSLAx')").run();
    ingestPools(rw, [
      pool({ address: 'P1', quoteMint: 'Q1', liquidityUsd: 100 }),
      pool({ address: 'P2', quoteMint: 'Q9', liquidityUsd: 900 }),
    ], { now: T, sweep: 'partial' });
    const by = new Map(takeSnapshot(rw, T).memecoins.map((m) => [m.companyId, m]));
    expect(by.get('tesla')).toMatchObject({ poolCount: 1, topPool: 'P1' });
    expect(by.get('unlisted:Q9')).toMatchObject({ poolCount: 1, topPool: 'P2' });
  });

  it('lowSince is set only for a moon with a low streak', () => {
    const rw = track(openDb(file));
    const high = RULES.moonLiquidityUsd.value + 10000;
    const low = RULES.moonDemoteLiquidityUsd.value - 1000;
    ingestPools(rw, [pool({ liquidityUsd: high })], { now: T, sweep: 'active', sweepStartedAt: T });
    ingestPools(rw, [pool({ address: 'PA', baseMint: 'MA', liquidityUsd: 3000 })], { now: T, sweep: 'partial' });
    let s = takeSnapshot(rw, T);
    expect(s.memecoins.find((m) => m.mint === 'M1')).toMatchObject({ tier: 'moon', lowLiquidityStreak: 0, lowSince: null });
    ingestPools(rw, [pool({ liquidityUsd: low })], { now: T + 1000, sweep: 'active', sweepStartedAt: T + 1000 });
    s = takeSnapshot(rw, T + 1000);
    expect(s.memecoins.find((m) => m.mint === 'M1')).toMatchObject({ tier: 'moon', lowLiquidityStreak: 1, lowSince: T + 1000 });
    expect(s.memecoins.find((m) => m.mint === 'MA')).toMatchObject({ lowSince: null });
  });

  it('counts launches in the last 24 hours per company and finds becamePlanetAt', () => {
    const rw = track(openDb(file));
    ingestPools(rw, [
      pool({ address: 'P1', baseMint: 'M1', createdAt: T - 90000 }),
      pool({ address: 'P2', baseMint: 'M2', createdAt: T - 100 }),
      pool({ address: 'P3', baseMint: 'M3', quoteMint: 'Q2', createdAt: T - 200 }),
    ], { now: T, sweep: 'partial' });
    const s = takeSnapshot(rw, T);
    expect(s.launches24h.get('unlisted:Q1')).toBe(1);
    expect(s.launches24h.get('unlisted:Q2')).toBe(1);
    expect(s.becamePlanetAt.get('unlisted:Q1')).toBe(T - 90000);
    expect(s.becamePlanetAt.get('unlisted:Q2')).toBe(T - 200);
    expect(T - 90000).toBeLessThan(T - DAY);
  });

  it('returns at most 200 events, newest first, ties by id descending', () => {
    const rw = track(openDb(file));
    for (let i = 0; i < 250; i++) rw.prepare("INSERT INTO events (at, kind, mint, company_id) VALUES (?, 'launch', ?, 'c')").run(T - (i % 5), `M${i}`);
    const ev = takeSnapshot(rw, T).latestEvents;
    expect(ev).toHaveLength(ARRIVALS_LIMIT);
    expect(ev.slice(0, 3).map((e) => e.mint)).toEqual(['M245', 'M240', 'M235']);
    for (let i = 1; i < ev.length; i++) expect(ev[i - 1]!.at).toBeGreaterThanOrEqual(ev[i]!.at);
    expect(ev[0]).toMatchObject({ at: T, kind: 'launch', companyId: 'c', ruleId: null, detailJson: null });
  });

  it('20,000 memecoins are read in under 2 seconds', () => {
    const rw = track(openDb(file));
    rw.transaction(() => {
      const ip = rw.prepare('INSERT INTO pools (address, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, volume_24h_usd, price_usd, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      const im = rw.prepare("INSERT INTO memecoins (mint, company_id, name, symbol, tier, tier_since) VALUES (?, ?, 'n', 's', 'asteroid', ?)");
      const ie = rw.prepare("INSERT INTO events (at, kind, mint, company_id) VALUES (?, 'launch', ?, ?)");
      for (let n = 0; n < 20000; n++) {
        const q = `Q${n % 60}`;
        ip.run(`P${n}`, `M${n}`, q, 'dex', T - n, T, 1000 + n, 1, 0.5, T);
        ip.run(`X${n}`, `M${n}`, q, 'dex', T - n, T, 500, 1, 0.5, T);
        im.run(`M${n}`, `unlisted:${q}`, T);
        ie.run(T - n, `M${n}`, `unlisted:${q}`);
      }
    })();
    const ro = track(openDbReadOnly(file));
    const t0 = performance.now();
    const s = takeSnapshot(ro, T);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(s.memecoins).toHaveLength(20000);
    expect(s.memecoins[5]).toMatchObject({ poolCount: 2, topPool: 'P5' });
  });
});
