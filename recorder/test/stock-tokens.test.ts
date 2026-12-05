import { describe, expect, it } from 'vitest';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, type CgClient } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { planetMints, refreshStockTokens, starMints } from '../src/stock-tokens.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
// base58 has no zero, so the number is written in letters a to j
const letters = (n: number): string => String(n).padStart(6, '0').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
const mint = (n: number): string => `Xs${letters(n)}`.padEnd(40, 'k');

function seed(db: Db): void {
  const tok = db.prepare('insert into company_tokens (mint, company_id, symbol) values (?, ?, ?)');
  tok.run(mint(1), 'a', 'AX'); tok.run(mint(2), 'a', 'AY'); // a has a memecoin: planet
  tok.run(mint(3), 'b', 'BX'); // b has none: star
  tok.run(mint(4), 'c', 'CX'); // c has none: star
  db.prepare('insert into memecoins (mint, company_id, tier, tier_since) values (?, ?, ?, 1)').run('meme1', 'a', 'dust');
  const pool = db.prepare('insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at) values (?, ?, ?, 1, 1)');
  pool.run('p1', 'meme1', mint(1)); // quote is mapped: not an extra mint
  pool.run('p2', 'meme2', mint(9)); // unmapped quote: a stand-in
  pool.run('p3', 'meme3', mint(9));
}

const unletters = (m: string): number => Number([...m.slice(2, 8)].map((c) => 'abcdefghij'.indexOf(c)).join(''));

function reading(n: number): unknown {
  return {
    id: `solana_${mint(n)}`,
    attributes: { address: mint(n), price_usd: '2', total_reserve_in_usd: '10', volume_usd: { h24: '5' } },
    relationships: { top_pools: { data: [] } },
  };
}

function fakeCg(respond: (mints: string[]) => unknown[]): { cg: CgClient; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    cg: {
      async get(path) {
        const mints = path.split('/').pop()!.split(',');
        calls.push(mints);
        return { data: respond(mints) };
      },
    },
  };
}
const byMint = (ms: string[]): unknown[] => ms.map((m) => reading(unletters(m)));

describe('planetMints and starMints', () => {
  it('planet mints are the tokens of companies with a memecoin plus unmapped quote mints; star mints are the rest', () => {
    const db = openDb(':memory:');
    seed(db);
    expect(planetMints(db)).toEqual([mint(1), mint(2), mint(9)]);
    expect(starMints(db)).toEqual([mint(3), mint(4)]);
  });
});

