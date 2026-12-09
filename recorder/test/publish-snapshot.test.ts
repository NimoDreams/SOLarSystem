import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ARRIVALS_LIMIT, BASE_CURRENCIES, RULES } from '@solarsystem/shared';
import { openDb, openDbReadOnly, type Db } from '../src/db.js';
import { ingestPools } from '../src/ingest.js';
import { setMeta } from '../src/meta.js';
import type { PoolRow } from '../src/megafilter.js';
import { buildSystem } from '../src/publish/build.js';
import { takeSnapshot } from '../src/publish/snapshot.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
const DAY = 86400;

function pool(o: Partial<PoolRow> = {}): PoolRow {
  return {
    address: 'P1', createdAt: T - 600, dex: 'pump-fun', baseMint: 'M1', baseSymbol: 'MEME', baseName: 'Meme Coin',
    quoteMint: 'Q1', quoteSymbol: 'TSLAx', liquidityUsd: 3000, volume24hUsd: 50, priceUsd: 0.5, change24hPct: null, marketCapUsd: null, fdvUsd: null, ...o,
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
    expect(s.companies).toEqual([{ id: 'tesla', symbol: 'TSLA', name: 'Tesla', unlisted: false, hasSolana: true, priceUsd: 250, marketCapUsd: null, volumeUsd: null, marketsUpdatedAt: null, assetType: null }]);
    expect(s.tokens).toEqual([{
      mint: 'Q1', companyId: 'tesla', issuerId: 'xs', issuerName: 'xStocks', symbol: 'TSLAx',
      priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null,
    }]);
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
    ingestPools(rw, [pool({ liquidityUsd: high, volume24hUsd: RULES.moonVolumeUsd.value })], { now: T, sweep: 'active', sweepStartedAt: T });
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

  it('leaves out faded and revived events in the query, and still returns at most 200', () => {
    const rw = track(openDb(file));
    const ins = rw.prepare("INSERT INTO events (at, kind, mint, company_id) VALUES (?, ?, ?, 'c')");
    for (const [i, kind] of ['launch', 'faded', 'revived', 'promoted', 'demoted', 'star_to_planet'].entries()) ins.run(T - i, kind, `K${i}`);
    expect(takeSnapshot(rw, T).latestEvents.map((e) => e.kind)).toEqual(['launch', 'promoted', 'demoted', 'star_to_planet']);
    for (let i = 0; i < 300; i++) ins.run(T - 100 - i, 'faded', `F${i}`);
    for (let i = 0; i < 250; i++) ins.run(T - 1000 - i, 'launch', `L${i}`);
    const ev = takeSnapshot(rw, T).latestEvents;
    expect(ev).toHaveLength(ARRIVALS_LIMIT);
    expect(ev.every((e) => e.kind !== 'faded' && e.kind !== 'revived')).toBe(true);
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

  it('reads the asset type, token symbols and Solana figures, with null figures for a token with no stock_tokens row', () => {
    const rw = track(openDb(file));
    rw.prepare("INSERT INTO companies (id, symbol, name, asset_type, unlisted, has_solana) VALUES ('tesla', 'TSLA', 'Tesla', 'Stock', 0, 1)").run();
    rw.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol, issuer_id, issuer_name) VALUES ('Q1', 'tesla', 't', 'TSLAx', 'xs', 'xStocks'), ('Q2', 'tesla', 't2', NULL, 'xs', 'xStocks')").run();
    rw.prepare('INSERT INTO stock_tokens (mint, price_usd, liquidity_usd, volume_24h_usd, price_change_24h_pct, fetched_at) VALUES (?, ?, ?, ?, ?, ?)').run('Q1', 250, 9000, 400, -1.5, T - 30);
    const s = takeSnapshot(rw, T);
    expect(s.companies[0]).toMatchObject({ assetType: 'Stock' });
    const by = new Map(s.tokens.map((t) => [t.mint, t]));
    expect(by.get('Q1')).toMatchObject({ symbol: 'TSLAx', priceUsd: 250, liquidityUsd: 9000, volume24hUsd: 400, change24hPct: -1.5, fetchedAt: T - 30 });
    expect(by.get('Q2')).toMatchObject({ symbol: null, priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null });
  });

  it('gives each memecoin its 24h change, the quote mint of its deepest pool, its distinct DEXes, and its details', () => {
    const rw = track(openDb(file));
    ingestPools(rw, [
      pool({ address: 'P1', liquidityUsd: 3000, dex: 'raydium', change24hPct: 4 }),
      pool({ address: 'P2', liquidityUsd: 9000, dex: 'orca', change24hPct: 7 }),
      pool({ address: 'P3', liquidityUsd: 100, dex: 'orca', change24hPct: 1 }),
      pool({ address: 'P4', liquidityUsd: 100, dex: null as unknown as string }),
    ], { now: T, sweep: 'partial' });
    rw.prepare('INSERT INTO token_details (mint, holders, top10_pct, mint_authority, freeze_authority, fetched_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run('M1', 120, 33.5, 1, 0, T - 5, T - 1);
    rw.prepare('INSERT INTO pool_details (address, locked_liquidity_pct, fetched_at, checked_at) VALUES (?, ?, ?, ?)').run('P2', 100, T - 9, T - 1);
    rw.prepare('INSERT INTO pool_details (address, locked_liquidity_pct, fetched_at, checked_at) VALUES (?, ?, ?, ?)').run('P1', 5, T - 8, T - 8);
    const m = takeSnapshot(rw, T).memecoins[0]!;
    expect(m).toMatchObject({ mint: 'M1', topPool: 'P2', quoteMint: 'Q1' });
    expect([...m.dexes].sort()).toEqual(['orca', 'raydium']);
    expect(m.details).toEqual({
      holders: 120, top10Pct: 33.5, mintAuthority: true, freezeAuthority: false, detailsFetchedAt: T - 5,
      lockedLiquidityPct: 100, lockedFetchedAt: T - 9,
    });
    // the deepest pool's (P2) change
    expect(m.change24hPct).toBe(7);
  });

  it("gives each memecoin its deepest pool's market cap and FDV, null when it has none", () => {
    const rw = track(openDb(file));
    ingestPools(rw, [
      pool({ address: 'P1', liquidityUsd: 3000, marketCapUsd: 10, fdvUsd: 20 }),
      pool({ address: 'P2', liquidityUsd: 9000, marketCapUsd: 500, fdvUsd: 900 }),
      pool({ address: 'P3', baseMint: 'M2', liquidityUsd: 100 }),
    ], { now: T, sweep: 'partial' });
    const by = new Map(takeSnapshot(rw, T).memecoins.map((m) => [m.mint, m]));
    expect(by.get('M1')).toMatchObject({ marketCapUsd: 500, fdvUsd: 900 });
    expect(by.get('M2')).toMatchObject({ marketCapUsd: null, fdvUsd: null });
  });

  it('reads the memecoin 24h change column and turns an unknown authority into null', () => {
    const rw = track(openDb(file));
    ingestPools(rw, [pool()], { now: T, sweep: 'partial' });
    rw.prepare("UPDATE memecoins SET price_change_24h_pct = -12.5 WHERE mint = 'M1'").run();
    rw.prepare('INSERT INTO token_details (mint, holders, top10_pct, mint_authority, freeze_authority, fetched_at, checked_at) VALUES (?, NULL, NULL, NULL, NULL, ?, ?)').run('M1', T, T);
    const m = takeSnapshot(rw, T).memecoins[0]!;
    expect(m.change24hPct).toBe(-12.5);
    expect(m.details).toMatchObject({ holders: null, top10Pct: null, mintAuthority: null, freezeAuthority: null, detailsFetchedAt: T, lockedLiquidityPct: null, lockedFetchedAt: null });
  });

  it('details is null for a token never fetched, and half-filled when only one half exists', () => {
    const rw = track(openDb(file));
    ingestPools(rw, [pool(), pool({ address: 'PB', baseMint: 'MB' }), pool({ address: 'PC', baseMint: 'MC' })], { now: T, sweep: 'partial' });
    rw.prepare('INSERT INTO pool_details (address, locked_liquidity_pct, fetched_at, checked_at) VALUES (?, ?, ?, ?)').run('PB', 50, T - 2, T - 2);
    rw.prepare('INSERT INTO token_details (mint, holders, top10_pct, mint_authority, freeze_authority, fetched_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run('MC', 9, 80, 0, 0, T - 3, T - 3);
    const by = new Map(takeSnapshot(rw, T).memecoins.map((m) => [m.mint, m]));
    expect(by.get('M1')?.details).toBeNull();
    expect(by.get('MB')?.details).toEqual({
      holders: null, top10Pct: null, mintAuthority: null, freezeAuthority: null, detailsFetchedAt: null, lockedLiquidityPct: 50, lockedFetchedAt: T - 2,
    });
    expect(by.get('MC')?.details).toEqual({
      holders: 9, top10Pct: 80, mintAuthority: false, freezeAuthority: false, detailsFetchedAt: T - 3, lockedLiquidityPct: null, lockedFetchedAt: null,
    });
  });

  it('detailsFetchedAt and lockedFetchedAt are null for rows that were only ever checked, never read', () => {
    const rw = track(openDb(file));
    ingestPools(rw, [pool()], { now: T, sweep: 'partial' });
    rw.prepare('INSERT INTO token_details (mint, checked_at) VALUES (?, ?)').run('M1', T - 4);
    rw.prepare('INSERT INTO pool_details (address, checked_at) VALUES (?, ?)').run('P1', T - 4);
    const m = takeSnapshot(rw, T).memecoins[0]!;
    expect(m.details).toEqual({
      holders: null, top10Pct: null, mintAuthority: null, freezeAuthority: null, detailsFetchedAt: null, lockedLiquidityPct: null, lockedFetchedAt: null,
    });
    expect(buildSystem(takeSnapshot(rw, T), new Map())).toBeDefined();
  });
});

describe('stand-in tokens', () => {
  it("a stand-in planet's system.json entry has one issuer unknown with one token carrying its figures", () => {
    const rw = track(openDb(file));
    ingestPools(rw, [pool()], { now: T, sweep: 'partial' });
    rw.prepare('INSERT INTO stock_tokens (mint, price_usd, liquidity_usd, volume_24h_usd, price_change_24h_pct, fetched_at) VALUES (?, ?, ?, ?, ?, ?)').run('Q1', 250, 9000, 400, -1.5, T - 30);
    const ro = track(openDbReadOnly(file));
    const s = takeSnapshot(ro, T);
    expect(s.tokens).toEqual([{
      mint: 'Q1', companyId: 'unlisted:Q1', issuerId: null, issuerName: null, symbol: 'TSLAx',
      priceUsd: 250, liquidityUsd: 9000, volume24hUsd: 400, change24hPct: -1.5, fetchedAt: T - 30,
    }]);
    const entry = buildSystem(s, new Map()).companies.find((c) => c.id === 'unlisted:Q1');
    expect(entry?.kind).toBe('planet');
    expect(entry?.issuers).toEqual([{
      id: 'unknown', name: null,
      tokens: [{ mint: 'Q1', symbol: 'TSLAx', priceUsd: 250, liquidityUsd: 9000, volume24hUsd: 400, change24hPct: -1.5, fetchedAt: T - 30 }],
    }]);
  });

  it('a stock_tokens row whose mint belongs to no company is not published', () => {
    const rw = track(openDb(file));
    rw.prepare('INSERT INTO stock_tokens (mint, price_usd, liquidity_usd, volume_24h_usd, price_change_24h_pct, fetched_at) VALUES (?, ?, ?, ?, ?, ?)').run('Q9', 1, 2, 3, 4, T);
    expect(takeSnapshot(rw, T).tokens).toEqual([]);
  });

  it('a stock_tokens row of a mapped token is published once, under its company', () => {
    const rw = track(openDb(file));
    rw.prepare("INSERT INTO companies (id, symbol, name, unlisted, has_solana) VALUES ('tesla', 'TSLA', 'Tesla', 0, 1)").run();
    rw.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol, issuer_id, issuer_name) VALUES ('Q1', 'tesla', 't', 'TSLAx', 'xs', 'xStocks')").run();
    rw.prepare('INSERT INTO stock_tokens (mint, price_usd, liquidity_usd, volume_24h_usd, price_change_24h_pct, fetched_at) VALUES (?, ?, ?, ?, ?, ?)').run('Q1', 250, 9000, 400, -1.5, T - 30);
    expect(takeSnapshot(rw, T).tokens).toEqual([expect.objectContaining({ mint: 'Q1', companyId: 'tesla', issuerId: 'xs' })]);
  });
});

// The previous release's schema (recorder-v4): no price_change_24h_pct columns and none of the three new tables.
const V4_DDL = `
  CREATE TABLE api_calls (day TEXT PRIMARY KEY, calls INTEGER NOT NULL);
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE companies (
    id TEXT PRIMARY KEY, symbol TEXT, name TEXT, asset_type TEXT,
    unlisted INTEGER NOT NULL DEFAULT 0, has_solana INTEGER NOT NULL DEFAULT 0,
    price_usd REAL, market_cap_usd REAL, volume_usd REAL,
    markets_updated_at INTEGER, tokens_fetched_at INTEGER
  );
  CREATE TABLE company_tokens (
    mint TEXT PRIMARY KEY, company_id TEXT NOT NULL, token_id TEXT, symbol TEXT,
    issuer_id TEXT, issuer_name TEXT
  );
  CREATE TABLE pools (
    address TEXT PRIMARY KEY, base_mint TEXT NOT NULL, quote_mint TEXT NOT NULL, dex TEXT,
    created_at INTEGER, first_seen_at INTEGER NOT NULL,
    liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, updated_at INTEGER NOT NULL,
    liquidity_read_at INTEGER
  );
  CREATE INDEX pools_base_quote ON pools (base_mint, quote_mint);
  CREATE TABLE memecoins (
    mint TEXT NOT NULL, company_id TEXT NOT NULL, name TEXT, symbol TEXT, origin_dex TEXT,
    first_pool_created_at INTEGER, last_active_at INTEGER,
    liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL,
    tier TEXT NOT NULL, tier_since INTEGER NOT NULL, low_liquidity_streak INTEGER NOT NULL DEFAULT 0, last_check_sweep INTEGER,
    PRIMARY KEY (mint, company_id)
  );
  CREATE TABLE observations (
    mint TEXT NOT NULL, company_id TEXT NOT NULL, observed_at INTEGER NOT NULL,
    liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, tier TEXT NOT NULL,
    reconstructed INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, mint TEXT NOT NULL,
    company_id TEXT NOT NULL, rule_id TEXT, detail_json TEXT
  );
`;

describe('a recorder-v4 database', () => {
  it('has no new tables and no change columns: the snapshot works, has no details, and the file is not altered', () => {
    const raw = new Database(file);
    raw.exec(V4_DDL);
    raw.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', '2')").run();
    raw.prepare("INSERT INTO companies (id, symbol, name, asset_type, unlisted, has_solana) VALUES ('tesla', 'TSLA', 'Tesla', 'Stock', 0, 1)").run();
    raw.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol, issuer_id, issuer_name) VALUES ('Q1', 'tesla', 't', 'TSLAx', 'xs', 'xStocks')").run();
    raw.prepare("INSERT INTO pools (address, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, updated_at) VALUES ('P1', 'M1', 'Q1', 'orca', ?, ?, 5000, ?)").run(T - 100, T - 100, T);
    raw.prepare("INSERT INTO memecoins (mint, company_id, name, symbol, tier, tier_since) VALUES ('M1', 'tesla', 'Meme', 'MEME', 'dust', ?)").run(T);
    // a stock token stored as a memecoin by that release is left out
    raw.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol) VALUES ('Q3', 'nvidia', 't3', 'NVDAx')").run();
    raw.prepare("INSERT INTO memecoins (mint, company_id, name, symbol, tier, tier_since) VALUES ('Q3', 'tesla', 'Nvidia', 'NVDAx', 'moon', ?)").run(T);
    raw.close();
    const ro = track(openDbReadOnly(file));
    const names = (): string[] => (ro.prepare('SELECT name FROM sqlite_master ORDER BY name').all() as Array<{ name: string }>).map((r) => r.name);
    const before = names();
    const s = takeSnapshot(ro, T);
    expect(s.memecoins).toHaveLength(1);
    expect(s.memecoins[0]).toMatchObject({ mint: 'M1', change24hPct: null, quoteMint: 'Q1', dexes: ['orca'], details: null, topPool: 'P1' });
    expect(s.tokens[0]).toMatchObject({ mint: 'Q1', symbol: 'TSLAx', priceUsd: null, fetchedAt: null });
    expect(s.companies[0]).toMatchObject({ assetType: 'Stock' });
    expect(names()).toEqual(before);
    expect(names()).not.toContain('stock_tokens');
  });

  it('a v5 database whose new tables are still absent (only some exist) also works', () => {
    const raw = new Database(file);
    raw.exec(V4_DDL);
    raw.exec('CREATE TABLE token_details (mint TEXT PRIMARY KEY, holders INTEGER, top10_pct REAL, mint_authority INTEGER, freeze_authority INTEGER, fetched_at INTEGER, checked_at INTEGER NOT NULL)');
    raw.prepare("INSERT INTO pools (address, base_mint, quote_mint, dex, first_seen_at, updated_at) VALUES ('P1', 'M1', 'Q1', 'orca', ?, ?)").run(T, T);
    raw.prepare("INSERT INTO memecoins (mint, company_id, tier, tier_since) VALUES ('M1', 'unlisted:Q1', 'dust', ?)").run(T);
    raw.prepare("INSERT INTO token_details (mint, holders, fetched_at, checked_at) VALUES ('M1', 7, ?, ?)").run(T, T);
    raw.close();
    const ro = track(openDbReadOnly(file));
    const s = takeSnapshot(ro, T);
    expect(s.memecoins[0]?.details).toMatchObject({ holders: 7, lockedLiquidityPct: null, lockedFetchedAt: null });
    // no stock_tokens table: a stand-in planet simply has no tokens
    expect(s.tokens).toEqual([]);
  });
});

