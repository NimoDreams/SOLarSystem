import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE_CURRENCIES, EXCLUDED_TOKENS, RULES } from '@solarsystem/shared';
import { openDb, type Db } from '../src/db.js';
import { canBeMemecoin, finishSweep, ingestPools, relinkUnlisted } from '../src/ingest.js';
import { relinkPending } from '../src/relink.js';
import type { PoolRow } from '../src/megafilter.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
const DAY = 86400;

// The demotion mechanics below are written against a short wait so their times stay readable.
// The product wait is pinned in shared/test/rules.test.ts and exercised at the end of this file.
const GAP = RULES.moonDemoteMinGapSec as { value: number };
const PRODUCT_GAP = GAP.value;
beforeAll(() => { GAP.value = 1200; });
afterAll(() => { GAP.value = PRODUCT_GAP; });

function pool(o: Partial<PoolRow> = {}): PoolRow {
  return {
    address: 'P1',
    createdAt: T - 600,
    dex: 'pump-fun',
    baseMint: 'M1',
    baseSymbol: 'MEME',
    baseName: 'Meme Coin',
    quoteMint: 'Q1',
    quoteSymbol: 'TSLAx',
    liquidityUsd: 3000,
    volume24hUsd: 50,
    priceUsd: 0.5,
    change24hPct: null, marketCapUsd: null, fdvUsd: null,
    ...o,
  };
}

const events = (db: Db) =>
  db.prepare('select * from events order by id').all() as Array<Record<string, any>>;
