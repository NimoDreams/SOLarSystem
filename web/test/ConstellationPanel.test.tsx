import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConstellationPanel } from '../src/cards/ConstellationPanel.js';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { SidePanel } from '../src/cards/SidePanel.js';
import { CONSTELLATIONS } from '../src/constellations/defs.js';
import { at, dataFrom, fakeStore, renderWith, search } from './cards-helpers.js';
import { addr, company } from './data-fixtures.js';

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

const SOLANA = CONSTELLATIONS.find((d) => d.id === 'solana')!;

/** A star with a short ticker of its own: S0, S1, ... in the order given. */
function star(id: string, k: number, o: Parameters<typeof company>[0] = {}) {
  const { planet: _none, ...entry } = company({ id, symbol: `s${k}`, name: `Stock ${k}`, kind: 'star', ...o });
  return entry;
}

/** Every stock the constellation names, as stars; the third vertex's stock a planet, so the first reserve takes it. */
function companies() {
  const ids = [...SOLANA.stars, ...SOLANA.reserves];
  return ids.map((id, k) => (id === SOLANA.stars[2] ? company({ id, symbol: `p${k}`, name: `Planet ${k}` }) : star(id, k)));
}

const rows = (): HTMLElement[] => within(screen.getByRole('table')).getAllByRole('row').slice(1);

describe('the constellation panel (visual direction 7.2)', () => {
  it('names the constellation and its tribute, says the placing means nothing, and lists exactly the seated stars in vertex order', () => {
    at('?constellation=solana');
    renderWith(fakeStore(dataFrom({ companies: companies() })), <SidePanel />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(SOLANA.name);
    expect(screen.getByText(`Constellation · a tribute to ${SOLANA.tribute}`)).toBeTruthy();
    expect(screen.getByText('Its stars are real tokenized stocks; which one sits where means nothing.')).toBeTruthy();
    // Vertex 2's stock is a planet: the first reserve sits there; no reserve after it is listed.
    const want = SOLANA.stars.map((id, k) => (k === 2 ? 'S12' : `S${k}`));
    expect(rows().map((r) => r.querySelector('button')!.textContent)).toEqual(want);
    expect(rows()).toHaveLength(12);
    const first = rows()[0]!.querySelectorAll('td');
    expect(first[1]!.textContent).toBe('xStocks');
    expect(first[2]!.textContent).toBe('$180.00');
  });

  it('says "not available" for a star with no Solana price', () => {
    at('?constellation=solana');
    const list = companies().map((c) =>
      c.id === SOLANA.stars[0]
        ? { ...c, issuers: [{ id: 'xstocks-ecosystem', name: 'xStocks', tokens: [{ mint: addr('none'), symbol: 'X', priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null }] }] }
        : c,
    );
    renderWith(fakeStore(dataFrom({ companies: list })), <SidePanel />);
    expect(rows()[0]!.querySelectorAll('td')[2]!.textContent).toBe('not available');
  });

  it('a row click writes company and keeps constellation; Close clears the constellation', () => {
    at('?constellation=solana');
    renderWith(fakeStore(dataFrom({ companies: companies() })), <SidePanel />);
    fireEvent.click(within(rows()[1]!).getByRole('button'));
    expect(search().get('company')).toBe(SOLANA.stars[1]);
    expect(search().get('constellation')).toBe('solana');
    cleanup();
    at('?constellation=solana');
    renderWith(fakeStore(dataFrom({ companies: companies() })), <SidePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(window.location.search).toBe('');
  });

  it('shows the star card, not the constellation, while one of its stars is selected', () => {
    at(`?company=${SOLANA.stars[0]}&constellation=solana`);
    renderWith(fakeStore(dataFrom({ companies: companies() })), <SidePanel />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('S0');
    expect(screen.queryByText(/a tribute to/)).toBeNull();
  });

  it('Esc closes it when nothing else is open', () => {
    at('?constellation=solana');
    renderWith(fakeStore(dataFrom({ companies: companies() })), <SidePanel />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(window.location.search).toBe('');
  });

  it('renders nothing for an id that is not approved', () => {
    const { container } = renderWith(fakeStore(dataFrom({ companies: companies() })), <ConstellationPanel id="coingecko" />);
    expect(container.innerHTML).toBe('');
    const again = renderWith(fakeStore(dataFrom({ companies: companies() })), <ConstellationPanel id="nope" />);
    expect(again.container.innerHTML).toBe('');
  });

  it('puts every text from the data in as text', () => {
    at('?constellation=solana');
    const list = companies().map((c) =>
      c.id === SOLANA.stars[0] ? { ...c, symbol: null, name: '<img src=x>', issuers: c.issuers.map((i) => ({ ...i, name: '<b>bold</b>' })) } : c,
    );
    renderWith(fakeStore(dataFrom({ companies: list })), <SidePanel />);
    const cells = rows()[0]!.querySelectorAll('td');
    expect(cells[0]!.textContent).toBe('<img src=x>');
    expect(cells[1]!.textContent).toBe('<b>bold</b>');
    expect(document.querySelector('.side-panel img, .side-panel b')).toBeNull();
  });
});
