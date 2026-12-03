import { RULES, decideTier, type Tier } from '@solarsystem/shared';
import type { Db } from './db.js';
import type { PoolRow } from './megafilter.js';

export type SweepKind = 'partial' | 'active' | 'full';
export interface IngestResult {
  newPools: number;
  newMemecoins: number;
  events: number;
}

const DAY = 86400;
const UNLISTED = 'unlisted:';
/** Relative move in liquidity or volume that earns a new observation row. */
const OBSERVATION_MOVE = 0.01;

interface PoolStored {
  address: string;
  dex: string | null;
  created_at: number | null;
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  price_usd: number | null;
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
      `INSERT INTO pools (address, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, volume_24h_usd, price_usd, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    updatePool: db.prepare(
      `UPDATE pools SET liquidity_usd = COALESCE(?, liquidity_usd), volume_24h_usd = COALESCE(?, volume_24h_usd),
         price_usd = COALESCE(?, price_usd), updated_at = ? WHERE address = ?`,
    ),
    poolsOfMemecoin: db.prepare(
      `SELECT address, dex, created_at, liquidity_usd, volume_24h_usd, price_usd FROM pools p
       WHERE base_mint = ? AND COALESCE((SELECT company_id FROM company_tokens WHERE mint = p.quote_mint), ? || p.quote_mint) = ?`,
    ),
    memecoin: db.prepare(
      'SELECT last_active_at, tier, tier_since, low_liquidity_streak, last_check_sweep, first_pool_created_at, name, symbol FROM memecoins WHERE mint = ? AND company_id = ?',
    ),
    companyMemecoinCount: db.prepare('SELECT COUNT(*) AS n FROM memecoins WHERE company_id = ?'),
    insertMemecoin: db.prepare(
      `INSERT INTO memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at,
         liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak, last_check_sweep)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    updateMemecoin: db.prepare(
      `UPDATE memecoins SET name = ?, symbol = ?, origin_dex = ?, first_pool_created_at = ?, last_active_at = ?,
         liquidity_usd = ?, volume_24h_usd = ?, price_usd = ?, tier = ?, tier_since = ?, low_liquidity_streak = ?, last_check_sweep = ?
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
    activePools: db.prepare(
      `SELECT address, base_mint, quote_mint FROM pools WHERE volume_24h_usd >= ? AND updated_at < ?`,
    ),
    zeroVolume: db.prepare('UPDATE pools SET volume_24h_usd = 0, updated_at = ? WHERE address = ?'),
    idleDust: db.prepare("SELECT mint, company_id FROM memecoins WHERE tier = 'dust' AND last_active_at < ?"),
    unlistedCompanies: db.prepare(
      `SELECT c.id AS unlisted_id, ct.company_id AS real_id FROM companies c
       JOIN company_tokens ct ON ct.mint = substr(c.id, ?) WHERE substr(c.id, 1, ?) = ?`,
    ),
    unlistedCompany: db.prepare('SELECT 1 FROM companies WHERE id = ?'),
    memecoinsOf: db.prepare('SELECT mint FROM memecoins WHERE company_id = ?'),
    mergeMemecoin: db.prepare(
      `UPDATE memecoins SET
         first_pool_created_at = CASE WHEN ? < COALESCE(first_pool_created_at, ?) THEN ? ELSE first_pool_created_at END,
         last_active_at = CASE WHEN ? > COALESCE(last_active_at, ?) THEN ? ELSE last_active_at END
       WHERE mint = ? AND company_id = ?`,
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
function stmts(db: Db): Stmts {
  let s = cache.get(db);
  if (!s) cache.set(db, (s = prepareAll(db)));
  return s;
}

function companyIdFor(s: Stmts, row: PoolRow, now: number): string {
  const found = s.companyOf.get(row.quoteMint) as { company_id: string } | undefined;
  if (found) {
    // The token is known now: fold any unlisted stand-in into the real company before anything resolves to it.
    const unlistedId = UNLISTED + row.quoteMint;
    if (s.unlistedCompany.get(unlistedId)) relinkCompany(s, unlistedId, found.company_id, now);
    return found.company_id;
  }
  const id = UNLISTED + row.quoteMint;
  s.insertCompany.run(id, row.quoteSymbol, row.quoteSymbol);
  return id;
}

function moved(was: number | null, now: number): boolean {
  const w = was ?? 0;
  if (w === 0) return now !== 0;
  return Math.abs(now - w) > OBSERVATION_MOVE * Math.abs(w);
}

interface Hint {
  name: string;
  symbol: string;
  poolAddress: string;
}

/**
 * Recomputes one memecoin from its pools, decides its tier and writes the events and observation.
 * `sweepId` (the sweep's start time) is null outside a counted sweep; a memecoin is checked for demotion
 * at most once per sweep id.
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
  const originDex = earliest.dex ?? '';
  const firstCreated = earliest.created_at ?? now;

  const stored = s.memecoin.get(mint, companyId) as MemecoinStored | undefined;
  const hint = hints.find((h) => h.poolAddress === earliest.address) ?? (stored ? undefined : hints[0]);
  const name = hint?.name ?? stored?.name ?? '';
  const symbol = hint?.symbol ?? stored?.symbol ?? '';

  const countsAsCheck = sweepId !== null && stored?.last_check_sweep !== sweepId;
  const checkSweep = countsAsCheck ? sweepId : (stored?.last_check_sweep ?? null);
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

  let events = 0;
  const write = (at: number, kind: string, ruleId: string | null, detail: object) => {
    s.insertEvent.run(at, kind, mint, companyId, ruleId, JSON.stringify(detail));
    events++;
  };

  if (!stored) {
    const first = (s.companyMemecoinCount.get(companyId) as { n: number }).n === 0;
    s.insertMemecoin.run(
      mint, companyId, name, symbol, originDex, firstCreated, lastActive,
      liquidity, volume, price, result.tier, now, result.lowLiquidityStreak, checkSweep,
    );
    if (!s.launchExists.get(mint, companyId)) {
      write(firstCreated, 'launch', null, { dex: originDex, liquidityUsd: liquidity });
      if (first) write(firstCreated, 'star_to_planet', null, {});
    }
  } else {
    const changed = result.tier !== stored.tier;
    s.updateMemecoin.run(
      name, symbol, originDex, firstCreated, lastActive, liquidity, volume, price,
      result.tier, changed ? now : stored.tier_since,
      result.lowLiquidityStreak, checkSweep, mint, companyId,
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

function relinkMemecoin(s: Stmts, mint: string, from: string, to: string, now: number): void {
  const mine = s.memecoin.get(mint, from) as MemecoinStored | undefined;
  const theirs = s.memecoin.get(mint, to) as MemecoinStored | undefined;
  if (theirs && mine) {
    // Keep the real row's tier state; take the earlier start and the later activity.
    const first = mine.first_pool_created_at ?? theirs.first_pool_created_at ?? now;
    const active = mine.last_active_at ?? 0;
    s.mergeMemecoin.run(first, first, first, active, active, active, mint, to);
    s.dropMemecoin.run(mint, from);
  } else if (mine) {
    s.moveMemecoin.run(to, mint, from);
  }
  s.moveObservations.run(to, mint, from);
  s.moveEvents.run(to, mint, from);
  s.dropLaunchDuplicates.run(mint, to, mint, to);
  s.dropStarDuplicates.run(to, to);
  recompute(s, mint, to, now, null, []);
}

function relinkCompany(s: Stmts, unlistedId: string, realId: string, now: number): number {
  const mints = (s.memecoinsOf.all(unlistedId) as Array<{ mint: string }>).map((m) => m.mint);
  for (const mint of mints) relinkMemecoin(s, mint, unlistedId, realId, now);
  s.dropCompany.run(unlistedId);
  return mints.length;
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
  o: { now: number; sweep: SweepKind; sweepStartedAt?: number },
): IngestResult {
  const sweepId = requireSweepStart(o.sweep, o.sweepStartedAt);
  const s = stmts(db);
  return db.transaction((): IngestResult => {
    const out: IngestResult = { newPools: 0, newMemecoins: 0, events: 0 };
    const groups = new Map<string, { mint: string; companyId: string; hints: Hint[] }>();
    for (const row of rows) {
      const companyId = companyIdFor(s, row, o.now);
      if (s.poolExists.get(row.address)) {
        s.updatePool.run(row.liquidityUsd, row.volume24hUsd, row.priceUsd, o.now, row.address);
      } else {
        s.insertPool.run(
          row.address, row.baseMint, row.quoteMint, row.dex, row.createdAt, o.now,
          row.liquidityUsd, row.volume24hUsd, row.priceUsd, o.now,
        );
        out.newPools++;
      }
      const key = `${companyId}\u0000${row.baseMint}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { mint: row.baseMint, companyId, hints: [] }));
      g.hints.push({ name: row.baseName, symbol: row.baseSymbol, poolAddress: row.address });
    }
    for (const g of groups.values()) {
      const r = recompute(s, g.mint, g.companyId, o.now, sweepId, g.hints);
      if (r.created) out.newMemecoins++;
      out.events += r.events;
    }
    return out;
  })();
}

