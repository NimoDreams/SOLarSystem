import { AbortedError } from './aborted.js';
import { AccessEndedError, type CgClient } from './cg.js';
import type { Db } from './db.js';
import { TOKENS_PER_CALL, fetchTokensMulti } from './onchain.js';
import { SOLANA_MINT } from './rwa.js';

const CALL_PAUSE_MS = 150;
/** Failed batches in a row after which the run stops: the endpoint is down, not one batch bad. */
const MAX_FAILED_IN_A_ROW = 2;

const mintsOf = (db: Db, sql: string): string[] => (db.prepare(sql).all() as Array<{ mint: string }>).map((r) => r.mint);

/** Tokens of companies that have a memecoin, plus the unlisted stand-ins (quote mints no company token maps to). Sorted. */
export function planetMints(db: Db): string[] {
  return mintsOf(
    db,
    `SELECT mint FROM company_tokens WHERE company_id IN (SELECT company_id FROM memecoins)
     UNION
     SELECT DISTINCT quote_mint AS mint FROM pools WHERE quote_mint NOT IN (SELECT mint FROM company_tokens)
     ORDER BY mint`,
  );
}

/** Every other company token. Sorted. */
export function starMints(db: Db): string[] {
  return mintsOf(db, 'SELECT mint FROM company_tokens WHERE company_id NOT IN (SELECT company_id FROM memecoins) ORDER BY mint');
}

/**
 * Reads the mints in batches and upserts each one present; returns the number of API calls made.
 * A failed batch does not stop the batches after it; two failed in a row end the run. The first failure is
 * rethrown at the end so the scheduler backs off. An access refusal or an abort propagates at once.
 */
export async function refreshStockTokens(
  cg: CgClient,
  db: Db,
  o: { now: number; mints: string[]; sleep: (ms: number) => Promise<void>; signal?: AbortSignal; log?: (line: string) => void },
): Promise<number> {
  const valid = o.mints.filter((m) => SOLANA_MINT.test(m));
  if (valid.length < o.mints.length) o.log?.(`stock tokens: skipped ${o.mints.length - valid.length} mint(s) that are not Solana addresses`);
  const upsert = db.prepare(
    `INSERT INTO stock_tokens (mint, price_usd, liquidity_usd, volume_24h_usd, price_change_24h_pct, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(mint) DO UPDATE SET price_usd = excluded.price_usd, liquidity_usd = excluded.liquidity_usd,
       volume_24h_usd = excluded.volume_24h_usd, price_change_24h_pct = excluded.price_change_24h_pct, fetched_at = excluded.fetched_at`,
  );
  let calls = 0;
  let firstError: unknown;
  let failedInARow = 0;
  for (let i = 0; i < valid.length && failedInARow < MAX_FAILED_IN_A_ROW; i += TOKENS_PER_CALL) {
    if (o.signal?.aborted) throw new AbortedError();
    if (calls > 0) await o.sleep(CALL_PAUSE_MS);
    if (o.signal?.aborted) throw new AbortedError();
    const batch = valid.slice(i, i + TOKENS_PER_CALL);
    const asked = new Set(batch);
    calls++;
    let readings;
    try {
      readings = (await fetchTokensMulti(cg, batch)).filter((r) => asked.has(r.mint));
    } catch (e) {
      if (e instanceof AccessEndedError || e instanceof AbortedError) throw e;
      if (firstError === undefined) firstError = e;
      failedInARow++;
      continue;
    }
    failedInARow = 0;
    db.transaction(() => {
      for (const r of readings) upsert.run(r.mint, r.priceUsd, r.liquidityUsd, r.volume24hUsd, r.change24hPct, o.now);
    })();
  }
  if (firstError !== undefined) throw firstError;
  return calls;
}
