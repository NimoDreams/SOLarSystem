import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RULES } from '@solarsystem/shared';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, type CgClient } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { finishSweep, ingestPools } from '../src/ingest.js';
import type { PoolRow } from '../src/megafilter.js';
import { refreshCompanies, refreshMarkets } from '../src/rwa.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
// The demotion mechanics below are written against a short wait so their times stay readable.
// The product wait is pinned in shared/test/rules.test.ts and exercised in ingest.test.ts.
const GAP = RULES.moonDemoteMinGapSec as { value: number };
const PRODUCT_GAP = GAP.value;
beforeAll(() => { GAP.value = 1200; });
afterAll(() => { GAP.value = PRODUCT_GAP; });

const fixture = (n: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'));

interface Fake {
  cg: CgClient;
  calls: string[];
  fail: Set<string>;
  override: Map<string, unknown>;
}
function fake(): Fake {
  const calls: string[] = [];
  const fail = new Set<string>();
  const override = new Map<string, unknown>();
  const cg: CgClient = {
    async get(path, params) {
      calls.push(params?.page ? `${path}?page=${params.page}` : path);
      if (fail.has(path)) throw new Error('boom');
      if (override.has(path)) return path === '/rwas/markets' && params?.page !== 1 ? [] : override.get(path);
      if (path === '/rwas/list') return fixture('rwas-list.json');
      if (path === '/rwas/markets') return params?.page === 1 ? fixture('rwas-markets.json') : [];
      if (path === '/rwas/nvidia') return fixture('rwa-nvidia.json');
      const id = path.slice('/rwas/'.length);
      return { id, symbol: id, name: id, asset_type: 'stock', tokens: [] };
    },
  };
  return { cg, calls, fail, override };
}
const detailCalls = (f: Fake) => f.calls.filter((p) => p.startsWith('/rwas/') && p !== '/rwas/list' && !p.startsWith('/rwas/markets'));
const tokens = (db: Db, id: string) =>
  db.prepare('select * from company_tokens where company_id = ?').all(id) as Array<Record<string, any>>;
const company = (db: Db, id: string) => db.prepare('select * from companies where id = ?').get(id) as Record<string, any>;
const opts = { now: T, full: false, delayMs: 0 };

describe('refreshCompanies abort', () => {
  it('stops between ids with an AbortedError and keeps the progress made', async () => {
    const db = openDb(':memory:');
    const f = fake();
    const ac = new AbortController();
    const inner = f.cg.get.bind(f.cg);
    const cg: CgClient = {
      async get(path, params) {
        const r = await inner(path, params);
        if (path !== '/rwas/list') ac.abort();
        return r;
      },
    };
    await expect(refreshCompanies(cg, db, { ...opts, signal: ac.signal })).rejects.toBeInstanceOf(AbortedError);
    expect((db.prepare('select count(*) n from companies where tokens_fetched_at is not null').get() as { n: number }).n).toBe(1);
    expect((db.prepare('select count(*) n from companies').get() as { n: number }).n).toBe(6);
  });
});

describe('refreshCompanies', () => {
  it('loads the list, fetches details once, and records Solana tokens with issuers', async () => {
    const db = openDb(':memory:');
    const f = fake();
    // the fixture has four tokens with a Solana mint, not two
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 6, solanaTokens: 4 });
    expect(tokens(db, 'nvidia').map((t) => t.issuer_name).sort()).toEqual(['Backpack Securities', 'Ondo Finance', 'Securitize', 'xStocks']);
    expect(f.calls.filter((p) => p.startsWith('/rwas/')).length).toBe(1 + 6);
    expect(company(db, 'nvidia')).toMatchObject({ has_solana: 1, tokens_fetched_at: T, asset_type: 'stock', symbol: 'nvda' });
    expect(company(db, '3m')).toMatchObject({ has_solana: 0, tokens_fetched_at: T });
    const n = f.calls.length;
    await refreshCompanies(f.cg, db, { ...opts, now: T + 1 });
    expect(detailCalls(f).length).toBe(6); // nothing new
    expect(f.calls.length).toBe(n + 1); // only the list
  });

  it('full refetches every detail', async () => {
    const db = openDb(':memory:');
    const f = fake();
    await refreshCompanies(f.cg, db, opts);
    await refreshCompanies(f.cg, db, { ...opts, full: true, now: T + 5 });
    expect(detailCalls(f).length).toBe(12);
    expect(company(db, 'nvidia').tokens_fetched_at).toBe(T + 5);
  });

  it('skips a failing id, leaves it unfetched and carries on', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.fail.add('/rwas/3m');
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 6, solanaTokens: 4 });
    expect(company(db, '3m').tokens_fetched_at).toBeNull();
    expect(company(db, 'nvidia').tokens_fetched_at).toBe(T);
    f.fail.clear();
    await refreshCompanies(f.cg, db, { ...opts, now: T + 1 });
    expect(company(db, '3m').tokens_fetched_at).toBe(T + 1);
  });

  it('lets AccessEndedError propagate', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.cg.get = async () => {
      throw new AccessEndedError('over');
    };
    await expect(refreshCompanies(f.cg, db, opts)).rejects.toBeInstanceOf(AccessEndedError);
  });

  it('replaces a company token set, moves a mint between companies, keeps other fields', async () => {
    const db = openDb(':memory:');
    const f = fake();
    await refreshCompanies(f.cg, db, opts);
    await refreshMarkets(f.cg, db, T);
    const nv = fixture('rwa-nvidia.json');
    nv.tokens = nv.tokens.filter((t: any) => t.id === 'nvidia-xstock');
    f.override.set('/rwas/nvidia', nv);
    // a mint recorded under another company moves to the newer fetch
    db.prepare("update company_tokens set company_id = 'aaon' where mint = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh'").run();
    await refreshCompanies(f.cg, db, { ...opts, full: true, now: T + 9 });
    expect(tokens(db, 'nvidia').map((t) => t.issuer_name)).toEqual(['xStocks']);
    expect(db.prepare('select count(*) n from company_tokens').get()).toEqual({ n: 1 });
    expect(company(db, 'nvidia')).toMatchObject({ price_usd: 149.65, has_solana: 1 });
    expect(company(db, 'aaon').has_solana).toBe(0); // aaon's own detail returned no tokens
  });

  it('never upserts over unlisted companies, and relinks stand-ins whose token is now known', async () => {
    const db = openDb(':memory:');
    const ins = db.prepare("insert into companies (id, symbol, name, unlisted, has_solana) values (?, 'x', 'x', 1, 1)");
    ins.run('unlisted:Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh');
    ins.run('unlisted:OtherMint');
    const f = fake();
    f.override.set('/rwas/list', [{ id: 'unlisted:OtherMint', symbol: 'evil', name: 'evil' }, ...fixture('rwas-list.json')]);
    await refreshCompanies(f.cg, db, opts);
    expect(company(db, 'unlisted:OtherMint')).toMatchObject({ unlisted: 1, symbol: 'x', tokens_fetched_at: null });
    expect(company(db, 'unlisted:Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh')).toBeUndefined(); // relinked into nvidia
  });

  it('skips malformed entries, strips control characters and caps lengths', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.override.set('/rwas/list', [
      null, 5, 'x', {}, { id: 7 }, { id: '' }, { id: 'unlisted:evil', symbol: 's', name: 'n' },
      { id: 'ok', symbol: 'a\u0000b'.repeat(40), name: 'N\u0007ame'.repeat(100), asset_type: 'stock' },
    ]);
    f.override.set('/rwas/ok', {
      tokens: [
        null, { platforms: null }, { platforms: { solana: 5 } }, { platforms: { solana: 'bad mint!' } },
        { id: 't', symbol: 'T', platforms: { solana: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh' }, issuer_details: { id: 'i', name: 'I\u0000ss'.repeat(100) } },
      ],
    });
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 1, solanaTokens: 1 });
    const c = company(db, 'ok');
    expect(c.symbol.length).toBe(24);
    expect(c.name.length).toBe(128);
    expect(c.name + c.symbol).not.toMatch(/[\u0000-\u001f]/);
    expect(tokens(db, 'ok')[0]!.issuer_name.length).toBe(128);
    expect(company(db, 'unlisted:evil')).toBeUndefined();
  });

  it('survives a non-array list', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.override.set('/rwas/list', { nope: true });
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 0, solanaTokens: 0 });
  });

  it('pauses between detail calls using the injected sleep', async () => {
    const db = openDb(':memory:');
    const waits: number[] = [];
    await refreshCompanies(fake().cg, db, { now: T, full: false, sleep: async (ms) => void waits.push(ms) });
    expect(waits.length).toBe(6);
    expect(waits.every((w) => w === 130)).toBe(true);
  });
});

