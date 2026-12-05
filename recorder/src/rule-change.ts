import { RULES, RULES_EPOCH, decideTier } from '@solarsystem/shared';
import type { Db } from './db.js';
import { getMeta, setMeta } from './meta.js';

/** Meta key: the RULES_EPOCH whose rule change has been applied to the stored moons. */
export const RULES_EPOCH_KEY = 'rules_epoch';

interface StoredMoon {
  mint: string;
  company_id: string;
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  price_usd: number | null;
  last_active_at: number | null;
  first_pool_created_at: number | null;
}

/**
 * Applies a change of the moon rule once, at recorder start, before the first tick: every stored moon is judged
 * again as if it were new. One that no longer meets the entry rule is demoted, with the reason recorded; one that
 * does is not touched. Nobody is promoted here: the next ordinary recompute does that with its own event.
 * Runs only while the stored epoch is missing or below RULES_EPOCH, and is one transaction with the epoch it sets,
 * so restarts, a rollback to an older recorder (which leaves the meta row alone) and a roll forward never re-run it.
 * Returns null when there was nothing to apply. The publisher never calls this.
 */
export function applyRuleChange(db: Db, now: number, log: (line: string) => void): { judged: number; demoted: number } | null {
  const result = db.transaction((): { judged: number; demoted: number } | null => {
    const stored = getMeta(db, RULES_EPOCH_KEY);
    if (stored !== undefined && stored >= RULES_EPOCH) return null;

    const moons = db
      .prepare(
        `SELECT mint, company_id, liquidity_usd, volume_24h_usd, price_usd, last_active_at, first_pool_created_at
         FROM memecoins WHERE tier = 'moon' ORDER BY company_id, mint`,
      )
      .all() as StoredMoon[];
    const demote = db.prepare(
      `UPDATE memecoins SET tier = ?, tier_since = ?, low_liquidity_streak = 0, last_check_sweep = NULL
       WHERE mint = ? AND company_id = ?`,
    );
    const observe = db.prepare(
      `INSERT INTO observations (mint, company_id, observed_at, liquidity_usd, volume_24h_usd, price_usd, tier)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const event = db.prepare(
      "INSERT INTO events (at, kind, mint, company_id, rule_id, detail_json) VALUES (?, 'demoted', ?, ?, 'moonVolumeUsd', ?)",
    );

    let demoted = 0;
    for (const m of moons) {
      // missing figures read as ingest.ts reads them: no liquidity or volume is 0, no last-active time is the first pool's
      const liquidityUsd = m.liquidity_usd ?? 0;
      const volume24hUsd = m.volume_24h_usd ?? 0;
      const { tier } = decideTier({
        liquidityUsd,
        volume24hUsd,
        lastActiveAt: m.last_active_at ?? m.first_pool_created_at ?? now,
        now,
        previousTier: null,
        lowLiquidityStreak: 0,
        countsAsCheck: false,
      });
      if (tier === 'moon') continue;
      demote.run(tier, now, m.mint, m.company_id);
      observe.run(m.mint, m.company_id, now, liquidityUsd, volume24hUsd, m.price_usd, tier);
      const detail = { liquidityUsd, threshold: RULES.moonLiquidityUsd.value, volume24hUsd, volumeThreshold: RULES.moonVolumeUsd.value };
      event.run(now, m.mint, m.company_id, JSON.stringify(detail));
      demoted++;
    }
    setMeta(db, RULES_EPOCH_KEY, RULES_EPOCH);
    return { judged: moons.length, demoted };
  })();
  if (result) log(`rule change applied: judged ${result.judged} moons, demoted ${result.demoted}`);
  return result;
}
