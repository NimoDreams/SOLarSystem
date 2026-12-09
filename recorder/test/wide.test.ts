import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BASE_CURRENCIES, EXCLUDED_TOKENS, RULES } from '@solarsystem/shared';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, type CgClient } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { getMeta, getMetaText, setMetaText } from '../src/meta.js';
import { POOLS_PER_CALL } from '../src/onchain.js';
import { SOLANA_MINT } from '../src/rwa.js';
import {
  COLD_NEXT_KEY,
  HOT_NEXT_KEY,
  MAIN_LISTING_MIN_POOLS,
  MOON_REFRESH_MAX_CALLS,
  WIDE_MAX_CALLS_PER_PASS,
  WIDE_MAX_PAGES_PER_TOKEN,
  parseTokenPools,
  wideActive,
  wideTargets,
  wideTiers,
} from '../src/wide.js';

const T = Date.parse('2026-12-05T10:00:00Z') / 1000;
const DAY = 86400;
// base58 has no zero, so a number is written in letters a to j
const letters = (n: number): string => String(n).padStart(6, '0').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
const stock = (n: number): string => `Sk${letters(n)}`.padEnd(40, 'k');
const meme = (s: string): string => `Mm${s}`.padEnd(40, 'm');
const poolAddr = (s: string): string => `Pp${s}`.padEnd(40, 'p');
const USDC = BASE_CURRENCIES.find((c) => c.symbol === 'USDC')!.mint;
const BAR = RULES.activeVolumeUsd.value;

interface Spec {
  address: string;
  base: string;
  quote: string;
  volume?: number | null;
  baseName?: string;
  quoteName?: string;
}

/** A token-pools page body in the shape the endpoint returns. */
function body(specs: Spec[]): unknown {
  const tokens = new Map<string, string>();
  for (const s of specs) {
    tokens.set(s.base, s.baseName ?? `name-${s.base.slice(0, 6)}`);
    tokens.set(s.quote, s.quoteName ?? `name-${s.quote.slice(0, 6)}`);
  }
  return {
    data: specs.map((s) => ({
      id: `solana_${s.address}`,
      type: 'pool',
      attributes: {
        address: s.address,
        name: 'A / B',
        pool_created_at: new Date((T - 600) * 1000).toISOString(),
        reserve_in_usd: '30000',
        volume_usd: { h24: s.volume === null ? null : String(s.volume ?? 6000) },
        base_token_price_usd: '1.5',
        quote_token_price_usd: '0.002',
        price_change_percentage: { h24: '12.5' },
      },
      relationships: {
        base_token: { data: { id: `solana_${s.base}`, type: 'token' } },
        quote_token: { data: { id: `solana_${s.quote}`, type: 'token' } },
        dex: { data: { id: 'raydium', type: 'dex' } },
      },
    })),
    included: [...tokens].map(([m, name]) => ({
      id: `solana_${m}`,
      type: 'token',
      attributes: { address: m, symbol: name.slice(0, 4).toUpperCase(), name },
    })),
  };
}

