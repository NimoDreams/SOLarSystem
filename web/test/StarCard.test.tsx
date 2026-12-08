import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { SidePanel } from '../src/cards/SidePanel.js';
import { at, dataFrom, fakeStore, renderWith } from './cards-helpers.js';
import { addr, company } from './data-fixtures.js';

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

function star(o: Parameters<typeof company>[0] = {}) {
  const { planet: _none, ...entry } = company({ id: 'apple', symbol: 'aapl', name: 'Apple', kind: 'star', ...o });
  return entry;
}

describe('the star card', () => {
  it('names the star, its issuers and tokens, and what makes it a planet', () => {
    at('?company=apple');
    renderWith(fakeStore(dataFrom({ companies: [star()] })), <SidePanel />);
    expect(screen.getByRole('heading', { name: 'AAPL' })).toBeTruthy();
    expect(screen.getByText('Apple')).toBeTruthy();
    expect(screen.getByText('Tokenized stock, a star')).toBeTruthy();
    expect(screen.getByText('xStocks')).toBeTruthy();
    expect(screen.getByText('Paired memecoins: 0')).toBeTruthy();
    expect(screen.getByText('It becomes a planet when its first memecoin is recorded.')).toBeTruthy();
    const mcap = screen.getByRole('button', { name: /Market cap \(all chains\)/ });
    fireEvent.click(mcap);
    expect(document.getElementById(mcap.getAttribute('aria-controls')!)!.textContent).toContain('CoinGecko RWA markets (all chains)');
    expect(screen.getByRole('button', { name: /Solana price/ }).textContent).toBe('$180.00');
  });

  it('an ETF says so', () => {
    at('?company=apple');
    renderWith(fakeStore(dataFrom({ companies: [star({ assetType: 'etf' })] })), <SidePanel />);
    expect(screen.getByText('Tokenized ETF, a star')).toBeTruthy();
  });

  it('a star with no market data says so and shows no zero', () => {
    at('?company=apple');
    renderWith(
      fakeStore(
        dataFrom({
          companies: [
            star({
              priceUsd: null,
              marketCapUsd: null,
              volumeUsd: null,
              marketsUpdatedAt: null,
              issuers: [{ id: 'xstocks-ecosystem', name: 'xStocks', tokens: [{ mint: addr('aapl'), symbol: 'AAPLx', priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null }] }],
            }),
          ],
        }),
      ),
      <SidePanel />,
    );
    expect(screen.getByText('CoinGecko has no market data for this stock yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Solana price/ }).textContent).toBe('not available');
    const text = document.querySelector('.side-panel')!.textContent!;
    expect(text).not.toMatch(/\$0(?![.\d])/);
    expect(text).not.toContain('$0.00');
  });

  it('each stock token has the Solscan icon alone, in place of a text link', () => {
    at('?company=apple');
    const token = (mint: string) => ({ mint, symbol: 'AAPLx', priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null });
    renderWith(
      fakeStore(dataFrom({ companies: [star({ issuers: [{ id: 'xstocks-ecosystem', name: 'xStocks', tokens: [token(addr('aapx')), token('not an address')] }] })] })),
      <SidePanel />,
    );
    const links = screen.getAllByRole('link', { name: 'Solscan' });
    // The token whose mint is not an address has no link at all.
    expect(links).toHaveLength(1);
    const a = links[0]!;
    expect(a.getAttribute('href')).toBe(`https://solscan.io/token/${addr('aapx')}`);
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('title')).toBe('Solscan');
    expect(a.textContent).toBe('');
    expect(a.querySelector('img.link-tile-image')!.getAttribute('alt')).toBe('');
    // Solscan alone: no DEX Screener or GeckoTerminal icon for a stock token.
    expect(screen.queryByRole('link', { name: 'DEX Screener' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'GeckoTerminal' })).toBeNull();
  });
});
