import { RULES, decideTier, isNeverMemecoin, type Tier } from '@solarsystem/shared';
import type { Db } from './db.js';
import type { PoolRow } from './megafilter.js';
import { relinkPending } from './relink.js';

export type SweepKind = 'partial' | 'active' | 'full' | 'wide';
/** Which listing first stored a pool: undefined for the main listing, 'wide' for the wider collection. */
export type PoolSource = 'wide';
export interface IngestResult {
  newPools: number;
  newMemecoins: number;
  events: number;
}

const DAY = 86400;
/** A quote mint with no company goes under the stand-in company `UNLISTED + quoteMint`. */
export const UNLISTED = 'unlisted:';
/** Relative move in liquidity or volume that earns a new observation row. */
const OBSERVATION_MOVE = 0.01;

interface PoolStored {
  address: string;
  dex: string | null;
  created_at: number | null;
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  price_usd: number | null;
  price_change_24h_pct: number | null;
  market_cap_usd: number | null;
  fdv_usd: number | null;
  /** When liquidity_usd was last really read (a non-null value arrived); never moved by zeroing. */
  liquidity_read_at: number | null;
}
interface MemecoinStored {
  last_active_at: number | null;
  tier: Tier;
  tier_since: number;
  low_liquidity_streak: number;
  last_check_sweep: number | null;
  first_pool_created_at: number | null;
  name: string | null;
  symbol: string | null;
}
interface ObservationStored {
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  tier: Tier;
}

