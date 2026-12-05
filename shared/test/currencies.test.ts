import { describe, expect, it } from 'vitest';
import { BASE_CURRENCIES, isBaseCurrency } from '../src/currencies.js';
import { isSolanaAddress } from '../src/links.js';

describe('BASE_CURRENCIES', () => {
  it('lists eight currencies, every mint a Solana address, no duplicate', () => {
    expect(BASE_CURRENCIES).toHaveLength(8);
    for (const c of BASE_CURRENCIES) {
      expect(isSolanaAddress(c.mint), c.symbol).toBe(true);
      expect(c.mint.length).toBeGreaterThanOrEqual(32);
      expect(c.mint.length).toBeLessThanOrEqual(44);
      expect(c.symbol.length).toBeGreaterThan(0);
      expect(c.name.length).toBeGreaterThan(0);
    }
    expect(new Set(BASE_CURRENCIES.map((c) => c.mint)).size).toBe(8);
    expect(BASE_CURRENCIES.map((c) => c.symbol)).toEqual(['USDC', 'SOL', 'USDT', 'WBTC', 'cbBTC', 'WETH', 'JitoSOL', 'syrupUSDC']);
  });
  it('knows USDC and wrapped SOL and does not know a memecoin', () => {
    expect(isBaseCurrency('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe(true);
    expect(isBaseCurrency('So11111111111111111111111111111111111111112')).toBe(true);
    expect(isBaseCurrency('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')).toBe(false);
    expect(isBaseCurrency('')).toBe(false);
    expect(isBaseCurrency('epjfwdd5aufqssqem2qn1xzybapc8g4wegGkzwytdt1v')).toBe(false);
  });
});