describe('parseTokenPools', () => {
  const S = stock(1);

  it('a pool listed stock-first becomes a row with the memecoin as base, its own name and price, and no 24h change', () => {
    const { rows, rawCount, lastVolume } = parseTokenPools(
      body([{ address: poolAddr('a'), base: S, quote: meme('a'), baseName: 'Take-Two Stock', quoteName: 'Grand Meme' }]),
      S,
      'TTWO',
    );
    expect(rawCount).toBe(1);
    expect(lastVolume).toBe(6000);
    expect(rows).toEqual([
      {
        address: poolAddr('a'),
        createdAt: T - 600,
        dex: 'raydium',
        baseMint: meme('a'),
        baseSymbol: 'GRAN',
        baseName: 'Grand Meme',
        quoteMint: S,
        quoteSymbol: 'TTWO',
        liquidityUsd: 30000,
        volume24hUsd: 6000,
        priceUsd: 0.002,
        change24hPct: null,
        marketCapUsd: null,
        fdvUsd: null,
      },
    ]);
  });

  it('a pool listed memecoin-first keeps its market cap and FDV; one listing the stock first has neither', () => {
    const withCaps = (b: unknown) => {
      for (const d of (b as { data: Array<{ attributes: object }> }).data) Object.assign(d.attributes, { market_cap_usd: '1234.5', fdv_usd: '99999' });
      return b;
    };
    const first = parseTokenPools(withCaps(body([{ address: poolAddr('b'), base: meme('b'), quote: S, baseName: 'Meme First' }])), S, 'TTWO').rows;
    expect(first[0]).toMatchObject({ marketCapUsd: 1234.5, fdvUsd: 99999 });
    const stockFirst = parseTokenPools(withCaps(body([{ address: poolAddr('c'), base: S, quote: meme('c') }])), S, 'TTWO').rows;
    expect(stockFirst.length).toBeGreaterThan(0);
    expect(stockFirst[0]).toMatchObject({ marketCapUsd: null, fdvUsd: null });
    const unusable = body([{ address: poolAddr('d'), base: meme('d'), quote: S }]);
    for (const d of (unusable as { data: Array<{ attributes: object }> }).data) Object.assign(d.attributes, { market_cap_usd: '0', fdv_usd: '-5' });
    expect(parseTokenPools(unusable, S, 'TTWO').rows[0]).toMatchObject({ marketCapUsd: null, fdvUsd: null });
  });

  it('a pool listed memecoin-first keeps its 24h change', () => {
    const { rows } = parseTokenPools(body([{ address: poolAddr('b'), base: meme('b'), quote: S, baseName: 'Meme First' }]), S, 'TTWO');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ baseMint: meme('b'), baseName: 'Meme First', quoteMint: S, priceUsd: 1.5, change24hPct: 12.5 });
  });

  it('skips currencies, addresses that are not base58 and pools the stock is not in', () => {
    const { rows, rawCount } = parseTokenPools(
      body([
        { address: poolAddr('c'), base: S, quote: USDC },
        { address: poolAddr('d'), base: 'not/base58', quote: S },
        { address: poolAddr('e'), base: meme('e'), quote: meme('f') },
        { address: 'bad address', base: meme('g'), quote: S },
        { address: poolAddr('h'), base: meme('h'), quote: S },
      ]),
      S,
      'TTWO',
    );
    expect(rawCount).toBe(5);
    expect(rows.map((r) => r.address)).toEqual([poolAddr('h')]);
  });

  it('skips a token the owner excluded, listed either way round', () => {
    const ANT = EXCLUDED_TOKENS.find((t) => t.symbol === 'ANT')!.mint;
    const { rows, rawCount } = parseTokenPools(
      body([
        { address: poolAddr('xa'), base: ANT, quote: S },
        { address: poolAddr('xb'), base: S, quote: ANT },
        { address: poolAddr('xc'), base: meme('xc'), quote: S },
      ]),
      S,
      'TTWO',
    );
    expect(rawCount).toBe(3);
    expect(rows.map((r) => r.address)).toEqual([poolAddr('xc')]);
  });

  it('never throws on a malformed body or item', () => {
    expect(parseTokenPools(null, S, 'X')).toEqual({ rows: [], rawCount: null, lastVolume: null });
    expect(parseTokenPools({ data: 'x' }, S, 'X')).toEqual({ rows: [], rawCount: null, lastVolume: null });
    expect(parseTokenPools({ data: [null, 3, {}] }, S, 'X')).toEqual({ rows: [], rawCount: 3, lastVolume: null });
    const last = parseTokenPools(body([{ address: poolAddr('i'), base: meme('i'), quote: S, volume: null }]), S, 'X');
    expect(last.lastVolume).toBeNull();
  });

  it('reads the fixture: every row has the stock as quote and a memecoin as base', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const json = JSON.parse(readFileSync(resolve(here, 'fixtures', 'token-pools.json'), 'utf8')) as {
      data: Array<{ attributes: { address: string; quote_token_price_usd: string }; relationships: { base_token: { data: { id: string } } } }>;
    };
    const TTWO = 'TTWofwAge91oFhZs7kpQdyrVRkmevgM88xijGvQFbKo';
    const SNDK = 'SNDKbwMUQvZhnLnxLduradgLHG5KrPuKwpnrkkGRhfH';
    const stockMint = json.data.some((d) => d.relationships.base_token.data.id === `solana_${SNDK}`) ? SNDK : TTWO;
    const { rows, rawCount } = parseTokenPools(json, stockMint, 'STOCK');
    expect(rawCount).toBe(json.data.length);
    expect(rawCount).toBeLessThanOrEqual(20);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.quoteMint).toBe(stockMint);
      expect(r.baseMint).not.toBe(stockMint);
      expect(BASE_CURRENCIES.some((c) => c.mint === r.baseMint)).toBe(false);
    }
    // the fixture holds a pool with the stock first: its row carries the memecoin's price and no 24h change
    const stockFirst = json.data.filter((d) => d.relationships.base_token.data.id === `solana_${stockMint}`);
    expect(stockFirst.length).toBeGreaterThan(0);
    const kept = stockFirst.map((d) => rows.find((r) => r.address === d.attributes.address)).filter((r) => r !== undefined);
    expect(kept.length).toBeGreaterThan(0);
    for (const r of kept) {
      const raw = stockFirst.find((d) => d.attributes.address === r!.address)!;
      expect(r!.priceUsd).toBe(Number(raw.attributes.quote_token_price_usd));
      expect(r!.change24hPct).toBeNull();
    }
  });
});

/** company_tokens and stock_tokens rows: `n` stock tokens with on-chain liquidity, company `c<n>`, symbol `S<n>`. */
function seedStocks(db: Db, ns: number[], liquidity = 1000): void {
  const tok = db.prepare('insert into company_tokens (mint, company_id, symbol) values (?, ?, ?)');
  const st = db.prepare('insert into stock_tokens (mint, liquidity_usd, fetched_at) values (?, ?, 1)');
  for (const n of ns) {
    tok.run(stock(n), `c${n}`, `S${n}`);
    st.run(stock(n), liquidity);
  }
}

