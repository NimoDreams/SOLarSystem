// The wider collection: the traded pools of every stock token the main listing does not cover, the pair either way round.
import { RULES, isNeverMemecoin } from '@solarsystem/shared';
import { AbortedError } from './aborted.js';
import { AccessEndedError, type CgClient } from './cg.js';
import type { Db } from './db.js';
import { UNLISTED, finishSweep, ingestPools } from './ingest.js';
import type { PoolRow } from './megafilter.js';
import { deleteMeta, getMeta, getMetaText, incompleteKey, setMeta, setMetaText } from './meta.js';
import { POOLS_PER_CALL, fetchPoolsMultiDetailed } from './onchain.js';
import { SOLANA_MINT } from './rwa.js';

/** Pages read for one token at most; a token still trading at its last page was not read to its end. */
export const WIDE_MAX_PAGES_PER_TOKEN = 10;
/**
 * Calls one pass may make at most: its pages and its moon refreshes together (the client's retries are not counted).
 * At 12 passes a day that is at most 1,800 calls, inside the 1,836 the daily budget table plans for this job. A full
 * read of every target takes more (197 pages on the live run), so the hot tokens are read first and the cold ones in
 * turn; tokens a pass does not reach are not read to their end.
 */
export const WIDE_MAX_CALLS_PER_PASS = 150;
/** Direct refresh calls a pass may make for moon pools the listing did not show, POOLS_PER_CALL pools each. Kept out of the page budget. */
export const MOON_REFRESH_MAX_CALLS = 3;
/**
 * Pools the main listing must have returned with a stock token as quote before the wider collection leaves that token
 * to it. The main listing returns a stray pool or two for tokens it does not really cover, and one stray pool must not
 * take a token, and the moons on it, out of the wider collection.
 */
export const MAIN_LISTING_MIN_POOLS = 10;
/**
 * Start of the last pass that had targets. A wide pool of a token that is no longer a target is zeroed when nothing
 * refreshed it since the previous such pass began.
 */
export const PREV_PASS_KEY = 'wideActive:prev_complete_start';
/**
 * Where each tier's next pass starts: the mint of the first token the last pass did not finish when the call stop cut
 * that tier short. Unset when the tier was read through. A mint, not an index: the tiers change between passes.
 */
export const HOT_NEXT_KEY = 'wideActive:hot_next';
export const COLD_NEXT_KEY = 'wideActive:cold_next';
const INCOMPLETE_KEY = incompleteKey('wideActive');

const PAGE_SIZE = 20;
const CALL_PAUSE_MS = 150;
/** Failed tokens in a row after which the pass stops: the endpoint is down, not one token bad. */
const MAX_FAILED_IN_A_ROW = 2;
const MAX_NAME = 64;
const MAX_SYMBOL = 24;
const ID_PREFIX = 'solana_';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function clean(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, max);
}

function num(v: unknown): number | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** A finite number above zero, else null: a market cap or FDV of 0 or less is no figure. */
function positive(v: unknown): number | null {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
}

/** The mint of a `solana_<mint>` relationship id, or null. */
function relMint(rels: unknown, key: string): string | null {
  if (!isObj(rels)) return null;
  const rel = rels[key];
  if (!isObj(rel) || !isObj(rel.data)) return null;
  const id = rel.data.id;
  return typeof id === 'string' && id.startsWith(ID_PREFIX) ? id.slice(ID_PREFIX.length) : null;
}

function relId(rels: unknown, key: string): string | null {
  if (!isObj(rels)) return null;
  const rel = rels[key];
  if (!isObj(rel) || !isObj(rel.data)) return null;
  const id = rel.data.id;
  return typeof id === 'string' && id !== '' ? id : null;
}

const volumeOf = (item: unknown): number | null =>
  isObj(item) && isObj(item.attributes) && isObj(item.attributes.volume_usd) ? num(item.attributes.volume_usd.h24) : null;

/**
 * One page of a stock token's pools, as rows with the memecoin as base and the stock as quote, whichever way round
 * the pool lists them. The memecoin's name, symbol and price are its own; the 24h change is kept only when the
 * memecoin is the pool's base (the pool's change is the base token's). A pool the stock is not in, one whose other
 * side is not a Solana address, and one paired with a currency or an excluded token are skipped. Never throws.
 * `rawCount` is the length of `data` (null when there is none); `lastVolume` the 24h volume of its last item.
 */
