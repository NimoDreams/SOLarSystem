// The only place a link is built. Every address must pass isSolanaAddress, and every
// pattern is fixed, so text from the API can never become a host, a path or a scheme.

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** True for a string made only of base58 characters, 32 to 44 long. */
export function isSolanaAddress(s: unknown): s is string {
  return typeof s === 'string' && BASE58.test(s);
}

// DEX ids whose page for a token has been opened and seen to load that token.
const DEX_PATTERNS: Readonly<Record<string, { label: string; url: (mint: string) => string }>> = {
  'pump-fun': { label: 'Pump.fun', url: (m) => `https://pump.fun/coin/${m}` },
  pumpswap: { label: 'Pump.fun', url: (m) => `https://pump.fun/coin/${m}` },
  raydium: { label: 'Raydium', url: (m) => `https://raydium.io/swap/?outputMint=${m}` },
  'raydium-clmm': { label: 'Raydium', url: (m) => `https://raydium.io/swap/?outputMint=${m}` },
  'raydium-launchlab': { label: 'Raydium', url: (m) => `https://raydium.io/swap/?outputMint=${m}` },
};

export const links = {
  explorerToken(mint: string): string | null {
    return isSolanaAddress(mint) ? `https://solscan.io/token/${mint}` : null;
  },
  geckoTerminalPool(pool: string): string | null {
    return isSolanaAddress(pool) ? `https://www.geckoterminal.com/solana/pools/${pool}` : null;
  },
  dex(dexId: string | null, mint: string, _pool: string | null): { label: string; url: string } | null {
    if (typeof dexId !== 'string' || !Object.hasOwn(DEX_PATTERNS, dexId) || !isSolanaAddress(mint)) return null;
    const p = DEX_PATTERNS[dexId]!;
    return { label: p.label, url: p.url(mint) };
  },
};
