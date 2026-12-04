import { AbortedError } from './aborted.js';
import { AccessEndedError, type CgClient } from './cg.js';
import type { Db } from './db.js';
import { UNLISTED } from './ingest.js';
import { fetchPoolsMulti, fetchTokenInfo, POOLS_PER_CALL } from './onchain.js';
import { SOLANA_MINT } from './rwa.js';
import { SCHEDULE } from '@solarsystem/shared';

const CALL_PAUSE_MS = 150;

interface Candidate {
  key: string;
  moon: boolean;
  volume: number | null;
  /** When it was last asked for, answered or not (checked_at); null when never. */
  checkedAt: number | null;
}

/**
 * Keeps what is due and puts it in refresh order: moons never checked or checked longer ago than a moon's period, oldest first;
 * then asteroids never checked, most traded first; then asteroids checked longer ago than theirs, oldest first. Ties go to the lower key.
 */
function inRefreshOrder(rows: Candidate[], now: number, limit: number): string[] {
  const group = (c: Candidate): number | null => {
    if (c.checkedAt === null) return c.moon ? 0 : 1;
    if (c.moon) return c.checkedAt < now - SCHEDULE.moonDetailsSec ? 0 : null;
    return c.checkedAt < now - SCHEDULE.asteroidDetailsSec ? 2 : null;
  };
  const due = rows.flatMap((c) => {
    const g = group(c);
    return g === null ? [] : [{ c, g }];
  });
  due.sort((a, b) => {
    if (a.g !== b.g) return a.g - b.g;
    if (a.g === 1) {
      const va = a.c.volume ?? -1;
      const vb = b.c.volume ?? -1;
      if (va !== vb) return vb - va;
    } else {
      const fa = a.c.checkedAt ?? -1;
      const fb = b.c.checkedAt ?? -1;
      if (fa !== fb) return fa - fb;
    }
    return a.c.key < b.c.key ? -1 : a.c.key > b.c.key ? 1 : 0;
  });
  // ingest does not validate addresses; one that is not base58 must never be asked for, or it would fail every run
  return due.map((d) => d.c.key).filter((k) => SOLANA_MINT.test(k)).slice(0, Math.max(0, limit));
}

interface Row {
  key: string;
  moon: number;
  volume: number | null;
  checked_at: number | null;
}
const toCandidates = (rows: Row[]): Candidate[] => rows.map((r) => ({ key: r.key, moon: r.moon === 1, volume: r.volume, checkedAt: r.checked_at }));

/** Mints of moons and asteroids that are due, in refresh order. Dust and faded tokens are never fetched; a mint of two companies is one entry. */
export function dueForDetails(db: Db, now: number, limit: number): string[] {
  const rows = db
    .prepare(
      `SELECT m.mint AS key, MAX(m.tier = 'moon') AS moon, MAX(m.volume_24h_usd) AS volume, d.checked_at AS checked_at
       FROM memecoins m LEFT JOIN token_details d ON d.mint = m.mint
       WHERE m.tier IN ('moon', 'asteroid') GROUP BY m.mint`,
    )
    .all() as Row[];
  return inRefreshOrder(toCandidates(rows), now, limit);
}

/**
 * Deepest pool of each moon and asteroid (highest liquidity, a missing value counts as 0, ties to the lower address;
 * a pool belongs to the company its quote mint maps to, or to the unlisted stand-in), in the same order as the tokens.
 */
export function duePools(db: Db, now: number, limit: number): string[] {
  const rows = db
    .prepare(
      `SELECT address AS key, moon, volume, checked_at FROM (
         SELECT p.address AS address, (m.tier = 'moon') AS moon, m.volume_24h_usd AS volume, d.checked_at AS checked_at,
                ROW_NUMBER() OVER (PARTITION BY m.mint, m.company_id ORDER BY COALESCE(p.liquidity_usd, 0) DESC, p.address ASC) AS rank
         FROM memecoins m
         JOIN pools p ON p.base_mint = m.mint
         LEFT JOIN company_tokens ct ON ct.mint = p.quote_mint
         LEFT JOIN pool_details d ON d.address = p.address
         WHERE m.tier IN ('moon', 'asteroid') AND COALESCE(ct.company_id, ? || p.quote_mint) = m.company_id
       ) WHERE rank = 1`,
    )
    .all(UNLISTED) as Row[];
  return inRefreshOrder(toCandidates(rows), now, Math.min(limit, POOLS_PER_CALL));
}

