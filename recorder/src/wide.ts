// The wider collection: the traded pools of every stock token the main listing never returns, the pair either way round.
import { RULES, isBaseCurrency } from '@solarsystem/shared';
import { AbortedError } from './aborted.js';
import { AccessEndedError, type CgClient } from './cg.js';
import type { Db } from './db.js';
import { finishSweep, ingestPools } from './ingest.js';
import type { PoolRow } from './megafilter.js';
import { getMeta, setMeta } from './meta.js';
import { SOLANA_MINT } from './rwa.js';

/** Pages read for one token at most; a token still trading at its last page makes the pass incomplete. */
export const WIDE_MAX_PAGES_PER_TOKEN = 10;
/**
 * Calls one pass may make at most. The measured pass is about 153 calls; 400 a pass is the most the daily budget
 * table can absorb at this pace (every SCHEDULE.wideActiveSec). A pass that reaches it stops, incomplete.
 */
export const WIDE_MAX_CALLS_PER_PASS = 400;
/** Start of the last complete wider pass: the next complete one zeroes only wide pools nothing refreshed since. */
export const PREV_COMPLETE_WIDE_KEY = 'wideActive:prev_complete_start';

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
 * side is not a Solana address, and one paired with a currency are skipped. Never throws.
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
        if (memeMint === stockMint || !SOLANA_MINT.test(memeMint) || isBaseCurrency(memeMint)) continue;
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
 * has never returned as the quote token of a pool. Only Solana addresses: each enters a request path.
 */
export function wideTargets(db: Db): string[] {
  const rows = db
    .prepare(
      `SELECT ct.mint FROM company_tokens ct JOIN stock_tokens st ON st.mint = ct.mint
       WHERE st.liquidity_usd > 0 AND ct.mint NOT IN (SELECT quote_mint FROM pools WHERE source IS NULL)
       ORDER BY ct.mint`,
    )
    .all() as Array<{ mint: string }>;
  return rows.map((r) => r.mint).filter((m) => SOLANA_MINT.test(m));
}

/**
 * One wider pass: each target's pools, volume first, until they stop trading. Rows are stored as a 'wide' sweep
 * (a reading counts as a demotion check) and marked as the wider collection's. A token whose call fails is skipped;
 * two failures in a row end the pass, and the first error is rethrown at the end so the scheduler backs off. An access
 * refusal or an abort propagates at once. Only a complete pass (every target read to its natural end, nothing failed)
 * may zero the wide pools it missed. Logs one line per pass.
 */
export async function wideActive(
  cg: CgClient,
  db: Db,
  o: { now: () => number; sleep: (ms: number) => Promise<void>; signal?: AbortSignal; log?: (line: string) => void },
): Promise<{ tokens: number; pages: number; complete: boolean }> {
  const log = o.log ?? ((): void => {});
  const sweepStartedAt = o.now();
  const prevComplete = getMeta(db, PREV_COMPLETE_WIDE_KEY);
  const symbolOf = db.prepare(
    `SELECT COALESCE(ct.symbol, c.symbol, '') AS symbol FROM company_tokens ct LEFT JOIN companies c ON c.id = ct.company_id WHERE ct.mint = ?`,
  );
  const targets = wideTargets(db);
  const seen = new Set<string>();
  const capped: string[] = [];
  let tokens = 0;
  let pages = 0;
  let failedTokens = 0;
  let failedInARow = 0;
  let callLimit = false;
  let firstError: unknown;
  let fatal: unknown;

  try {
    targets: for (const mint of targets) {
      if (failedInARow >= MAX_FAILED_IN_A_ROW) break;
      const symbol = clean((symbolOf.get(mint) as { symbol: string | null } | undefined)?.symbol ?? '', MAX_SYMBOL);
      tokens++;
      for (let page = 1; page <= WIDE_MAX_PAGES_PER_TOKEN; page++) {
        if (pages >= WIDE_MAX_CALLS_PER_PASS) {
          callLimit = true;
          break targets;
        }
        if (o.signal?.aborted) throw new AbortedError();
        if (pages > 0) await o.sleep(CALL_PAUSE_MS);
        if (o.signal?.aborted) throw new AbortedError();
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
        if (parsed.rawCount < PAGE_SIZE || !traded) break;
        // pools beyond the cap were not seen: they must not be zeroed
        if (page === WIDE_MAX_PAGES_PER_TOKEN) capped.push(symbol);
      }
    }
  } catch (e) {
    fatal = e;
  }

  const reasons: string[] = [];
  if (fatal instanceof AbortedError) reasons.push('aborted');
  else if (fatal instanceof AccessEndedError) reasons.push('access refused');
  else if (fatal !== undefined) reasons.push('failed');
  if (failedTokens > 0) reasons.push(`${failedTokens} token(s) failed${failedInARow >= MAX_FAILED_IN_A_ROW ? ', stopped after two in a row' : ''}`);
  if (callLimit) reasons.push(`stopped at the call limit of ${WIDE_MAX_CALLS_PER_PASS}`);
  if (capped.length > 0) reasons.push(`still trading at the page cap: ${capped.join(', ')}`);
  let complete = reasons.length === 0;

  try {
    finishSweep(db, {
      now: o.now(),
      sweep: 'wide',
      seen,
      sweepStartedAt,
      complete,
      ...(prevComplete !== undefined ? { zeroOlderThan: prevComplete } : {}),
    });
  } catch (e) {
    if (fatal === undefined) fatal = e;
    if (complete) reasons.push('failed');
    complete = false;
  }
  if (complete) setMeta(db, PREV_COMPLETE_WIDE_KEY, sweepStartedAt);
  log(`wideActive: ${tokens} tokens, ${pages} pages, ${seen.size} pools, ${complete ? 'complete' : `incomplete: ${reasons.join('; ')}`}`);
  if (fatal !== undefined) throw fatal;
  if (firstError !== undefined) throw firstError;
  return { tokens, pages, complete };
}
