import { describe, expect, it } from 'vitest';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, type CgClient } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { dueForDetails, duePools, refreshTokenDetails } from '../src/token-details.js';
import { SCHEDULE } from '@solarsystem/shared';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
// base58 has no zero, so the number is written in letters a to j
const letters = (n: number): string => String(n).padStart(6, '0').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
const mint = (n: number): string => `Mm${letters(n)}`.padEnd(40, 'k');
const pool = (n: number): string => `Pp${letters(n)}`.padEnd(40, 'k');
const unletters = (s: string): number => Number([...s.slice(2, 8)].map((c) => 'abcdefghij'.indexOf(c)).join(''));
const noSleep = async (): Promise<void> => {};

function memecoin(db: Db, n: number, tier: string, o: { company?: string; volume?: number | null } = {}): void {
  db.prepare('insert into memecoins (mint, company_id, tier, tier_since, volume_24h_usd) values (?, ?, ?, 1, ?)').run(mint(n), o.company ?? 'c1', tier, o.volume ?? null);
}
function detailsRow(db: Db, n: number, at: number): void {
  db.prepare('insert into token_details (mint, fetched_at, checked_at) values (?, ?, ?)').run(mint(n), at, at);
}
function poolRow(db: Db, address: string, base: number, quote: string, liquidity: number | null): void {
  db.prepare('insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, liquidity_usd) values (?, ?, ?, 1, 1, ?)').run(address, mint(base), quote, liquidity);
}

describe('dueForDetails', () => {
  it('orders: stale moons, then never-fetched asteroids by volume, then the oldest asteroids', () => {
    const db = openDb(':memory:');
    memecoin(db, 1, 'moon'); detailsRow(db, 1, T - SCHEDULE.moonDetailsSec - 10); // stale moon, newer
    memecoin(db, 2, 'moon'); detailsRow(db, 2, T - SCHEDULE.moonDetailsSec - 500); // stale moon, older
    memecoin(db, 3, 'moon'); detailsRow(db, 3, T - 60); // fresh moon: not due
    memecoin(db, 4, 'moon'); // never fetched moon: first of all
    memecoin(db, 5, 'asteroid', { volume: 10 });
    memecoin(db, 6, 'asteroid', { volume: 900 });
    memecoin(db, 7, 'asteroid', { volume: null });
    memecoin(db, 8, 'asteroid', { volume: 50 });
    memecoin(db, 9, 'asteroid'); detailsRow(db, 9, T - SCHEDULE.asteroidDetailsSec - 5);
    memecoin(db, 10, 'asteroid'); detailsRow(db, 10, T - SCHEDULE.asteroidDetailsSec - 900);
    memecoin(db, 11, 'asteroid'); detailsRow(db, 11, T - 100); // fresh: not due
    expect(dueForDetails(db, T, 100)).toEqual([4, 2, 1, 6, 8, 5, 7, 10, 9].map(mint));
    expect(dueForDetails(db, T, 3)).toEqual([4, 2, 1].map(mint));
  });

  it('never selects dust or faded tokens, and lists a two-company mint once', () => {
    const db = openDb(':memory:');
    memecoin(db, 1, 'dust');
    memecoin(db, 2, 'faded');
    memecoin(db, 3, 'asteroid', { company: 'c1', volume: 5 });
    memecoin(db, 3, 'asteroid', { company: 'c2', volume: 7 });
    memecoin(db, 4, 'moon', { company: 'c1' });
    memecoin(db, 4, 'asteroid', { company: 'c2' });
    expect(dueForDetails(db, T, 100)).toEqual([mint(4), mint(3)]);
  });

  it('selects and orders by checked_at, never by fetched_at', () => {
    const db = openDb(':memory:');
    const put = db.prepare('insert into token_details (mint, fetched_at, checked_at) values (?, ?, ?)');
    memecoin(db, 1, 'asteroid'); put.run(mint(1), T - SCHEDULE.asteroidDetailsSec - 900, T - 60); // values old, checked just now: not due
    memecoin(db, 2, 'asteroid', { volume: 999 }); put.run(mint(2), null, T - SCHEDULE.asteroidDetailsSec - 5); // checked, never read: an old asteroid, not a new one
    memecoin(db, 3, 'asteroid'); put.run(mint(3), T - 10, T - SCHEDULE.asteroidDetailsSec - 50); // checked longer ago: before 2
    memecoin(db, 4, 'asteroid', { volume: 1 }); // never checked
    expect(dueForDetails(db, T, 100)).toEqual([4, 3, 2].map(mint));
  });
});