export function parseTokenPools(
  json: unknown,
  stockMint: string,
  stockSymbol: string,
): { rows: PoolRow[]; rawCount: number | null; lastVolume: number | null } {
  try {
    if (!isObj(json) || !Array.isArray(json.data)) return { rows: [], rawCount: null, lastVolume: null };
    const data = json.data as unknown[];
    const tokens = new Map<string, Obj>();
    if (Array.isArray(json.included)) {
      for (const inc of json.included) {
        if (isObj(inc) && typeof inc.id === 'string' && inc.id.startsWith(ID_PREFIX)) {
          tokens.set(inc.id.slice(ID_PREFIX.length), isObj(inc.attributes) ? inc.attributes : {});
        }
      }
    }
    const quoteSymbol = clean(stockSymbol, MAX_SYMBOL);
    const seen = new Set<string>();
    const rows: PoolRow[] = [];
    for (const item of data) {
      try {
        if (!isObj(item) || !isObj(item.attributes)) continue;
        const a = item.attributes;
        const address = typeof a.address === 'string' ? a.address : '';
        const created = typeof a.pool_created_at === 'string' ? Date.parse(a.pool_created_at) : NaN;
        const base = relMint(item.relationships, 'base_token');
        const quote = relMint(item.relationships, 'quote_token');
        const dex = relId(item.relationships, 'dex');
        if (!SOLANA_MINT.test(address) || !Number.isFinite(created) || !base || !quote || !dex || seen.has(address)) continue;
        const memeIsBase = quote === stockMint;
        if (!memeIsBase && base !== stockMint) continue;
        const memeMint = memeIsBase ? base : quote;
        if (memeMint === stockMint || !SOLANA_MINT.test(memeMint) || isNeverMemecoin(memeMint)) continue;
        seen.add(address);
        const meme = tokens.get(memeMint);
        rows.push({
          address,
          createdAt: Math.floor(created / 1000),
          dex: clean(dex, MAX_NAME),
          baseMint: memeMint,
          baseSymbol: clean(meme?.symbol, MAX_SYMBOL),
          baseName: clean(meme?.name, MAX_NAME),
          quoteMint: stockMint,
          quoteSymbol,
          liquidityUsd: num(a.reserve_in_usd),
          volume24hUsd: num(isObj(a.volume_usd) ? a.volume_usd.h24 : null),
          priceUsd: num(memeIsBase ? a.base_token_price_usd : a.quote_token_price_usd),
          change24hPct: memeIsBase ? num(isObj(a.price_change_percentage) ? a.price_change_percentage.h24 : null) : null,
          // both describe the base token, so a pool listing the memecoin second has neither
          marketCapUsd: memeIsBase ? positive(a.market_cap_usd) : null,
          fdvUsd: memeIsBase ? positive(a.fdv_usd) : null,
        });
      } catch {
        // a malformed pool is skipped, never fatal
      }
    }
    return { rows, rawCount: data.length, lastVolume: data.length > 0 ? volumeOf(data[data.length - 1]) : null };
  } catch {
    return { rows: [], rawCount: null, lastVolume: null };
  }
}

/**
 * The stock tokens the wider collection reads, sorted: company tokens with on-chain liquidity that the main listing
 * has returned as the quote of fewer than MAIN_LISTING_MIN_POOLS pools, or that have a pool of the wider collection
 * (the main listing does not return those pools, so only this pass keeps them read). Only Solana addresses: each
 * enters a request path.
 */
export function wideTargets(db: Db): string[] {
  const rows = db
    .prepare(
      `SELECT ct.mint FROM company_tokens ct JOIN stock_tokens st ON st.mint = ct.mint
       WHERE st.liquidity_usd > 0
         AND (ct.mint IN (SELECT quote_mint FROM pools WHERE source = 'wide')
              OR ct.mint NOT IN (SELECT quote_mint FROM pools WHERE source IS NULL GROUP BY quote_mint HAVING COUNT(*) >= ?))
       ORDER BY ct.mint`,
    )
    .all(MAIN_LISTING_MIN_POOLS) as Array<{ mint: string }>;
  return rows.map((r) => r.mint).filter((m) => SOLANA_MINT.test(m));
}

/**
 * The targets in two tiers, each sorted. Hot: a target with a stored wider pool whose 24h volume is at the active bar,
 * or whose memecoin is a moon; these are known to carry traded pools and are read every pass. Cold: every other target.
 */