describe('refreshCompanies never detaches a mint that has pools', () => {
  const MX = 'StockMintX' + 'A'.repeat(34);
  const MZ = 'StockMintZ' + 'A'.repeat(34);
  const MEME = 'MemeMint' + 'B'.repeat(35);
  const WEEK = 7 * 86400;

  /** Two companies, x and y; `detail` holds each one's Solana mints and is changed between refreshes. */
  function setup(initial: Record<string, string[]>) {
    const db = openDb(':memory:');
    let detail = initial;
    const cg: CgClient = {
      async get(path) {
        if (path === '/rwas/list') return [{ id: 'x', symbol: 'x', name: 'x' }, { id: 'y', symbol: 'y', name: 'y' }];
        const id = path.slice('/rwas/'.length);
        return { id, tokens: (detail[id] ?? []).map((mint) => ({ id: `${id}-tok`, platforms: { solana: mint } })) };
      },
    };
    const lines: string[] = [];
    const refresh = (next: Record<string, string[]>, now: number) => {
      detail = next;
      return refreshCompanies(cg, db, { now, full: true, delayMs: 0, log: (l) => void lines.push(l) });
    };
    return { db, lines, refresh };
  }
  const row = (liquidityUsd: number, quoteMint = MX, volume24hUsd = 500): PoolRow => ({
    address: 'PoolC', createdAt: T - 3600, dex: 'raydium', baseMint: MEME, baseSymbol: 'MEME', baseName: 'Meme',
    quoteMint, quoteSymbol: 'xX', liquidityUsd, volume24hUsd, priceUsd: 1, change24hPct: null, marketCapUsd: null, fdvUsd: null,
  });
  const owner = (db: Db, mint: string) =>
    (db.prepare('select company_id from company_tokens where mint = ?').get(mint) as { company_id: string } | undefined)?.company_id;
  const kinds = (db: Db, kind: string) => db.prepare('select * from events where kind = ?').all(kind) as Array<Record<string, any>>;

  it('keeps a mint with pools when its company returns an empty list; the original memecoin keeps updating', async () => {
    const { db, lines, refresh } = setup({});
    await refresh({ x: [MX, MZ] }, T);
    ingestPools(db, [row(60000)], { now: T, sweep: 'active', sweepStartedAt: T });
    await refresh({ x: [] }, T + WEEK);
    expect(owner(db, MX)).toBe('x');
    expect(owner(db, MZ)).toBeUndefined(); // no pools: removed
    expect(company(db, 'x').has_solana).toBe(1);
    expect(lines).toEqual([`company x: keeping mint ${MX} (has pools) although the latest list omits it`]);
    ingestPools(db, [row(62000)], { now: T + WEEK + 60, sweep: 'partial' });
    expect(db.prepare('select company_id, liquidity_usd from memecoins').all()).toEqual([{ company_id: 'x', liquidity_usd: 62000 }]);
    expect(db.prepare("select count(*) n from companies where id like 'unlisted:%'").get()).toEqual({ n: 0 });
    expect(kinds(db, 'launch')).toHaveLength(1);
    expect(kinds(db, 'star_to_planet')).toHaveLength(1);
  });

  it('a moon at 60,000 whose company then lists no tokens is still demoted when its liquidity falls to 1,000', async () => {
    const { db, refresh } = setup({});
    await refresh({ x: [MX] }, T);
    ingestPools(db, [row(60000, MX, 6000)], { now: T, sweep: 'active', sweepStartedAt: T });
    expect(db.prepare('select tier from memecoins').get()).toEqual({ tier: 'moon' });
    await refresh({ x: [] }, T + WEEK);
    for (let i = 1; i <= 3; i++) {
      const t = T + WEEK + i * 1800;
      ingestPools(db, [row(1000)], { now: t, sweep: 'active', sweepStartedAt: t });
      finishSweep(db, { now: t, sweep: 'active', seen: new Set(['PoolC']), sweepStartedAt: t, complete: true });
    }
    const coins = db.prepare('select company_id, tier from memecoins').all() as Array<{ company_id: string; tier: string }>;
    expect(coins).toHaveLength(1);
    expect(coins[0]!.company_id).toBe('x');
    expect(coins[0]!.tier).not.toBe('moon');
    expect(kinds(db, 'demoted')).toHaveLength(1);
    expect(kinds(db, 'launch')).toHaveLength(1);
    expect(kinds(db, 'star_to_planet')).toHaveLength(1);
  });

  it('does not move a mint with pools to another company that lists it', async () => {
    const { db, lines, refresh } = setup({});
    await refresh({ x: [MX] }, T);
    ingestPools(db, [row(3000)], { now: T, sweep: 'partial' });
    await refresh({ x: [MX], y: [MX] }, T + WEEK);
    expect(owner(db, MX)).toBe('x');
    expect(tokens(db, 'y')).toEqual([]);
    expect(company(db, 'y').has_solana).toBe(0);
    expect(company(db, 'x').has_solana).toBe(1);
    expect(lines).toEqual([`company y: mint ${MX} already belongs to x and has pools; not moved`]);
  });

  it('logs both lines when the mint with pools leaves its company for another', async () => {
    const { db, lines, refresh } = setup({});
    await refresh({ x: [MX] }, T);
    ingestPools(db, [row(3000)], { now: T, sweep: 'partial' });
    await refresh({ x: [], y: [MX] }, T + WEEK);
    expect(owner(db, MX)).toBe('x');
    expect(lines).toEqual([
      `company x: keeping mint ${MX} (has pools) although the latest list omits it`,
      `company y: mint ${MX} already belongs to x and has pools; not moved`,
    ]);
  });

  it('still moves a mint without pools to the company that lists it', async () => {
    const { db, lines, refresh } = setup({});
    await refresh({ x: [MX] }, T);
    ingestPools(db, [row(3000, MZ)], { now: T, sweep: 'partial' }); // a pool on another mint does not count
    await refresh({ x: [MX], y: [MX] }, T + WEEK);
    expect(owner(db, MX)).toBe('y');
    expect(company(db, 'y').has_solana).toBe(1);
    expect(lines).toEqual([]);
  });

  it('removes a mint without pools that drops out of the list, and has_solana follows', async () => {
    const { db, lines, refresh } = setup({});
    await refresh({ x: [MX] }, T);
    expect(company(db, 'x').has_solana).toBe(1);
    await refresh({ x: [] }, T + WEEK);
    expect(owner(db, MX)).toBeUndefined();
    expect(company(db, 'x').has_solana).toBe(0);
    expect(lines).toEqual([]);
  });
});

