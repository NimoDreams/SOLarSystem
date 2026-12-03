import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDb, type Db } from '../src/db.js';
import { finishSweep, ingestPools, relinkUnlisted } from '../src/ingest.js';
import type { PoolRow } from '../src/megafilter.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
const DAY = 86400;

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
    ...o,
  };
}

const events = (db: Db) =>
  db.prepare('select * from events order by id').all() as Array<Record<string, any>>;
const count = (db: Db, table: 'events' | 'observations' | 'pools' | 'memecoins' | 'companies') =>
  (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
const memecoin = (db: Db, mint: string) =>
  db.prepare('select * from memecoins where mint = ?').get(mint) as Record<string, any>;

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
    const r = ingestPools(db, [pool({ liquidityUsd: 26000 })], { now: T + 60, sweep: 'partial' });
    expect(r.events).toBe(1);
    const e = events(db).at(-1)!;
    expect(e).toMatchObject({ kind: 'promoted', at: T + 60, rule_id: 'moonLiquidityUsd' });
    expect(JSON.parse(e.detail_json)).toEqual({ liquidityUsd: 26000, threshold: 25000 });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', tier_since: T + 60 });
  });

  it('does not write a promoted event for a coin first seen as a moon', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ liquidityUsd: 90000 })], { now: T, sweep: 'partial' });
    expect(events(db).map((e) => e.kind)).toEqual(['launch', 'star_to_planet']);
    expect(memecoin(db, 'M1').tier).toBe('moon');
  });

  it('demotes only after two counted checks, and a partial sweep never counts; streak survives reopening', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ingest-'));
    const file = join(dir, 'r.db');
    try {
      let db = openDb(file);
      ingestPools(db, [pool({ liquidityUsd: 26000 })], { now: T, sweep: 'partial' });
      ingestPools(db, [pool({ liquidityUsd: 19000 })], { now: T + 10, sweep: 'partial' });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 0 });
      ingestPools(db, [pool({ liquidityUsd: 19000 })], { now: T + 20, sweep: 'active' });
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'moon', low_liquidity_streak: 1 });
      db.close();
      db = openDb(file);
      expect(memecoin(db, 'M1').low_liquidity_streak).toBe(1);
      const r = ingestPools(db, [pool({ liquidityUsd: 19000 })], { now: T + 30, sweep: 'active' });
      expect(r.events).toBe(1);
      expect(memecoin(db, 'M1')).toMatchObject({ tier: 'asteroid', low_liquidity_streak: 0 });
      const e = events(db).at(-1)!;
      expect(e).toMatchObject({ kind: 'demoted', rule_id: 'moonDemoteLiquidityUsd' });
      expect(JSON.parse(e.detail_json)).toEqual({ liquidityUsd: 19000, threshold: 20000, checks: 2 });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finishSweep(active) zeroes the volume of unseen pools; the memecoin becomes dust with no event', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 40 })], { now: T, sweep: 'partial' });
    expect(memecoin(db, 'M1').tier).toBe('asteroid');
    const r = finishSweep(db, { now: T + 100, sweep: 'active', seen: new Set() });
    expect(r.events).toBe(0);
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'dust', volume_24h_usd: 0 });
    expect(db.prepare("select volume_24h_usd as v from pools where address='P1'").get()).toEqual({ v: 0 });
    expect(count(db, 'events')).toBe(2);
  });

  it('finishSweep(active) leaves seen pools alone; finishSweep(full) does not zero volumes', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 40 })], { now: T, sweep: 'partial' });
    finishSweep(db, { now: T + 100, sweep: 'active', seen: new Set(['P1']) });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'asteroid', volume_24h_usd: 40 });
    finishSweep(db, { now: T + 200, sweep: 'full', seen: new Set() });
    expect(memecoin(db, 'M1')).toMatchObject({ tier: 'asteroid', volume_24h_usd: 40 });
  });

  it('fades dust after 30 days idle and revives it when volume returns', () => {
    const db = openDb(':memory:');
    ingestPools(db, [pool({ volume24hUsd: 40 })], { now: T, sweep: 'partial' });
    finishSweep(db, { now: T + 100, sweep: 'active', seen: new Set() }); // dust, last active T
    let r = finishSweep(db, { now: T + 30 * DAY, sweep: 'full', seen: new Set() });
    expect(r.events).toBe(0);
    expect(memecoin(db, 'M1').tier).toBe('dust');
    r = finishSweep(db, { now: T + 30 * DAY + 1, sweep: 'full', seen: new Set() });
    expect(r.events).toBe(1);
    const f = events(db).at(-1)!;
    expect(f).toMatchObject({ kind: 'faded', rule_id: 'fadeAfterDays', at: T + 30 * DAY + 1 });
    expect(JSON.parse(f.detail_json)).toEqual({ daysSinceActive: 30, threshold: 30 });
    expect(memecoin(db, 'M1').tier).toBe('faded');
    // idempotent: running again writes nothing
    expect(finishSweep(db, { now: T + 30 * DAY + 2, sweep: 'full', seen: new Set() }).events).toBe(0);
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
      const r = ingestPools(db, [pool(), pool({ address: 'P2', createdAt: T - 1200 })], { now: T + 50, sweep: 'full' });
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
    expect(relinkUnlisted(db)).toBe(1);
    expect(memecoin(db, 'M1').company_id).toBe('tesla');
    expect(db.prepare("select count(*) n from companies where id='unlisted:Q1'").get()).toEqual({ n: 0 });
    expect(events(db)).toHaveLength(evBefore);
    expect(events(db).every((e) => e.company_id === 'tesla')).toBe(true);
    expect(count(db, 'observations')).toBe(obsBefore);
    expect(db.prepare("select count(*) n from observations where company_id='tesla'").get()).toEqual({ n: obsBefore });
    expect(relinkUnlisted(db)).toBe(0);
    // later ingestion finds it under the real company and writes no launch
    const r = ingestPools(db, [pool()], { now: T + 100, sweep: 'partial' });
    expect(r.newMemecoins).toBe(0);
    expect(events(db).filter((e) => e.kind === 'launch')).toHaveLength(1);
  });

  it('keeps the real company row and drops the unlisted one with its history on a conflict', () => {
    const db = openDb(':memory:');
    seed(db);
    db.prepare(
      "insert into memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak) values ('M1','tesla','Real','R','d',1,1,1,1,1,'dust',1,0)",
    ).run();
    db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values ('Q1', 'tesla', 'tid', 'TSLAx')").run();
    expect(relinkUnlisted(db)).toBe(0);
    expect(memecoin(db, 'M1')).toMatchObject({ company_id: 'tesla', name: 'Real' });
    expect(count(db, 'memecoins')).toBe(1);
    expect(count(db, 'events')).toBe(0);
    expect(count(db, 'observations')).toBe(0);
    expect(db.prepare("select count(*) n from companies where id='unlisted:Q1'").get()).toEqual({ n: 0 });
  });
});