const count = (db: Db, table: 'events' | 'observations' | 'pools' | 'memecoins' | 'companies') =>
  (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
const memecoin = (db: Db, mint: string) =>
  db.prepare('select * from memecoins where mint = ?').get(mint) as Record<string, any>;
/** When the pool's liquidity was last really read. */
const readAt = (db: Db, address: string) =>
  (db.prepare('select liquidity_read_at t from pools where address = ?').get(address) as { t: number | null }).t;

describe('ingestPools', () => {
  it('records a first sight with launch and star_to_planet, creating an unlisted company', () => {
    const db = openDb(':memory:');
    const r = ingestPools(db, [pool()], { now: T, sweep: 'partial' });
    expect(r).toEqual({ newPools: 1, newMemecoins: 1, events: 2 });
    expect(events(db).map((e) => [e.kind, e.at])).toEqual([
      ['launch', T - 600],
      ['star_to_planet', T - 600],
    ]);
    expect(events(db)[0]).toMatchObject({ rule_id: null, mint: 'M1', company_id: 'unlisted:Q1' });
    expect(JSON.parse(events(db)[0]!.detail_json)).toEqual({ dex: 'pump-fun', liquidityUsd: 3000 });
    expect(memecoin(db, 'M1')).toMatchObject({
      tier: 'asteroid',
      company_id: 'unlisted:Q1',
      origin_dex: 'pump-fun',
      name: 'Meme Coin',
      symbol: 'MEME',
      tier_since: T,
    });
    expect(db.prepare("select unlisted, symbol from companies where id='unlisted:Q1'").get()).toEqual({
      unlisted: 1,
      symbol: 'TSLAx',
    });
  });

  it('is idempotent at the same now and at a later now', () => {
    const db = openDb(':memory:');
    const rows = [pool()];
    ingestPools(db, rows, { now: T, sweep: 'partial' });
    const again = ingestPools(db, rows, { now: T, sweep: 'partial' });
    expect(again).toEqual({ newPools: 0, newMemecoins: 0, events: 0 });
    expect(count(db, 'events')).toBe(2);
    expect(count(db, 'observations')).toBe(1);
    ingestPools(db, rows, { now: T + 3600, sweep: 'partial' });
    expect(count(db, 'events')).toBe(2);
    expect(count(db, 'observations')).toBe(1);
    expect(count(db, 'pools')).toBe(1);
  });

  it("a memecoin carries its deepest pool's 24h change", () => {
    const db = openDb(':memory:');
    ingestPools(
      db,
      [
        pool({ address: 'P1', liquidityUsd: 3000, change24hPct: 5 }),
        pool({ address: 'P2', createdAt: T - 100, liquidityUsd: 8000, change24hPct: -12.5 }),
      ],
      { now: T, sweep: 'partial' },
    );
    expect(memecoin(db, 'M1').price_change_24h_pct).toBe(-12.5);
    expect(db.prepare("select price_change_24h_pct c from pools where address = 'P1'").get()).toEqual({ c: 5 });
    // a later reading with no change clears it: a 24h change has no age of its own, so a stale one would read as current
    ingestPools(db, [pool({ address: 'P2', liquidityUsd: 8000, change24hPct: null })], { now: T + 5, sweep: 'partial' });
    expect(db.prepare("select price_change_24h_pct c from pools where address = 'P2'").get()).toEqual({ c: null });
    expect(memecoin(db, 'M1').price_change_24h_pct).toBeNull();
  });

  it("a memecoin carries its deepest pool's market cap and FDV, written as read, null included", () => {
    const db = openDb(':memory:');
    ingestPools(
      db,
      [
        pool({ address: 'P1', liquidityUsd: 3000, marketCapUsd: 10, fdvUsd: 20 }),
        pool({ address: 'P2', createdAt: T - 100, liquidityUsd: 8000, marketCapUsd: 500, fdvUsd: 900 }),
      ],
      { now: T, sweep: 'partial' },
    );
    expect(memecoin(db, 'M1')).toMatchObject({ market_cap_usd: 500, fdv_usd: 900 });
    expect(db.prepare("select market_cap_usd m, fdv_usd f from pools where address = 'P1'").get()).toEqual({ m: 10, f: 20 });
    ingestPools(db, [pool({ address: 'P2', liquidityUsd: 8000, marketCapUsd: null, fdvUsd: null })], { now: T + 5, sweep: 'partial' });
    expect(db.prepare("select market_cap_usd m, fdv_usd f from pools where address = 'P2'").get()).toEqual({ m: null, f: null });
    expect(memecoin(db, 'M1')).toMatchObject({ market_cap_usd: null, fdv_usd: null });
  });

  it('a change in the 24h change alone writes no observation', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ change24hPct: 1 })], { now: T, sweep: 'partial' });
    const before = count(db, 'observations');
    ingestPools(db, [pool({ change24hPct: 9 })], { now: T + 60, sweep: 'partial' });
    expect(count(db, 'observations')).toBe(before);
    expect(memecoin(db, 'M1').price_change_24h_pct).toBe(9);
  });

  it('aggregates two pools into one memecoin: deepest liquidity, summed volume, earliest origin', () => {
    const db = openDb(':memory:');
    const r = ingestPools(
      db,
      [
        pool({ address: 'P1', dex: 'pump-fun', createdAt: T - 900, liquidityUsd: 3000, volume24hUsd: 50, priceUsd: 0.5 }),
        pool({ address: 'P2', dex: 'raydium', createdAt: T - 100, liquidityUsd: 8000, volume24hUsd: 70, priceUsd: 0.7 }),
      ],
      { now: T, sweep: 'partial' },
    );
    expect(r).toEqual({ newPools: 2, newMemecoins: 1, events: 2 });
    expect(memecoin(db, 'M1')).toMatchObject({
      liquidity_usd: 8000,
      volume_24h_usd: 120,
      price_usd: 0.7,
      origin_dex: 'pump-fun',
      first_pool_created_at: T - 900,
    });
    expect(events(db)[0]!.at).toBe(T - 900);
  });

  it('gives each paired company its own memecoin and star_to_planet only for a company first memecoin', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ address: 'A', baseMint: 'M1', quoteMint: 'Q1' })], { now: T, sweep: 'partial' });
    const r = ingestPools(
      db,
      [
        pool({ address: 'B', baseMint: 'M1', quoteMint: 'Q2' }),
        pool({ address: 'C', baseMint: 'M2', quoteMint: 'Q1' }),
      ],
      { now: T, sweep: 'partial' },
    );
    expect(r.newMemecoins).toBe(2);
    expect(r.events).toBe(3); // launch M1/Q2 + star, launch M2/Q1 (Q1 already has a first memecoin)
    expect(count(db, 'memecoins')).toBe(3);
    expect(events(db).filter((e) => e.kind === 'star_to_planet')).toHaveLength(2);
  });

  it('promotes at the moon bar with the reason in the event', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool()], { now: T, sweep: 'partial' });
    const r = ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 60, sweep: 'partial' });
    expect(r.events).toBe(1);
    const e = events(db).at(-1)!;
    expect(e).toMatchObject({ kind: 'promoted', at: T + 60, rule_id: 'moonLiquidityUsd' });
    expect(JSON.parse(e.detail_json)).toEqual({ liquidityUsd: 52000, threshold: 25000, volume24hUsd: 6000, volumeThreshold: 5000 });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', tier_since: T + 60 });
  });

  it('does not write a promoted event for a coin first seen as a moon', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 90000, volume24hUsd: 6000 })], { now: T, sweep: 'partial' });
    expect(events(db).map((e) => e.kind)).toEqual(['launch', 'star_to_planet']);
    expect(memecoin(db, 'M1').tier).toBe('moon');
  });

  it('demotes only after two counted checks, and a partial sweep never counts; streak survives reopening', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ingest-'));
    const file = join(dir, 'r.db');
    try {
      let db = openDb(file);
      ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T, sweep: 'partial' });
      ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 10, sweep: 'partial' });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0 });
      ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 20, sweep: 'active', sweepStartedAt: T + 15 });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1 });
      db.close();
      db = openDb(file);
      expect(memecoin(db, 'M1')).toMatchObject({ low_liquidity_streak: 1, last_check_sweep: T + 20 });
      const r = ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 1900, sweep: 'active', sweepStartedAt: T + 15 + 1800 });
      expect(r.events).toBe(1);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'asteroid', low_liquidity_streak: 0 });
      const e = events(db).at(-1)!;
      expect(e).toMatchObject({ kind: 'demoted', rule_id: 'moonDemoteLiquidityUsd' });
      expect(JSON.parse(e.detail_json)).toEqual({ liquidityUsd: 12000, threshold: 15000, checks: 2 });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finishSweep(active) zeroes the volume of unseen pools; the memecoin becomes dust with no event', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 40 })], { now: T, sweep: 'partial' });
    expect(memecoin(db, 'M1').tier).toBe('asteroid');
    const r = finishSweep(db, { now: T + 100, sweep: 'active', seen: new Set(), sweepStartedAt: T + 50, complete: true, zeroOlderThan: T + 40 });
    expect(r.events).toBe(0);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'dust', volume_24h_usd: 0 });
    expect(db.prepare("select volume_24h_usd as v from pools where address='P1'").get()).toEqual({ v: 0 });
    expect(count(db, 'events')).toBe(2);
  });

  it('finishSweep(active) leaves seen pools alone; finishSweep(full) does not zero volumes', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 40 })], { now: T, sweep: 'partial' });
    finishSweep(db, { now: T + 100, sweep: 'active', seen: new Set(['P1']), sweepStartedAt: T + 50, complete: true, zeroOlderThan: T + 40 });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'asteroid', volume_24h_usd: 40 });
    finishSweep(db, { now: T + 200, sweep: 'full', seen: new Set(), sweepStartedAt: T + 50, complete: true });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'asteroid', volume_24h_usd: 40 });
  });

  it('fades dust after 30 days idle and revives it when volume returns', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 40 })], { now: T, sweep: 'partial' });
    finishSweep(db, { now: T + 100, sweep: 'active', seen: new Set(), sweepStartedAt: T + 50, complete: true, zeroOlderThan: T + 40 }); // dust, last active T
    let r = finishSweep(db, { now: T + 30 * DAY, sweep: 'full', seen: new Set(), sweepStartedAt: T + 50, complete: true, zeroOlderThan: T + 40 });
    expect(r.events).toBe(0);
    expect(memecoin(db, 'M1').tier).toBe('dust');
    r = finishSweep(db, { now: T + 30 * DAY + 1, sweep: 'full', seen: new Set(), sweepStartedAt: T + 50, complete: true });
    expect(r.events).toBe(1);
    const f = events(db).at(-1)!;
    expect(f).toMatchObject({ kind: 'faded', rule_id: 'fadeAfterDays', at: T + 30 * DAY + 1 });
    expect(JSON.parse(f.detail_json)).toEqual({ daysSinceActive: 30, threshold: 30 });
    expect(memecoin(db, 'M1').tier).toBe('faded');
    // idempotent: running again writes nothing
    expect(finishSweep(db, { now: T + 30 * DAY + 2, sweep: 'full', seen: new Set(), sweepStartedAt: T + 50, complete: true }).events).toBe(0);
    ingestPools(db, [pool({ volume24hUsd: 5 })], { now: T + 31 * DAY, sweep: 'partial' });
    expect(events(db).at(-1)).toMatchObject({ kind: 'revived' });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'asteroid', last_active_at: T + 31 * DAY });
  });

  it('writes an observation only when liquidity or volume moves more than 1%', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 3000 })], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ liquidityUsd: 3020 })], { now: T + 10, sweep: 'partial' });
    expect(count(db, 'observations')).toBe(1);
    ingestPools(db, [pool({ liquidityUsd: 3040 })], { now: T + 20, sweep: 'partial' });
    expect(count(db, 'observations')).toBe(2);
    ingestPools(db, [pool({ liquidityUsd: 3040, volume24hUsd: 80 })], { now: T + 30, sweep: 'partial' });
    expect(count(db, 'observations')).toBe(3);
  });

  it('writes an observation when the tier changes even without a 1% move', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 0.995 })], { now: T, sweep: 'partial' }); // dust
    expect(memecoin(db, 'M1').tier).toBe('dust');
    ingestPools(db, [pool({ volume24hUsd: 0.996 })], { now: T + 10, sweep: 'partial' });
    expect(count(db, 'observations')).toBe(1);
    ingestPools(db, [pool({ volume24hUsd: 1 })], { now: T + 20, sweep: 'partial' });
    expect(memecoin(db, 'M1').tier).toBe('asteroid');
    expect(count(db, 'observations')).toBe(2);
    expect(db.prepare('select tier, reconstructed from observations order by observed_at desc limit 1').get()).toEqual({
      tier: 'asteroid',
      reconstructed: 0,
    });
  });

  it('stores a hostile name verbatim and leaves the tables intact', () => {
    const db = openDb(':memory:');
    const name = "x'); DROP TABLE pools;--<script>";
    ingestPools(db, [pool({ baseName: name, baseSymbol: "'; --" })], { now: T, sweep: 'partial' });
    expect(count(db, 'pools')).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ name, symbol: "'; --" });
  });

  it('keeps stored values when a field comes back null, and treats null as 0 in aggregates', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 3000, volume24hUsd: 50, priceUsd: 0.5 })], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ liquidityUsd: null, volume24hUsd: null, priceUsd: null })], { now: T + 5, sweep: 'partial' });
    expect(db.prepare("select liquidity_usd l, volume_24h_usd v, price_usd p from pools where address='P1'").get()).toEqual({
      l: 3000,
      v: 50,
      p: 0.5,
    });
    ingestPools(db, [pool({ address: 'P9', liquidityUsd: null, volume24hUsd: null, priceUsd: null })], { now: T + 6, sweep: 'partial' });
    expect(db.prepare("select liquidity_usd l from pools where address='P9'").get()).toEqual({ l: null });
    expect(memecoin(db, 'M1')).toMatchObject({ liquidity_usd: 3000, volume_24h_usd: 50 });
  });

  it('updates name and symbol when the earliest pool row changes text', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool()], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ baseName: 'Renamed', baseSymbol: 'NEW' })], { now: T + 5, sweep: 'partial' });
    expect(memecoin(db, 'M1')).toMatchObject({ name: 'Renamed', symbol: 'NEW' });
  });

  it('never writes a second launch event, across reopening the database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ingest-'));
    const file = join(dir, 'r.db');
    try {
      let db = openDb(file);
      ingestPools(db, [pool()], { now: T, sweep: 'partial' });
      db.close();
      db = openDb(file);
      const r = ingestPools(db, [pool(), pool({ address: 'P2', createdAt: T - 1200 })], { now: T + 50, sweep: 'full', sweepStartedAt: T + 40 });
      expect(r.newMemecoins).toBe(0);
      expect(events(db).filter((e) => e.kind === 'launch')).toHaveLength(1);
      expect(events(db).filter((e) => e.kind === 'star_to_planet')).toHaveLength(1);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rolls back the whole call when something fails midway', () => {
    const db = openDb(':memory:');
    const bad = pool({ address: 'P2', baseMint: 'M2' });
    // an object cannot be bound by SQLite, so the second row fails after the first was written
    (bad as any).dex = { not: 'bindable' };
    expect(() => ingestPools(db, [pool(), bad], { now: T, sweep: 'partial' })).toThrow();
    expect(count(db, 'pools')).toBe(0);
    expect(count(db, 'events')).toBe(0);
  });

  it('ingests 5,000 synthetic pools in 250 calls of 20 in under 5 seconds', () => {
    const db = openDb(':memory:');
    const t0 = performance.now();
    for (let c = 0; c < 250; c++) {
      const rows: PoolRow[] = [];
      for (let i = 0; i < 20; i++) {
        const n = c * 20 + i;
        rows.push(
          pool({
            address: `P${n}`,
            baseMint: `M${n % 4000}`,
            quoteMint: `Q${n % 60}`,
            liquidityUsd: 1000 + n,
            volume24hUsd: n % 7,
            createdAt: T - n,
          }),
        );
      }
      ingestPools(db, rows, { now: T, sweep: 'partial' });
    }
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(count(db, 'pools')).toBe(5000);
  });
});

