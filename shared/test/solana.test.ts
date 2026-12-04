import { describe, expect, it } from 'vitest';
import { solanaFigures, type TokenFigures } from '../src/solana.js';

const tok = (o: Partial<TokenFigures> & { mint: string }): TokenFigures => ({
  priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null, ...o,
});

describe('solanaFigures', () => {
  it('is all null for no tokens', () => {
    expect(solanaFigures([])).toEqual({ priceUsd: null, change24hPct: null, liquidityUsd: null, volume24hUsd: null, fetchedAt: null, fromMint: null });
  });
  it('takes price, change and time from the most liquid token and sums liquidity and volume', () => {
    const r = solanaFigures([
      tok({ mint: 'A', priceUsd: 1, change24hPct: 5, liquidityUsd: 100, volume24hUsd: 10, fetchedAt: 7 }),
      tok({ mint: 'B', priceUsd: 2, change24hPct: -3, liquidityUsd: 300, volume24hUsd: 20, fetchedAt: 9 }),
      tok({ mint: 'C', liquidityUsd: null, volume24hUsd: null }),
    ]);
    expect(r).toEqual({ priceUsd: 2, change24hPct: -3, liquidityUsd: 400, volume24hUsd: 30, fetchedAt: 9, fromMint: 'B' });
  });
  it('breaks a liquidity tie with the lower mint', () => {
    const r = solanaFigures([tok({ mint: 'b', priceUsd: 2, liquidityUsd: 5 }), tok({ mint: 'a', priceUsd: 1, liquidityUsd: 5 })]);
    expect(r.fromMint).toBe('a');
    expect(r.priceUsd).toBe(1);
  });
  it('reports a null price rather than borrowing another token', () => {
    const r = solanaFigures([tok({ mint: 'A', liquidityUsd: 9 }), tok({ mint: 'B', priceUsd: 3, liquidityUsd: 1 })]);
    expect(r.fromMint).toBe('A');
    expect(r.priceUsd).toBeNull();
    expect(r.liquidityUsd).toBe(10);
  });
  it('has no source token when every liquidity is null, and still sums volume', () => {
    const r = solanaFigures([tok({ mint: 'A', volume24hUsd: 4 }), tok({ mint: 'B', volume24hUsd: 6 })]);
    expect(r).toEqual({ priceUsd: null, change24hPct: null, liquidityUsd: null, volume24hUsd: 10, fetchedAt: null, fromMint: null });
  });
});
