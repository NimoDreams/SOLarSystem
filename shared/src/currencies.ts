// The currencies stocks are quoted in. A token on this list is never a memecoin, whichever side of a pool it sits on.
// Matched by mint address only: a symbol or a name from the API is untrusted text.

export const BASE_CURRENCIES: ReadonlyArray<{ mint: string; symbol: string; name: string }> = Object.freeze([
  { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC', name: 'USD Coin' },
  { mint: 'So11111111111111111111111111111111111111112', symbol: 'SOL', name: 'Wrapped SOL' },
  { mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', symbol: 'USDT', name: 'USDT' },
  { mint: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', symbol: 'WBTC', name: 'Wrapped BTC (Wormhole)' },
  { mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC' },
  { mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', symbol: 'WETH', name: 'Wrapped Ether (Wormhole)' },
  { mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', symbol: 'JitoSOL', name: 'Jito Staked SOL' },
  { mint: 'AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj', symbol: 'syrupUSDC', name: 'Syrup USDC' },
]);

const MINTS: ReadonlySet<string> = new Set(BASE_CURRENCIES.map((c) => c.mint));

/** Whether a mint is one of the currencies stocks are quoted in. */
export function isBaseCurrency(mint: string): boolean {
  return MINTS.has(mint);
}

/**
 * Tokens the owner excluded by hand: tokenized assets that CoinGecko's stock list does not carry, so the listed-asset
 * rule cannot see them. Never a memecoin, whichever side of a pool they sit on. Matched by mint address only.
 * Kept short on purpose: an owner-kept list of other established tokens is deferred.
 */
export const EXCLUDED_TOKENS: ReadonlyArray<{ mint: string; symbol: string; name: string; reason: string }> = Object.freeze([
  {
    mint: 'ANTBTZQ1EUuTxUs3tfeampxdqTWPHmwyJmcWj4xoAyNe',
    symbol: 'ANT',
    name: 'Anthropic - Backpack Securities',
    reason: 'A tokenized asset that the stock list does not carry; excluded by the owner on 5 Dec 2026.',
  },
]);

const NEVER: ReadonlySet<string> = new Set([...MINTS, ...EXCLUDED_TOKENS.map((t) => t.mint)]);

/** Whether a mint can never be a memecoin by the fixed lists: a currency stocks are quoted in, or an excluded token. */
export function isNeverMemecoin(mint: string): boolean {
  return NEVER.has(mint);
}