export function finishSweep(
  db: Db,
  o: { now: number; sweep: 'active' | 'full'; seen: Set<string>; sweepStartedAt: number; complete: boolean },
): IngestResult {
  const sweepId = requireSweepStart(o.sweep, o.sweepStartedAt) as number;
  const s = stmts(db);
  return db.transaction((): IngestResult => {
    const out: IngestResult = { newPools: 0, newMemecoins: 0, events: 0 };
    relinkAll(s, o.now);
    const touched = new Map<string, { mint: string; companyId: string }>();
    const add = (mint: string, companyId: string) => touched.set(`${companyId}\u0000${mint}`, { mint, companyId });

    // Only a complete active sweep proves a pool fell off the list, and only pools nobody refreshed since it began.
    if (o.sweep === 'active' && o.complete) {
      const live = s.activePools.all(RULES.activeVolumeUsd.value, sweepId) as Array<{
        address: string;
        base_mint: string;
        quote_mint: string;
      }>;
      for (const p of live) {
        if (o.seen.has(p.address)) continue;
        s.zeroVolume.run(o.now, p.address);
        const c = s.companyOf.get(p.quote_mint) as { company_id: string } | undefined;
        add(p.base_mint, c?.company_id ?? UNLISTED + p.quote_mint);
      }
    }
    const cutoff = o.now - RULES.fadeAfterDays.value * DAY;
    for (const d of s.idleDust.all(cutoff) as Array<{ mint: string; company_id: string }>) add(d.mint, d.company_id);

    for (const t of touched.values()) out.events += recompute(s, t.mint, t.companyId, o.now, sweepId, []).events;
    return out;
  })();
}

function relinkAll(s: Stmts, now: number): number {
  const rows = s.unlistedCompanies.all(UNLISTED.length + 1, UNLISTED.length, UNLISTED) as Array<{
    unlisted_id: string;
    real_id: string;
  }>;
  let n = 0;
  for (const r of rows) n += relinkCompany(s, r.unlisted_id, r.real_id, now);
  return n;
}

/**
 * Moves memecoins from `unlisted:<mint>` to the real company once the token is known, merging with any
 * row already there. History is kept; only duplicate launch and star_to_planet events are dropped.
 * Returns the number of memecoins relinked.
 */
export function relinkUnlisted(db: Db, now: number = Math.floor(Date.now() / 1000)): number {
  const s = stmts(db);
  return db.transaction(() => relinkAll(s, now))();
}