const obs = (db: Db, company: string) =>
  (db.prepare('select count(*) n from observations where company_id = ?').get(company) as { n: number }).n;
const mapQ1x = (db: Db) =>
  db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values ('Q1', 'tesla', 'tid', 'TSLAx')").run();

describe('ingest performance with every quote mapped', () => {
  it('ingests 5,000 pools in 250 calls of 20 in under 5 seconds with company_tokens mapped', () => {
    const db = openDb(':memory:');
    const ins = db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values (?, ?, 't', 'X')");
    for (let q = 0; q < 60; q++) ins.run(`Q${q}`, `co${q % 20}`);
    const t0 = performance.now();
    for (let c = 0; c < 250; c++) {
      const rows: PoolRow[] = [];
      for (let i = 0; i < 20; i++) {
        const n = c * 20 + i;
        rows.push(pool({ address: `P${n}`, baseMint: `M${n % 4000}`, quoteMint: `Q${n % 60}`, liquidityUsd: 1000 + n, createdAt: T - n }));
      }
      ingestPools(db, rows, { now: T, sweep: 'partial' });
    }
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(count(db, 'pools')).toBe(5000);
    expect(count(db, 'companies')).toBe(0);
  });
});

describe('star_to_planet is dated at the company earliest launch', () => {
  const stars = (db: Db) =>
    events(db).filter((e) => e.kind === 'star_to_planet').map((e) => ({ at: e.at, mint: e.mint, company_id: e.company_id }));
  const NEW = pool({ address: 'P1', baseMint: 'NEWmint', createdAt: T - 3600 });
  const OLD = pool({ address: 'P2', baseMint: 'OLDmint', createdAt: T - 30 * DAY });

  it('moves the star to an older launch read later (a full sweep reads newest first)', () => {
    const db = openDb(':memory:');
    mapQ1x(db);
    ingestPools(db, [NEW], { now: T, sweep: 'full', sweepStartedAt: T });
    const r = ingestPools(db, [OLD], { now: T + 1, sweep: 'full', sweepStartedAt: T });
    expect(stars(db)).toEqual([{ at: T - 30 * DAY, mint: 'OLDmint', company_id: 'tesla' }]);
    expect(r.events).toBe(1); // the launch written; the star was updated, not written
    expect(events(db).filter((e) => e.kind === 'launch').map((e) => [e.mint, e.at])).toEqual([
      ['NEWmint', T - 3600],
      ['OLDmint', T - 30 * DAY],
    ]);
  });

  it('leaves the star alone when the older launch came first', () => {
    const db = openDb(':memory:');
    mapQ1x(db);
    ingestPools(db, [OLD], { now: T, sweep: 'full', sweepStartedAt: T });
    ingestPools(db, [NEW], { now: T + 1, sweep: 'full', sweepStartedAt: T });
    expect(stars(db)).toEqual([{ at: T - 30 * DAY, mint: 'OLDmint', company_id: 'tesla' }]);
  });

  it('leaves the star alone for a launch at the same time', () => {
    const db = openDb(':memory:');
    mapQ1x(db);
    ingestPools(db, [NEW], { now: T, sweep: 'full', sweepStartedAt: T });
    ingestPools(db, [{ ...OLD, createdAt: T - 3600 }], { now: T + 1, sweep: 'full', sweepStartedAt: T });
    expect(stars(db)).toEqual([{ at: T - 3600, mint: 'NEWmint', company_id: 'tesla' }]);
  });

  it('changes nothing when the same rows are ingested again', () => {
    const db = openDb(':memory:');
    mapQ1x(db);
    ingestPools(db, [NEW], { now: T, sweep: 'full', sweepStartedAt: T });
    ingestPools(db, [OLD], { now: T + 1, sweep: 'full', sweepStartedAt: T });
    const before = events(db);
    const r = ingestPools(db, [NEW, OLD], { now: T + 2, sweep: 'full', sweepStartedAt: T });
    expect(r.events).toBe(0);
    expect(events(db)).toEqual(before);
  });
});