function prepareAll(db: Db) {
  return {
    companyOf: db.prepare('SELECT company_id FROM company_tokens WHERE mint = ?'),
    insertCompany: db.prepare(
      'INSERT OR IGNORE INTO companies (id, symbol, name, unlisted, has_solana) VALUES (?, ?, ?, 1, 1)',
    ),
    poolExists: db.prepare('SELECT 1 FROM pools WHERE address = ?'),
    insertPool: db.prepare(
      `INSERT INTO pools (address, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, volume_24h_usd, price_usd, updated_at, liquidity_read_at, price_change_24h_pct, source, market_cap_usd, fdv_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    // The 24h change, market cap and FDV are written as read, null included: they have no age of their own, so a kept old one would pass for current.
    updatePool: db.prepare(
      `UPDATE pools SET liquidity_usd = COALESCE(?, liquidity_usd), volume_24h_usd = COALESCE(?, volume_24h_usd),
         price_usd = COALESCE(?, price_usd), updated_at = ?, liquidity_read_at = COALESCE(?, liquidity_read_at),
         price_change_24h_pct = ?, market_cap_usd = ?, fdv_usd = ? WHERE address = ?`,
    ),
    poolsOfMemecoin: db.prepare(
      `SELECT address, dex, created_at, liquidity_usd, volume_24h_usd, price_usd, price_change_24h_pct, market_cap_usd, fdv_usd, liquidity_read_at FROM pools p
       WHERE base_mint = ? AND COALESCE((SELECT company_id FROM company_tokens WHERE mint = p.quote_mint), ? || p.quote_mint) = ?`,
    ),
    memecoin: db.prepare(
      'SELECT last_active_at, tier, tier_since, low_liquidity_streak, last_check_sweep, first_pool_created_at, name, symbol FROM memecoins WHERE mint = ? AND company_id = ?',
    ),
    companyMemecoinCount: db.prepare('SELECT COUNT(*) AS n FROM memecoins WHERE company_id = ?'),
    insertMemecoin: db.prepare(
      `INSERT INTO memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at,
         liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak, last_check_sweep, price_change_24h_pct, market_cap_usd, fdv_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    updateMemecoin: db.prepare(
      `UPDATE memecoins SET name = ?, symbol = ?, origin_dex = ?, first_pool_created_at = ?, last_active_at = ?,
         liquidity_usd = ?, volume_24h_usd = ?, price_usd = ?, tier = ?, tier_since = ?, low_liquidity_streak = ?, last_check_sweep = ?, price_change_24h_pct = ?, market_cap_usd = ?, fdv_usd = ?
       WHERE mint = ? AND company_id = ?`,
    ),
    lastObservation: db.prepare(
      `SELECT liquidity_usd, volume_24h_usd, tier FROM observations WHERE company_id = ? AND mint = ?
       ORDER BY observed_at DESC, rowid DESC LIMIT 1`,
    ),
    insertObservation: db.prepare(
      `INSERT INTO observations (mint, company_id, observed_at, liquidity_usd, volume_24h_usd, price_usd, tier)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertEvent: db.prepare(
      'INSERT INTO events (at, kind, mint, company_id, rule_id, detail_json) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    launchExists: db.prepare("SELECT 1 FROM events WHERE kind = 'launch' AND mint = ? AND company_id = ?"),
    // keeps a company's single star_to_planet at its earliest launch (the relink rule): only ever moves it earlier
    starToEarlier: db.prepare(
      "UPDATE events SET at = ?, mint = ? WHERE kind = 'star_to_planet' AND company_id = ? AND at > ?",
    ),
    // each listing zeroes only the pools it stored first: the main listing never sees a wider pool, and the reverse
    activePools: db.prepare(
      `SELECT address, base_mint, quote_mint FROM pools WHERE volume_24h_usd >= ? AND updated_at < ? AND source IS NULL`,
    ),
    widePools: db.prepare(
      `SELECT address, base_mint, quote_mint, updated_at FROM pools WHERE volume_24h_usd >= ? AND source = 'wide'`,
    ),
    widePool: db.prepare("SELECT address, base_mint, quote_mint FROM pools WHERE address = ? AND source = 'wide'"),
    zeroVolume: db.prepare('UPDATE pools SET volume_24h_usd = 0, updated_at = ? WHERE address = ?'),
    idleDust: db.prepare("SELECT mint, company_id FROM memecoins WHERE tier = 'dust' AND last_active_at < ?"),
    idleMoons: db.prepare("SELECT mint, company_id FROM memecoins WHERE tier = 'moon' AND last_active_at < ?"),
  };
}
type Stmts = ReturnType<typeof prepareAll>;

const cache = new WeakMap<Db, Stmts>();
function stmts(db: Db): Stmts {
  let s = cache.get(db);
  if (!s) cache.set(db, (s = prepareAll(db)));
  return s;
}

/**
 * Whether a token may be stored as a memecoin: not a currency stocks are quoted in or a token the owner excluded
 * (isNeverMemecoin), and not a listed stock token.
 * A stock token stored as a memecoin before the company list knew it stays in the database; the publisher leaves it out.
 */
export function canBeMemecoin(db: Db, mint: string): boolean {
  return !isNeverMemecoin(mint) && !stmts(db).companyOf.get(mint);
}

function companyIdFor(s: Stmts, row: PoolRow): string {
  const found = s.companyOf.get(row.quoteMint) as { company_id: string } | undefined;
  if (found) return found.company_id;
  const id = UNLISTED + row.quoteMint;
  s.insertCompany.run(id, row.quoteSymbol, row.quoteSymbol);
  return id;
}

function moved(was: number | null, now: number): boolean {
  const w = was ?? 0;
  if (w === 0) return now !== 0;
  return Math.abs(now - w) > OBSERVATION_MOVE * Math.abs(w);
}

interface Group {
  mint: string;
  companyId: string;
  hints: Hint[];
  /** False when the memecoin is only here because of a relink: no demotion check is counted for it. */
  counted: boolean;
}
const groupKey = (companyId: string, mint: string) => `${companyId}\u0000${mint}`;

interface Hint {
  name: string;
  symbol: string;
  poolAddress: string;
}

/**
 * Recomputes one memecoin from its pools, decides its tier and writes the events and observation.
 * `sweepId` is null outside a sweep (partial calls never count a check); a memecoin is checked for demotion
 * at most once per moonDemoteMinGapSec between fresh readings of its deepest pool.
 */
function recompute(
  s: Stmts,
  mint: string,
  companyId: string,
  now: number,
  sweepId: number | null,
  hints: Hint[],
): { created: boolean; events: number } {
  const pools = s.poolsOfMemecoin.all(mint, UNLISTED, companyId) as PoolStored[];
  if (pools.length === 0) return { created: false, events: 0 };

  let earliest = pools[0]!;
  let deepest = pools[0]!;
  let volume = 0;
  for (const p of pools) {
    if (
      (p.created_at ?? Infinity) < (earliest.created_at ?? Infinity) ||
      ((p.created_at ?? Infinity) === (earliest.created_at ?? Infinity) && p.address < earliest.address)
    )
      earliest = p;
    const pl = p.liquidity_usd ?? 0;
    const dl = deepest.liquidity_usd ?? 0;
    if (pl > dl || (pl === dl && p.address < deepest.address)) deepest = p;
    volume += p.volume_24h_usd ?? 0;
  }
  const liquidity = deepest.liquidity_usd ?? 0;
  const price = deepest.price_usd;
  const change = deepest.price_change_24h_pct;
  const marketCap = deepest.market_cap_usd;
  const fdv = deepest.fdv_usd;
  const originDex = earliest.dex ?? '';
  const firstCreated = earliest.created_at ?? now;

  const stored = s.memecoin.get(mint, companyId) as MemecoinStored | undefined;
  const hint = hints.find((h) => h.poolAddress === earliest.address) ?? (stored ? undefined : hints[0]);
  const name = hint?.name ?? stored?.name ?? '';
  const symbol = hint?.symbol ?? stored?.symbol ?? '';

  // "Low since": `last_check_sweep` is when the current low state was first observed (NULL when there is none).
  // The first low observation is any non-partial call; it starts the clock at this call's `now`. The confirming
  // check needs a fresh reading of the current deepest pool (`liquidity_read_at`, which zeroing and null-liquidity
  // rows never move) at least moonDemoteMinGapSec after that. Partial calls and relinks count neither.
  // decideTier resets the streak to 0 whenever liquidity is back at or above the demotion bar, on any call.
  const lastCheck = stored?.last_check_sweep ?? null;
  const storedStreak = stored?.low_liquidity_streak ?? 0;
  const readAt = deepest.liquidity_read_at;
  const countsAsCheck =
    sweepId !== null &&
    (storedStreak === 0 ||
      (readAt !== null && lastCheck !== null && readAt - lastCheck >= RULES.moonDemoteMinGapSec.value));
  const active = volume >= RULES.activeVolumeUsd.value;
  const lastActive = active ? now : (stored?.last_active_at ?? firstCreated);
  const result = decideTier({
    liquidityUsd: liquidity,
    volume24hUsd: volume,
    lastActiveAt: lastActive,
    now,
    previousTier: stored?.tier ?? null,
    lowLiquidityStreak: stored?.low_liquidity_streak ?? 0,
    countsAsCheck,
  });
  // no low state: no clock; a new low state: the clock starts now; an ongoing one keeps its start
  const checkSweep = result.lowLiquidityStreak === 0 ? null : storedStreak === 0 ? now : lastCheck;

  let events = 0;
  const write = (at: number, kind: string, ruleId: string | null, detail: object) => {
    s.insertEvent.run(at, kind, mint, companyId, ruleId, JSON.stringify(detail));
    events++;
  };

  if (!stored) {
    const first = (s.companyMemecoinCount.get(companyId) as { n: number }).n === 0;
    s.insertMemecoin.run(
      mint, companyId, name, symbol, originDex, firstCreated, lastActive,
      liquidity, volume, price, result.tier, now, result.lowLiquidityStreak, checkSweep, change, marketCap, fdv,
    );
    if (!s.launchExists.get(mint, companyId)) {
      write(firstCreated, 'launch', null, { dex: originDex, liquidityUsd: liquidity });
      // the first full sweep reads newest first: an older launch seen later takes over the star (an update, not a new event)
      if (first) write(firstCreated, 'star_to_planet', null, {});
      else s.starToEarlier.run(firstCreated, mint, companyId, firstCreated);
    }
  } else {
    const changed = result.tier !== stored.tier;
    s.updateMemecoin.run(
      name, symbol, originDex, firstCreated, lastActive, liquidity, volume, price,
      result.tier, changed ? now : stored.tier_since,
      result.lowLiquidityStreak, checkSweep, change, marketCap, fdv, mint, companyId,
    );
    if (changed) {
      const kind = result.tier === 'moon' ? 'promoted' : stored.tier === 'moon' ? 'demoted'
        : result.tier === 'faded' ? 'faded' : stored.tier === 'faded' ? 'revived' : null;
      if (kind) write(now, kind, result.reason.ruleId, result.reason.values);
    }
  }

  const last = s.lastObservation.get(companyId, mint) as ObservationStored | undefined;
  if (!last || last.tier !== result.tier || moved(last.liquidity_usd, liquidity) || moved(last.volume_24h_usd, volume)) {
    s.insertObservation.run(mint, companyId, now, liquidity, volume, price, result.tier);
  }
  return { created: !stored, events };
}

function requireSweepStart(sweep: SweepKind, at: number | undefined): number | null {
  if (sweep === 'partial') return null;
  if (typeof at !== 'number' || !Number.isFinite(at)) {
    throw new Error(`sweepStartedAt is required for a '${sweep}' sweep`);
  }
  return at;
}

export function ingestPools(
  db: Db,
  rows: PoolRow[],
  o: { now: number; sweep: SweepKind; sweepStartedAt?: number; source?: PoolSource },
): IngestResult {
  const sweepId = requireSweepStart(o.sweep, o.sweepStartedAt);
  const s = stmts(db);
  return db.transaction((): IngestResult => {
    const out: IngestResult = { newPools: 0, newMemecoins: 0, events: 0 };
    // First: fold known tokens' unlisted stand-ins into their companies, before anything resolves a company.
    const groups = new Map<string, Group>();
    for (const r of relinkPending(db)) groups.set(groupKey(r.companyId, r.mint), { ...r, hints: [], counted: false });
    for (const row of rows) {
      // a pool whose token cannot be a memecoin leaves no trace: no pool, no stand-in company, no memecoin
      if (!canBeMemecoin(db, row.baseMint)) continue;
      const companyId = companyIdFor(s, row);
      // only a row that carries a liquidity value is a reading of it
      const readAt = row.liquidityUsd !== null ? o.now : null;
      if (s.poolExists.get(row.address)) {
        s.updatePool.run(row.liquidityUsd, row.volume24hUsd, row.priceUsd, o.now, readAt, row.change24hPct ?? null, row.marketCapUsd ?? null, row.fdvUsd ?? null, row.address);
      } else {
        s.insertPool.run(
          row.address, row.baseMint, row.quoteMint, row.dex, row.createdAt, o.now,
          row.liquidityUsd, row.volume24hUsd, row.priceUsd, o.now, readAt, row.change24hPct ?? null, o.source ?? null, row.marketCapUsd ?? null, row.fdvUsd ?? null,
        );
        out.newPools++;
      }
      const key = groupKey(companyId, row.baseMint);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { mint: row.baseMint, companyId, hints: [], counted: true }));
      g.counted = true;
      g.hints.push({ name: row.baseName, symbol: row.baseSymbol, poolAddress: row.address });
    }
    for (const g of groups.values()) {
      const r = recompute(s, g.mint, g.companyId, o.now, g.counted ? sweepId : null, g.hints);
      if (r.created) out.newMemecoins++;
      out.events += r.events;
    }
    return out;
  })();
}

/**
 * What a wider pass may zero, each stock token by its own reads. A wide pool not seen in the pass is zeroed when its
 * stock token was read to its natural end in the pass and the pool was not refreshed since that token's previous
 * natural end (`cutoffByMint`); or when its token is no longer a target and the pool was not refreshed since the
 * previous pass began (`untargetedOlderThan`). A pool of a target not read to its end is left alone. `gone`: pools
 * the direct refresh asked for and the endpoint did not return; they are zeroed.
 */
export interface WideZeroing {
  cutoffByMint: ReadonlyMap<string, number>;
  targets: ReadonlySet<string>;
  untargetedOlderThan?: number;
  gone: ReadonlySet<string>;
}

export function finishSweep(
  db: Db,
  o: {
    now: number;
    sweep: 'active' | 'full' | 'wide';
    seen: Set<string>;
    sweepStartedAt: number;
    complete: boolean;
    /** Start of the previous complete active sweep: only pools nothing refreshed since then may be zeroed. */
    zeroOlderThan?: number;
    /** For a wider pass: what it may zero. Without it a wider pass zeroes nothing. */
    wide?: WideZeroing;
  },
): IngestResult {
  const sweepId = requireSweepStart(o.sweep, o.sweepStartedAt) as number;
  const s = stmts(db);
  return db.transaction((): IngestResult => {
    const out: IngestResult = { newPools: 0, newMemecoins: 0, events: 0 };
    const touched = new Map<string, { mint: string; companyId: string; counted: boolean }>();
    const add = (mint: string, companyId: string) => touched.set(groupKey(companyId, mint), { mint, companyId, counted: true });
    for (const r of relinkPending(db)) touched.set(groupKey(r.companyId, r.mint), { ...r, counted: false });

    const zero = (p: { address: string; base_mint: string; quote_mint: string }) => {
      s.zeroVolume.run(o.now, p.address);
      const c = s.companyOf.get(p.quote_mint) as { company_id: string } | undefined;
      add(p.base_mint, c?.company_id ?? UNLISTED + p.quote_mint);
    };
    type Live = { address: string; base_mint: string; quote_mint: string; updated_at: number };
    // Only a complete active sweep proves a pool fell off the list, and only pools nobody refreshed since the previous complete one began (the order shifts while a sweep reads).
    // Each listing zeroes only its own pools: a stale volume left on a pool nobody reads would keep its memecoin active for ever.
    if (o.sweep === 'active' && o.complete && typeof o.zeroOlderThan === 'number') {
      for (const p of s.activePools.all(RULES.activeVolumeUsd.value, o.zeroOlderThan) as Live[]) if (!o.seen.has(p.address)) zero(p);
    }
    if (o.sweep === 'wide' && o.wide) {
      const w = o.wide;
      for (const p of s.widePools.all(RULES.activeVolumeUsd.value) as Live[]) {
        if (o.seen.has(p.address) || w.gone.has(p.address)) continue;
        const cut = w.cutoffByMint.get(p.quote_mint);
        const old = cut !== undefined
          ? p.updated_at < cut
          : !w.targets.has(p.quote_mint) && w.untargetedOlderThan !== undefined && p.updated_at < w.untargetedOlderThan;
        if (old) zero(p);
      }
      for (const a of w.gone) {
        const p = s.widePool.get(a) as Live | undefined;
        if (p) zero(p);
      }
    }
    const cutoff = o.now - RULES.fadeAfterDays.value * DAY;
    for (const d of s.idleDust.all(cutoff) as Array<{ mint: string; company_id: string }>) add(d.mint, d.company_id);
    // a moon whose pools are no longer read is never refreshed by a row, so silence must be judged here
    const silentSince = o.now - RULES.moonSilentDays.value * DAY;
    for (const m of s.idleMoons.all(silentSince) as Array<{ mint: string; company_id: string }>) add(m.mint, m.company_id);

    for (const t of touched.values()) out.events += recompute(s, t.mint, t.companyId, o.now, t.counted ? sweepId : null, []).events;
    return out;
  })();
}

/**
 * Public entry for the company-refresh job: folds unlisted stand-ins whose token is now known into their
 * company and recomputes the affected memecoins (no demotion check counted). Returns how many were relinked.
 */
export function relinkUnlisted(db: Db, now: number): number {
  const s = stmts(db);
  return db.transaction((): number => {
    const moved = relinkPending(db);
    for (const r of moved) recompute(s, r.mint, r.companyId, now, null, []);
    return moved.length;
  })();
}
