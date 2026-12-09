import { ARRIVALS_LIMIT, ARRIVAL_KINDS, BASE_CURRENCIES, EXCLUDED_TOKENS, type Tier, type TokenDetails } from '@solarsystem/shared';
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
    id: string; symbol: string | null; name: string | null; assetType: string | null; unlisted: boolean; hasSolana: boolean;
    priceUsd: number | null; marketCapUsd: number | null; volumeUsd: number | null; marketsUpdatedAt: number | null;
  }>;
  /** A token with its row of stock_tokens (all null when it has none). */
  tokens: Array<{
    mint: string; companyId: string; issuerId: string | null; issuerName: string | null; symbol: string | null;
    priceUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null; change24hPct: number | null; fetchedAt: number | null;
  }>;
  memecoins: Array<{
    mint: string; companyId: string; name: string | null; symbol: string | null; originDex: string | null;
    tier: Tier; tierSince: number; firstPoolCreatedAt: number | null; lastActiveAt: number | null;
    liquidityUsd: number | null; volume24hUsd: number | null; priceUsd: number | null;
    lowLiquidityStreak: number; lowSince: number | null; poolCount: number; topPool: string | null;
    change24hPct: number | null; marketCapUsd: number | null; fdvUsd: number | null; quoteMint: string | null;
    /** Distinct DEX ids of its pools, as stored (unsorted, uncleaned). */
    dexes: string[];
    details: TokenDetails | null;
  }>;
  /** Company id -> the time of its star_to_planet event. */
  becamePlanetAt: Map<string, number>;
  /** Company id -> launch events with at > takenAt - 86400. */
  launches24h: Map<string, number>;
  latestEvents: Array<{ at: number; kind: string; mint: string; companyId: string; ruleId: string | null; detailJson: string | null }>;
}

interface CompanyRow {
  id: string; symbol: string | null; name: string | null; asset_type: string | null; unlisted: number; has_solana: number;
  price_usd: number | null; market_cap_usd: number | null; volume_usd: number | null; markets_updated_at: number | null;
}
interface TokenRow {
  mint: string; company_id: string; issuer_id: string | null; issuer_name: string | null; symbol: string | null;
  price_usd: number | null; liquidity_usd: number | null; volume_24h_usd: number | null; price_change_24h_pct: number | null; fetched_at: number | null;
}
interface MemecoinRow {
  mint: string; company_id: string; name: string | null; symbol: string | null; origin_dex: string | null;
  tier: Tier; tier_since: number; first_pool_created_at: number | null; last_active_at: number | null;
  liquidity_usd: number | null; volume_24h_usd: number | null; price_usd: number | null;
  low_liquidity_streak: number; last_check_sweep: number | null; price_change_24h_pct?: number | null;
  market_cap_usd?: number | null; fdv_usd?: number | null;
}
interface EventRow {
  at: number; kind: string; mint: string; company_id: string; rule_id: string | null; detail_json: string | null;
}

interface TokenDetailsRow {
  mint: string; holders: number | null; top10_pct: number | null; mint_authority: number | null; freeze_authority: number | null;
  /** When the values were read; null when the token was only ever checked (no usable answer yet). */
  fetched_at: number | null;
}
interface PoolDetailsRow { address: string; locked_liquidity_pct: number | null; fetched_at: number | null }

const one = <T>(db: Db, sql: string, ...params: unknown[]): T => db.prepare(sql).get(...params) as T;

/**
 * SQL that is true when `column` holds a mint that can be a memecoin: not a currency stocks are quoted in, not a token
 * the owner excluded, not a listed stock token (the rule ingest.ts applies, canBeMemecoin). Rows an earlier release stored for such tokens stay
 * in the database and are left out here, before anything is counted. Bind NEVER_MEMECOIN_MINTS where the fragment sits.
 * company_tokens exists in every recorder database, recorder-v4 included.
 */
export const NEVER_MEMECOIN_MINTS = [...BASE_CURRENCIES, ...EXCLUDED_TOKENS].map((c) => c.mint);
export const canBeMemecoinSql = (column: string): string =>
  `(${column} NOT IN (SELECT mint FROM company_tokens) AND ${column} NOT IN (${NEVER_MEMECOIN_MINTS.map(() => '?').join(', ')}))`;

interface PoolSummary { count: number; top: string; topLiquidity: number; topQuote: string; dexes: Set<string> }

/**
 * Per memecoin, its pool count, deepest pool (and that pool's quote mint) and the DEXes of its pools.
 * A pool belongs to the company its quote mint maps to, or to the unlisted stand-in `UNLISTED + quoteMint`:
 * the rule ingest.ts uses (poolsOfMemecoin). The deepest pool is the highest liquidity (missing counts as 0),
 * ties to the lower address, as in ingest.ts. One walk over the pools serves every memecoin.
 */