describe('wideTargets', () => {
  it('targets are stock tokens with on-chain liquidity that the main listing has not returned as the quote of enough pools', () => {
    const db = openDb(':memory:');
    seedStocks(db, [3, 1, 2, 4, 5, 7]);
    db.prepare('update stock_tokens set liquidity_usd = 0 where mint = ?').run(stock(4));
    db.prepare('update stock_tokens set liquidity_usd = null where mint = ?').run(stock(5));
    db.prepare('insert into company_tokens (mint, company_id, symbol) values (?, ?, ?)').run(stock(6), 'c6', 'S6'); // no on-chain figures
    const pool = db.prepare('insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, source) values (?, ?, ?, 1, 1, ?)');
    // the main listing returns stock 2 as the quote of MAIN_LISTING_MIN_POOLS pools, stock 7 of one fewer
    for (let i = 0; i < MAIN_LISTING_MIN_POOLS; i++) pool.run(poolAddr(`m2${letters(i)}`), meme(`m2${letters(i)}`), stock(2), null);
    for (let i = 0; i < MAIN_LISTING_MIN_POOLS - 1; i++) pool.run(poolAddr(`m7${letters(i)}`), meme(`m7${letters(i)}`), stock(7), null);
    // wider pools never take a token out
    for (let i = 0; i < MAIN_LISTING_MIN_POOLS; i++) pool.run(poolAddr(`w3${letters(i)}`), meme(`w3${letters(i)}`), stock(3), 'wide');
    expect(MAIN_LISTING_MIN_POOLS).toBe(10);
    expect(wideTargets(db)).toEqual([stock(1), stock(3), stock(7)].sort());
  });

  it('a token with a wider pool stays a target whatever its count of main pools, and that pool is not zeroed', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2, 3]);
    const pool = db.prepare('insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, volume_24h_usd, source) values (?, ?, ?, 1, 1, ?, ?)');
    // the main listing returns stocks 1 and 2 as the quote of MAIN_LISTING_MIN_POOLS pools; only stock 1 has a wider pool
    for (const n of [1, 2]) for (let i = 0; i < MAIN_LISTING_MIN_POOLS; i++) pool.run(poolAddr(`m${n}${letters(i)}`), meme(`m${n}${letters(i)}`), stock(n), 100, null);
    const W = poolAddr('wone');
    pool.run(W, meme('wone'), stock(1), 500, 'wide');
    expect(wideTargets(db)).toEqual([stock(1), stock(3)].sort());
    const f = fakeCg((m) => (m === stock(1) ? [{ address: W, base: meme('wone'), quote: m, volume: 500 }] : []));
    for (const at of [T, T + PASS, T + 2 * PASS]) await run(f.cg, db, at);
    expect(new Set(f.calls.map((c) => c.mint))).toEqual(new Set([stock(1), stock(3)]));
    expect(vol(db, W)).toBe(500);
  });
});

interface FakeCg {
  cg: CgClient;
  calls: Array<{ mint: string; page: number }>;
  params: Array<Record<string, string | number> | undefined>;
  multi: string[][];
}
/**
 * A token-pools endpoint whose pages come from `pages` (an Error is thrown), and a pools-multi endpoint answered by
 * `multi` (default: every asked pool, memecoin first, with no volume).
 */
function fakeCg(
  pages: (mint: string, page: number) => Spec[] | Error | unknown,
  onGet?: (mint: string, page: number) => void,
  multi?: (addresses: string[]) => Spec[] | Error | unknown,
): FakeCg {
  const calls: Array<{ mint: string; page: number }> = [];
  const params: Array<Record<string, string | number> | undefined> = [];
  const multiCalls: string[][] = [];
  const cg: CgClient = {
    async get(path, p) {
      const mm = /^\/onchain\/networks\/solana\/pools\/multi\/([^/]+)$/.exec(path);
      if (mm) {
        const addresses = mm[1]!.split(',');
        multiCalls.push(addresses);
        const out = multi ? multi(addresses) : [];
        if (out instanceof Error) throw out;
        return Array.isArray(out) ? body(out as Spec[]) : out;
      }
      const m = /^\/onchain\/networks\/solana\/tokens\/([^/]+)\/pools$/.exec(path);
      if (!m) throw new Error(`unexpected ${path}`);
      const page = Number(p?.page);
      calls.push({ mint: m[1]!, page });
      params.push(p);
      onGet?.(m[1]!, page);
      const out = pages(m[1]!, page);
      if (out instanceof Error) throw out;
      return Array.isArray(out) ? body(out as Spec[]) : out;
    },
  };
  return { cg, calls, params, multi: multiCalls };
}
/** `n` memecoin-first pools for a stock, named by a prefix, all with the same volume. */
const full = (mintOf: string, prefix: string, n: number, volume = 100): Spec[] =>
  Array.from({ length: n }, (_, i) => ({ address: poolAddr(`${prefix}${letters(i)}`), base: meme(`${prefix}${letters(i)}`), quote: mintOf, volume }));

const noSleep = async (): Promise<void> => {};
function run(cg: CgClient, db: Db, at: number, extra: { log?: (l: string) => void; signal?: AbortSignal; sleep?: (ms: number) => Promise<void> } = {}) {
  return wideActive(cg, db, { now: () => at, sleep: noSleep, ...extra });
}
const vol = (db: Db, a: string) => (db.prepare('select volume_24h_usd v from pools where address = ?').get(a) as { v: number } | undefined)?.v;
const ends = (db: Db, m: string) => db.prepare('select last_complete_start l, prev_complete_start p from wide_tokens where mint = ?').get(m);
const tier = (db: Db, m: string) => (db.prepare('select tier from memecoins where mint = ?').get(m) as { tier: string } | undefined)?.tier;
const PASS = 7200;

