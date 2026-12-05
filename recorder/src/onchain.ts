import { AbortedError } from './aborted.js';
import { AccessEndedError, type CgClient } from './cg.js';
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

/** Addresses one multi-pool call may carry; the endpoint was measured with 30 and 40. */
export const POOLS_PER_CALL = 40;

export interface TokenInfo {
  holders: number | null;
  /** Share of supply held by the ten largest holders, 0 to 100. */
  top10Pct: number | null;
  /** True when the mint authority still exists, false when it is gone, null when unknown. */
  mintAuthority: boolean | null;
  freezeAuthority: boolean | null;
}

const yesNo = (v: unknown): boolean | null => (v === 'yes' ? true : v === 'no' ? false : null);
const percent = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 && n <= 100 ? n : null;
};

/** Null when the body has no attributes object; otherwise every field that cannot be read is null. */
export function parseTokenInfo(json: unknown): TokenInfo | null {
  try {
    if (!isObj(json) || !isObj(json.data) || !isObj(json.data.attributes)) return null;
    const a = json.data.attributes;
    const holders = isObj(a.holders) ? a.holders : {};
    const count = holders.count;
    const dist = isObj(holders.distribution_percentage) ? holders.distribution_percentage : {};
    return {
      holders: typeof count === 'number' && Number.isInteger(count) && count >= 0 ? count : null,
      top10Pct: percent(dist.top_10),
      mintAuthority: yesNo(a.mint_authority),
      freezeAuthority: yesNo(a.freeze_authority),
    };
  } catch {
    return null;
  }
}

/**
 * The client's message for a status it did not retry and does not treat as a refusal (` failed: HTTP 4xx`). The
 * retried form (` failed after N retries: HTTP 429`) never matches, and a rate limit is never "no usable info".
 */
const isClientError = (e: unknown): boolean =>
  e instanceof Error && !(e instanceof AccessEndedError) && !(e instanceof AbortedError) && /^GET \S+ failed: HTTP 4\d\d$/.test(e.message) && !e.message.endsWith('HTTP 429');

/** One token's info. A 404 or a body with no attributes is "no usable info" (null); every other failure propagates. */
export async function fetchTokenInfo(cg: CgClient, mint: string): Promise<TokenInfo | null> {
  if (!SOLANA_MINT.test(mint)) throw new Error('fetchTokenInfo: a mint is not a Solana address');
  try {
    return parseTokenInfo(await cg.get(`/onchain/networks/solana/tokens/${mint}/info`));
  } catch (e) {
    if (isClientError(e)) return null;
    throw e;
  }
}

export interface PoolLock {
  address: string;
  lockedLiquidityPct: number | null;
}

export function parsePoolsMulti(json: unknown): PoolLock[] {
  try {
    if (!isObj(json) || !Array.isArray(json.data)) return [];
    const seen = new Set<string>();
    const out: PoolLock[] = [];
    for (const item of json.data) {
      try {
        if (!isObj(item) || !isObj(item.attributes)) continue;
        const address = item.attributes.address;
        if (typeof address !== 'string' || !SOLANA_MINT.test(address) || seen.has(address)) continue;
        seen.add(address);
        out.push({ address, lockedLiquidityPct: percent(item.attributes.locked_liquidity_percentage) });
      } catch {
        // a malformed pool is skipped, never fatal
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** One call for at most POOLS_PER_CALL pool addresses; each is checked against the base58 pattern before it enters the path. */
export async function fetchPoolsMulti(cg: CgClient, addresses: string[]): Promise<PoolLock[]> {
  if (addresses.length === 0 || addresses.length > POOLS_PER_CALL) throw new Error(`fetchPoolsMulti takes 1 to ${POOLS_PER_CALL} addresses, got ${addresses.length}`);
  if (!addresses.every((a) => SOLANA_MINT.test(a))) throw new Error('fetchPoolsMulti: an address is not a Solana address');
  return parsePoolsMulti(await cg.get(`/onchain/networks/solana/pools/multi/${addresses.join(',')}`));
}

/**
 * The full records of at most POOLS_PER_CALL pools, with their tokens and DEX, as the body came: the caller knows
 * which stock token each pool belongs to and turns it into rows. Each address is base58-checked before the path.
 */
export async function fetchPoolsMultiDetailed(cg: CgClient, addresses: string[]): Promise<unknown> {
  if (addresses.length === 0 || addresses.length > POOLS_PER_CALL) throw new Error(`fetchPoolsMultiDetailed takes 1 to ${POOLS_PER_CALL} addresses, got ${addresses.length}`);
  if (!addresses.every((a) => SOLANA_MINT.test(a))) throw new Error('fetchPoolsMultiDetailed: an address is not a Solana address');
  return cg.get(`/onchain/networks/solana/pools/multi/${addresses.join(',')}`, { include: 'base_token,quote_token,dex' });
}