describe('refreshMarkets', () => {
  const seed = (db: Db, ids: string[]) => {
    for (const id of ids) db.prepare('insert into companies (id, symbol, name) values (?, ?, ?)').run(id, id, id);
  };
  const ids = ['gold', 'nvidia', 'circle-internet-group', 'spacex', 'alphabet-class-a'];

  it('updates price, cap and volume, stops at the first empty page', async () => {
    const db = openDb(':memory:');
    const f = fake();
    seed(db, ids);
    expect(await refreshMarkets(f.cg, db, T)).toBe(5);
    expect(company(db, 'nvidia')).toMatchObject({ price_usd: 149.65, market_cap_usd: 413762791, volume_usd: 206464895, markets_updated_at: T });
    expect(f.calls).toEqual(['/rwas/markets?page=1', '/rwas/markets?page=2']);
  });

  it('ignores ids that are not companies', async () => {
    const db = openDb(':memory:');
    seed(db, ['nvidia']);
    expect(await refreshMarkets(fake().cg, db, T)).toBe(1);
    expect(db.prepare('select count(*) n from companies').get()).toEqual({ n: 1 });
  });

  it('leaves missing or non-finite values null, never 0', async () => {
    const db = openDb(':memory:');
    const f = fake();
    seed(db, ['a', 'b', 'c']);
    f.override.set('/rwas/markets', [
      { id: 'a', tokenized_market_data: null },
      { id: 'b', tokenized_market_data: { current_price: 'x', market_cap: null, total_volume: 12 } },
      { id: 'c' },
      null,
      { id: 5 },
    ]);
    expect(await refreshMarkets(f.cg, db, T)).toBe(3);
    expect(company(db, 'a')).toMatchObject({ price_usd: null, market_cap_usd: null, volume_usd: null, markets_updated_at: T });
    expect(company(db, 'b')).toMatchObject({ price_usd: null, market_cap_usd: null, volume_usd: 12 });
    expect(company(db, 'c')).toMatchObject({ price_usd: null });
  });

  it('stores a zero or negative price or market cap as missing, and keeps a zero volume', async () => {
    const db = openDb(':memory:');
    const f = fake();
    seed(db, ['a', 'b', 'c']);
    f.override.set('/rwas/markets', [
      { id: 'a', tokenized_market_data: { current_price: 0, market_cap: -5, total_volume: 0 } },
      { id: 'b', tokenized_market_data: { current_price: -1, market_cap: 0, total_volume: -3 } },
      { id: 'c', tokenized_market_data: { current_price: 0.01, market_cap: 7, total_volume: 2 } },
    ]);
    await refreshMarkets(f.cg, db, T);
    expect(company(db, 'a')).toMatchObject({ price_usd: null, market_cap_usd: null, volume_usd: 0 });
    expect(company(db, 'b')).toMatchObject({ price_usd: null, market_cap_usd: null, volume_usd: null });
    expect(company(db, 'c')).toMatchObject({ price_usd: 0.01, market_cap_usd: 7, volume_usd: 2 });
  });

  it('stops after 40 pages', async () => {
    const db = openDb(':memory:');
    const f = fake();
    seed(db, ['nvidia']);
    f.cg.get = async (_p, params) => {
      f.calls.push(String(params?.page));
      return [fixture('rwas-markets.json')[1]];
    };
    await refreshMarkets(f.cg, db, T);
    expect(f.calls.length).toBe(40);
  });

  it('propagates failures, including AccessEndedError', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.cg.get = async () => {
      throw new AccessEndedError('over');
    };
    await expect(refreshMarkets(f.cg, db, T)).rejects.toBeInstanceOf(AccessEndedError);
  });
});
