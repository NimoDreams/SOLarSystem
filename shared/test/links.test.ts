import { describe, expect, it } from 'vitest';
import { isSolanaAddress, links } from '../src/links.js';

const MINT = 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8';
const POOL = 'PooLzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz';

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
  it('builds the known DEX links', () => {
    const pump = { label: 'Pump.fun', url: `https://pump.fun/coin/${MINT}` };
    const ray = { label: 'Raydium', url: `https://raydium.io/swap/?outputMint=${MINT}` };
    expect(links.dex('pump-fun', MINT, null)).toEqual(pump);
    expect(links.dex('pumpswap', MINT, null)).toEqual(pump);
    expect(links.dex('raydium', MINT, null)).toEqual(ray);
    expect(links.dex('raydium-clmm', MINT, null)).toEqual(ray);
    expect(links.dex('raydium-launchlab', MINT, null)).toEqual(ray);
  });
  it('builds the DEX Screener link from the deepest pool, else from the mint, and nothing for a bad mint', () => {
    expect(links.dexScreener(POOL, MINT)).toBe(`https://dexscreener.com/solana/${POOL}`);
    expect(links.dexScreener(null, MINT)).toBe(`https://dexscreener.com/solana/${MINT}`);
    expect(links.dexScreener('not an address', MINT)).toBe(`https://dexscreener.com/solana/${MINT}`);
    expect(links.dexScreener(POOL, '<script>')).toBeNull();
  });
  it('builds the GeckoTerminal link from the deepest pool, else from the mint, and nothing for a bad mint', () => {
    expect(links.geckoTerminal(POOL, MINT)).toBe(`https://www.geckoterminal.com/solana/pools/${POOL}`);
    expect(links.geckoTerminal(null, MINT)).toBe(`https://www.geckoterminal.com/solana/tokens/${MINT}`);
    expect(links.geckoTerminal('not an address', MINT)).toBe(`https://www.geckoterminal.com/solana/tokens/${MINT}`);
    expect(links.geckoTerminal(POOL, '<script>')).toBeNull();
  });
  it('does not treat object keys as DEX ids', () => {
    expect(links.dex('__proto__', MINT, null)).toBeNull();
    expect(links.dex('constructor', MINT, null)).toBeNull();
  });
});