/**
 * One run: at most SCHEDULE.tokenDetailsPerRun info calls plus one pools call. A real answer sets fetched_at and
 * checked_at; no usable answer sets checked_at alone and keeps what is stored. An info call that fails for any reason
 * but refusal or abort stamps that token's checked_at (so it goes to the back) and ends the info calls for this run,
 * since the endpoint is likely down; the pools call is still tried once. The first such error is rethrown at the end.
 * A refusal or an abort propagates at once and stamps nothing.
 */
export async function refreshTokenDetails(
  cg: CgClient,
  db: Db,
  o: { now: number; sleep: (ms: number) => Promise<void>; signal?: AbortSignal },
): Promise<{ tokens: number; pools: number }> {
  const putToken = db.prepare(
    `INSERT INTO token_details (mint, holders, top10_pct, mint_authority, freeze_authority, fetched_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(mint) DO UPDATE SET holders = excluded.holders, top10_pct = excluded.top10_pct,
       mint_authority = excluded.mint_authority, freeze_authority = excluded.freeze_authority,
       fetched_at = excluded.fetched_at, checked_at = excluded.checked_at`,
  );
  const putPool = db.prepare(
    `INSERT INTO pool_details (address, locked_liquidity_pct, fetched_at, checked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(address) DO UPDATE SET locked_liquidity_pct = excluded.locked_liquidity_pct,
       fetched_at = excluded.fetched_at, checked_at = excluded.checked_at`,
  );
  // Checked without a usable answer: what is stored (values and fetched_at) stays; a row that never existed gets nulls.
  const stampToken = db.prepare(
    `INSERT INTO token_details (mint, checked_at) VALUES (?, ?) ON CONFLICT(mint) DO UPDATE SET checked_at = excluded.checked_at`,
  );
  const stampPool = db.prepare(
    `INSERT INTO pool_details (address, checked_at) VALUES (?, ?) ON CONFLICT(address) DO UPDATE SET checked_at = excluded.checked_at`,
  );
  const flag = (b: boolean | null): number | null => (b === null ? null : b ? 1 : 0);
  let calls = 0;
  let firstError: unknown;
  let failed = false;
  const check = (): void => {
    if (o.signal?.aborted) throw new AbortedError();
  };
  /** Runs one call; refusal and abort propagate, anything else is remembered and reported as false. */
  const guarded = async (fn: () => Promise<void>): Promise<boolean> => {
    check();
    if (calls > 0) await o.sleep(CALL_PAUSE_MS);
    check();
    calls++;
    try {
      await fn();
      return true;
    } catch (e) {
      if (e instanceof AccessEndedError || e instanceof AbortedError) throw e;
      if (!failed) {
        failed = true;
        firstError = e;
      }
      return false;
    }
  };

  check();
  let tokens = 0;
  for (const mint of dueForDetails(db, o.now, SCHEDULE.tokenDetailsPerRun)) {
    const ok = await guarded(async () => {
      const info = await fetchTokenInfo(cg, mint);
      if (info) putToken.run(mint, info.holders, info.top10Pct, flag(info.mintAuthority), flag(info.freezeAuthority), o.now, o.now);
      else stampToken.run(mint, o.now);
      tokens++;
    });
    if (!ok) {
      stampToken.run(mint, o.now);
      break;
    }
  }

  let pools = 0;
  const addresses = duePools(db, o.now, POOLS_PER_CALL);
  if (addresses.length > 0) {
    await guarded(async () => {
      const answered = new Map<string, number | null>();
      for (const r of await fetchPoolsMulti(cg, addresses)) if (addresses.includes(r.address)) answered.set(r.address, r.lockedLiquidityPct);
      db.transaction(() => {
        for (const address of addresses) {
          if (answered.has(address)) putPool.run(address, answered.get(address), o.now, o.now);
          else stampPool.run(address, o.now);
        }
      })();
      pools = addresses.length;
    });
  }
  if (failed) throw firstError;
  return { tokens, pools };
}