export function wideTiers(db: Db): { hot: string[]; cold: string[] } {
  const traded = new Set(
    (
      db
        .prepare(
          `SELECT DISTINCT p.quote_mint AS mint, p.base_mint AS base FROM pools p
           LEFT JOIN company_tokens ct ON ct.mint = p.quote_mint
           LEFT JOIN memecoins m ON m.mint = p.base_mint AND m.company_id = COALESCE(ct.company_id, ? || p.quote_mint) AND m.tier = 'moon'
           WHERE p.source = 'wide' AND (p.volume_24h_usd >= ? OR m.mint IS NOT NULL)`,
        )
        .all(UNLISTED, RULES.activeVolumeUsd.value) as Array<{ mint: string; base: string }>
    )
      // a row an earlier release stored for a token that can never be a memecoin makes nothing hot
      .filter((r) => !isNeverMemecoin(r.base))
      .map((r) => r.mint),
  );
  const targets = wideTargets(db);
  return { hot: targets.filter((m) => traded.has(m)), cold: targets.filter((m) => !traded.has(m)) };
}

/** A sorted tier in reading order: from the first mint at or after `start`, wrapping round; from the first when unset. */
function fromStart(tier: string[], start: string | undefined): string[] {
  if (start === undefined) return tier;
  const i = tier.findIndex((m) => m >= start);
  return i <= 0 ? tier : [...tier.slice(i), ...tier.slice(0, i)];
}

interface DuePool {
  address: string;
  base_mint: string;
  quote_mint: string;
  symbol: string | null;
}

/**
 * Rows for the asked pools of a pools-multi body, each read against its own stock token with parseTokenPools' rules,
 * and the addresses the body holds at all. Throws on a body with no data array: nothing may be judged gone from it.
 */
function refreshedRows(json: unknown, asked: DuePool[]): { rows: PoolRow[]; returned: Set<string> } {
  if (!isObj(json) || !Array.isArray(json.data)) throw new Error('wideActive moon refresh has no data array');
  const returned = new Set<string>();
  for (const item of json.data) {
    if (isObj(item) && isObj(item.attributes) && typeof item.attributes.address === 'string') returned.add(item.attributes.address);
  }
  const byMint = new Map<string, DuePool[]>();
  for (const p of asked) byMint.set(p.quote_mint, [...(byMint.get(p.quote_mint) ?? []), p]);
  const rows: PoolRow[] = [];
  for (const [mint, pools] of byMint) {
    const wanted = new Set(pools.map((p) => p.address));
    rows.push(...parseTokenPools(json, mint, pools[0]!.symbol ?? '').rows.filter((r) => wanted.has(r.address)));
  }
  return { rows, returned };
}

/**
 * One wider pass. The hot targets are read first, then the cold ones with the calls left; each tier starts where the
 * call stop last cut it short and wraps round. Each target's pools are read volume first until they stop trading (its
 * natural end), stored as a 'wide' sweep (a reading counts as a demotion check) and marked as the wider collection's. Completeness is per token:
 * a token read to its natural end records the pass start, and its wide pools missed by two such reads are zeroed; a
 * token capped while trading, failed or not reached zeroes nothing of its own. Then every wide pool of a moon that the
 * listing did not show is read directly, so a moon never depends on the listing alone. A failing token is skipped;
 * two in a row end the token reads; the first error is rethrown at the very end, after the refresh and the zeroing,
 * so the scheduler backs off. An access refusal or an abort propagates at once and zeroes nothing. Such a pass, and one
 * stopped by two failures in a row, leaves the tiers' start keys as they were. One log line per pass.
 */