describe('relinkUnlisted', () => {
  const seed = (db: Db) => {
    ingestPools(db, [pool()], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ liquidityUsd: 3100 })], { now: T + 5, sweep: 'partial' });
  };

  it('moves a memecoin with its history to the real company and deletes the unlisted one', () => {
    const db = openDb(':memory:');
    seed(db);
    db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values ('Q1', 'tesla', 'tid', 'TSLAx')").run();
    const evBefore = events(db).length;
    const obsBefore = count(db, 'observations');
    expect(relinkUnlisted(db, T + 10)).toBe(1);
    expect(memecoin(db, 'M1').company_id).toBe('tesla');
    expect(db.prepare("select count(*) n from companies where id='unlisted:Q1'").get()).toEqual({ n: 0 });
    expect(events(db)).toHaveLength(evBefore);
    expect(events(db).every((e) => e.company_id === 'tesla')).toBe(true);
    expect(count(db, 'observations')).toBe(obsBefore);
    expect(db.prepare("select count(*) n from observations where company_id='tesla'").get()).toEqual({ n: obsBefore });
    expect(relinkUnlisted(db, T + 99)).toBe(0);
    // later ingestion finds it under the real company and writes no launch
    const r = ingestPools(db, [pool()], { now: T + 100, sweep: 'partial' });
    expect(r.newMemecoins).toBe(0);
    expect(events(db).filter((e) => e.kind === 'launch')).toHaveLength(1);
  });

  const insertReal = (db: Db, mint: string, company: string, firstCreated: number, lastActive: number) =>
    db
      .prepare(
        "insert into memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak) values (?,?,'Real','R','d',?,?,1,1,1,'dust',1,0)",
      )
      .run(mint, company, firstCreated, lastActive);
  const mapQ1 = (db: Db) =>
    db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values ('Q1', 'tesla', 'tid', 'TSLAx')").run();

  it('merges on a conflict: keeps both histories, the earliest launch and star, and the real row state', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 3000 })], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 5, sweep: 'partial' }); // promoted
    insertReal(db, 'M1', 'tesla', T - 5000, T - 1);
    const ins = db.prepare("insert into events (at, kind, mint, company_id, rule_id, detail_json) values (?,?,?,?,?,'{}')");
    ins.run(T - 100, 'launch', 'M1', 'tesla', null);
    ins.run(T - 100, 'star_to_planet', 'M1', 'tesla', null);
    ins.run(T + 1, 'demoted', 'M1', 'tesla', 'moonDemoteLiquidityUsd');
    db.prepare("insert into observations (mint, company_id, observed_at, liquidity_usd, volume_24h_usd, price_usd, tier) values ('M1','tesla',?,1,1,1,'dust')").run(T - 50);
    mapQ1(db);
    expect(relinkUnlisted(db, T + 10)).toBe(1);
    const ev = events(db);
    expect(ev.every((e) => e.company_id === 'tesla')).toBe(true);
    expect(ev.filter((e) => e.kind === 'launch').map((e) => e.at)).toEqual([T - 600]);
    expect(ev.filter((e) => e.kind === 'star_to_planet').map((e) => e.at)).toEqual([T - 600]);
    // the relink recompute may add a promoted of its own (real row was dust); the originals must survive
    expect(ev.filter((e) => e.kind === 'promoted').length).toBeGreaterThanOrEqual(1);
    expect(ev.filter((e) => e.kind === 'promoted').some((e) => e.at === T + 5)).toBe(true);
    expect(ev.filter((e) => e.kind === 'demoted')).toHaveLength(1);
    expect(obs(db, 'tesla')).toBe(3); // 2 unlisted + 1 real
    expect(obs(db, 'unlisted:Q1')).toBe(0);
    expect(count(db, 'memecoins')).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', first_pool_created_at: T - 600, name: 'Real' });
    expect(db.prepare("select count(*) n from companies where id='unlisted:Q1'").get()).toEqual({ n: 0 });
  });

  it('does not create a duplicate memecoin or launch when ingestPools runs before relinkUnlisted', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 3000 })], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 5, sweep: 'partial' });
    const obsBefore = obs(db, 'unlisted:Q1');
    mapQ1(db);
    const r = ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 10, sweep: 'partial' });
    expect(r.newMemecoins).toBe(0);
    expect(count(db, 'memecoins')).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', name: 'Meme Coin', tier: 'moon' });
    const ev = events(db);
    expect(ev.filter((e) => e.kind === 'launch')).toHaveLength(1);
    expect(ev.filter((e) => e.kind === 'star_to_planet')).toHaveLength(1);
    expect(ev.filter((e) => e.kind === 'promoted')).toHaveLength(1);
    expect(obs(db, 'tesla')).toBeGreaterThanOrEqual(obsBefore);
    expect(relinkUnlisted(db, T + 99)).toBe(0);
  });

  it('does not create a duplicate memecoin when finishSweep runs before relinkUnlisted', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 3000, volume24hUsd: 40 })], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 5, sweep: 'partial' });
    const obsBefore = obs(db, 'unlisted:Q1');
    mapQ1(db);
    finishSweep(db, { now: T + 100, sweep: 'active', seen: new Set(), sweepStartedAt: T + 50, complete: true, zeroOlderThan: T + 40 });
    expect(count(db, 'memecoins')).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', name: 'Meme Coin' });
    const ev = events(db);
    expect(ev.filter((e) => e.kind === 'launch')).toHaveLength(1);
    expect(ev.filter((e) => e.kind === 'star_to_planet')).toHaveLength(1);
    expect(ev.filter((e) => e.kind === 'promoted')).toHaveLength(1);
    expect(obs(db, 'tesla')).toBeGreaterThanOrEqual(obsBefore);
  });

  it('merges two unlisted quote tokens that map to one company: one memecoin, max liquidity, summed volume', () => {
    const db = openDb(':memory:');
    ingestPools(
      db,
      [
        pool({ address: 'A', quoteMint: 'Q1', liquidityUsd: 3000, volume24hUsd: 10 }),
        pool({ address: 'B', quoteMint: 'Q2', liquidityUsd: 9000, volume24hUsd: 20 }),
      ],
      { now: T, sweep: 'partial' },
    );
    const obsBefore = obs(db, 'unlisted:Q1') + obs(db, 'unlisted:Q2');
    expect(obsBefore).toBe(2);
    const ins = db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values (?, 'tesla', 't', 'X')");
    ins.run('Q1');
    ins.run('Q2');
    expect(relinkUnlisted(db, T + 10)).toBe(2);
    expect(count(db, 'memecoins')).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', liquidity_usd: 9000, volume_24h_usd: 30 });
    expect(obs(db, 'tesla')).toBeGreaterThanOrEqual(obsBefore);
    expect(events(db).filter((e) => e.kind === 'launch')).toHaveLength(1);
    expect(events(db).filter((e) => e.kind === 'star_to_planet')).toHaveLength(1);
    expect(count(db, 'companies')).toBe(0);
  });

  const putRow = (db: Db, company: string, tier: string, tierSince: number, streak: number, check: number | null) =>
    db
      .prepare(
        "insert into memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak, last_check_sweep) values ('M1',?,'Real','R','d',?,?,1,1,1,?,?,?,?)",
      )
      .run(company, T - 9000, T, tier, tierSince, streak, check);
  const tierEvents = (db: Db) => events(db).filter((e) => ['promoted', 'demoted', 'faded', 'revived'].includes(e.kind));

  it('keeps a real moon (with its streak and clock) when merging an unlisted asteroid with a later tier_since', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 3000 })], { now: T, sweep: 'partial' }); // unlisted asteroid, tier_since T
    putRow(db, 'tesla', 'moon', T - 5000, 1, T - 300);
    mapQ1(db);
    expect(relinkUnlisted(db, T + 10)).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', tier: 'moon', tier_since: T - 5000, low_liquidity_streak: 1, last_check_sweep: T - 300 });
    expect(tierEvents(db)).toHaveLength(0);
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 20, sweep: 'partial' });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', tier_since: T - 5000 });
    expect(tierEvents(db)).toHaveLength(0);
  });

  it('keeps an unlisted moon when merging it into a real asteroid with a later tier_since', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T, sweep: 'partial' }); // unlisted moon, tier_since T
    putRow(db, 'tesla', 'asteroid', T + 5, 0, null);
    mapQ1(db);
    expect(relinkUnlisted(db, T + 10)).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', tier: 'moon', tier_since: T, low_liquidity_streak: 0 });
    expect(tierEvents(db)).toHaveLength(0);
  });

  it('keeps one star_to_planet, the earliest, when relinking into a company that already has a memecoin', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ createdAt: T - 600 })], { now: T, sweep: 'partial' }); // unlisted:Q1, star at T-600
    insertReal(db, 'M2', 'tesla', T - 9000, T);
    db.prepare("insert into events (at, kind, mint, company_id, rule_id, detail_json) values (?, 'star_to_planet', 'M2', 'tesla', null, '{}')").run(T - 9000);
    mapQ1(db);
    expect(relinkUnlisted(db, T + 10)).toBe(1);
    const stars = events(db).filter((e) => e.kind === 'star_to_planet');
    expect(stars.map((e) => [e.company_id, e.at])).toEqual([['tesla', T - 9000]]);
    expect(events(db).filter((e) => e.kind === 'launch' && e.mint === 'M1')).toHaveLength(1);
  });
});

describe('pending relink at the start of a call', () => {
  const mapBoth = (db: Db) => {
    const ins = db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values (?, 'tesla', 't', 'X')");
    ins.run('Q1');
    ins.run('Q2');
  };
  const setup = () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ address: 'A', quoteMint: 'Q1', liquidityUsd: 3000, volume24hUsd: 10 })], { now: T, sweep: 'partial' });
    ingestPools(db, [pool({ address: 'A', quoteMint: 'Q1', liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 5, sweep: 'partial' });
    mapBoth(db);
    return db;
  };
  const history = (db: Db, obsBefore: number) => {
    expect(count(db, 'memecoins')).toBe(1);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', tier: 'moon', tier_since: T + 5, name: 'Meme Coin' });
    const ev = events(db);
    expect(ev.filter((e) => e.kind === 'launch').map((e) => e.at)).toEqual([T - 600]);
    expect(ev.filter((e) => e.kind === 'star_to_planet')).toHaveLength(1);
    expect(ev.filter((e) => e.kind === 'promoted').map((e) => e.at)).toEqual([T + 5]);
    expect(ev.every((e) => e.company_id === 'tesla')).toBe(true);
    expect(db.prepare("select count(*) n from companies where id like 'unlisted:%'").get()).toEqual({ n: 0 });
    expect(obs(db, 'tesla')).toBeGreaterThanOrEqual(obsBefore);
  };

  it('relinks every mapped stand-in, not just the incoming row quote (probe: Q1 history, Q2 arrives)', () => {
    const db = setup();
    const before = obs(db, 'unlisted:Q1');
    ingestPools(db, [pool({ address: 'B', quoteMint: 'Q2', liquidityUsd: 9000, volume24hUsd: 20 })], { now: T + 10, sweep: 'partial' });
    history(db, before);
    expect(memecoin(db, 'M1')).toMatchObject({ liquidity_usd: 52000, volume_24h_usd: 6020 });
  });

  it('relinks at the start of finishSweep with the same guarantees', () => {
    const db = setup();
    const before = obs(db, 'unlisted:Q1');
    finishSweep(db, { now: T + 10, sweep: 'full', seen: new Set(), sweepStartedAt: T + 8, complete: true });
    history(db, before);
    expect(memecoin(db, 'M1')).toMatchObject({ liquidity_usd: 52000, volume_24h_usd: 6000 });
  });

  it('writes at most one tier-change event for a memecoin that is relinked and refreshed in one call', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 0 })], { now: T, sweep: 'partial' });
    expect(memecoin(db, 'M1').tier).toBe('dust');
    mapBoth(db);
    const before = count(db, 'events');
    // a dust coin is relinked and, in the same call, fresh data makes it deep and traded: one decision, one promoted event
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T + 10, sweep: 'partial' });
    const tierChanges = events(db)
      .slice(before)
      .filter((e) => e.mint === 'M1' && ['promoted', 'demoted', 'faded', 'revived'].includes(e.kind));
    expect(tierChanges).toHaveLength(1);
    expect(tierChanges[0]).toMatchObject({ kind: 'promoted', company_id: 'tesla' });
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', tier: 'moon' });
  });

  it('relinkUnlisted twice: the second call returns 0 and writes nothing', () => {
    const db = setup();
    expect(relinkUnlisted(db, T + 10)).toBe(1);
    const e = count(db, 'events');
    const o = count(db, 'observations');
    expect(relinkUnlisted(db, T + 11)).toBe(0);
    expect(count(db, 'events')).toBe(e);
    expect(count(db, 'observations')).toBe(o);
  });

  it('merges fields by the rules: earlier tier_since for equal tiers, streak and check from the later-checked row, NULL takes the other side', () => {
    const db = openDb(':memory:');
    const put = db.prepare(
      "insert into memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak, last_check_sweep) values ('M1',?,'n','s','d',?,?,1,1,1,?,?,?,?)",
    );
    db.prepare("insert into companies (id, unlisted) values ('unlisted:Q1', 1)").run();
    put.run('unlisted:Q1', null, 500, 'moon', 100, 1, 900);
    put.run('tesla', 50, null, 'moon', 300, 0, 400);
    mapQ1x(db);
    relinkPending(db);
    expect(memecoin(db, 'M1')).toMatchObject({
      company_id: 'tesla',
      first_pool_created_at: 50,
      last_active_at: 500,
      tier: 'moon',
      tier_since: 100,
      low_liquidity_streak: 1,
      last_check_sweep: 900,
    });
    expect(count(db, 'memecoins')).toBe(1);
  });

  it('with different tiers takes tier and tier_since together from the row with the later tier_since', () => {
    const db = openDb(':memory:');
    const put = db.prepare(
      "insert into memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak, last_check_sweep) values ('M1',?,'n','s','d',1,1,1,1,1,?,?,0,NULL)",
    );
    db.prepare("insert into companies (id, unlisted) values ('unlisted:Q1', 1)").run();
    put.run('unlisted:Q1', 'moon', 700);
    put.run('tesla', 'dust', 300);
    mapQ1x(db);
    relinkPending(db);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', tier_since: 700 });
  });
});