describe('duePools', () => {
  it('takes the deepest pool of each moon and asteroid, in the same order, skipping dust and fresh rows', () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    memecoin(db, 1, 'asteroid', { volume: 5 });
    memecoin(db, 2, 'moon');
    memecoin(db, 3, 'dust');
    memecoin(db, 4, 'asteroid', { volume: 50 });
    poolRow(db, pool(11), 1, 'QuoteC1', 100);
    poolRow(db, pool(12), 1, 'QuoteC1', 900); // deepest of 1
    poolRow(db, pool(13), 1, 'QuoteC1', null); // missing counts as 0
    poolRow(db, pool(21), 2, 'QuoteC1', 7);
    poolRow(db, pool(22), 2, 'QuoteC1', 7); // tie: the lower address wins
    poolRow(db, pool(31), 3, 'QuoteC1', 7);
    poolRow(db, pool(41), 4, 'QuoteC1', 3);
    poolRow(db, pool(42), 4, 'OtherQuote', 1000); // belongs to another company: not this memecoin's
    // read long ago but checked recently: not due
    db.prepare('insert into pool_details (address, fetched_at, checked_at) values (?, ?, ?)').run(pool(41), T - SCHEDULE.asteroidDetailsSec - 900, T - 10);
    expect(duePools(db, T, 40)).toEqual([pool(21), pool(12)]);
    expect(duePools(db, T, 1)).toEqual([pool(21)]);
    db.prepare('update pool_details set checked_at = ? where address = ?').run(T - SCHEDULE.asteroidDetailsSec - 1, pool(41));
    expect(duePools(db, T, 40)).toEqual([pool(21), pool(12), pool(41)]);
  });

  it('a pool whose quote maps to no company belongs to the unlisted stand-in', () => {
    const db = openDb(':memory:');
    memecoin(db, 1, 'asteroid', { company: 'unlisted:QX' });
    poolRow(db, pool(1), 1, 'QX', 5);
    expect(duePools(db, T, 40)).toEqual([pool(1)]);
  });
});

interface Fake {
  cg: CgClient;
  calls: string[];
}
function fake(o: { info?: (m: string) => unknown; fail?: (path: string) => Error | undefined; pools?: (a: string[]) => unknown[] } = {}): Fake {
  const calls: string[] = [];
  const cg: CgClient = {
    async get(path) {
      calls.push(path);
      const err = o.fail?.(path);
      if (err) throw err;
      if (path.includes('/pools/multi/')) {
        const addrs = path.split('/').pop()!.split(',');
        return { data: (o.pools ? o.pools(addrs) : addrs.map((a) => ({ attributes: { address: a, locked_liquidity_percentage: '100.0' } }))) };
      }
      const m = path.split('/')[5]!;
      return o.info ? o.info(m) : { data: { attributes: { holders: { count: 10, distribution_percentage: { top_10: '20' } }, mint_authority: 'no', freeze_authority: 'no' } } };
    },
  };
  return { cg, calls };
}
const infoCalls = (f: Fake): number => f.calls.filter((c) => c.endsWith('/info')).length;
const poolCalls = (f: Fake): number => f.calls.filter((c) => c.includes('/pools/multi/')).length;
const rowOf = (db: Db, n: number) => db.prepare('select * from token_details where mint = ?').get(mint(n)) as Record<string, unknown> | undefined;
const run = (f: Fake, db: Db, now = T, signal?: AbortSignal) => refreshTokenDetails(f.cg, db, { now, sleep: noSleep, ...(signal ? { signal } : {}) });