describe('refreshStockTokens', () => {
  const noSleep = async (): Promise<void> => {};

  it('1,432 mints cost 29 calls', async () => {
    const db = openDb(':memory:');
    const f = fakeCg(byMint);
    const mints = Array.from({ length: 1432 }, (_, i) => mint(i + 1)).sort();
    const sleeps: number[] = [];
    const calls = await refreshStockTokens(f.cg, db, { now: T, mints, sleep: async (ms) => void sleeps.push(ms) });
    expect(calls).toBe(29);
    expect(f.calls).toHaveLength(29);
    expect(f.calls.every((c) => c.length <= 50)).toBe(true);
    expect(sleeps).toEqual(Array(28).fill(150));
    expect((db.prepare('select count(*) n from stock_tokens').get() as { n: number }).n).toBe(1432);
  });

  it('upserts every mint present, even with all values null, and stamps fetched_at', async () => {
    const db = openDb(':memory:');
    const f = fakeCg((ms) => [reading(1), { attributes: { address: ms[1] } }]);
    await refreshStockTokens(f.cg, db, { now: T, mints: [mint(1), mint(2)], sleep: noSleep });
    const rows = db.prepare('select * from stock_tokens order by mint').all();
    expect(rows).toEqual([
      { mint: mint(1), price_usd: 2, liquidity_usd: 10, volume_24h_usd: 5, price_change_24h_pct: null, fetched_at: T },
      { mint: mint(2), price_usd: null, liquidity_usd: null, volume_24h_usd: null, price_change_24h_pct: null, fetched_at: T },
    ]);
  });

  it('a mint missing from the response keeps its stored row', async () => {
    const db = openDb(':memory:');
    await refreshStockTokens(fakeCg(byMint).cg, db, { now: T, mints: [mint(1), mint(2)], sleep: noSleep });
    await refreshStockTokens(fakeCg((ms) => [reading(unletters(ms[0]!))]).cg, db, { now: T + 900, mints: [mint(1), mint(2)].sort(), sleep: noSleep });
    const at = db.prepare('select mint, fetched_at from stock_tokens order by mint').all();
    expect(at).toEqual([{ mint: mint(1), fetched_at: T + 900 }, { mint: mint(2), fetched_at: T }]);
  });

  it('skips a mint that is not base58 and logs it once', async () => {
    const db = openDb(':memory:');
    const f = fakeCg(byMint);
    const log: string[] = [];
    await refreshStockTokens(f.cg, db, { now: T, mints: [mint(1), 'bad/mint'], sleep: noSleep, log: (l) => log.push(l) });
    expect(f.calls).toEqual([[mint(1)]]);
    expect(log).toHaveLength(1);
  });

  it('makes no call for no mints', async () => {
    const f = fakeCg(byMint);
    expect(await refreshStockTokens(f.cg, openDb(':memory:'), { now: T, mints: [], sleep: noSleep })).toBe(0);
    expect(f.calls).toHaveLength(0);
  });

  it('stops between calls when aborted', async () => {
    const db = openDb(':memory:');
    const f = fakeCg(byMint);
    const ac = new AbortController();
    const mints = Array.from({ length: 120 }, (_, i) => mint(i + 1)).sort();
    await expect(
      refreshStockTokens(f.cg, db, { now: T, mints, sleep: async () => ac.abort(), signal: ac.signal }),
    ).rejects.toBeInstanceOf(AbortedError);
    expect(f.calls).toHaveLength(1);
  });

  const count = (db: Db): number => (db.prepare('select count(*) n from stock_tokens').get() as { n: number }).n;
  const mints150 = Array.from({ length: 150 }, (_, i) => mint(i + 1)).sort();
  /** Fails the calls whose 0-based index is in `bad`, with the error `make` gives. */
  function failing(bad: number[], make: (i: number) => Error = (i) => new Error(`batch ${i} failed`)): { cg: CgClient; calls: string[][] } {
    const calls: string[][] = [];
    return {
      calls,
      cg: {
        async get(path) {
          const ms = path.split('/').pop()!.split(',');
          const i = calls.push(ms) - 1;
          if (bad.includes(i)) throw make(i);
          return { data: byMint(ms) };
        },
      },
    };
  }

  it('a failing middle batch does not block later ones, and its error is rethrown at the end', async () => {
    const db = openDb(':memory:');
    const f = failing([1]);
    await expect(refreshStockTokens(f.cg, db, { now: T, mints: mints150, sleep: noSleep })).rejects.toThrow('batch 1 failed');
    expect(f.calls).toHaveLength(3);
    expect(count(db)).toBe(100);
    expect(db.prepare('select 1 from stock_tokens where mint = ?').get(mints150[149])).toBeDefined();
  });

  it('rethrows the first error when more than one batch fails apart', async () => {
    const db = openDb(':memory:');
    const f = failing([0, 2]);
    await expect(refreshStockTokens(f.cg, db, { now: T, mints: mints150, sleep: noSleep })).rejects.toThrow('batch 0 failed');
    expect(f.calls).toHaveLength(3);
    expect(count(db)).toBe(50);
  });

  it('two failed batches in a row stop the run', async () => {
    const db = openDb(':memory:');
    const f = failing([0, 1, 2, 3]);
    const mints = Array.from({ length: 200 }, (_, i) => mint(i + 1)).sort();
    await expect(refreshStockTokens(f.cg, db, { now: T, mints, sleep: noSleep })).rejects.toThrow('batch 0 failed');
    expect(f.calls).toHaveLength(2);
    expect(count(db)).toBe(0);
  });

  it('an access refusal propagates at once and nothing further is written', async () => {
    const db = openDb(':memory:');
    const f = failing([1], () => new AccessEndedError('refused'));
    await expect(refreshStockTokens(f.cg, db, { now: T, mints: mints150, sleep: noSleep })).rejects.toBeInstanceOf(AccessEndedError);
    expect(f.calls).toHaveLength(2);
    expect(count(db)).toBe(50);
  });

  it('an abort from the client propagates at once', async () => {
    const db = openDb(':memory:');
    const f = failing([0], () => new AbortedError());
    await expect(refreshStockTokens(f.cg, db, { now: T, mints: mints150, sleep: noSleep })).rejects.toBeInstanceOf(AbortedError);
    expect(f.calls).toHaveLength(1);
  });
});
