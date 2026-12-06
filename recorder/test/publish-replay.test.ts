import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BASE_CURRENCIES, packState, REPLAY_MAX_STEPS, REPLAY_STEP_SEC, usdLevel } from '@solarsystem/shared';
import { openDb, type Db } from '../src/db.js';
import { buildReplayState } from '../src/publish/replay.js';

const H = 3600;
const T0 = 1_796_400_000; // an exact hour
const MINT_A = 'MintAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1';
const MINT_B = 'MintBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2';
const MINT_C = 'MintCccccccccccccccccccccccccccccccccccccccc3';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});
afterEach(() => {
  if (db?.open) db.close();
});

function obs(companyId: string, mint: string, at: number, liquidity: number | null, volume: number | null, tier: string, reconstructed: 0 | 1 = 0): void {
  db.prepare(
    `INSERT INTO observations (mint, company_id, observed_at, liquidity_usd, volume_24h_usd, price_usd, tier, reconstructed)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
  ).run(mint, companyId, at, liquidity, volume, tier, reconstructed);
}
const code = (tier: 0 | 1 | 2 | 3, liquidity: number | null, volume: number | null): number => packState(tier, usdLevel(liquidity), usdLevel(volume));
/** Two rows an hour apart in different tiers: a coin that changed once, so it is listed. */
function changedOnce(companyId: string, mint: string): void {
  obs(companyId, mint, T0 + 1, 600, 50, 'dust');
  obs(companyId, mint, T0 + H + 1, 30_000, 9_000, 'asteroid');
}

describe('buildReplayState', () => {
  it('gives a step only when the tier or a level changes, to the hour', () => {
    obs('c1', MINT_A, T0 + 10, 600, 50, 'dust');
    obs('c1', MINT_A, T0 + 20, 603, 50, 'dust'); // same levels: dropped
    obs('c1', MINT_A, T0 + H + 5, 30_000, 9_000, 'asteroid');
    obs('c1', MINT_A, T0 + H + 900, 30_000, 9_000, 'moon'); // same hour: the later row wins
    const f = buildReplayState(db, T0 + 2 * H);
    expect(f.version).toBe(1);
    expect(f.builtAt).toBe(T0 + 2 * H);
    expect(f.stepSec).toBe(REPLAY_STEP_SEC);
    expect(f.from).toBe(T0);
    expect(f.companies).toEqual(['c1']);
    expect(f.coins).toEqual([[0, MINT_A, 0, [0, packState(2, usdLevel(600), usdLevel(50)), 1, packState(0, usdLevel(30_000), usdLevel(9_000))]]]);
  });

  it('a later row in the same hour that returns to the previous state removes that hour\'s step', () => {
    obs('c1', MINT_A, T0 + 10, 600, 50, 'dust');
    obs('c1', MINT_A, T0 + H + 5, 30_000, 9_000, 'asteroid');
    obs('c1', MINT_A, T0 + H + 50, 600, 50, 'dust'); // back to hour 0's state within hour 1
    obs('c1', MINT_A, T0 + 3 * H, 30_000, 9_000, 'moon');
    const f = buildReplayState(db, T0 + 4 * H);
    expect(f.coins).toEqual([[0, MINT_A, 0, [0, code(2, 600, 50), 3, code(0, 30_000, 9_000)]]]);
  });

  it('leaves out a coin whose state never changed, a currency, and an unknown tier', () => {
    obs('c1', MINT_A, T0 + 10, 600, 50, 'dust'); // one observation only
    obs('c1', MINT_B, T0 + 10, 600, 50, 'dust');
    obs('c1', MINT_B, T0 + 2 * H, 600, 50, 'dust'); // two observations, never a change
    const currency = BASE_CURRENCIES[0]!.mint;
    obs('c1', currency, T0 + 10, 600, 50, 'dust');
    obs('c1', currency, T0 + H, 30_000, 9_000, 'moon');
    obs('c2', MINT_C, T0 + 10, 600, 50, 'dust');
    obs('c2', MINT_C, T0 + H, 30_000, 9_000, 'weird'); // skipped: the coin has one usable pair
    const f = buildReplayState(db, T0 + 3 * H);
    expect(f.companies).toEqual([]);
    expect(f.coins).toEqual([]);
  });

  it('a stock token in company_tokens is never listed', () => {
    db.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol) VALUES (?, 'tesla', 'tid', 'TSLAx')").run(MINT_A);
    changedOnce('tesla', MINT_A);
    expect(buildReplayState(db, T0 + 3 * H).coins).toEqual([]);
  });

  it('lists a reconstructed coin with hours before the start as negative', () => {
    changedOnce('c1', MINT_A);
    obs('c1', MINT_B, T0 - 5 * H + 30, 30_000, 9_000, 'moon', 1); // one row, but reconstructed: listed
    const f = buildReplayState(db, T0 + 3 * H);
    expect(f.from).toBe(T0);
    expect(f.coins).toEqual([
      [0, MINT_A, 0, [0, code(2, 600, 50), 1, code(1, 30_000, 9_000)]],
      [0, MINT_B, 1, [-5, code(0, 30_000, 9_000)]],
    ]);
  });

  it('with only reconstructed rows, from is null and hours count from the hour of the earliest of them', () => {
    obs('c1', MINT_A, T0 + 2 * H + 100, 600, 50, 'dust', 1);
    obs('c1', MINT_A, T0 + 5 * H + 100, 30_000, 9_000, 'moon', 1);
    obs('c1', MINT_B, T0 + 3 * H + 7, 600, 50, 'asteroid', 1);
    const f = buildReplayState(db, T0 + 6 * H);
    expect(f.from).toBeNull();
    expect(f.coins).toEqual([
      [0, MINT_A, 1, [0, code(2, 600, 50), 3, code(0, 30_000, 9_000)]],
      [0, MINT_B, 1, [1, code(1, 600, 50)]],
    ]);
  });

  it('orders companies and coins and indexes them', () => {
    changedOnce('b', MINT_B);
    changedOnce('b', MINT_A);
    changedOnce('a', MINT_C);
    changedOnce('c', MINT_A);
    obs('c', MINT_B, T0 + 1, 600, 50, 'dust'); // not listed, so company 'c' is used only by MINT_A
    obs('d', MINT_B, T0 + 1, 600, 50, 'dust'); // not listed: 'd' is not in companies
    const f = buildReplayState(db, T0 + 3 * H);
    expect(f.companies).toEqual(['a', 'b', 'c']);
    expect(f.coins.map((c) => [c[0], c[1]])).toEqual([[0, MINT_C], [1, MINT_A], [1, MINT_B], [2, MINT_A]]);
  });

  it('companies are sorted by code unit, not by locale', () => {
    changedOnce('b', MINT_A);
    changedOnce('B', MINT_A);
    changedOnce('unlisted:Q', MINT_A);
    expect(buildReplayState(db, T0 + 3 * H).companies).toEqual(['B', 'b', 'unlisted:Q']);
  });

  it('keeps only the newest REPLAY_MAX_STEPS pairs', () => {
    const rows = REPLAY_MAX_STEPS + 2;
    db.transaction(() => {
      for (let i = 0; i < rows; i++) obs('c1', MINT_A, T0 + i * H, 600, 50, i % 2 === 0 ? 'dust' : 'asteroid');
    })();
    const f = buildReplayState(db, T0 + rows * H);
    const steps = f.coins[0]![3];
    expect(steps).toHaveLength(2 * REPLAY_MAX_STEPS);
    expect(steps[0]).toBe(2);
    expect(steps[1]).toBe(code(2, 600, 50));
    expect(steps[steps.length - 2]).toBe(rows - 1);
    expect(steps[steps.length - 1]).toBe(code(1, 600, 50));
  });

  it('an empty or missing observations table gives from null and no coins', () => {
    const empty = buildReplayState(db, T0);
    expect(empty).toEqual({ version: 1, builtAt: T0, from: null, stepSec: REPLAY_STEP_SEC, companies: [], coins: [] });
    db.exec('DROP TABLE observations');
    expect(buildReplayState(db, T0)).toEqual({ version: 1, builtAt: T0, from: null, stepSec: REPLAY_STEP_SEC, companies: [], coins: [] });
  });

  it('never calls .all() on the observations query', () => {
    changedOnce('c1', MINT_A);
    const prepare = db.prepare.bind(db);
    db.prepare = ((sql: string) => {
      const st = prepare(sql);
      if (/FROM observations/.test(sql) && !/MIN\(/.test(sql)) st.all = () => { throw new Error('.all() on observations'); };
      return st;
    }) as typeof db.prepare;
    expect(buildReplayState(db, T0 + 3 * H).coins).toHaveLength(1);
  });
});
