import {
  packState, REPLAY_MAX_STEPS, REPLAY_STEP_SEC, TIER_CODES, usdLevel, type ReplayCoinEntry, type ReplayStateFile, type Tier,
} from '@solarsystem/shared';
import type { Db } from '../db.js';
import { canBeMemecoinSql, hasTable, NEVER_MEMECOIN_MINTS } from './snapshot.js';

interface ObservationRow {
  company_id: string; mint: string; observed_at: number; liquidity_usd: number | null; volume_24h_usd: number | null;
  tier: string; reconstructed: number;
}

interface Coin { companyId: string; mint: string; reconstructed: boolean; steps: number[] }

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isTier = (t: string): t is Tier => Object.hasOwn(TIER_CODES, t);

/**
 * Adds one observation to a coin's flat [hour, code, ...] list: a later row in the same hour replaces that hour's
 * code, and a pair whose code equals the previous pair's is dropped (also when a replacement makes it so).
 */
function addStep(steps: number[], hour: number, code: number): void {
  const n = steps.length;
  if (n > 0 && steps[n - 2] === hour) {
    if (n >= 4 && steps[n - 3] === code) steps.length = n - 2;
    else steps[n - 1] = code;
    return;
  }
  if (n > 0 && steps[n - 1] === code) return;
  steps.push(hour, code);
}

/**
 * Reads `observations` (read-only) and gives the state file. Throws only on a database error.
 * The rows are read by one iterated statement in the order of the `observations_series` index, so only the listed
 * coins are held in memory, never the table.
 */
export function buildReplayState(db: Db, now: number): ReplayStateFile {
  const empty: ReplayStateFile = { version: 1, builtAt: now, from: null, stepSec: REPLAY_STEP_SEC, companies: [], coins: [] };
  if (!hasTable(db, 'observations')) return empty;

  return db.transaction((): ReplayStateFile => {
    const first = db
      .prepare(`SELECT MIN(CASE WHEN reconstructed = 0 THEN observed_at END) AS own, MIN(observed_at) AS earliest
                FROM observations WHERE ${canBeMemecoinSql('mint')}`)
      .get(...NEVER_MEMECOIN_MINTS) as { own: number | null; earliest: number | null };
    if (first.earliest === null) return empty;
    const hourOf = (t: number): number => Math.floor(t / REPLAY_STEP_SEC) * REPLAY_STEP_SEC;
    const from = first.own === null ? null : hourOf(first.own);
    // with no observation of the recorder's own, hours count from the hour of the earliest reconstructed one
    const origin = from ?? hourOf(first.earliest);

    const listed: Coin[] = [];
    let cur: Coin | null = null;
    const finish = (c: Coin | null): void => {
      if (c === null || !(c.steps.length >= 4 || c.reconstructed)) return;
      if (c.steps.length > 2 * REPLAY_MAX_STEPS) c.steps = c.steps.slice(-2 * REPLAY_MAX_STEPS);
      listed.push(c);
    };
    const rows = db
      .prepare(`SELECT company_id, mint, observed_at, liquidity_usd, volume_24h_usd, tier, reconstructed FROM observations
                WHERE ${canBeMemecoinSql('mint')} ORDER BY company_id, mint, observed_at, rowid`)
      .iterate(...NEVER_MEMECOIN_MINTS) as IterableIterator<ObservationRow>;
    for (const r of rows) {
      if (cur === null || cur.companyId !== r.company_id || cur.mint !== r.mint) {
        finish(cur);
        cur = { companyId: r.company_id, mint: r.mint, reconstructed: false, steps: [] };
      }
      if (!isTier(r.tier)) continue;
      if (r.reconstructed === 1) cur.reconstructed = true;
      const hour = Math.floor((r.observed_at - origin) / REPLAY_STEP_SEC);
      addStep(cur.steps, hour, packState(TIER_CODES[r.tier], usdLevel(r.liquidity_usd), usdLevel(r.volume_24h_usd)));
    }
    finish(cur);

    const companies = [...new Set(listed.map((c) => c.companyId))].sort(byCodeUnit);
    const index = new Map(companies.map((id, i) => [id, i]));
    const coins: ReplayCoinEntry[] = listed
      .map((c): ReplayCoinEntry => [index.get(c.companyId) as number, c.mint, c.reconstructed ? 1 : 0, c.steps])
      .sort((a, b) => a[0] - b[0] || byCodeUnit(a[1], b[1]));
    return { ...empty, from, companies, coins };
  })();
}
