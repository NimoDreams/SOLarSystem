import { describe, expect, it } from 'vitest';
import { isSolanaAddress, links } from '../src/links.js';

const MINT = 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8';

describe('isSolanaAddress', () => {
  it('accepts a base58 address', () => {
    expect(isSolanaAddress(MINT)).toBe(true);
  });
  it('rejects everything else', () => {
    for (const bad of ['', 'abc', 'O0Il'.repeat(10), 'a'.repeat(45), 'ab/../cd'.padEnd(40, 'a'), 'javascript:alert(1)', null, 42])
      expect(isSolanaAddress(bad)).toBe(false);
  });
  it('accepts the length bounds', () => {
    expect(isSolanaAddress('a'.repeat(32))).toBe(true);
    expect(isSolanaAddress('a'.repeat(44))).toBe(true);
    expect(isSolanaAddress('a'.repeat(31))).toBe(false);
  });
});

describe('links', () => {
  it('builds explorer and pool links from valid addresses only', () => {
    expect(links.explorerToken(MINT)).toBe(`https://solscan.io/token/${MINT}`);
    expect(links.geckoTerminalPool(MINT)).toBe(`https://www.geckoterminal.com/solana/pools/${MINT}`);
    expect(links.explorerToken('"><script>')).toBeNull();
    expect(links.geckoTerminalPool('../x')).toBeNull();
  });
  it('returns null for an unknown DEX id or a bad address', () => {
    expect(links.dex('some-new-dex', MINT, null)).toBeNull();
    expect(links.dex(null, MINT, null)).toBeNull();
    expect(links.dex('pump-fun', 'bad mint', null)).toBeNull();
  });
});