describe('refreshTokenDetails', () => {
  it('one run makes at most 6 info calls and 1 pools call, and stores what it reads', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    for (let i = 1; i <= 20; i++) { memecoin(db, i, 'asteroid', { volume: i }); poolRow(db, pool(i), i, 'QuoteC1', 10); }
    const f = fake();
    const r = await run(f, db);
    expect(infoCalls(f)).toBe(SCHEDULE.tokenDetailsPerRun);
    expect(infoCalls(f)).toBe(6);
    expect(poolCalls(f)).toBe(1);
    expect(r).toEqual({ tokens: 6, pools: 20 });
    expect(rowOf(db, 20)).toEqual({ mint: mint(20), holders: 10, top10_pct: 20, mint_authority: 0, freeze_authority: 0, fetched_at: T, checked_at: T });
    expect(db.prepare('select locked_liquidity_pct, fetched_at, checked_at from pool_details where address = ?').get(pool(3))).toEqual({ locked_liquidity_pct: 100, fetched_at: T, checked_at: T });
  });

  it('makes no pools call when no pool is due, and stores 1, 0 and NULL for the authorities', async () => {
    const db = openDb(':memory:');
    memecoin(db, 1, 'moon');
    const f = fake({ info: () => ({ data: { attributes: { holders: { count: 3, distribution_percentage: { top_10: '9' } }, mint_authority: 'yes', freeze_authority: 'maybe' } } }) });
    await run(f, db);
    expect(poolCalls(f)).toBe(0);
    expect(rowOf(db, 1)).toMatchObject({ holders: 3, mint_authority: 1, freeze_authority: null });
  });

  it('a pool missing from the response is stamped as checked, with NULL values and no read time', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    memecoin(db, 1, 'asteroid'); memecoin(db, 2, 'asteroid');
    poolRow(db, pool(1), 1, 'QuoteC1', 1); poolRow(db, pool(2), 2, 'QuoteC1', 1);
    const f = fake({ pools: (a) => a.filter((x) => x === pool(1)).map((x) => ({ attributes: { address: x, locked_liquidity_percentage: '42' } })) });
    await run(f, db);
    const get = (a: string) => db.prepare('select locked_liquidity_pct as l, fetched_at as t, checked_at as c from pool_details where address = ?').get(a);
    expect(get(pool(1))).toEqual({ l: 42, t: T, c: T });
    expect(get(pool(2))).toEqual({ l: null, t: null, c: T });
  });

  it('a token with no usable info is stamped as checked, never read, and not selected again within a day', async () => {
    const db = openDb(':memory:');
    memecoin(db, 1, 'asteroid');
    const f = fake({ fail: () => new Error('GET /x failed: HTTP 404') });
    await run(f, db);
    expect(rowOf(db, 1)).toEqual({ mint: mint(1), holders: null, top10_pct: null, mint_authority: null, freeze_authority: null, fetched_at: null, checked_at: T });
    expect(dueForDetails(db, T + SCHEDULE.asteroidDetailsSec - 1, 10)).toEqual([]);
    expect(dueForDetails(db, T + SCHEDULE.asteroidDetailsSec + 1, 10)).toEqual([mint(1)]);
    const g = fake({ info: () => ({ data: null }) });
    memecoin(db, 2, 'asteroid');
    await run(g, db, T + 5);
    expect(rowOf(db, 2)).toMatchObject({ holders: null, fetched_at: null, checked_at: T + 5 });
  });

  it('a 404 on a token with stored values keeps the values and fetched_at, moves checked_at, and it is not reselected within its period', async () => {
    const db = openDb(':memory:');
    memecoin(db, 1, 'asteroid');
    db.prepare('insert into token_details (mint, holders, top10_pct, mint_authority, freeze_authority, fetched_at, checked_at) values (?, 7, 30, 1, 0, 5, 5)').run(mint(1));
    await run(fake({ fail: () => new Error('GET /x failed: HTTP 404') }), db, T);
    expect(rowOf(db, 1)).toEqual({ mint: mint(1), holders: 7, top10_pct: 30, mint_authority: 1, freeze_authority: 0, fetched_at: 5, checked_at: T });
    expect(dueForDetails(db, T + SCHEDULE.asteroidDetailsSec - 1, 10)).toEqual([]);
    await run(fake({ info: () => ({ data: null }) }), db, T + SCHEDULE.asteroidDetailsSec + 1);
    expect(rowOf(db, 1)).toMatchObject({ holders: 7, fetched_at: 5, checked_at: T + SCHEDULE.asteroidDetailsSec + 1 });
  });

  it('a pool missing from the response keeps its stored value and fetched_at and moves only checked_at', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    memecoin(db, 1, 'asteroid'); poolRow(db, pool(1), 1, 'QuoteC1', 1);
    db.prepare('insert into pool_details (address, locked_liquidity_pct, fetched_at, checked_at) values (?, 80, 5, 5)').run(pool(1));
    await run(fake({ pools: () => [] }), db, T);
    const get = () => db.prepare('select locked_liquidity_pct as l, fetched_at as t, checked_at as c from pool_details where address = ?').get(pool(1));
    expect(get()).toEqual({ l: 80, t: 5, c: T });
    const later = T + SCHEDULE.asteroidDetailsSec + 1;
    await run(fake({ pools: (a) => a.map((x) => ({ attributes: { address: x, locked_liquidity_percentage: null } })) }), db, later);
    expect(get()).toEqual({ l: null, t: later, c: later });
  });

  it('a stored mint or pool address that is not base58 is never selected, and the valid rows are still fetched', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    memecoin(db, 1, 'moon'); poolRow(db, pool(1), 1, 'QuoteC1', 1);
    db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values ('bad/mint', 'c1', 'moon', 1)").run();
    db.prepare("insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at, liquidity_usd) values ('bad/pool', ?, 'QuoteC1', 1, 1, 0.5)").run(mint(1));
    expect(dueForDetails(db, T, 10)).toEqual([mint(1)]);
    expect(duePools(db, T, 40)).toEqual([pool(1)]);
    const f = fake();
    await run(f, db);
    expect(rowOf(db, 1)).toBeDefined();
    expect(db.prepare('select address from pool_details').all()).toEqual([{ address: pool(1) }]);
  });

  it('an access refusal propagates and stamps nothing', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    memecoin(db, 1, 'asteroid'); poolRow(db, pool(1), 1, 'QuoteC1', 1);
    const f = fake({ fail: () => new AccessEndedError('refused') });
    await expect(run(f, db)).rejects.toThrow(AccessEndedError);
    expect(f.calls).toHaveLength(1);
    expect(db.prepare('select count(*) as n from token_details').get()).toEqual({ n: 0 });
    expect(db.prepare('select count(*) as n from pool_details').get()).toEqual({ n: 0 });
  });

  it('an abort stops before the next call', async () => {
    const db = openDb(':memory:');
    for (let i = 1; i <= 3; i++) memecoin(db, i, 'asteroid');
    const ac = new AbortController();
    const f = fake();
    const cg: CgClient = { async get(p, q) { const r = await f.cg.get(p, q); ac.abort(); return r; } };
    await expect(refreshTokenDetails(cg, db, { now: T, sleep: noSleep, signal: ac.signal })).rejects.toThrow(AbortedError);
    expect(f.calls).toHaveLength(1);
    expect(db.prepare('select count(*) as n from token_details').get()).toEqual({ n: 1 });
    const pre = new AbortController(); pre.abort();
    await expect(run(fake(), db, T, pre.signal)).rejects.toThrow(AbortedError);
  });

  it('pauses between calls', async () => {
    const db = openDb(':memory:');
    for (let i = 1; i <= 3; i++) memecoin(db, i, 'asteroid');
    const waits: number[] = [];
    await refreshTokenDetails(fake().cg, db, { now: T, sleep: async (ms) => { waits.push(ms); } });
    expect(waits).toEqual([150, 150]);
  });

  it('a failed info call stamps that token as checked, ends the info calls, still tries the pools once, and rethrows', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    for (let i = 1; i <= 4; i++) { memecoin(db, i, 'asteroid', { volume: 100 - i }); poolRow(db, pool(i), i, 'QuoteC1', 1); }
    const f = fake({ fail: (p) => (p.includes(mint(2)) ? new Error('GET failed after 4 retries: HTTP 503') : undefined) });
    await expect(run(f, db)).rejects.toThrow('503');
    expect(infoCalls(f)).toBe(2);
    expect(poolCalls(f)).toBe(1);
    expect(rowOf(db, 1)).toMatchObject({ holders: 10, fetched_at: T, checked_at: T });
    expect(rowOf(db, 2)).toEqual({ mint: mint(2), holders: null, top10_pct: null, mint_authority: null, freeze_authority: null, fetched_at: null, checked_at: T });
    expect(rowOf(db, 3)).toBeUndefined();
    expect(db.prepare('select count(*) as n from pool_details').get()).toEqual({ n: 4 });
    // the failed token goes to the back: tokens never checked first, it only once its period has passed
    expect(dueForDetails(db, T + 600, 10)).toEqual([3, 4].map(mint));
    expect(dueForDetails(db, T + SCHEDULE.asteroidDetailsSec + 1, 10)).toEqual([3, 4, 1, 2].map(mint));
  });

  it('a failed info call keeps a stored row\'s values and fetched_at', async () => {
    const db = openDb(':memory:');
    memecoin(db, 1, 'asteroid');
    db.prepare('insert into token_details (mint, holders, top10_pct, mint_authority, freeze_authority, fetched_at, checked_at) values (?, 7, 30, 1, 0, 5, 5)').run(mint(1));
    await expect(run(fake({ fail: () => new Error('HTTP 503') }), db, T + SCHEDULE.asteroidDetailsSec + 10)).rejects.toThrow('503');
    expect(rowOf(db, 1)).toEqual({ mint: mint(1), holders: 7, top10_pct: 30, mint_authority: 1, freeze_authority: 0, fetched_at: 5, checked_at: T + SCHEDULE.asteroidDetailsSec + 10 });
  });

  it('with every call failing, a run makes at most 2 calls (1 info and 1 pools)', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    for (let i = 1; i <= 20; i++) { memecoin(db, i, 'asteroid', { volume: i }); poolRow(db, pool(i), i, 'QuoteC1', 10); }
    const f = fake({ fail: (p) => new Error(`HTTP 500 ${p.includes('/pools/') ? 'pools' : 'info'}`) });
    await expect(run(f, db)).rejects.toThrow('HTTP 500 info');
    expect(infoCalls(f)).toBe(1);
    expect(poolCalls(f)).toBe(1);
    expect(f.calls).toHaveLength(2);
  });

  it('a failed pools call leaves the pools unstamped and rethrows', async () => {
    const db = openDb(':memory:');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run('QuoteC1', 'c1');
    memecoin(db, 1, 'asteroid'); poolRow(db, pool(1), 1, 'QuoteC1', 1);
    const f = fake({ fail: (p) => (p.includes('/pools/multi/') ? new Error('HTTP 500') : undefined) });
    await expect(run(f, db)).rejects.toThrow('HTTP 500');
    expect(rowOf(db, 1)).toBeDefined();
    expect(db.prepare('select count(*) as n from pool_details').get()).toEqual({ n: 0 });
  });

  it('round-robin: with 2,000 asteroids and nothing else due, 334 runs touch every one once', async () => {
    const db = openDb(':memory:');
    db.transaction(() => { for (let i = 1; i <= 2000; i++) memecoin(db, i, 'asteroid', { volume: i % 97 }); })();
    const seen = new Map<string, number>();
    const cg: CgClient = {
      async get(path) {
        const m = path.split('/')[5]!;
        seen.set(m, (seen.get(m) ?? 0) + 1);
        return { data: { attributes: {} } };
      },
    };
    for (let run = 0; run < 333; run++) await refreshTokenDetails(cg, db, { now: T + run * SCHEDULE.tokenDetailsRunSec, sleep: noSleep });
    expect(seen.size).toBe(1998);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
    await refreshTokenDetails(cg, db, { now: T + 333 * SCHEDULE.tokenDetailsRunSec, sleep: noSleep });
    expect(seen.size).toBe(2000);
    expect(unletters(mint(2000))).toBe(2000);
  });
});
