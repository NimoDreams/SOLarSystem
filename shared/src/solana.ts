export interface TokenFigures {
  mint: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
  fetchedAt: number | null;
}

export interface SolanaFigures {
  priceUsd: number | null;
  change24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  fetchedAt: number | null;
  fromMint: string | null;
}

const sum = (xs: Array<number | null>): number | null => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length === 0 ? null : v.reduce((a, b) => a + b, 0);
};

/**
 * A company's Solana figures: price, 24 hour change and time come from its token with the most
 * liquidity (ties: lower mint); liquidity and volume are sums over its tokens. A figure no token has is null.
 */
export function solanaFigures(tokens: TokenFigures[]): SolanaFigures {
  let top: TokenFigures | null = null;
  for (const t of tokens) {
    if (t.liquidityUsd === null) continue;
    if (top === null || t.liquidityUsd > top.liquidityUsd! || (t.liquidityUsd === top.liquidityUsd && t.mint < top.mint)) top = t;
  }
  return {
    priceUsd: top?.priceUsd ?? null,
    change24hPct: top?.change24hPct ?? null,
    liquidityUsd: sum(tokens.map((t) => t.liquidityUsd)),
    volume24hUsd: sum(tokens.map((t) => t.volume24hUsd)),
    fetchedAt: top?.fetchedAt ?? null,
    fromMint: top?.mint ?? null,
  };
}