describe('wideActive', () => {
  it('asks for the traded pools of each target, volume first, with the tokens and the DEX, pausing 150 ms between calls', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2]);
    const f = fakeCg((m) => full(m, m.slice(2, 8), 3));
    const sleeps: number[] = [];
    const r = await run(f.cg, db, T, { sleep: async (ms) => void sleeps.push(ms) });
    expect(r).toEqual({ tokens: 2, ended: 2, pages: 2, refreshCalls: 0, complete: true });
    expect(f.params[0]).toEqual({ include: 'base_token,quote_token,dex', sort: 'h24_volume_usd_desc', page: 1 });
    expect(sleeps).toEqual([150]);
    const stored = db.prepare("select count(*) n from pools where source = 'wide'").get() as { n: number };
    expect(stored.n).toBe(6);
    expect(ends(db, stock(1))).toEqual({ l: T, p: null });
  });

  it('stops a token at the first page that ends under the active bar, and at the page cap', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2]);
    const logs: string[] = [];
    const f = fakeCg((m, page) => {
      if (m === stock(1)) return page === 1 ? full(m, 'a1', 20) : [...full(m, `a${page}`, 19), { address: poolAddr(`z${page}`), base: meme(`z${page}`), quote: m, volume: BAR / 2 }];
      return full(m, `b${letters(page)}`, 20); // stock 2 trades past the cap
    });
    const r = await run(f.cg, db, T, { log: (l) => logs.push(l) });
    expect(f.calls.filter((c) => c.mint === stock(1)).map((c) => c.page)).toEqual([1, 2]);
    expect(f.calls.filter((c) => c.mint === stock(2))).toHaveLength(WIDE_MAX_PAGES_PER_TOKEN);
    expect(r).toEqual({ tokens: 2, ended: 1, pages: 2 + WIDE_MAX_PAGES_PER_TOKEN, refreshCalls: 0, complete: false });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^wideActive: hot 0\/0, cold 2\/2, 1 of 2 tokens read to their end, 12 pages, \d+ pools, 0 refresh calls, incomplete: .*S2/);
    // only the token read to its end records it
    expect(ends(db, stock(1))).toEqual({ l: T, p: null });
    expect(ends(db, stock(2))).toBeUndefined();
    expect(getMeta(db, 'job:wideActive:incomplete')).toBe(1);
  });

  it('a page cap reached on a page that ends under the active bar is still an end', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1]);
    const f = fakeCg((m, page) =>
      page < WIDE_MAX_PAGES_PER_TOKEN ? full(m, `c${letters(page)}`, 20) : [...full(m, 'cend', 19), { address: poolAddr('cz'), base: meme('cz'), quote: m, volume: 0 }],
    );
    expect(await run(f.cg, db, T)).toEqual({ tokens: 1, ended: 1, pages: WIDE_MAX_PAGES_PER_TOKEN, refreshCalls: 0, complete: true });
    expect(getMeta(db, 'job:wideActive:incomplete')).toBe(0);
  });

  it('a page with fewer than 20 rows ends a token, whatever its volume', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1]);
    const f = fakeCg((m, page) => (page === 1 ? full(m, 'd', 20) : full(m, 'e', 19)));
    expect(await run(f.cg, db, T)).toMatchObject({ tokens: 1, ended: 1, pages: 2, complete: true });
  });

  it('a missing volume on the last row means another page', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1]);
    const f = fakeCg((m, page) =>
      page === 1 ? [...full(m, 'n', 19, 0), { address: poolAddr('nz'), base: meme('nz'), quote: m, volume: null }] : full(m, 'o', 5, 0),
    );
    await run(f.cg, db, T);
    expect(f.calls.map((c) => c.page)).toEqual([1, 2]);
  });

  it('106 tokens of one page each cost 106 calls', async () => {
    const db = openDb(':memory:');
    seedStocks(db, Array.from({ length: 106 }, (_, i) => i + 1));
    const f = fakeCg((m) => full(m, m.slice(2, 8), 4));
    const logs: string[] = [];
    const r = await run(f.cg, db, T, { log: (l) => logs.push(l) });
    expect(f.calls).toHaveLength(106);
    expect(r).toEqual({ tokens: 106, ended: 106, pages: 106, refreshCalls: 0, complete: true });
    expect(logs).toEqual(['wideActive: hot 0/0, cold 106/106, 106 of 106 tokens read to their end, 106 pages, 424 pools, 0 refresh calls, complete']);
  });

  it(`never makes more than ${WIDE_MAX_CALLS_PER_PASS} calls in a pass, keeping room for the moon refresh, and says so`, async () => {
    expect(WIDE_MAX_CALLS_PER_PASS).toBe(150);
    const db = openDb(':memory:');
    const n = Math.ceil(WIDE_MAX_CALLS_PER_PASS / WIDE_MAX_PAGES_PER_TOKEN) + 5;
    seedStocks(db, Array.from({ length: n }, (_, i) => i + 1));
    const f = fakeCg((m, page) => full(m, `${m.slice(2, 8)}${letters(page)}`, 20));
    const logs: string[] = [];
    const r = await run(f.cg, db, T, { log: (l) => logs.push(l) });
    expect(f.calls).toHaveLength(WIDE_MAX_CALLS_PER_PASS - MOON_REFRESH_MAX_CALLS);
    expect(r.complete).toBe(false);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/incomplete: .*call limit/);
  });

  it('a page with no data array fails that token', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2]);
    const f = fakeCg((m) => (m === stock(1) ? { error: 'oops' } : full(m, 'f', 3)));
    await expect(run(f.cg, db, T)).rejects.toThrow(/no data array/);
    expect(f.calls.map((c) => c.mint)).toEqual([stock(1), stock(2)]);
    expect(vol(db, poolAddr(`f${letters(0)}`))).toBe(100);
    expect(ends(db, stock(1))).toBeUndefined();
    expect(ends(db, stock(2))).toEqual({ l: T, p: null });
  });

  it('one failing token does not stop the pass; two in a row do; the first error is rethrown; the pass is incomplete', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2, 3, 4, 5]);
    const logs: string[] = [];
    const f = fakeCg((m) => (m === stock(2) ? new Error('first') : full(m, m.slice(2, 8), 3)));
    await expect(run(f.cg, db, T, { log: (l) => logs.push(l) })).rejects.toThrow('first');
    expect(f.calls.map((c) => c.mint)).toEqual([1, 2, 3, 4, 5].map(stock));
    expect(logs[0]).toMatch(/^wideActive: hot 0\/0, cold 5\/5, 4 of 5 tokens read to their end.*incomplete/);
    expect(ends(db, stock(2))).toBeUndefined();
    expect(getMeta(db, 'job:wideActive:incomplete')).toBe(1);

    // stocks 1, 3, 4 and 5 now hold traded wider pools: they are hot and read before stock 2
    const g = fakeCg((m) => (m === stock(3) ? new Error('first') : m === stock(4) ? new Error('second') : full(m, m.slice(2, 8), 3)));
    await expect(run(g.cg, db, T + 1)).rejects.toThrow('first');
    expect(g.calls.map((c) => c.mint)).toEqual([1, 3, 4].map(stock));
    expect(getMeta(db, 'job:wideActive:incomplete')).toBe(2);
  });

  /** Two passes that read stock 1 to its end: the first stores a wide pool, the second misses it. */
  async function armed(db: Db): Promise<string> {
    seedStocks(db, [1]);
    const kept = poolAddr('keep');
    const f = fakeCg((m) => [{ address: kept, base: meme('keep'), quote: m, volume: 500 }]);
    await run(f.cg, db, T - 3 * DAY);
    const g = fakeCg(() => []);
    await run(g.cg, db, T - 2 * DAY);
    expect(vol(db, kept)).toBe(500);
    expect(ends(db, stock(1))).toEqual({ l: T - 2 * DAY, p: T - 3 * DAY });
    return kept;
  }

  it('zeroes a wide pool missed by two reads of its token to their end', async () => {
    const db = openDb(':memory:');
    const kept = await armed(db);
    await run(fakeCg(() => []).cg, db, T);
    expect(vol(db, kept)).toBe(0);
  });

  it('an access refusal or an abort stops at once and zeroes nothing', async () => {
    for (const how of ['refused', 'aborted'] as const) {
      const db = openDb(':memory:');
      const kept = await armed(db);
      seedStocks(db, [2]);
      const before = getMeta(db, 'wideActive:prev_complete_start');
      const ac = new AbortController();
      const f = fakeCg(
        () => [],
        () => {
          if (how === 'refused') throw new AccessEndedError('refused');
          ac.abort();
          throw new AbortedError();
        },
      );
      await expect(run(f.cg, db, T, { signal: ac.signal })).rejects.toBeInstanceOf(how === 'refused' ? AccessEndedError : AbortedError);
      expect(f.calls).toHaveLength(1);
      expect(f.multi).toHaveLength(0);
      expect(vol(db, kept)).toBe(500);
      expect(getMeta(db, 'wideActive:prev_complete_start')).toBe(before);
      expect(ends(db, stock(1))).toEqual({ l: T - 2 * DAY, p: T - 3 * DAY });
    }
  });

  it('an abort between calls stops before the next one', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2]);
    const ac = new AbortController();
    const f = fakeCg((m) => full(m, m.slice(2, 8), 2), () => ac.abort());
    await expect(run(f.cg, db, T, { signal: ac.signal })).rejects.toBeInstanceOf(AbortedError);
    expect(f.calls).toHaveLength(1);
  });

  it('a pass with no target zeroes nothing and moves no key', async () => {
    const db = openDb(':memory:');
    const kept = await armed(db);
    db.prepare('update stock_tokens set liquidity_usd = 0').run();
    const before = getMeta(db, 'wideActive:prev_complete_start');
    for (const at of [T, T + PASS, T + 2 * PASS]) expect(await run(fakeCg(() => []).cg, db, at)).toMatchObject({ tokens: 0, complete: true });
    expect(vol(db, kept)).toBe(500);
    expect(getMeta(db, 'wideActive:prev_complete_start')).toBe(before);
  });

  it('zeroes a wide pool of a token that is no longer a target, once a second pass with targets has gone by', async () => {
    const db = openDb(':memory:');
    const kept = await armed(db); // passes at T - 3 days and T - 2 days
    seedStocks(db, [2]);
    db.prepare('update stock_tokens set liquidity_usd = 0 where mint = ?').run(stock(1));
    await run(fakeCg(() => []).cg, db, T - 1 * DAY);
    expect(vol(db, kept)).toBe(0); // not refreshed since the pass at T - 2 days began
  });

  it('stores a stock-first pool against the stock\'s company, and leaves out a listed stock token on the other side', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2]);
    db.prepare("update company_tokens set symbol = null where mint = ?").run(stock(2));
    db.prepare("insert into companies (id, symbol, name) values ('c2', 'TWO', 'Two Inc')").run();
    const f = fakeCg((m) =>
      m === stock(1)
        ? [
            { address: poolAddr('sf'), base: m, quote: meme('sf'), baseName: 'Stock', quoteName: 'Gta Meme' },
            { address: poolAddr('ss'), base: m, quote: stock(2) }, // a stock token against another: neither is a memecoin
          ]
        : [{ address: poolAddr('t2'), base: meme('t2'), quote: m }],
    );
    await run(f.cg, db, T);
    expect(db.prepare('select address, base_mint, quote_mint, source from pools order by address').all()).toEqual([
      { address: poolAddr('sf'), base_mint: meme('sf'), quote_mint: stock(1), source: 'wide' },
      { address: poolAddr('t2'), base_mint: meme('t2'), quote_mint: stock(2), source: 'wide' },
    ]);
    expect(db.prepare('select mint, company_id, name, price_usd from memecoins order by mint').all()).toEqual([
      { mint: meme('sf'), company_id: 'c1', name: 'Gta Meme', price_usd: 0.002 },
      { mint: meme('t2'), company_id: 'c2', name: expect.any(String), price_usd: 1.5 },
    ]);
  });
});