describe('sweeps', () => {
  const lowMoon = (db: Db) => {
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T, sweep: 'partial' });
  };

  it('counts one demotion check per fresh reading of the deepest pool, then demotes on a later reading', () => {
    const db = openDb(':memory:');
    lowMoon(db);
    const S1 = T + 100;
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 101, sweep: 'active', sweepStartedAt: S1 });
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 102, sweep: 'active', sweepStartedAt: S1 });
    finishSweep(db, { now: T + 103, sweep: 'active', seen: new Set(['P1']), sweepStartedAt: S1, complete: true });
    expect(readAt(db, 'P1')).toBe(T + 102);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T + 101 });
    expect(events(db).some((e) => e.kind === 'demoted')).toBe(false);
    const S2 = T + 100 + 1800;
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 1901, sweep: 'active', sweepStartedAt: S2 });
    expect(memecoin(db, 'M1').tier).toBe('asteroid');
    const e = events(db).filter((x) => x.kind === 'demoted');
    expect(e).toHaveLength(1);
    expect(JSON.parse(e[0]!.detail_json)).toEqual({ liquidityUsd: 12000, threshold: 15000, checks: 2 });
  });

  it('a fullSweep reading and an activeSweep reading of the same pool minutes apart count once', () => {
    const db = openDb(':memory:');
    lowMoon(db);
    const F = T + 100;
    // a long fullSweep that began at F reads the moon at F+1500; an activeSweep starting at F+1560 reads it at F+1620
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: F + 1500, sweep: 'full', sweepStartedAt: F });
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: F + 1620, sweep: 'active', sweepStartedAt: F + 1560 });
    expect(readAt(db, 'P1')).toBe(F + 1620);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: F + 1500 });
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: F + 1500 + 1200, sweep: 'active', sweepStartedAt: F + 1560 });
    expect(memecoin(db, 'M1').tier).toBe('asteroid');
  });

  describe('a demotion check is a fresh reading of the deepest pool', () => {
    // D is the deepest pool, S a shallow one of the same memecoin
    const D = (o: Partial<PoolRow> = {}) => pool({ address: 'D', liquidityUsd: 12000, ...o });
    const S = (o: Partial<PoolRow> = {}) => pool({ address: 'S', liquidityUsd: 500, volume24hUsd: 50, ...o });
    const moon = (db: Db) => {
      ingestPools(db, [pool({ address: 'D', liquidityUsd: 52000, volume24hUsd: 6000 }), S()], { now: T - 100, sweep: 'partial' });
      expect(memecoin(db, 'M1').tier).toBe('moon');
    };

    it('does not count a stale value twice in one sweep, and demotes on the next fresh reading', () => {
      const db = openDb(':memory:');
      moon(db);
      ingestPools(db, [D()], { now: T, sweep: 'full', sweepStartedAt: T });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      ingestPools(db, [S()], { now: T + 1300, sweep: 'full', sweepStartedAt: T });
      expect(readAt(db, 'D')).toBe(T);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1 });
      // zeroing S touches the memecoin in finishSweep, which still reads nothing new from D
      finishSweep(db, { now: T + 1400, sweep: 'active', seen: new Set(['D']), sweepStartedAt: T, complete: true, zeroOlderThan: T + 1350 });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1 });
      expect(events(db).some((e) => e.kind === 'demoted')).toBe(false);
      ingestPools(db, [D()], { now: T + 1800, sweep: 'active', sweepStartedAt: T + 1700 });
      expect(memecoin(db, 'M1').tier).toBe('asteroid');
      const e = events(db).filter((x) => x.kind === 'demoted');
      expect(e).toHaveLength(1);
      expect(JSON.parse(e[0]!.detail_json)).toEqual({ liquidityUsd: 12000, threshold: 15000, checks: 2 });
    });

    it('counts a non-partial call that reads only S when D was freshly read by a partial call long enough after the last check', () => {
      const db = openDb(':memory:');
      moon(db);
      ingestPools(db, [D()], { now: T, sweep: 'full', sweepStartedAt: T });
      ingestPools(db, [D()], { now: T + 1250, sweep: 'partial' });
      expect(readAt(db, 'D')).toBe(T + 1250);
      ingestPools(db, [S()], { now: T + 1300, sweep: 'full', sweepStartedAt: T });
      expect(memecoin(db, 'M1').tier).toBe('asteroid');
    });

    it('never counts a memecoin without any liquidity value', () => {
      const db = openDb(':memory:');
      ingestPools(db, [pool({ liquidityUsd: null })], { now: T, sweep: 'active', sweepStartedAt: T });
      expect(memecoin(db, 'M1')).toMatchObject({ last_check_sweep: null });
      expect(readAt(db, 'P1')).toBeNull();
    });
  });

  describe('liquidity_read_at is the only freshness signal', () => {
    const D = (o: Partial<PoolRow> = {}) => pool({ address: 'D', liquidityUsd: 12000, volume24hUsd: 40, ...o });
    /** Moon whose deepest pool D was read at 12,000 at T: one counted check, last_check_sweep T. */
    const lowOnce = (db: Db) => {
      ingestPools(db, [D({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T - 100, sweep: 'partial' });
      ingestPools(db, [D()], { now: T, sweep: 'active', sweepStartedAt: T });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      expect(readAt(db, 'D')).toBe(T);
    };

    it('zeroing the deepest pool in finishSweep is not a reading: no check, no demoted event', () => {
      const db = openDb(':memory:');
      lowOnce(db);
      // a later complete active sweep that did not see D, D older than the previous complete sweep's start
      finishSweep(db, { now: T + 3700, sweep: 'active', seen: new Set(), sweepStartedAt: T + 3600, complete: true, zeroOlderThan: T + 1800 });
      expect(db.prepare("select volume_24h_usd v from pools where address='D'").get()).toEqual({ v: 0 });
      expect(readAt(db, 'D')).toBe(T);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      expect(events(db).some((e) => e.kind === 'demoted')).toBe(false);
    });

    it('a row with null liquidity is not a reading: stored value and read time kept, no check, no demoted event', () => {
      const db = openDb(':memory:');
      lowOnce(db);
      ingestPools(db, [D({ liquidityUsd: null })], { now: T + 1300, sweep: 'active', sweepStartedAt: T + 1290 });
      expect(db.prepare("select liquidity_usd l from pools where address='D'").get()).toEqual({ l: 12000 });
      expect(readAt(db, 'D')).toBe(T);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      expect(events(db).some((e) => e.kind === 'demoted')).toBe(false);
    });

    it('a genuine second reading 1,300 s later by a non-partial call demotes', () => {
      const db = openDb(':memory:');
      lowOnce(db);
      ingestPools(db, [D()], { now: T + 1300, sweep: 'active', sweepStartedAt: T + 1290 });
      expect(readAt(db, 'D')).toBe(T + 1300);
      expect(memecoin(db, 'M1').tier).toBe('asteroid');
      const e = events(db).filter((x) => x.kind === 'demoted');
      expect(e).toHaveLength(1);
      expect(e[0]).toMatchObject({ at: T + 1300 });
      expect(JSON.parse(e[0]!.detail_json)).toEqual({ liquidityUsd: 12000, threshold: 15000, checks: 2 });
    });

    it('a database whose pools table predates the column opens, gains it, and old rows count only once really read', () => {
      const dir = mkdtempSync(join(tmpdir(), 'ingest-'));
      const file = join(dir, 'old.db');
      try {
        const old = new Database(file);
        old.exec(`CREATE TABLE pools (
          address TEXT PRIMARY KEY, base_mint TEXT NOT NULL, quote_mint TEXT NOT NULL, dex TEXT,
          created_at INTEGER, first_seen_at INTEGER NOT NULL,
          liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, updated_at INTEGER NOT NULL
        )`);
        old.prepare("insert into pools values ('D', 'M1', 'Q1', 'pump-fun', ?, ?, 12000, 40, 0.5, ?)").run(T - 600, T - 500, T - 500);
        old.close();
        let db = openDb(file);
        expect((db.prepare('select name from pragma_table_info(?)').all('pools') as Array<{ name: string }>).map((c) => c.name)).toContain(
          'liquidity_read_at',
        );
        expect(readAt(db, 'D')).toBeNull();
        // a moon whose deepest pool is that old row, with one counted check long ago
        db.prepare(
          "insert into memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak, last_check_sweep) values ('M1','unlisted:Q1','n','s','d',?,?,12000,40,0.5,'moon',?,1,?)",
        ).run(T - 600, T - 500, T - 500, T - 5000);
        // a non-partial call that reads only a shallow pool does not count the old, never-read D
        ingestPools(db, [pool({ address: 'S', liquidityUsd: 500 })], { now: T, sweep: 'active', sweepStartedAt: T });
        expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T - 5000 });
        // reopening an upgraded database is harmless
        db.close();
        db = openDb(file);
        // a real reading of D counts
        ingestPools(db, [D()], { now: T + 10, sweep: 'active', sweepStartedAt: T });
        expect(readAt(db, 'D')).toBe(T + 10);
        expect(memecoin(db, 'M1').tier).toBe('asteroid');
        db.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('low since: the clock starts at the first low observation (R31)', () => {
    const active = (db: Db, rows: PoolRow[], now: number) => ingestPools(db, rows, { now, sweep: 'active', sweepStartedAt: now });
    const D = (liquidityUsd: number, volume24hUsd = 50) => pool({ address: 'D', liquidityUsd, volume24hUsd });
    const E = (liquidityUsd: number) => pool({ address: 'E', liquidityUsd });
    const demoted = (db: Db) => events(db).filter((e) => e.kind === 'demoted');

    it('scenario A: a pool that becomes deepest because another was read is not backdated', () => {
      const db = openDb(':memory:');
      ingestPools(db, [D(52000, 6000), E(12500)], { now: T - 5000, sweep: 'partial' });
      expect(memecoin(db, 'M1').tier).toBe('moon');
      active(db, [D(12000)], T);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      active(db, [E(12500)], T + 100);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      expect(demoted(db)).toHaveLength(0);
      active(db, [E(12500)], T + 1300);
      expect(memecoin(db, 'M1').tier).toBe('asteroid');
      expect(demoted(db)).toHaveLength(1);
      expect(demoted(db)[0]).toMatchObject({ at: T + 1300 });
      expect(JSON.parse(demoted(db)[0]!.detail_json)).toEqual({ liquidityUsd: 12500, threshold: 15000, checks: 2 });
    });

    it('scenarios B/C: a low pool read before the drop does not date the drop', () => {
      const db = openDb(':memory:');
      const L = T;
      ingestPools(db, [D(52000, 6000)], { now: L - 100, sweep: 'partial' });
      active(db, [D(52000, 6000)], L);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0 });
      active(db, [E(12500)], L + 1300);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0 });
      active(db, [D(12000)], L + 2000);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: L + 2000 });
      active(db, [E(12500)], L + 2600);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: L + 2000 });
      expect(demoted(db)).toHaveLength(0);
      active(db, [E(12500)], L + 3200);
      expect(memecoin(db, 'M1').tier).toBe('asteroid');
      expect(demoted(db).map((e) => e.at)).toEqual([L + 3200]);
    });

    it('a recovery resets the clock: the next drop is dated afresh', () => {
      const db = openDb(':memory:');
      ingestPools(db, [D(52000, 6000)], { now: T - 100, sweep: 'partial' });
      active(db, [D(12000)], T);
      expect(memecoin(db, 'M1')).toMatchObject({ low_liquidity_streak: 1, last_check_sweep: T });
      active(db, [D(30000)], T + 600);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0 });
      active(db, [D(12000)], T + 2000);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T + 2000 });
      active(db, [D(12000)], T + 2500);
      expect(memecoin(db, 'M1').tier).toBe('moon');
      active(db, [D(12000)], T + 3200);
      expect(memecoin(db, 'M1').tier).toBe('asteroid');
      expect(demoted(db).map((e) => e.at)).toEqual([T + 3200]);
    });

    it('a recovery seen by a partial call also resets the streak', () => {
      const db = openDb(':memory:');
      ingestPools(db, [D(52000, 6000)], { now: T - 100, sweep: 'partial' });
      active(db, [D(12000)], T);
      ingestPools(db, [D(30000)], { now: T + 600, sweep: 'partial' });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0 });
    });

    it('a deepest pool whose read time is older than the drop never confirms it', () => {
      const db = openDb(':memory:');
      ingestPools(db, [D(52000, 6000), E(12500)], { now: T - 5000, sweep: 'partial' });
      active(db, [D(12000)], T);
      active(db, [D(11000)], T + 1300);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      expect(demoted(db)).toHaveLength(0);
    });

    it('a single-pool moon read low at T and again at T+1,800 is demoted at T+1,800', () => {
      const db = openDb(':memory:');
      ingestPools(db, [D(52000, 6000)], { now: T - 100, sweep: 'partial' });
      active(db, [D(12000)], T);
      active(db, [D(12000)], T + 1800);
      expect(demoted(db).map((e) => e.at)).toEqual([T + 1800]);
      expect(JSON.parse(demoted(db)[0]!.detail_json)).toEqual({ liquidityUsd: 12000, threshold: 15000, checks: 2 });
    });

    it('a single-pool moon read low at T and again at T+600 is not demoted', () => {
      const db = openDb(':memory:');
      ingestPools(db, [D(52000, 6000)], { now: T - 100, sweep: 'partial' });
      active(db, [D(12000)], T);
      active(db, [D(12000)], T + 600);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T });
      expect(demoted(db)).toHaveLength(0);
    });

    it('a first low observation on a partial call does not start the clock', () => {
      const db = openDb(':memory:');
      ingestPools(db, [D(52000, 6000)], { now: T - 100, sweep: 'partial' });
      ingestPools(db, [D(12000)], { now: T, sweep: 'partial' });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0, last_check_sweep: null });
      active(db, [D(12000)], T + 100);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T + 100 });
    });
  });

  it('requires sweepStartedAt for active and full ingests', () => {
    const db = openDb(':memory:');
    expect(() => ingestPools(db, [pool()], { now: T, sweep: 'active' })).toThrow(/sweepStartedAt/);
    expect(() => ingestPools(db, [pool()], { now: T, sweep: 'full' })).toThrow(/sweepStartedAt/);
    expect(count(db, 'pools')).toBe(0);
  });

  it('zeroes only pools not refreshed since the sweep began, and only when complete', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ address: 'OLD', baseMint: 'M1', volume24hUsd: 40 })], { now: T - 1000, sweep: 'partial' });
    // sweep starts at T; pool A is refreshed by a partial call during it and is not in `seen`
    ingestPools(db, [pool({ address: 'A', baseMint: 'M2', volume24hUsd: 900 })], { now: T + 5, sweep: 'partial' });
    const vol = (a: string) => (db.prepare('select volume_24h_usd v from pools where address = ?').get(a) as { v: number }).v;
    finishSweep(db, { now: T + 10, sweep: 'active', seen: new Set(), sweepStartedAt: T, complete: false });
    expect(vol('OLD')).toBe(40);
    expect(vol('A')).toBe(900);
    // a complete sweep with no previous complete sweep to compare with zeroes nothing
    finishSweep(db, { now: T + 10, sweep: 'active', seen: new Set(), sweepStartedAt: T, complete: true });
    expect(vol('OLD')).toBe(40);
    // the previous complete sweep began at T: OLD was not refreshed since, A was
    finishSweep(db, { now: T + 10, sweep: 'active', seen: new Set(), sweepStartedAt: T + 8, complete: true, zeroOlderThan: T });
    expect(vol('A')).toBe(900);
    expect(vol('OLD')).toBe(0);
  });

  it('two readings 300 s apart count one demotion check, 1,800 s apart demote', () => {
    const db = openDb(':memory:');
    lowMoon(db);
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 101, sweep: 'active', sweepStartedAt: T + 100 });
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 401, sweep: 'full', sweepStartedAt: T + 400 });
    expect(readAt(db, 'P1')).toBe(T + 401);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T + 101 });
    ingestPools(db, [pool({ liquidityUsd: 12000 })], { now: T + 1901, sweep: 'active', sweepStartedAt: T + 1900 });
    expect(memecoin(db, 'M1').tier).toBe('asteroid');
  });

  it('still runs the fade check when the sweep is incomplete', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 0 })], { now: T, sweep: 'partial' }); // dust
    const r = finishSweep(db, { now: T + 31 * DAY, sweep: 'active', seen: new Set(), sweepStartedAt: T + 31 * DAY - 5, complete: false });
    expect(r.events).toBe(1);
    expect(memecoin(db, 'M1').tier).toBe('faded');
  });
});

