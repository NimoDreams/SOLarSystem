import type { CgClient } from './cg.js';

export type Sort = 'pool_created_at_desc' | 'h24_volume_usd_desc';

export interface PoolRow {
  address: string;
  createdAt: number;
  dex: string;
  baseMint: string;
  baseSymbol: string;
  baseName: string;
  quoteMint: string;
  quoteSymbol: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  /** `price_change_percentage.h24`, in percent; null when absent or not a number. */
  change24hPct: number | null;
  /** `market_cap_usd` of the pool's base token: a finite number above zero, else null. */
  marketCapUsd: number | null;
  /** `fdv_usd` of the pool's base token: a finite number above zero, else null. */
  fdvUsd: number | null;
}

const MAX_NAME = 64;
const MAX_SYMBOL = 24;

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

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function relId(rels: unknown, key: string): { id: string; type: string } | null {
  if (!isObj(rels)) return null;
  const rel = rels[key];
  if (!isObj(rel) || !isObj(rel.data)) return null;
  const { id, type } = rel.data;
  return typeof id === 'string' && id !== '' && typeof type === 'string' ? { id, type } : null;
}

export function parseMegafilterPage(json: unknown): PoolRow[] {
  try {
    if (!isObj(json) || !Array.isArray(json.data)) return [];
    const included = new Map<string, Obj>();
    if (Array.isArray(json.included)) {
      for (const inc of json.included) {
        if (isObj(inc) && typeof inc.id === 'string' && typeof inc.type === 'string') {
          included.set(`${inc.type}:${inc.id}`, isObj(inc.attributes) ? inc.attributes : {});
        }
      }
    }
    const seen = new Set<string>();
    const rows: PoolRow[] = [];
    for (const item of json.data) {
      try {
        if (!isObj(item) || !isObj(item.attributes)) continue;
        const a = item.attributes;
        const address = str(a.address);
        const created = typeof a.pool_created_at === 'string' ? Date.parse(a.pool_created_at) : NaN;
        const base = relId(item.relationships, 'base_token');
        const quote = relId(item.relationships, 'quote_token');
        const dex = relId(item.relationships, 'dex');
        if (address === '' || !Number.isFinite(created) || !base || !quote || !dex) continue;
        const baseAttrs = included.get(`${base.type}:${base.id}`);
        const quoteAttrs = included.get(`${quote.type}:${quote.id}`);
        const baseMint = str(baseAttrs?.address);
        const quoteMint = str(quoteAttrs?.address);
        if (baseMint === '' || quoteMint === '' || seen.has(address)) continue;
        seen.add(address);
        rows.push({
          address,
          createdAt: Math.floor(created / 1000),
          dex: dex.id,
          baseMint,
          baseSymbol: clean(baseAttrs?.symbol, MAX_SYMBOL),
          baseName: clean(baseAttrs?.name, MAX_NAME),
          quoteMint,
          quoteSymbol: clean(quoteAttrs?.symbol, MAX_SYMBOL),
          liquidityUsd: num(a.reserve_in_usd),
          volume24hUsd: num(isObj(a.volume_usd) ? a.volume_usd.h24 : null),
          priceUsd: num(a.base_token_price_usd),
          change24hPct: num(isObj(a.price_change_percentage) ? a.price_change_percentage.h24 : null),
          marketCapUsd: positive(a.market_cap_usd),
          fdvUsd: positive(a.fdv_usd),
        });
      } catch {
        // a malformed pool is skipped, never fatal
      }
    }
    return rows;
  } catch {
    return [];
  }
}

/**
 * `rawCount` is the length of the response's `data` array, or null when there is none. A sweep needs it to tell
 * a real end of the list (0) from a malformed body (null) or a page that parsed to nothing (rows empty, raw above 0).
 */
export async function fetchPageDetailed(
  cg: CgClient,
  sort: Sort,
  page: number,
): Promise<{ rows: PoolRow[]; rawCount: number | null }> {
  const json = await cg.get('/onchain/pools/megafilter', {
    networks: 'solana',
    quote_token_preset: 'rwa_stock',
    include: 'quote_token,dex,base_token',
    sort,
    page,
  });
  return { rows: parseMegafilterPage(json), rawCount: isObj(json) && Array.isArray(json.data) ? json.data.length : null };
}

export async function fetchPage(cg: CgClient, sort: Sort, page: number): Promise<PoolRow[]> {
  return (await fetchPageDetailed(cg, sort, page)).rows;
}