describe('wideActive: a token that never ends cannot hold the others back', () => {
  const MOON = poolAddr('moon');
  const capped = (m: string, page: number): Spec[] => full(m, `b${letters(page)}`, 20);
  /** Stock 1 behaves as `s1`; stock 2 lists its moon pool only while `listed`. The direct refresh finds the moon pool without volume. */
  function cgFor(s1: (m: string, page: number) => Spec[] | Error, listed: () => boolean) {
    return fakeCg(
      (m, page) => (m === stock(1) ? s1(m, page) : listed() ? [{ address: MOON, base: meme('moon'), quote: m, volume: 6000 }] : []),
      undefined,
      (addresses) => addresses.filter((a) => a === MOON).map((a) => ({ address: a, base: meme('moon'), quote: stock(2), volume: 0 })),
    );
  }

  for (const [name, s1] of [
    ['always capped while trading', capped],
    ['failing every pass', () => new Error('stock 1 down')],
  ] as const) {
    it(`a moon whose pool stops being listed is refreshed directly and loses the title for silence, stock 1 ${name}`, async () => {
      const SILENT = RULES.moonSilentDays.value;
      const db = openDb(':memory:');
      seedStocks(db, [1, 2]);
      let listed = true;
      const f = cgFor(s1 as (m: string, page: number) => Spec[] | Error, () => listed);
      const pass = (at: number) => (name === 'failing every pass' ? expect(run(f.cg, db, at)).rejects.toThrow('stock 1 down') : run(f.cg, db, at));
      await pass(T);
      expect(tier(db, meme('moon'))).toBe('moon');
      expect(f.multi).toHaveLength(0); // seen in the listing: nothing to refresh
      listed = false;
      await pass(T + PASS);
      expect(f.multi).toEqual([[MOON]]);
      expect(vol(db, MOON)).toBe(0); // its real volume, within one pass
      expect(tier(db, meme('moon'))).toBe('moon'); // a quiet day costs nothing
      await pass(T + (SILENT + 1) * DAY);
      expect(tier(db, meme('moon'))).not.toBe('moon');
      const demoted = db.prepare("select rule_id from events where kind = 'demoted' and mint = ?").all(meme('moon'));
      expect(demoted).toEqual([{ rule_id: 'moonSilentDays' }]);
      expect(ends(db, stock(1))).toBeUndefined();
    });
  }

  it('a wide pool of stock 2 that drops out is zeroed after two reads of stock 2 to their end, though stock 1 never ends', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2]);
    const P = poolAddr('drop');
    let listed = true;
    const f = fakeCg((m, page) => (m === stock(1) ? capped(m, page) : listed ? [{ address: P, base: meme('drop'), quote: m, volume: 100 }] : []));
    await run(f.cg, db, T);
    listed = false;
    await run(f.cg, db, T + PASS);
    expect(vol(db, P)).toBe(100);
    await run(f.cg, db, T + 2 * PASS);
    expect(vol(db, P)).toBe(0);
    expect(tier(db, meme('drop'))).not.toBe('moon');
  });

  it('a wide pool of a capped token is not zeroed by the listing rule', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1]);
    let n = 0;
    // the first pass lists pool "first"; later passes list other pools, always to the cap
    const f = fakeCg((m, page) => (n === 0 && page === 1 ? [{ address: poolAddr('first'), base: meme('first'), quote: m, volume: 100 }, ...full(m, 'g', 19)] : capped(m, page)));
    for (const at of [T, T + PASS, T + 2 * PASS, T + 3 * PASS]) {
      await run(f.cg, db, at);
      n++;
    }
    expect(vol(db, poolAddr('first'))).toBe(100);
  });

  it('the direct refresh asks at most 40 valid addresses a call and at most 3 calls, zeroes a pool it does not get back, and says what is left', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1]);
    const ins = db.prepare("insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, volume_24h_usd, liquidity_usd, source) values (?, ?, ?, 1, 1, 6000, 30000, 'wide')");
    const moon = db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values (?, 'c1', 'moon', 1)");
    const total = POOLS_PER_CALL * MOON_REFRESH_MAX_CALLS + 10;
    for (let i = 0; i < total; i++) {
      ins.run(poolAddr(`r${letters(i)}`), meme(`r${letters(i)}`), stock(1));
      moon.run(meme(`r${letters(i)}`));
    }
    ins.run('bad/address', meme('bad'), stock(1));
    moon.run(meme('bad'));
    const missing = poolAddr(`r${letters(0)}`);
    const logs: string[] = [];
    const f = fakeCg(
      () => [],
      undefined,
      (addresses) => addresses.filter((a) => a !== missing).map((a) => ({ address: a, base: meme(a.slice(2, 9)), quote: stock(1), volume: 0 })),
    );
    const r = await run(f.cg, db, T, { log: (l) => logs.push(l) });
    expect(f.multi).toHaveLength(MOON_REFRESH_MAX_CALLS);
    for (const batch of f.multi) {
      expect(batch.length).toBeLessThanOrEqual(POOLS_PER_CALL);
      for (const a of batch) expect(SOLANA_MINT.test(a)).toBe(true);
    }
    expect(r.refreshCalls).toBe(MOON_REFRESH_MAX_CALLS);
    expect(vol(db, missing)).toBe(0);
    expect(vol(db, poolAddr(`r${letters(1)}`))).toBe(0);
    expect(vol(db, poolAddr(`r${letters(total - 1)}`))).toBe(6000); // left for a later pass
    expect(logs[0]).toMatch(/10 moon pools left for the next pass/);
  });

  it('a stored moon of a token the owner excluded neither makes its stock hot nor is refreshed directly', async () => {
    const ANT = EXCLUDED_TOKENS.find((t) => t.symbol === 'ANT')!.mint;
    const db = openDb(':memory:');
    seedStocks(db, [1]);
    db.prepare("insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, volume_24h_usd, source) values (?, ?, ?, 1, 1, 9000, 'wide')").run(poolAddr('ant'), ANT, stock(1));
    db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values (?, 'c1', 'moon', 1)").run(ANT);
    expect(wideTiers(db)).toEqual({ hot: [], cold: [stock(1)] });
    const f = fakeCg(() => []);
    await run(f.cg, db, T);
    expect(f.multi).toHaveLength(0);
  });

  it('a failed direct refresh does not undo the token reads; the pass rethrows its first error at the end', async () => {
    const db = openDb(':memory:');
    seedStocks(db, [1]);
    db.prepare("insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, volume_24h_usd, source) values (?, ?, ?, 1, 1, 6000, 'wide')").run(poolAddr('mx'), meme('mx'), stock(1));
    db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values (?, 'c1', 'moon', 1)").run(meme('mx'));
    const f = fakeCg((m) => [{ address: poolAddr('new'), base: meme('new'), quote: m }], undefined, () => new Error('multi down'));
    await expect(run(f.cg, db, T)).rejects.toThrow('multi down');
    expect(vol(db, poolAddr('new'))).toBe(6000);
    expect(vol(db, poolAddr('mx'))).toBe(6000);
    expect(ends(db, stock(1))).toEqual({ l: T, p: null });
  });
});

