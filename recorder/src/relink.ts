import type { Db } from './db.js';

const UNLISTED = 'unlisted:';

export interface Relinked {
  mint: string;
  companyId: string;
}

interface Row {
  first_pool_created_at: number | null;
  last_active_at: number | null;
  tier: string;
  tier_since: number;
  low_liquidity_streak: number;
  last_check_sweep: number | null;
}

function prepareAll(db: Db) {
  return {
    pending: db.prepare(
      `SELECT c.id AS unlisted_id, ct.company_id AS real_id FROM company_tokens ct
       JOIN companies c ON c.id = ? || ct.mint WHERE c.unlisted = 1`,
    ),
    memecoinsOf: db.prepare('SELECT mint FROM memecoins WHERE company_id = ?'),
    row: db.prepare(
      `SELECT first_pool_created_at, last_active_at, tier, tier_since, low_liquidity_streak, last_check_sweep
       FROM memecoins WHERE mint = ? AND company_id = ?`,
    ),
    setMerged: db.prepare(
      `UPDATE memecoins SET first_pool_created_at = ?, last_active_at = ?, low_liquidity_streak = ?,
         last_check_sweep = ?, tier = ?, tier_since = ? WHERE mint = ? AND company_id = ?`,
    ),
    moveMemecoin: db.prepare('UPDATE memecoins SET company_id = ? WHERE mint = ? AND company_id = ?'),
    moveObservations: db.prepare('UPDATE observations SET company_id = ? WHERE mint = ? AND company_id = ?'),
    moveEvents: db.prepare('UPDATE events SET company_id = ? WHERE mint = ? AND company_id = ?'),
    dropMemecoin: db.prepare('DELETE FROM memecoins WHERE mint = ? AND company_id = ?'),
    dropLaunchDuplicates: db.prepare(
      `DELETE FROM events WHERE kind = 'launch' AND mint = ? AND company_id = ? AND id NOT IN
         (SELECT id FROM events WHERE kind = 'launch' AND mint = ? AND company_id = ? ORDER BY at, id LIMIT 1)`,
    ),
    dropStarDuplicates: db.prepare(
      `DELETE FROM events WHERE kind = 'star_to_planet' AND company_id = ? AND id NOT IN
         (SELECT id FROM events WHERE kind = 'star_to_planet' AND company_id = ? ORDER BY at, id LIMIT 1)`,
    ),
    dropCompany: db.prepare('DELETE FROM companies WHERE id = ?'),
  };
}
type Stmts = ReturnType<typeof prepareAll>;
const cache = new WeakMap<Db, Stmts>();

const earlier = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : Math.min(a, b);
const later = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : Math.max(a, b);

/** The surviving row's fields: `real` is the real company's row, `mine` the unlisted one. */
function merge(real: Row, mine: Row): Row {
  let checked = (mine.last_check_sweep ?? -Infinity) > (real.last_check_sweep ?? -Infinity) ? mine : real;
  let tierRow: Row;
  if (real.tier === mine.tier) tierRow = mine.tier_since < real.tier_since ? mine : real;
  else if (real.tier === 'moon' || mine.tier === 'moon') {
    // a moon is never lost in a merge: it keeps its tier_since and its demotion clock; the recompute that follows decides
    tierRow = real.tier === 'moon' ? real : mine;
    checked = tierRow;
  } else tierRow = mine.tier_since > real.tier_since ? mine : real;
  return {
    first_pool_created_at: earlier(real.first_pool_created_at, mine.first_pool_created_at),
    last_active_at: later(real.last_active_at, mine.last_active_at),
    low_liquidity_streak: checked.low_liquidity_streak,
    last_check_sweep: checked.last_check_sweep,
    tier: tierRow.tier,
    tier_since: tierRow.tier_since,
  };
}

/**
 * Folds every `unlisted:<mint>` company whose token is now known into its real company, in the caller's
 * transaction. Nothing is recomputed here: the caller recomputes the returned memecoins. History is kept;
 * only a duplicate launch (per memecoin) or star_to_planet (per company) event is dropped, the later one.
 * In the normal case this is one indexed query that returns nothing.
 */
export function relinkPending(db: Db): Relinked[] {
  let s = cache.get(db);
  if (!s) cache.set(db, (s = prepareAll(db)));
  const pending = s.pending.all(UNLISTED) as Array<{ unlisted_id: string; real_id: string }>;
  const out: Relinked[] = [];
  for (const { unlisted_id: from, real_id: to } of pending) {
    for (const { mint } of s.memecoinsOf.all(from) as Array<{ mint: string }>) {
      const mine = s.row.get(mint, from) as Row;
      const real = s.row.get(mint, to) as Row | undefined;
      if (real) {
        const m = merge(real, mine);
        s.setMerged.run(
          m.first_pool_created_at, m.last_active_at, m.low_liquidity_streak, m.last_check_sweep,
          m.tier, m.tier_since, mint, to,
        );
        s.dropMemecoin.run(mint, from);
      } else {
        s.moveMemecoin.run(to, mint, from);
      }
      s.moveObservations.run(to, mint, from);
      s.moveEvents.run(to, mint, from);
      s.dropLaunchDuplicates.run(mint, to, mint, to);
      s.dropStarDuplicates.run(to, to);
      out.push({ mint, companyId: to });
    }
    s.dropCompany.run(from);
  }
  return out;
}
