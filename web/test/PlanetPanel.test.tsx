import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { IssuerTokens } from '../src/cards/IssuerChip.js';
import { SidePanel } from '../src/cards/SidePanel.js';
import { SOURCE, sourceLine } from '../src/cards/Figure.js';
import { when } from '../src/format.js';
import { at, dataFrom, fakeStore, renderWith, search } from './cards-helpers.js';
import { addr, company, moons, planetEntry, row, T0 } from './data-fixtures.js';

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

const reasonOf = (b: HTMLElement): string => document.getElementById(b.getAttribute('aria-controls')!)!.textContent!;

const MOON = row({ mint: addr('moonA'), name: 'Moon Alpha', symbol: 'MA', tier: 'moon', liquidityUsd: 61200, volume24hUsd: 4000 });

function panel(o: Parameters<typeof dataFrom>[0] = { companies: [company()] }) {
  const store = fakeStore(dataFrom(o));
  renderWith(store, <SidePanel />);
  return store;
}

describe('the planet panel', () => {
  it('the planet panel labels market cap as all chains and Solana figures as Solana', () => {
    at('?company=nvidia');
    panel();
    expect(screen.getByRole('heading', { name: 'NVDA' })).toBeTruthy();
    expect(screen.getByText('NVIDIA')).toBeTruthy();
    const mcap = screen.getByRole('button', { name: /Market cap \(all chains\)/ });
    expect(mcap.textContent).toBe('$4.00T');
    fireEvent.click(mcap);
    expect(reasonOf(mcap)).toContain(`Source: CoinGecko RWA markets (all chains). As of ${when(T0 - 900)}`);
    for (const label of ['Solana price', 'Solana 24h change', 'Solana liquidity', 'Solana 24h volume']) {
      const b = screen.getByRole('button', { name: new RegExp(label) });
      fireEvent.click(b);
      expect(reasonOf(b)).toContain('Source: CoinGecko on-chain token data.');
    }
    expect(screen.getByRole('button', { name: /Solana price/ }).textContent).toBe('$180.00');
    // The Solana 24h change carries its mark before the figure, in the down span; the mark is not read aloud.
    const change = screen.getByRole('button', { name: /Solana 24h change -1\.00%$/ });
    expect(change.textContent).toBe('\u25BC-1.00%');
    expect(change.querySelector('span.down [aria-hidden="true"]')!.textContent).toBe('\u25BC');
    // The planet's own counts are recorded by the app.
    const launches = screen.getByRole('button', { name: /Launches in 24h/ });
    fireEvent.click(launches);
    expect(reasonOf(launches)).toContain('Source: Recorded by SOLarSystem.');
    expect(screen.getByText(/Heat rank 1 of 1/)).toBeTruthy();
  });

  it('a planet with four issuers shows four chips in the fixed issuer order', () => {
    at('?company=nvidia');
    const token = (tag: string) => ({ mint: addr(tag), symbol: tag, priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null });
    panel({
      companies: [
        company({
          issuers: [
            { id: 'backpack-securities-ecosystem', name: 'Backpack', tokens: [token('bp')] },
            { id: 'securitize-ecosystem', name: 'Securitize', tokens: [token('sec')] },
            { id: 'ondo-tokenized-assets', name: 'Ondo', tokens: [token('on')] },
            { id: 'xstocks-ecosystem', name: 'xStocks', tokens: [token('xs')] },
          ],
        }),
      ],
    });
    const chips = [...document.querySelectorAll('.side-panel .chip')].map((c) => c.textContent);
    expect(chips).toEqual(['xStocks', 'Ondo', 'Backpack', 'Securitize']);
    // Each token with its shortened mint, a copy button and an explorer link; no figure is invented for it.
    expect(screen.getAllByRole('button', { name: /Copy address/ }).length).toBe(4);
    expect(screen.getAllByRole('link', { name: /Solscan/ }).length).toBe(4);
    expect(screen.getByRole('button', { name: /Solana price/ }).textContent).toBe('not available');
  });

  it('a stand-in planet says it is unlisted and shows no heat rank', () => {
    const id = `unlisted:${addr('chad')}`;
    at(`?company=${encodeURIComponent(id)}`);
    panel({
      companies: [
        company({
          id,
          symbol: 'CHADx',
          name: 'CHADx',
          assetType: null,
          unlisted: true,
          priceUsd: null,
          marketCapUsd: null,
          volumeUsd: null,
          marketsUpdatedAt: null,
          issuers: [{ id: 'unknown', name: null, tokens: [{ mint: addr('chad'), symbol: 'CHADx', priceUsd: 9.5, liquidityUsd: 7480, volume24hUsd: 279, change24hPct: -4.65, fetchedAt: T0 - 100 }] }],
          planet: planetEntry({ daysRecorded: 0 }),
        }),
      ],
    });
    expect(screen.getByText("Unlisted: this quote token is not in CoinGecko's tokenized-asset list, so only on-chain figures exist.")).toBeTruthy();
    expect(screen.queryByText(/Heat rank/)).toBeNull();
    expect(screen.getByRole('button', { name: /Solana price/ }).textContent).toBe('$9.50');
  });

  it('lists its moons from moons.json; a moon opens its card, and See all in table opens the asteroids of this planet', () => {
    at('?company=nvidia&tab=moons&q=x');
    panel({ companies: [company({ planet: planetEntry({ counts: { moon: 1, asteroid: 3, dust: 2, faded: 1 } }) })], moons: moons([{ ...MOON, companyId: 'nvidia' }]) });
    const list = screen.getByRole('table', { name: /Moons of NVDA/ });
    fireEvent.click(within(list).getByRole('button', { name: 'Moon Alpha' }));
    expect(search().get('coin')).toBe(MOON.mint);
    expect(search().get('company')).toBe('nvidia');

    fireEvent.click(screen.getByRole('button', { name: 'See all in table' }));
    expect(search().get('tab')).toBe('asteroids');
    expect(search().get('planet')).toBe('nvidia');
    expect(search().get('company')).toBeNull();
    expect(search().get('coin')).toBeNull();
    expect(search().get('q')).toBeNull();
  });

  it('an unknown company or coin in the URL shows Not found and no card', async () => {
    at('?company=no-such-company');
    panel();
    expect(screen.getByText('Not found: no-such-company')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    cleanup();

    at(`?company=nvidia&coin=${addr('ghost')}`);
    panel({ companies: [company()], tablesState: 'unavailable' });
    expect(screen.getByRole('heading', { name: 'NVDA' })).toBeTruthy();
    const notFound = await screen.findByText(`Not found: ${addr('ghost').slice(0, 4)}\u2026${addr('ghost').slice(-4)}`);
    expect(within(notFound.closest('section')!).queryAllByRole('button').map((b) => b.textContent)).toEqual(['Close card']);
    // The only address on the page is the planet's own token.
    expect(screen.getAllByRole('button', { name: /Copy address/ }).length).toBe(1);
  });

  it('Esc in a field does not close the card or the panel', () => {
    at(`?company=nvidia&coin=${MOON.mint}`);
    const store = fakeStore(dataFrom({ companies: [company()], moons: moons([{ ...MOON, companyId: 'nvidia' }]) }));
    renderWith(
      store,
      <>
        <input aria-label="Filter" />
        <SidePanel />
      </>,
    );
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Filter' }), { key: 'Escape' });
    expect(search().get('coin')).toBe(MOON.mint);
    expect(search().get('company')).toBe('nvidia');
  });

  it('the moon list names its columns', () => {
    at('?company=nvidia');
    panel({ companies: [company({ planet: planetEntry({ counts: { moon: 1, asteroid: 0, dust: 0, faded: 0 } }) })], moons: moons([{ ...MOON, companyId: 'nvidia' }]) });
    const list = screen.getByRole('table', { name: /Moons of NVDA/ });
    expect(within(list).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Name', 'Liquidity', '24h volume']);
  });

  it('the planet panel says where its moon list comes from and when', () => {
    at('?company=nvidia');
    const data = dataFrom({ companies: [company({ planet: planetEntry({ counts: { moon: 1, asteroid: 0, dust: 0, faded: 0 } }) })], moons: moons([{ ...MOON, companyId: 'nvidia' }]) });
    renderWith(fakeStore({ ...data, publishedAt: { system: T0, moons: T0 - 600, arrivals: T0 } }), <SidePanel />);
    const list = screen.getByRole('table', { name: /Moons of NVDA/ });
    const note = list.nextElementSibling!;
    expect(note.classList.contains('panel-note')).toBe(true);
    expect(note.textContent).toBe(sourceLine(SOURCE.pools, T0 - 600, T0));
    expect(note.textContent).toContain('10 min ago.');
  });

  it('Esc closes the card first, then the panel', () => {
    at(`?company=nvidia&coin=${MOON.mint}`);
    panel({ companies: [company()], moons: moons([{ ...MOON, companyId: 'nvidia' }]) });
    expect(screen.getByRole('heading', { name: 'Moon Alpha' })).toBeTruthy();
    // The card's heading takes the focus when it opens.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Moon Alpha' }));

    // An open popover closes before anything else.
    fireEvent.click(screen.getByRole('button', { name: /Market cap \(all chains\)/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: /Market cap \(all chains\)/ }).getAttribute('aria-expanded')).toBe('false');
    expect(search().get('coin')).toBe(MOON.mint);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(search().get('coin')).toBeNull();
    expect(search().get('company')).toBe('nvidia');
    expect(screen.queryByRole('heading', { name: 'Moon Alpha' })).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(search().get('company')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'NVDA' })).toBeNull();
  });
});

describe('the issuer site link', () => {
  it('shows no Site link while the hand-kept list is empty', () => {
    at('?company=nvidia');
    panel();
    expect(screen.queryByRole('link', { name: 'Site' })).toBeNull();
  });
  it('shows one with the exact address when the list has the issuer', () => {
    const issuers = company().issuers;
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <IssuerTokens issuers={issuers} sites={{ 'xstocks-ecosystem': 'https://example.org/' }} />);
    const a = screen.getByRole('link', { name: 'Site' });
    expect(a.getAttribute('href')).toBe('https://example.org/');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
