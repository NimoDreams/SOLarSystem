import { ARRIVALS_LIMIT, type Tier } from '@solarsystem/shared';
import type { Db } from '../db.js';
import { UNLISTED } from '../ingest.js';
import { ENDED_KEY, JOB_NAMES, REFUSED_KEY, getMeta, lastKey } from '../meta.js';

const DAY = 86400;

export interface Snapshot {
  takenAt: number;
  state: 'live' | 'paused' | 'ended';
  recordingStartedAt: number | null;
  recordingEndedAt: number | null;
  lastRecordedAt: number | null;
  poolCount: number;
  /** SUM(api_calls.calls), the recorder's sign of life. */
  apiCallsTotal: number;
  companies: Array<{
    id: string; symbol: string | null; name: string | null; unlisted: boolean; hasSolana: boolean;
    priceUsd: number | null; marketCapUsd: number | null; volumeUsd: number | null; marketsUpdatedAt: number | null;
  }>;
  tokens: Array<{ mint: string; companyId: string; issuerId: string | null; issuerName: string | null }>;
  memecoins: Array<{
    mint: string; companyId: string; name: string | null; symbol: string | null; originDex: string | null;
    tier: Tier; tierSince: number; firstPoolCreatedAt: number | null; lastActiveAt: number | null;
    liquidityUsd: number | null; volume24hUsd: number | null; priceUsd: number | null;
    lowLiquidityStreak: number; lowSince: number | null; poolCount: number; topPool: string | null;
  }>;
  /** Company id -> the time of its star_to_planet event. */
  becamePlanetAt: Map<string, number>;
  /** Company id -> launch events with at > takenAt - 86400. */
  launches24h: Map<string, number>;
  latestEvents: Array<{ at: number; kind: string; mint: string; companyId: string; ruleId: string | null; detailJson: string | null }>;
}

interface CompanyRow {
  id: string; symbol: string | null; name: string | null; unlisted: number; has_solana: number;
  price_usd: number | null; market_cap_usd: number | null; volume_usd: number | null; markets_updated_at: number | null;
}
interface TokenRow { mint: string; company_id: string; issuer_id: string | null; issuer_name: string | null }
interface MemecoinRow {
  mint: string; company_id: string; name: string | null; symbol: string | null; origin_dex: string | null;
  tier: Tier; tier_since: number; first_pool_created_at: number | null; last_active_at: number | null;
  liquidity_usd: number | null; volume_24h_usd: number | null; price_usd: number | null;
  low_liquidity_streak: number; last_check_sweep: number | null;
}
interface EventRow {
  at: number; kind: string; mint: string; company_id: string; rule_id: string | null; detail_json: string | null;
}

const one = <T>(db: Db, sql: string, ...params: unknown[]): T => db.prepare(sql).get(...params) as T;

/**
 * Per memecoin, its pool count and deepest pool. A pool belongs to the company its quote mint maps to,
 * or to the unlisted stand-in `UNLISTED + quoteMint`: the rule ingest.ts uses (poolsOfMemecoin).
 * The deepest pool is the highest liquidity (missing counts as 0), ties to the lower address, as in ingest.ts.
 */
function poolSummaries(db: Db): Map<string, { count: number; top: string; topLiquidity: number }> {
  const out = new Map<string, { count: number; top: string; topLiquidity: number }>();
  const rows = db
    .prepare(
      `SELECT p.address, p.base_mint, p.liquidity_usd,
              COALESCE(ct.company_id, ? || p.quote_mint) AS company_id
       FROM pools p LEFT JOIN company_tokens ct ON ct.mint = p.quote_mint`,
    )
    .iterate(UNLISTED) as IterableIterator<{ address: string; base_mint: string; liquidity_usd: number | null; company_id: string }>;
  for (const r of rows) {
    const key = `${r.company_id}\u0000${r.base_mint}`;
    const liquidity = r.liquidity_usd ?? 0;
    const cur = out.get(key);
    if (!cur) out.set(key, { count: 1, top: r.address, topLiquidity: liquidity });
    else {
      cur.count++;
      if (liquidity > cur.topLiquidity || (liquidity === cur.topLiquidity && r.address < cur.top)) {
        cur.top = r.address;
        cur.topLiquidity = liquidity;
      }
    }
  }
  return out;
}

