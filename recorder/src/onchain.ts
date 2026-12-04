import type { CgClient } from './cg.js';
import { SOLANA_MINT } from './rwa.js';

/** Mints one multi-token call may carry; the endpoint was measured with 30, 31 and 50. */
export const TOKENS_PER_CALL = 50;

export interface StockTokenReading {
  mint: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  /** The top pool's `price_change_percentage.h24`, only when the token is that pool's base token. */
  change24hPct: number | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown): number | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
/** A price, a reserve or a volume below zero is not a market value. */
const nonNegative = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 ? n : null;
};

function topPoolChange(item: Obj, mint: string, pools: Map<string, Obj>): number | null {
  const rel = isObj(item.relationships) ? item.relationships.top_pools : undefined;
  const first = isObj(rel) && Array.isArray(rel.data) ? rel.data[0] : undefined;
  if (!isObj(first) || typeof first.id !== 'string') return null;
  const pool = pools.get(first.id);
  if (!pool) return null;
  const base = isObj(pool.relationships) && isObj(pool.relationships.base_token) && isObj(pool.relationships.base_token.data)
    ? pool.relationships.base_token.data.id
    : undefined;
  if (base !== `solana_${mint}`) return null;
  const pct = isObj(pool.attributes) && isObj(pool.attributes.price_change_percentage) ? pool.attributes.price_change_percentage.h24 : null;
  return num(pct);
}

export function parseTokensMulti(json: unknown): StockTokenReading[] {
  try {
    if (!isObj(json) || !Array.isArray(json.data)) return [];
    const pools = new Map<string, Obj>();
    if (Array.isArray(json.included)) {
      for (const inc of json.included) {
        if (isObj(inc) && inc.type === 'pool' && typeof inc.id === 'string') pools.set(inc.id, inc);
      }
    }
    const seen = new Set<string>();
    const out: StockTokenReading[] = [];
    for (const item of json.data) {
      try {
        if (!isObj(item) || !isObj(item.attributes)) continue;
        const a = item.attributes;
        const mint = a.address;
        if (typeof mint !== 'string' || !SOLANA_MINT.test(mint) || seen.has(mint)) continue;
        seen.add(mint);
        out.push({
          mint,
          priceUsd: nonNegative(a.price_usd),
          liquidityUsd: nonNegative(a.total_reserve_in_usd),
          volume24hUsd: nonNegative(isObj(a.volume_usd) ? a.volume_usd.h24 : null),
          change24hPct: topPoolChange(item, mint, pools),
        });
      } catch {
        // a malformed token is skipped, never fatal
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** One call for at most TOKENS_PER_CALL mints; every mint is checked against the base58 pattern before it enters the path. */
export async function fetchTokensMulti(cg: CgClient, mints: string[]): Promise<StockTokenReading[]> {
  if (mints.length === 0 || mints.length > TOKENS_PER_CALL) throw new Error(`fetchTokensMulti takes 1 to ${TOKENS_PER_CALL} mints, got ${mints.length}`);
  if (!mints.every((m) => SOLANA_MINT.test(m))) throw new Error('fetchTokensMulti: a mint is not a Solana address');
  return parseTokensMulti(await cg.get(`/onchain/networks/solana/tokens/multi/${mints.join(',')}`, { include: 'top_pools' }));
}