describe('the product wait before a moon is demoted', () => {
  const active = (db: Db, liquidityUsd: number, now: number, volume24hUsd = 50) =>
    ingestPools(db, [pool({ liquidityUsd, volume24hUsd })], { now, sweep: 'active', sweepStartedAt: now });
  const withProductGap = (run: () => void) => {
    GAP.value = PRODUCT_GAP;
    try { run(); } finally { GAP.value = 1200; }
  };

  it('is 24 hours', () => expect(PRODUCT_GAP).toBe(24 * 3600));

  it('a moon low for 23 hours 59 minutes stays a moon, and is demoted by a reading at 24 hours', () => withProductGap(() => {
    const db = openDb(':memory:');
    active(db, 60000, T, 6000);
    expect(memecoin(db, 'M1').tier).toBe('moon');
    active(db, 14000, T + 100);
    active(db, 14000, T + 100 + DAY - 60);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T + 100 });
    active(db, 14000, T + 100 + DAY);
    expect(memecoin(db, 'M1').tier).not.toBe('moon');
    const demoted = events(db).filter((e) => e.kind === 'demoted');
    expect(demoted.map((e) => e.at)).toEqual([T + 100 + DAY]);
    expect(JSON.parse(demoted[0]!.detail_json)).toEqual({ liquidityUsd: 14000, threshold: 15000, checks: 2 });
  }));

  it('a recovery to the demotion bar inside the 24 hours starts the wait again', () => withProductGap(() => {
    const db = openDb(':memory:');
    active(db, 60000, T, 6000);
    active(db, 14000, T + 100);
    active(db, 15000, T + 12 * 3600);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0 });
    active(db, 14000, T + 13 * 3600);
    active(db, 14000, T + 100 + DAY);
    expect(memecoin(db, 'M1').tier).toBe('moon');
    active(db, 14000, T + 13 * 3600 + DAY);
    expect(memecoin(db, 'M1').tier).not.toBe('moon');
  }));

  it('a memecoin between the two bars that was never a moon is not one', () => withProductGap(() => {
    const db = openDb(':memory:');
    active(db, 24999, T, 6000);
    expect(memecoin(db, 'M1').tier).toBe('asteroid');
  }));
});