/** Reads everything in one read transaction, so the snapshot is one consistent moment. */
export function takeSnapshot(db: Db, now: number): Snapshot {
  return db.transaction((): Snapshot => {
    const ended = getMeta(db, ENDED_KEY);
    const refused = getMeta(db, REFUSED_KEY);
    const lasts = JOB_NAMES.map((j) => getMeta(db, lastKey(j))).filter((t): t is number => t !== undefined);

    const summaries = poolSummaries(db);
    const memecoins = (db.prepare('SELECT * FROM memecoins').all() as MemecoinRow[]).map((m) => {
      const pools = summaries.get(`${m.company_id}\u0000${m.mint}`);
      return {
        mint: m.mint, companyId: m.company_id, name: m.name, symbol: m.symbol, originDex: m.origin_dex,
        tier: m.tier, tierSince: m.tier_since, firstPoolCreatedAt: m.first_pool_created_at, lastActiveAt: m.last_active_at,
        liquidityUsd: m.liquidity_usd, volume24hUsd: m.volume_24h_usd, priceUsd: m.price_usd,
        lowLiquidityStreak: m.low_liquidity_streak,
        // `last_check_sweep` holds the time of the first low reading, and means something only for a moon on a low streak
        lowSince: m.tier === 'moon' && m.low_liquidity_streak > 0 ? m.last_check_sweep : null,
        poolCount: pools?.count ?? 0,
        topPool: pools?.top ?? null,
      };
    });

    const becamePlanetAt = new Map<string, number>();
    for (const r of db.prepare("SELECT company_id, MIN(at) AS at FROM events WHERE kind = 'star_to_planet' GROUP BY company_id").all() as Array<{ company_id: string; at: number }>) {
      becamePlanetAt.set(r.company_id, r.at);
    }
    const launches24h = new Map<string, number>();
    for (const r of db.prepare("SELECT company_id, COUNT(*) AS n FROM events WHERE kind = 'launch' AND at > ? GROUP BY company_id").all(now - DAY) as Array<{ company_id: string; n: number }>) {
      launches24h.set(r.company_id, r.n);
    }

    return {
      takenAt: now,
      state: ended !== undefined ? 'ended' : refused !== undefined ? 'paused' : 'live',
      // the recorder keeps no start marker; its first pool sighting is when it began recording
      recordingStartedAt: one<{ t: number | null }>(db, 'SELECT MIN(first_seen_at) AS t FROM pools').t,
      recordingEndedAt: ended ?? null,
      lastRecordedAt: lasts.length > 0 ? Math.max(...lasts) : null,
      poolCount: one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM pools').n,
      apiCallsTotal: one<{ n: number }>(db, 'SELECT COALESCE(SUM(calls), 0) AS n FROM api_calls').n,
      companies: (db.prepare('SELECT * FROM companies').all() as CompanyRow[]).map((c) => ({
        id: c.id, symbol: c.symbol, name: c.name, unlisted: c.unlisted === 1, hasSolana: c.has_solana === 1,
        priceUsd: c.price_usd, marketCapUsd: c.market_cap_usd, volumeUsd: c.volume_usd, marketsUpdatedAt: c.markets_updated_at,
      })),
      tokens: (db.prepare('SELECT mint, company_id, issuer_id, issuer_name FROM company_tokens').all() as TokenRow[]).map((t) => ({
        mint: t.mint, companyId: t.company_id, issuerId: t.issuer_id, issuerName: t.issuer_name,
      })),
      memecoins,
      becamePlanetAt,
      launches24h,
      latestEvents: (db.prepare('SELECT at, kind, mint, company_id, rule_id, detail_json FROM events ORDER BY at DESC, id DESC LIMIT ?').all(ARRIVALS_LIMIT) as EventRow[]).map((e) => ({
        at: e.at, kind: e.kind, mint: e.mint, companyId: e.company_id, ruleId: e.rule_id, detailJson: e.detail_json,
      })),
    };
  })();
}