function poolSummaries(db: Db): Map<string, PoolSummary> {
  const out = new Map<string, PoolSummary>();
  const rows = db
    .prepare(
      `SELECT p.address, p.base_mint, p.quote_mint, p.dex, p.liquidity_usd,
              COALESCE(ct.company_id, ? || p.quote_mint) AS company_id
       FROM pools p LEFT JOIN company_tokens ct ON ct.mint = p.quote_mint`,
    )
    .iterate(UNLISTED) as IterableIterator<{
      address: string; base_mint: string; quote_mint: string; dex: string | null; liquidity_usd: number | null; company_id: string;
    }>;
  for (const r of rows) {
    const key = `${r.company_id}\u0000${r.base_mint}`;
    const liquidity = r.liquidity_usd ?? 0;
    const cur = out.get(key);
    if (!cur) out.set(key, { count: 1, top: r.address, topLiquidity: liquidity, topQuote: r.quote_mint, dexes: new Set(r.dex === null ? [] : [r.dex]) });
    else {
      cur.count++;
      if (r.dex !== null) cur.dexes.add(r.dex);
      if (liquidity > cur.topLiquidity || (liquidity === cur.topLiquidity && r.address < cur.top)) {
        cur.top = r.address;
        cur.topLiquidity = liquidity;
        cur.topQuote = r.quote_mint;
      }
    }
  }
  return out;
}

/**
 * The recorder-v4 database has none of the newer tables, and its pools and memecoins lack the 24h change column.
 * A missing table reads as empty and is never created here; a missing column reads as null because
 * `SELECT *` simply does not return it.
 */
export const hasTable = (db: Db, name: string): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;

const mark = (v: number | null): boolean | null => (v === 1 ? true : v === 0 ? false : null);

/** The details of every token and of every pool that has any, by mint and by pool address. */
function detailTables(db: Db): { tokens: Map<string, TokenDetailsRow>; pools: Map<string, PoolDetailsRow> } {
  const tokens = new Map<string, TokenDetailsRow>();
  const pools = new Map<string, PoolDetailsRow>();
  if (hasTable(db, 'token_details')) {
    for (const r of db.prepare('SELECT mint, holders, top10_pct, mint_authority, freeze_authority, fetched_at FROM token_details').all() as TokenDetailsRow[]) tokens.set(r.mint, r);
  }
  if (hasTable(db, 'pool_details')) {
    for (const r of db.prepare('SELECT address, locked_liquidity_pct, fetched_at FROM pool_details').all() as PoolDetailsRow[]) pools.set(r.address, r);
  }
  return { tokens, pools };
}

function detailsOf(token: TokenDetailsRow | undefined, pool: PoolDetailsRow | undefined): TokenDetails | null {
  if (token === undefined && pool === undefined) return null;
  return {
    holders: token?.holders ?? null,
    top10Pct: token?.top10_pct ?? null,
    mintAuthority: mark(token?.mint_authority ?? null),
    freezeAuthority: mark(token?.freeze_authority ?? null),
    detailsFetchedAt: token?.fetched_at ?? null,
    lockedLiquidityPct: pool?.locked_liquidity_pct ?? null,
    lockedFetchedAt: pool?.fetched_at ?? null,
  };
}