describe('wideActive: tokens known to trade are read every pass, the others in turn', () => {
  const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const hotPool = (m: string): string => poolAddr(`h${m.slice(2, 8)}`);
  /** A stored wider pool at the active bar: it makes its stock token hot. */
  function markHot(db: Db, m: string): void {
    db.prepare("insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, volume_24h_usd, source) values (?, ?, ?, 1, ?, ?, 'wide')").run(
      hotPool(m),
      meme(`h${m.slice(2, 8)}`),
      m,
      T - 60,
      Math.max(BAR, 100),
    );
  }
  /** One page per token: a hot token lists its traded pool again, a cold one nothing. */
  const onePage = (hot: Set<string>) => (m: string): Spec[] => (hot.has(m) ? [{ address: hotPool(m), base: meme(`h${m.slice(2, 8)}`), quote: m, volume: 100 }] : []);
  const callsOf = (f: FakeCg, from: { calls: number; multi: number }): number => f.calls.length - from.calls + f.multi.length - from.multi;

  it('a token is hot when a wider pool of it trades at the active bar or its memecoin is a moon; cold otherwise', () => {
    const db = openDb(':memory:');
    seedStocks(db, [1, 2, 3, 4]);
    markHot(db, stock(1));
    const ins = db.prepare("insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, volume_24h_usd, source) values (?, ?, ?, 1, 1, ?, ?)");
    ins.run(poolAddr('moonish'), meme('moonish'), stock(2), 0, 'wide');
    db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values (?, 'c2', 'moon', 1)").run(meme('moonish'));
    ins.run(poolAddr('quiet'), meme('quiet'), stock(3), 0, 'wide'); // a wider pool that does not trade
    ins.run(poolAddr('mainx'), meme('mainx'), stock(4), 100, null); // a traded pool from the main listing
    expect(wideTiers(db)).toEqual({ hot: [stock(1), stock(2)], cold: [stock(3), stock(4)] });
  });

  it('with 80 hot and 150 cold one-page tokens every pass reads all hot ones first, and every cold one is read within 3 passes', async () => {
    expect(WIDE_MAX_CALLS_PER_PASS).toBe(150);
    const db = openDb(':memory:');
    const all = range(1, 230);
    const hot = new Set(all.filter((n) => n <= 160 && n % 2 === 0).map(stock));
    expect(hot.size).toBe(80);
    seedStocks(db, all);
    for (const m of hot) markHot(db, m);
    const f = fakeCg(onePage(hot));
    const coldRead = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const from = { calls: f.calls.length, multi: f.multi.length };
      const logs: string[] = [];
      await run(f.cg, db, T + i * PASS, { log: (l) => logs.push(l) });
      expect(callsOf(f, from)).toBeLessThanOrEqual(WIDE_MAX_CALLS_PER_PASS);
      const read = f.calls.slice(from.calls).map((c) => c.mint);
      expect(new Set(read.slice(0, 80))).toEqual(hot);
      for (const m of read.slice(80)) {
        expect(hot.has(m)).toBe(false);
        coldRead.add(m);
      }
      expect(logs[0]).toMatch(/^wideActive: hot 80\/80, cold 67\/150, 147 of 230 tokens read to their end, 147 pages, /);
      expect(getMetaText(db, HOT_NEXT_KEY)).toBeUndefined(); // read through
      expect(getMetaText(db, COLD_NEXT_KEY)).toBeDefined(); // cut short
    }
    expect(coldRead.size).toBe(150);
  });

  it('with more hot pages than the stop allows, the hot tier rotates too: every hot token is read within 2 passes', async () => {
    const db = openDb(':memory:');
    seedStocks(db, range(1, 25));
    const hotList = range(1, 20).map(stock);
    for (const m of hotList) markHot(db, m);
    // every hot token trades past the page cap: 10 pages each, 200 in all
    const f = fakeCg((m, page) => (hotList.includes(m) ? full(m, `${m.slice(2, 8)}${letters(page)}`, 20) : []));
    const read = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const from = { calls: f.calls.length, multi: f.multi.length };
      await run(f.cg, db, T + i * PASS);
      expect(callsOf(f, from)).toBeLessThanOrEqual(WIDE_MAX_CALLS_PER_PASS);
      for (const c of f.calls.slice(from.calls)) read.add(c.mint);
      // 147 pages: 14 tokens to the cap and the 15th cut short, where the next pass starts
      if (i === 0) expect(getMetaText(db, HOT_NEXT_KEY)).toBe(hotList[14]);
    }
    expect(read).toEqual(new Set(hotList));
  });

  it('a pass with no hot token still reads cold ones; a token that turns hot is read in the next pass', async () => {
    const db = openDb(':memory:');
    const all = range(1, 200);
    seedStocks(db, all);
    const cold = all.map(stock);
    const hot = new Set<string>();
    const f = fakeCg(onePage(hot));
    const logs: string[] = [];
    await run(f.cg, db, T, { log: (l) => logs.push(l) });
    expect(logs[0]).toMatch(/^wideActive: hot 0\/0, cold 147\/200, /);
    expect(f.calls.map((c) => c.mint)).toEqual(cold.slice(0, 147));
    expect(getMetaText(db, COLD_NEXT_KEY)).toBe(cold[147]);
    // cold[120] would wait for the cold tier's turn (this pass reads cold[147..199] and cold[0..92]); found trading, it is hot now
    const turned = cold[120]!;
    hot.add(turned);
    markHot(db, turned);
    const from = f.calls.length;
    await run(f.cg, db, T + PASS, { log: (l) => logs.push(l) });
    const read = f.calls.slice(from).map((c) => c.mint);
    expect(read[0]).toBe(turned);
    expect(read.slice(1)).toEqual([...cold.slice(147), ...cold.slice(0, 93)]);
    expect(logs[1]).toMatch(/^wideActive: hot 1\/1, cold 146\/199, /);
  });

  it('the start keys survive a restart; a stored start no longer in its tier starts at the next token in order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wide-'));
    try {
      const path = join(dir, 'r.db');
      const all = range(1, 200);
      const cold = all.map(stock);
      let db = openDb(path);
      seedStocks(db, all);
      const f = fakeCg(() => []);
      await run(f.cg, db, T);
      expect(getMetaText(db, COLD_NEXT_KEY)).toBe(cold[147]);
      db.close();
      db = openDb(path);
      db.prepare('update stock_tokens set liquidity_usd = 0 where mint = ?').run(cold[147]); // no longer a target
      const from = f.calls.length;
      await run(f.cg, db, T + PASS);
      expect(f.calls[from]!.mint).toBe(cold[148]);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('two failures in a row leave the start keys unchanged', async () => {
    const db = openDb(':memory:');
    seedStocks(db, range(1, 10));
    markHot(db, stock(2));
    setMetaText(db, HOT_NEXT_KEY, stock(2));
    setMetaText(db, COLD_NEXT_KEY, stock(5));
    const f = fakeCg(() => new Error('down'));
    await expect(run(f.cg, db, T)).rejects.toThrow('down');
    expect(f.calls).toHaveLength(2);
    expect(getMetaText(db, HOT_NEXT_KEY)).toBe(stock(2));
    expect(getMetaText(db, COLD_NEXT_KEY)).toBe(stock(5));
  });
});