/** A memecoin as an earlier release stored it, whatever its mint: one pool, the row, its launch and (optionally) its star event. */
function storedCoin(db: Db, mint: string, quote: string, companyId: string, o: { tier?: string; star?: boolean; at?: number } = {}): void {
  const at = o.at ?? T - 100;
  db.prepare("INSERT INTO pools (address, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, volume_24h_usd, updated_at) VALUES (?, ?, ?, 'orca', ?, ?, 90000, 9000, ?)")
    .run(`P-${mint}-${companyId}`, mint, quote, at, at, at);
  db.prepare("INSERT INTO memecoins (mint, company_id, name, symbol, tier, tier_since, liquidity_usd, volume_24h_usd) VALUES (?, ?, 'n', 's', ?, ?, 90000, 9000)")
    .run(mint, companyId, o.tier ?? 'moon', at);
  db.prepare("INSERT INTO events (at, kind, mint, company_id) VALUES (?, 'launch', ?, ?)").run(at, mint, companyId);
  if (o.star) db.prepare("INSERT INTO events (at, kind, mint, company_id) VALUES (?, 'star_to_planet', ?, ?)").run(at, mint, companyId);
}

describe('tokens that cannot be memecoins, stored by an earlier release', () => {
  const USDC = BASE_CURRENCIES.find((c) => c.symbol === 'USDC')!.mint;
  const setup = (db: Db) => {
    db.prepare("INSERT INTO companies (id, symbol, name, unlisted, has_solana) VALUES ('tesla', 'TSLA', 'Tesla', 0, 1), ('nvidia', 'NVDA', 'Nvidia', 0, 1)").run();
    db.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol) VALUES ('Q1', 'tesla', 't1', 'TSLAx'), ('Q2', 'nvidia', 't2', 'NVDAx')").run();
    // a real memecoin against Tesla, and two impostors: Nvidia's own stock token and USDC
    storedCoin(db, 'M1', 'Q1', 'tesla', { star: true, at: T - 50 });
    storedCoin(db, 'Q2', 'Q1', 'tesla', { at: T - 60 });
    storedCoin(db, USDC, 'Q1', 'tesla', { at: T - 70 });
    // Nvidia's only "memecoin" is USDC, and its star event names it
    storedCoin(db, USDC, 'Q2', 'nvidia', { star: true, at: T - 80 });
  };

  it('the snapshot leaves out stored memecoins that are stock tokens or currencies, and their events', () => {
    const rw = track(openDb(file));
    setup(rw);
    const s = takeSnapshot(track(openDbReadOnly(file)), T);
    expect(s.memecoins.map((m) => [m.companyId, m.mint])).toEqual([['tesla', 'M1']]);
    expect(s.latestEvents.map((e) => [e.kind, e.mint])).toEqual([['star_to_planet', 'M1'], ['launch', 'M1']]);
    expect(s.launches24h.get('tesla')).toBe(1);
    expect(s.launches24h.has('nvidia')).toBe(false);
    expect(s.becamePlanetAt.has('nvidia')).toBe(false);
    expect(s.becamePlanetAt.get('tesla')).toBe(T - 50);
    // the impostors' pools are not counted either
    expect(s.poolCount).toBe(1);
    // the rows themselves stay in the database
    expect((rw.prepare('SELECT COUNT(*) n FROM memecoins').get() as { n: number }).n).toBe(4);
  });

  it('a company whose only memecoins were such tokens is published as a star', () => {
    const rw = track(openDb(file));
    setup(rw);
    const s = takeSnapshot(track(openDbReadOnly(file)), T);
    const sys = buildSystem(s, new Map());
    expect(sys.companies.map((c) => [c.id, c.kind])).toEqual([['nvidia', 'star'], ['tesla', 'planet']]);
  });

  it('a planet whose star event names such a token became a planet with its earliest real launch', () => {
    const rw = track(openDb(file));
    rw.prepare("INSERT INTO companies (id, symbol, name, unlisted, has_solana) VALUES ('tesla', 'TSLA', 'Tesla', 0, 1)").run();
    rw.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol) VALUES ('Q1', 'tesla', 't1', 'TSLAx')").run();
    storedCoin(rw, USDC, 'Q1', 'tesla', { star: true, at: T - 900 });
    storedCoin(rw, 'M2', 'Q1', 'tesla', { at: T - 300 });
    storedCoin(rw, 'M1', 'Q1', 'tesla', { at: T - 500 });
    const s = takeSnapshot(track(openDbReadOnly(file)), T);
    expect(s.becamePlanetAt.get('tesla')).toBe(T - 500);
    expect(s.latestEvents.map((e) => [e.kind, e.mint])).toEqual([['launch', 'M2'], ['launch', 'M1']]);
  });

  it('a database with no company_tokens rows still drops the currencies', () => {
    const rw = track(openDb(file));
    storedCoin(rw, 'M1', 'Q1', 'unlisted:Q1');
    storedCoin(rw, USDC, 'Q1', 'unlisted:Q1');
    const s = takeSnapshot(track(openDbReadOnly(file)), T);
    expect(s.memecoins.map((m) => m.mint)).toEqual(['M1']);
    expect(s.latestEvents.map((e) => e.mint)).toEqual(['M1']);
  });
});