/** Reads everything in one read transaction, so the snapshot is one consistent moment. */
export function takeSnapshot(db: Db, now: number): Snapshot {
  return db.transaction((): Snapshot => {
    const ended = getMeta(db, ENDED_KEY);
    const refused = getMeta(db, REFUSED_KEY);
    const lasts = JOB_NAMES.map((j) => getMeta(db, lastKey(j))).filter((t): t is number => t !== undefined);

    const summaries = poolSummaries(db);
    const details = detailTables(db);
    const memecoins = (db.prepare(`SELECT * FROM memecoins WHERE ${canBeMemecoinSql('mint')}`).all(...NEVER_MEMECOIN_MINTS) as MemecoinRow[]).map((m) => {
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
        change24hPct: m.price_change_24h_pct ?? null,
        marketCapUsd: m.market_cap_usd ?? null,
        fdvUsd: m.fdv_usd ?? null,
        quoteMint: pools?.topQuote ?? null,
        dexes: pools ? [...pools.dexes] : [],
        details: detailsOf(details.tokens.get(m.mint), pools ? details.pools.get(pools.top) : undefined),
      };
    });

    // A stand-in planet (`UNLISTED + quoteMint`) has no company_tokens row; its quote token's figures are in
    // stock_tokens all the same, so it is added under the stand-in with no issuer and the stand-in's symbol.
    const withStockTokens = hasTable(db, 'stock_tokens');
    const tokensSql = withStockTokens
      ? `SELECT ct.mint, ct.company_id, ct.issuer_id, ct.issuer_name, ct.symbol,
                st.price_usd, st.liquidity_usd, st.volume_24h_usd, st.price_change_24h_pct, st.fetched_at
         FROM company_tokens ct LEFT JOIN stock_tokens st ON st.mint = ct.mint
         UNION ALL
         SELECT st.mint, c.id AS company_id, NULL AS issuer_id, NULL AS issuer_name, c.symbol,
                st.price_usd, st.liquidity_usd, st.volume_24h_usd, st.price_change_24h_pct, st.fetched_at
         FROM stock_tokens st JOIN companies c ON c.id = ? || st.mint AND c.unlisted = 1
         WHERE st.mint NOT IN (SELECT mint FROM company_tokens)`
      : `SELECT mint, company_id, issuer_id, issuer_name, symbol,
                NULL AS price_usd, NULL AS liquidity_usd, NULL AS volume_24h_usd, NULL AS price_change_24h_pct, NULL AS fetched_at
         FROM company_tokens`;

    const becamePlanetAt = new Map<string, number>();
    for (const r of db.prepare(`SELECT company_id, MIN(at) AS at FROM events WHERE kind = 'star_to_planet' AND ${canBeMemecoinSql('mint')} GROUP BY company_id`).all(...NEVER_MEMECOIN_MINTS) as Array<{ company_id: string; at: number }>) {
      becamePlanetAt.set(r.company_id, r.at);
    }
    // A company's one star_to_planet sits at its earliest launch. When that launch was a token that cannot be a
    // memecoin, the company became a planet with its earliest real launch instead.
    for (const r of db.prepare(`SELECT company_id, MIN(at) AS at FROM events WHERE kind = 'launch' AND ${canBeMemecoinSql('mint')} GROUP BY company_id`).all(...NEVER_MEMECOIN_MINTS) as Array<{ company_id: string; at: number }>) {
      if (!becamePlanetAt.has(r.company_id)) becamePlanetAt.set(r.company_id, r.at);
    }
    const launches24h = new Map<string, number>();
    for (const r of db.prepare(`SELECT company_id, COUNT(*) AS n FROM events WHERE kind = 'launch' AND at > ? AND ${canBeMemecoinSql('mint')} GROUP BY company_id`).all(now - DAY, ...NEVER_MEMECOIN_MINTS) as Array<{ company_id: string; n: number }>) {
      launches24h.set(r.company_id, r.n);
    }

    return {
      takenAt: now,
      state: ended !== undefined ? 'ended' : refused !== undefined ? 'paused' : 'live',
      // the recorder keeps no start marker; its first pool sighting is when it began recording
      recordingStartedAt: one<{ t: number | null }>(db, 'SELECT MIN(first_seen_at) AS t FROM pools').t,
      recordingEndedAt: ended ?? null,
      lastRecordedAt: lasts.length > 0 ? Math.max(...lasts) : null,
      poolCount: one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM pools WHERE ${canBeMemecoinSql('base_mint')}`, ...NEVER_MEMECOIN_MINTS).n,
      apiCallsTotal: one<{ n: number }>(db, 'SELECT COALESCE(SUM(calls), 0) AS n FROM api_calls').n,
      companies: (db.prepare('SELECT * FROM companies').all() as CompanyRow[]).map((c) => ({
        id: c.id, symbol: c.symbol, name: c.name, assetType: c.asset_type, unlisted: c.unlisted === 1, hasSolana: c.has_solana === 1,
        priceUsd: c.price_usd, marketCapUsd: c.market_cap_usd, volumeUsd: c.volume_usd, marketsUpdatedAt: c.markets_updated_at,
      })),
      tokens: ((withStockTokens ? db.prepare(tokensSql).all(UNLISTED) : db.prepare(tokensSql).all()) as TokenRow[]).map((t) => ({
        mint: t.mint, companyId: t.company_id, issuerId: t.issuer_id, issuerName: t.issuer_name, symbol: t.symbol,
        priceUsd: t.price_usd, liquidityUsd: t.liquidity_usd, volume24hUsd: t.volume_24h_usd, change24hPct: t.price_change_24h_pct, fetchedAt: t.fetched_at,
      })),
      memecoins,
      becamePlanetAt,
      launches24h,
      latestEvents: (db.prepare(`SELECT at, kind, mint, company_id, rule_id, detail_json FROM events
         WHERE kind IN (${ARRIVAL_KINDS.map(() => '?').join(', ')}) AND ${canBeMemecoinSql('mint')}
         ORDER BY at DESC, id DESC LIMIT ?`).all(...ARRIVAL_KINDS, ...NEVER_MEMECOIN_MINTS, ARRIVALS_LIMIT) as EventRow[]).map((e) => ({
        at: e.at, kind: e.kind, mint: e.mint, companyId: e.company_id, ruleId: e.rule_id, detailJson: e.detail_json,
      })),
    };
  })();
}