describe('what cannot be a memecoin', () => {
  const USDC = BASE_CURRENCIES.find((c) => c.symbol === 'USDC')!.mint;
  const stockToken = (db: Db, mint: string, companyId = 'tesla') =>
    db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values (?, ?, 'tid', 'X')").run(mint, companyId);

  it('canBeMemecoin is false for a base currency and for a listed stock token, true otherwise', () => {
    const db = openDb(':memory:');
    stockToken(db, 'STOCK1');
    expect(canBeMemecoin(db, USDC)).toBe(false);
    expect(canBeMemecoin(db, 'STOCK1')).toBe(false);
    expect(canBeMemecoin(db, 'M1')).toBe(true);
  });

  it('a token the owner excluded is never a memecoin: its pool is not stored, its neighbours are', () => {
    const ANT = EXCLUDED_TOKENS.find((t) => t.symbol === 'ANT')!.mint;
    const db = openDb(':memory:');
    expect(canBeMemecoin(db, ANT)).toBe(false);
    const r = ingestPools(
      db,
      [pool({ address: 'PA', baseMint: 'M1' }), pool({ address: 'PX', baseMint: ANT, liquidityUsd: 900000, volume24hUsd: 90000 })],
      { now: T, sweep: 'active', sweepStartedAt: T },
    );
    expect(r.newMemecoins).toBe(1);
    expect((db.prepare('select address from pools order by address').all() as Array<{ address: string }>).map((p) => p.address)).toEqual(['PA']);
    expect(memecoin(db, ANT)).toBeUndefined();
  });

  it('a pool whose base token is a listed stock token is not stored and makes no memecoin', () => {
    const db = openDb(':memory:');
    stockToken(db, 'STOCK1', 'nvidia');
    const r = ingestPools(db, [pool({ address: 'PS', baseMint: 'STOCK1', liquidityUsd: 90000, volume24hUsd: 9000 })], { now: T, sweep: 'partial' });
    expect(r).toEqual({ newPools: 0, newMemecoins: 0, events: 0 });
    for (const t of ['pools', 'memecoins', 'events', 'observations', 'companies'] as const) expect(count(db, t)).toBe(0);
  });

  it('a pool whose base token is USDC is not stored; its neighbours on the page are', () => {
    const db = openDb(':memory:');
    const r = ingestPools(
      db,
      [
        pool({ address: 'PA', baseMint: 'M1' }),
        pool({ address: 'PU', baseMint: USDC, quoteMint: 'Q2' }),
        pool({ address: 'PB', baseMint: 'M2' }),
      ],
      { now: T, sweep: 'active', sweepStartedAt: T },
    );
    expect(r.newPools).toBe(2);
    expect(r.newMemecoins).toBe(2);
    expect((db.prepare('select address from pools order by address').all() as Array<{ address: string }>).map((p) => p.address)).toEqual(['PA', 'PB']);
    expect(memecoin(db, USDC)).toBeUndefined();
    // the skipped row's quote token gets no stand-in company either
    expect(db.prepare("select 1 from companies where id = 'unlisted:Q2'").get()).toBeUndefined();
  });
});

describe('a moon that stops being read is still judged for silence', () => {
  const SILENT = RULES.moonSilentDays.value;
  const moonAt = (db: Db, at: number) => {
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: at, sweep: 'partial' });
    // the pool stops being read: its volume is gone, so only the stored last-active time can speak for it
    db.prepare("update pools set volume_24h_usd = 0 where address = 'P1'").run();
    expect(memecoin(db, 'M1').tier).toBe('moon');
  };

  it('a moon last active 8 days ago that no pool row refreshed is demoted by the next finishSweep, for silence', () => {
    for (const sweep of ['active', 'full'] as const) {
      const db = openDb(':memory:');
      moonAt(db, T - (SILENT + 1) * DAY);
      const r = finishSweep(db, { now: T, sweep, seen: new Set(['P1']), sweepStartedAt: T - 10, complete: false });
      expect(r.events).toBe(1);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'dust', tier_since: T });
      const e = events(db).at(-1)!;
      expect(e).toMatchObject({ kind: 'demoted', rule_id: 'moonSilentDays', at: T });
      expect(JSON.parse(e.detail_json)).toEqual({ daysSinceActive: SILENT + 1, threshold: SILENT });
    }
  });

  it('a moon last active 6 days ago is untouched', () => {
    const db = openDb(':memory:');
    moonAt(db, T - (SILENT - 1) * DAY);
    const before = memecoin(db, 'M1');
    const obs = count(db, 'observations');
    const r = finishSweep(db, { now: T, sweep: 'full', seen: new Set(), sweepStartedAt: T - 10, complete: true });
    expect(r.events).toBe(0);
    expect(memecoin(db, 'M1')).toEqual(before);
    expect(count(db, 'observations')).toBe(obs);
  });

  it('a moon that trades is never demoted for silence', () => {
    const db = openDb(':memory:');
    moonAt(db, T - (SILENT + 1) * DAY);
    // a fresh row with volume at the active bar arrives in this sweep
    ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: RULES.activeVolumeUsd.value })], { now: T, sweep: 'full', sweepStartedAt: T - 10 });
    const r = finishSweep(db, { now: T + 1, sweep: 'full', seen: new Set(['P1']), sweepStartedAt: T - 10, complete: true });
    expect(r.events).toBe(0);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', last_active_at: T });
    expect(events(db).some((e) => e.kind === 'demoted')).toBe(false);
  });
});

