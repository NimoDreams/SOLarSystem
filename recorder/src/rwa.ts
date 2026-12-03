import { AbortedError } from './aborted.js';
import { AccessEndedError, type CgClient } from './cg.js';
import type { Db } from './db.js';
import { relinkUnlisted } from './ingest.js';

const MAX_ID = 128;
const MAX_NAME = 128;
const MAX_SYMBOL = 24;
const MAX_ISSUER = 128;
const DEFAULT_DELAY_MS = 130;
const MAX_MARKET_PAGES = 40;
const UNLISTED = 'unlisted:';
/** Solana addresses are base58 and 32 to 44 characters long. */
const SOLANA_MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function clean(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, max);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finiteOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

interface ListEntry {
  id: string;
  symbol: string;
  name: string;
  assetType: string | null;
}
interface TokenEntry {
  mint: string;
  tokenId: string | null;
  symbol: string | null;
  issuerId: string | null;
  issuerName: string | null;
}

function parseList(body: unknown): ListEntry[] {
  if (!Array.isArray(body)) return [];
  const out: ListEntry[] = [];
  for (const e of body) {
    if (!isObject(e)) continue;
    const id = clean(e.id, MAX_ID);
    if (id === '' || id.startsWith(UNLISTED)) continue;
    out.push({ id, symbol: clean(e.symbol, MAX_SYMBOL), name: clean(e.name, MAX_NAME), assetType: clean(e.asset_type, MAX_ID) || null });
  }
  return out;
}

/** Returns null when the body is not a usable asset (so the caller leaves the company to be retried). */
function parseTokens(body: unknown): TokenEntry[] | null {
  if (!isObject(body) || !Array.isArray(body.tokens)) return null;
  const out: TokenEntry[] = [];
  for (const t of body.tokens) {
    if (!isObject(t) || !isObject(t.platforms)) continue;
    const mint = t.platforms.solana;
    if (typeof mint !== 'string' || !SOLANA_MINT.test(mint)) continue;
    const issuer = isObject(t.issuer_details) ? t.issuer_details : {};
    out.push({
      mint,
      tokenId: clean(t.id, MAX_ID) || null,
      symbol: clean(t.symbol, MAX_SYMBOL) || null,
      issuerId: clean(issuer.id, MAX_ID) || null,
      issuerName: clean(issuer.name, MAX_ISSUER) || null,
    });
  }
  return out;
}

function prepareAll(db: Db) {
  return {
    upsert: db.prepare(
      `INSERT INTO companies (id, symbol, name, asset_type) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET symbol = excluded.symbol, name = excluded.name, asset_type = excluded.asset_type
       WHERE companies.unlisted = 0`,
    ),
    needsTokens: db.prepare('SELECT 1 FROM companies WHERE id = ? AND unlisted = 0 AND tokens_fetched_at IS NULL'),
    deleteTokens: db.prepare('DELETE FROM company_tokens WHERE company_id = ?'),
    insertToken: db.prepare(
      `INSERT OR REPLACE INTO company_tokens (mint, company_id, token_id, symbol, issuer_id, issuer_name)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ),
    markFetched: db.prepare('UPDATE companies SET has_solana = ?, tokens_fetched_at = ? WHERE id = ?'),
    tokenCount: db.prepare('SELECT COUNT(*) AS n FROM company_tokens'),
    market: db.prepare(
      `UPDATE companies SET price_usd = ?, market_cap_usd = ?, volume_usd = ?, markets_updated_at = ?
       WHERE id = ? AND unlisted = 0`,
    ),
  };
}

export async function refreshCompanies(
  cg: CgClient,
  db: Db,
  o: { now: number; full: boolean; delayMs?: number; sleep?: (ms: number) => Promise<void>; signal?: AbortSignal },
): Promise<{ companies: number; solanaTokens: number }> {
  const s = prepareAll(db);
  const delay = o.delayMs ?? DEFAULT_DELAY_MS;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const entries = parseList(await cg.get('/rwas/list'));
  db.transaction(() => {
    for (const e of entries) s.upsert.run(e.id, e.symbol, e.name, e.assetType);
  })();

  for (const e of entries) {
    // progress so far is already stored; the remaining ids are picked up by the next run
    if (o.signal?.aborted) throw new AbortedError();
    if (!o.full && !s.needsTokens.get(e.id)) continue;
    try {
      const tokens = parseTokens(await cg.get(`/rwas/${encodeURIComponent(e.id)}`, { tokens: 'true' }));
      if (tokens) {
        db.transaction(() => {
          s.deleteTokens.run(e.id);
          for (const t of tokens) s.insertToken.run(t.mint, e.id, t.tokenId, t.symbol, t.issuerId, t.issuerName);
          s.markFetched.run(tokens.length > 0 ? 1 : 0, o.now, e.id);
        })();
      }
    } catch (err) {
      if (err instanceof AccessEndedError) throw err;
      // any other failure leaves tokens_fetched_at as it was: the id is retried next run
    }
    if (delay > 0) await sleep(delay);
  }

  relinkUnlisted(db, o.now);
  return { companies: entries.length, solanaTokens: (s.tokenCount.get() as { n: number }).n };
}

export async function refreshMarkets(cg: CgClient, db: Db, now: number): Promise<number> {
  const s = prepareAll(db);
  let updated = 0;
  for (let page = 1; page <= MAX_MARKET_PAGES; page++) {
    const body = await cg.get('/rwas/markets', { per_page: 250, page });
    if (!Array.isArray(body) || body.length === 0) break;
    db.transaction(() => {
      for (const e of body) {
        if (!isObject(e)) continue;
        const id = clean(e.id, MAX_ID);
        if (id === '') continue;
        const m = isObject(e.tokenized_market_data) ? e.tokenized_market_data : {};
        const r = s.market.run(finiteOrNull(m.current_price), finiteOrNull(m.market_cap), finiteOrNull(m.total_volume), now, id);
        updated += r.changes;
      }
    })();
  }
  return updated;
}
