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
      'SELECT last_active_at, tier, tier_since, low_liquidity_streak, name, symbol FROM memecoins WHERE mint = ? AND company_id = ?',
    ),
    companyMemecoinCount: db.prepare('SELECT COUNT(*) AS n FROM memecoins WHERE company_id = ?'),
    insertMemecoin: db.prepare(
      `INSERT INTO memecoins (mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at,
         liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    updateMemecoin: db.prepare(
      `UPDATE memecoins SET name = ?, symbol = ?, origin_dex = ?, first_pool_created_at = ?, last_active_at = ?,
         liquidity_usd = ?, volume_24h_usd = ?, price_usd = ?, tier = ?, tier_since = ?, low_liquidity_streak = ?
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
      `SELECT address, base_mint, quote_mint FROM pools WHERE volume_24h_usd >= ?`,
    ),
    zeroVolume: db.prepare('UPDATE pools SET volume_24h_usd = 0, updated_at = ? WHERE address = ?'),
    idleDust: db.prepare("SELECT mint, company_id FROM memecoins WHERE tier = 'dust' AND last_active_at < ?"),
    unlistedMemecoins: db.prepare(
      `SELECT m.mint AS mint, m.company_id AS unlisted_id, ct.company_id AS real_id
       FROM memecoins m JOIN company_tokens ct ON ct.mint = substr(m.company_id, ?)
       WHERE substr(m.company_id, 1, ?) = ?`,
    ),
    memecoinExists: db.prepare('SELECT 1 FROM memecoins WHERE mint = ? AND company_id = ?'),
    moveMemecoin: db.prepare('UPDATE memecoins SET company_id = ? WHERE mint = ? AND company_id = ?'),
    moveObservations: db.prepare('UPDATE observations SET company_id = ? WHERE mint = ? AND company_id = ?'),
    moveEvents: db.prepare('UPDATE events SET company_id = ? WHERE mint = ? AND company_id = ?'),
    dropMemecoin: db.prepare('DELETE FROM memecoins WHERE mint = ? AND company_id = ?'),
    dropObservations: db.prepare('DELETE FROM observations WHERE mint = ? AND company_id = ?'),
    dropEvents: db.prepare('DELETE FROM events WHERE mint = ? AND company_id = ?'),
    dropUnlistedCompany: db.prepare(
      'DELETE FROM companies WHERE id = ? AND NOT EXISTS (SELECT 1 FROM memecoins WHERE company_id = ?)',
    ),
  };
}
type Stmts = ReturnType<typeof prepareAll>;

const cache = new WeakMap<Db, Stmts>();
function stmts(db: Db): Stmts {
  let s = cache.get(db);
  if (!s) cache.set(db, (s = prepareAll(db)));
  return s;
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

interface Hint {
  name: string;
  symbol: string;
  poolAddress: string;
}

/** Recomputes one memecoin from its pools, decides its tier and writes the events and observation. */
function recompute(
  s: Stmts,
  mint: string,
  companyId: string,
  now: number,
  countsAsCheck: boolean,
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
      liquidity, volume, price, result.tier, now, result.lowLiquidityStreak,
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
      result.lowLiquidityStreak, mint, companyId,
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

export function ingestPools(db: Db, rows: PoolRow[], o: { now: number; sweep: SweepKind }): IngestResult {
  const s = stmts(db);
  return db.transaction((): IngestResult => {
    const out: IngestResult = { newPools: 0, newMemecoins: 0, events: 0 };
    const groups = new Map<string, { mint: string; companyId: string; hints: Hint[] }>();
    for (const row of rows) {
      const companyId = companyIdFor(s, row);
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
      const r = recompute(s, g.mint, g.companyId, o.now, o.sweep !== 'partial', g.hints);
      if (r.created) out.newMemecoins++;
      out.events += r.events;
    }
    return out;
  })();
}

export function finishSweep(db: Db, o: { now: number; sweep: 'active' | 'full'; seen: Set<string> }): IngestResult {
  const s = stmts(db);
  return db.transaction((): IngestResult => {
    const out: IngestResult = { newPools: 0, newMemecoins: 0, events: 0 };
    const touched = new Map<string, { mint: string; companyId: string }>();
    const add = (mint: string, companyId: string) => touched.set(`${companyId}\u0000${mint}`, { mint, companyId });

    if (o.sweep === 'active') {
      const live = s.activePools.all(RULES.activeVolumeUsd.value) as Array<{ address: string; base_mint: string; quote_mint: string }>;
      for (const p of live) {
        if (o.seen.has(p.address)) continue;
        s.zeroVolume.run(o.now, p.address);
        const c = s.companyOf.get(p.quote_mint) as { company_id: string } | undefined;
        add(p.base_mint, c?.company_id ?? UNLISTED + p.quote_mint);
      }
    }
    const cutoff = o.now - RULES.fadeAfterDays.value * DAY;
    for (const d of s.idleDust.all(cutoff) as Array<{ mint: string; company_id: string }>) add(d.mint, d.company_id);

    for (const t of touched.values()) out.events += recompute(s, t.mint, t.companyId, o.now, true, []).events;
    return out;
  })();
}

/** Moves memecoins (with their observations and events) from `unlisted:<mint>` to the real company. */
export function relinkUnlisted(db: Db): number {
  const s = stmts(db);
  return db.transaction((): number => {
    const rows = s.unlistedMemecoins.all(UNLISTED.length + 1, UNLISTED.length, UNLISTED) as Array<{
      mint: string;
      unlisted_id: string;
      real_id: string;
    }>;
    let moved = 0;
    const emptied = new Set<string>();
    for (const r of rows) {
      emptied.add(r.unlisted_id);
      if (s.memecoinExists.get(r.mint, r.real_id)) {
        s.dropMemecoin.run(r.mint, r.unlisted_id);
        s.dropObservations.run(r.mint, r.unlisted_id);
        s.dropEvents.run(r.mint, r.unlisted_id);
        continue;
      }
      s.moveMemecoin.run(r.real_id, r.mint, r.unlisted_id);
      s.moveObservations.run(r.real_id, r.mint, r.unlisted_id);
      s.moveEvents.run(r.real_id, r.mint, r.unlisted_id);
      moved++;
    }
    for (const id of emptied) s.dropUnlistedCompany.run(id, id);
    return moved;
  })();
}