describe('the wider collection: each listing zeroes only its own pools', () => {
  const wide = (db: Db, rows: PoolRow[], now: number, start = now) =>
    ingestPools(db, rows, { now, sweep: 'wide', sweepStartedAt: start, source: 'wide' });
  const source = (db: Db, address: string) =>
    (db.prepare('select source from pools where address = ?').get(address) as { source: string | null }).source;
  const vol = (db: Db, address: string) =>
    (db.prepare('select volume_24h_usd v from pools where address = ?').get(address) as { v: number }).v;

  it('a pool first stored by the wider pass is marked wide; one the main listing stored first keeps its mark', () => {
    const db = openDb(':memory:');
    wide(db, [pool({ address: 'PW' })], T);
    ingestPools(db, [pool({ address: 'PM', baseMint: 'M2' })], { now: T, sweep: 'partial' });
    expect(source(db, 'PW')).toBe('wide');
    expect(source(db, 'PM')).toBeNull();
    ingestPools(db, [pool({ address: 'PW' })], { now: T + 10, sweep: 'active', sweepStartedAt: T + 10 });
    wide(db, [pool({ address: 'PM', baseMint: 'M2' })], T + 20);
    expect(source(db, 'PW')).toBe('wide');
    expect(source(db, 'PM')).toBeNull();
  });

  it('requires sweepStartedAt for a wider ingest', () => {
    const db = openDb(':memory:');
    expect(() => ingestPools(db, [pool()], { now: T, sweep: 'wide', source: 'wide' })).toThrow(/sweepStartedAt/);
  });

  it('a complete main sweep never zeroes a wide pool', () => {
    const db = openDb(':memory:');
    wide(db, [pool({ address: 'PW', volume24hUsd: 400 })], T - 1000);
    ingestPools(db, [pool({ address: 'PM', baseMint: 'M2', volume24hUsd: 400 })], { now: T - 1000, sweep: 'partial' });
    finishSweep(db, { now: T + 10, sweep: 'active', seen: new Set(), sweepStartedAt: T + 5, complete: true, zeroOlderThan: T });
    expect(vol(db, 'PM')).toBe(0);
    expect(vol(db, 'PW')).toBe(400);
  });

  it('a wider pass zeroes a missed wide pool of a token read to its end, not refreshed since that token\'s previous end; never a main pool', () => {
    const db = openDb(':memory:');
    wide(db, [pool({ address: 'PW', volume24hUsd: 400 })], T - 1000);
    wide(db, [pool({ address: 'PK', baseMint: 'M3', volume24hUsd: 400 })], T + 1);
    ingestPools(db, [pool({ address: 'PM', baseMint: 'M2', volume24hUsd: 400 })], { now: T - 1000, sweep: 'partial' });
    // Q1 read to its end, with no previous end recorded: nothing is zeroed yet
    finishSweep(db, { now: T + 10, sweep: 'wide', seen: new Set(), sweepStartedAt: T, complete: true, wide: { cutoffByMint: new Map(), targets: new Set(['Q1']), gone: new Set() } });
    expect([vol(db, 'PW'), vol(db, 'PK'), vol(db, 'PM')]).toEqual([400, 400, 400]);
    // Q1's previous end began at T: PW was not refreshed since, PK was, PM is the main listing's
    finishSweep(db, { now: T + 20, sweep: 'wide', seen: new Set(), sweepStartedAt: T + 15, complete: true, wide: { cutoffByMint: new Map([['Q1', T]]), targets: new Set(['Q1']), gone: new Set() } });
    expect([vol(db, 'PW'), vol(db, 'PK'), vol(db, 'PM')]).toEqual([0, 400, 400]);
  });

  it('a wide pool of a target that was not read to its end (capped or failed) is not zeroed', () => {
    const db = openDb(':memory:');
    wide(db, [pool({ address: 'PW', volume24hUsd: 400 })], T - 1000);
    finishSweep(db, { now: T + 20, sweep: 'wide', seen: new Set(), sweepStartedAt: T + 15, complete: false, wide: { cutoffByMint: new Map([['Q9', T]]), targets: new Set(['Q1', 'Q9']), untargetedOlderThan: T, gone: new Set() } });
    expect(vol(db, 'PW')).toBe(400);
  });

  it('a wide pool of a token that is no longer a target is zeroed when not refreshed since the previous pass began', () => {
    const db = openDb(':memory:');
    wide(db, [pool({ address: 'PW', volume24hUsd: 400 })], T - 1000);
    wide(db, [pool({ address: 'PK', baseMint: 'M3', volume24hUsd: 400 })], T + 1);
    const w = (untargetedOlderThan?: number) => ({ cutoffByMint: new Map<string, number>(), targets: new Set(['Q7']), gone: new Set<string>(), ...(untargetedOlderThan !== undefined ? { untargetedOlderThan } : {}) });
    finishSweep(db, { now: T + 20, sweep: 'wide', seen: new Set(), sweepStartedAt: T + 15, complete: true, wide: w() });
    expect([vol(db, 'PW'), vol(db, 'PK')]).toEqual([400, 400]);
    finishSweep(db, { now: T + 30, sweep: 'wide', seen: new Set(), sweepStartedAt: T + 25, complete: true, wide: w(T) });
    expect([vol(db, 'PW'), vol(db, 'PK')]).toEqual([0, 400]);
  });

  it('a wide pool the direct refresh asked for and did not get back is zeroed; a main pool never is', () => {
    const db = openDb(':memory:');
    wide(db, [pool({ address: 'PW', volume24hUsd: 400 })], T);
    ingestPools(db, [pool({ address: 'PM', baseMint: 'M2', volume24hUsd: 400 })], { now: T, sweep: 'partial' });
    finishSweep(db, { now: T + 20, sweep: 'wide', seen: new Set(), sweepStartedAt: T + 15, complete: false, wide: { cutoffByMint: new Map(), targets: new Set(['Q1']), gone: new Set(['PW', 'PM']) } });
    expect([vol(db, 'PW'), vol(db, 'PM')]).toEqual([0, 400]);
  });

  it('a memecoin with a main pool and a wide pool against the same company sums both volumes and takes the deeper liquidity', () => {
    const db = openDb(':memory:');
    const tok = db.prepare('insert into company_tokens (mint, company_id, symbol, issuer_name) values (?, ?, ?, ?)');
    tok.run('NVDAx', 'nvidia', 'NVDAx', 'xStocks');
    tok.run('NVDAbp', 'nvidia', 'nvda', 'Backpack Securities');
    ingestPools(db, [pool({ address: 'PM', quoteMint: 'NVDAx', liquidityUsd: 3000, volume24hUsd: 50 })], { now: T, sweep: 'partial' });
    wide(db, [pool({ address: 'PW', quoteMint: 'NVDAbp', liquidityUsd: 9000, volume24hUsd: 70 })], T + 10);
    expect(db.prepare('select company_id, liquidity_usd, volume_24h_usd from memecoins').all()).toEqual([
      { company_id: 'nvidia', liquidity_usd: 9000, volume_24h_usd: 120 },
    ]);
  });

  it('a wider reading can confirm a pending demotion; a partial call cannot', () => {
    const moon = (db: Db) => ingestPools(db, [pool({ liquidityUsd: 52000, volume24hUsd: 6000 })], { now: T, sweep: 'partial' });
    const a = openDb(':memory:');
    moon(a);
    wide(a, [pool({ liquidityUsd: 12000 })], T + 100);
    expect(memecoin(a, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1, last_check_sweep: T + 100 });
    wide(a, [pool({ liquidityUsd: 12000 })], T + 100 + 1200);
    expect(memecoin(a, 'M1').tier).toBe('asteroid');
    expect(events(a).filter((e) => e.kind === 'demoted')).toHaveLength(1);

    const b = openDb(':memory:');
    moon(b);
    wide(b, [pool({ liquidityUsd: 12000 })], T + 100);
    ingestPools(b, [pool({ liquidityUsd: 12000 })], { now: T + 100 + 1200, sweep: 'partial' });
    expect(memecoin(b, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1 });
  });

  it('a moon found only by the wider collection loses the title 7 days after its pool drops out of the listing', () => {
    const SILENT = RULES.moonSilentDays.value;
    const db = openDb(':memory:');
    const PASS = 7200;
    const S1 = T;
    wide(db, [pool({ address: 'PW', liquidityUsd: 52000, volume24hUsd: 6000 })], S1 + 5, S1);
    finishSweep(db, { now: S1 + 10, sweep: 'wide', seen: new Set(['PW']), sweepStartedAt: S1, complete: true });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', last_active_at: S1 + 5 });
    // the pool stops trading and falls out of the listing: two complete passes miss it
    // Q1 is read to its end in every pass; the cut-off is the start of its previous end
    const ended = (prev: number) => ({ cutoffByMint: new Map([['Q1', prev]]), targets: new Set(['Q1']), gone: new Set<string>() });
    const S2 = S1 + PASS;
    finishSweep(db, { now: S2 + 10, sweep: 'wide', seen: new Set(), sweepStartedAt: S2, complete: true, wide: ended(S1) });
    expect(vol(db, 'PW')).toBe(6000);
    const S3 = S2 + PASS;
    finishSweep(db, { now: S3 + 10, sweep: 'wide', seen: new Set(), sweepStartedAt: S3, complete: true, wide: ended(S2) });
    expect(vol(db, 'PW')).toBe(0);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', last_active_at: S1 + 5 });
    // a quiet week later, the next pass demotes it for silence
    const later = S1 + 5 + (SILENT + 1) * DAY;
    finishSweep(db, { now: later, sweep: 'wide', seen: new Set(), sweepStartedAt: later - 10, complete: true, wide: ended(S3) });
    expect(memecoin(db, 'M1').tier).not.toBe('moon');
    const e = events(db).filter((x) => x.kind === 'demoted');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ rule_id: 'moonSilentDays', at: later });
  });
});