export async function wideActive(
  cg: CgClient,
  db: Db,
  o: { now: () => number; sleep: (ms: number) => Promise<void>; signal?: AbortSignal; log?: (line: string) => void },
): Promise<{ tokens: number; ended: number; pages: number; refreshCalls: number; complete: boolean }> {
  const log = o.log ?? ((): void => {});
  const sweepStartedAt = o.now();
  const prevPass = getMeta(db, PREV_PASS_KEY);
  const symbolOf = db.prepare(
    `SELECT COALESCE(ct.symbol, c.symbol, '') AS symbol FROM company_tokens ct LEFT JOIN companies c ON c.id = ct.company_id WHERE ct.mint = ?`,
  );
  const markEnded = db.prepare(
    `INSERT INTO wide_tokens (mint, last_complete_start, prev_complete_start) VALUES (?, ?, NULL)
     ON CONFLICT(mint) DO UPDATE SET prev_complete_start = last_complete_start, last_complete_start = excluded.last_complete_start
     RETURNING prev_complete_start`,
  );
  const moonPools = db.prepare(
    `SELECT p.address, p.base_mint, p.quote_mint, COALESCE(ct.symbol, c.symbol, '') AS symbol FROM pools p
     LEFT JOIN company_tokens ct ON ct.mint = p.quote_mint
     LEFT JOIN companies c ON c.id = ct.company_id
     JOIN memecoins m ON m.mint = p.base_mint AND m.company_id = COALESCE(ct.company_id, ? || p.quote_mint)
     WHERE p.source = 'wide' AND m.tier = 'moon'
     ORDER BY p.address`,
  );
  const { hot, cold } = wideTiers(db);
  const targets = [...hot, ...cold];
  const order: Array<{ mint: string; isHot: boolean }> = [
    ...fromStart(hot, getMetaText(db, HOT_NEXT_KEY)).map((mint) => ({ mint, isHot: true })),
    ...fromStart(cold, getMetaText(db, COLD_NEXT_KEY)).map((mint) => ({ mint, isHot: false })),
  ];
  const seen = new Set<string>();
  const cutoffByMint = new Map<string, number>();
  const capped: string[] = [];
  const gone = new Set<string>();
  let tokens = 0;
  let hotRead = 0;
  let coldRead = 0;
  /** The token at which the call stop cut the pass short. */
  let cutAt: { mint: string; isHot: boolean } | undefined;
  let ended = 0;
  let pages = 0;
  let refreshCalls = 0;
  let failedTokens = 0;
  let failedInARow = 0;
  let callLimit = false;
  let refreshFailed = false;
  let leftOver = 0;
  let firstError: unknown;
  let fatal: unknown;

  const pause = async (): Promise<void> => {
    if (o.signal?.aborted) throw new AbortedError();
    if (pages + refreshCalls > 0) await o.sleep(CALL_PAUSE_MS);
    if (o.signal?.aborted) throw new AbortedError();
  };

  try {
    targets: for (const target of order) {
      if (failedInARow >= MAX_FAILED_IN_A_ROW) break;
      const mint = target.mint;
      const symbol = clean((symbolOf.get(mint) as { symbol: string | null } | undefined)?.symbol ?? '', MAX_SYMBOL);
      for (let page = 1; page <= WIDE_MAX_PAGES_PER_TOKEN; page++) {
        // the moon refresh keeps its own calls inside the pass limit
        if (pages >= WIDE_MAX_CALLS_PER_PASS - MOON_REFRESH_MAX_CALLS) {
          callLimit = true;
          cutAt = target;
          break targets;
        }
        await pause();
        if (page === 1) {
          tokens++;
          if (target.isHot) hotRead++;
          else coldRead++;
        }
        pages++;
        let parsed: ReturnType<typeof parseTokenPools>;
        try {
          parsed = parseTokenPools(
            await cg.get(`/onchain/networks/solana/tokens/${mint}/pools`, {
              include: 'base_token,quote_token,dex',
              sort: 'h24_volume_usd_desc',
              page,
            }),
            mint,
            symbol,
          );
          if (parsed.rawCount === null) throw new Error(`wideActive ${symbol} page ${page} has no data array`);
        } catch (e) {
          if (e instanceof AccessEndedError || e instanceof AbortedError) throw e;
          if (firstError === undefined) firstError = e;
          failedTokens++;
          failedInARow++;
          continue targets;
        }
        failedInARow = 0;
        for (const r of parsed.rows) seen.add(r.address);
        if (parsed.rows.length > 0) ingestPools(db, parsed.rows, { now: o.now(), sweep: 'wide', sweepStartedAt, source: 'wide' });
        const traded = parsed.lastVolume === null || parsed.lastVolume >= RULES.activeVolumeUsd.value;
        if (parsed.rawCount < PAGE_SIZE || !traded) {
          // read to its natural end: its pools missed by this read and the previous one may be zeroed
          ended++;
          const prev = (markEnded.get(mint, sweepStartedAt) as { prev_complete_start: number | null }).prev_complete_start;
          if (prev !== null) cutoffByMint.set(mint, prev);
          break;
        }
        // pools beyond the cap were not seen: they must not be zeroed
        if (page === WIDE_MAX_PAGES_PER_TOKEN) capped.push(symbol);
      }
    }

    // Moons are never left to the listing alone: read directly every wide pool of a moon the listing did not show.
    const due = (moonPools.all(UNLISTED) as DuePool[]).filter(
      (p) => !seen.has(p.address) && SOLANA_MINT.test(p.address) && SOLANA_MINT.test(p.quote_mint) && !isNeverMemecoin(p.base_mint),
    );
    const calls = Math.min(MOON_REFRESH_MAX_CALLS, WIDE_MAX_CALLS_PER_PASS - pages);
    leftOver = Math.max(0, due.length - calls * POOLS_PER_CALL);
    for (let i = 0; i < calls && i * POOLS_PER_CALL < due.length; i++) {
      const batch = due.slice(i * POOLS_PER_CALL, (i + 1) * POOLS_PER_CALL);
      await pause();
      refreshCalls++;
      let got: ReturnType<typeof refreshedRows>;
      try {
        got = refreshedRows(await fetchPoolsMultiDetailed(cg, batch.map((p) => p.address)), batch);
      } catch (e) {
        if (e instanceof AccessEndedError || e instanceof AbortedError) throw e;
        if (firstError === undefined) firstError = e;
        refreshFailed = true;
        continue;
      }
      for (const r of got.rows) seen.add(r.address);
      if (got.rows.length > 0) ingestPools(db, got.rows, { now: o.now(), sweep: 'wide', sweepStartedAt, source: 'wide' });
      for (const p of batch) if (!got.returned.has(p.address)) gone.add(p.address);
    }
  } catch (e) {
    fatal = e;
  }

  const complete = fatal === undefined && ended === targets.length;
  const reasons: string[] = [];
  if (fatal instanceof AbortedError) reasons.push('aborted');
  else if (fatal instanceof AccessEndedError) reasons.push('access refused');
  else if (fatal !== undefined) reasons.push('failed');
  if (failedTokens > 0) reasons.push(`${failedTokens} token(s) failed${failedInARow >= MAX_FAILED_IN_A_ROW ? ', stopped after two in a row' : ''}`);
  if (callLimit) reasons.push(`stopped at the call limit of ${WIDE_MAX_CALLS_PER_PASS}`);
  if (capped.length > 0) reasons.push(`still trading at the page cap: ${capped.join(', ')}`);
  if (!complete && reasons.length === 0) reasons.push('not every token read to its end');

  try {
    // an abort or a refusal zeroes nothing; a pass with no target zeroes nothing by rule and moves no key
    const zeroing = fatal === undefined;
    finishSweep(db, {
      now: o.now(),
      sweep: 'wide',
      seen,
      sweepStartedAt,
      complete,
      ...(zeroing
        ? {
            wide: {
              cutoffByMint,
              targets: new Set(targets),
              gone,
              ...(targets.length > 0 && prevPass !== undefined ? { untargetedOlderThan: prevPass } : {}),
            },
          }
        : {}),
    });
    if (zeroing && targets.length > 0) setMeta(db, PREV_PASS_KEY, sweepStartedAt);
    // a tier cut short starts at the token it did not finish; one read through starts at its first next time
    if (zeroing && failedInARow < MAX_FAILED_IN_A_ROW) {
      if (cutAt === undefined || !cutAt.isHot) deleteMeta(db, HOT_NEXT_KEY);
      if (cutAt === undefined) deleteMeta(db, COLD_NEXT_KEY);
      if (cutAt !== undefined) setMetaText(db, cutAt.isHot ? HOT_NEXT_KEY : COLD_NEXT_KEY, cutAt.mint);
    }
  } catch (e) {
    if (fatal === undefined) fatal = e;
  }
  if (!(fatal instanceof AbortedError)) setMeta(db, INCOMPLETE_KEY, complete ? 0 : (getMeta(db, INCOMPLETE_KEY) ?? 0) + 1);

  const refresh = `${refreshCalls} refresh calls${refreshFailed ? ' (one failed)' : ''}${leftOver > 0 ? `, ${leftOver} moon pools left for the next pass` : ''}`;
  log(
    `wideActive: hot ${hotRead}/${hot.length}, cold ${coldRead}/${cold.length}, ${ended} of ${targets.length} tokens read to their end, ${pages} pages, ${seen.size} pools, ${refresh}, ` +
      (complete ? 'complete' : `incomplete: ${reasons.join('; ')}`),
  );
  if (fatal !== undefined) throw fatal;
  if (firstError !== undefined) throw firstError;
  return { tokens, ended, pages, refreshCalls, complete };
}
