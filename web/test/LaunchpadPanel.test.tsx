import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { sourceLine, SOURCE } from '../src/cards/Figure.js';
import { LaunchpadPanel } from '../src/cards/LaunchpadPanel.js';
import { SidePanel } from '../src/cards/SidePanel.js';
import { at, dataFrom, fakeStore, renderWith, search, stillReplay } from './cards-helpers.js';
import { addr, chunk, company, row, T0 } from './data-fixtures.js';

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

const COMPANIES = [
  company({ id: 'nvidia', symbol: 'nvda', name: 'NVIDIA' }),
  company({ id: 'apple', symbol: 'aapl', name: 'Apple' }),
  company({ id: 'tesla', symbol: 'tsla', name: 'Tesla', kind: 'star' }),
];
const ROWS = [
  row({ companyId: 'nvidia', mint: addr('aa'), name: 'Alpha', tier: 'moon', volume24hUsd: 900, liquidityUsd: 1000 }),
  row({ companyId: 'nvidia', mint: addr('bb'), name: 'Beta', tier: 'asteroid', volume24hUsd: 100, liquidityUsd: 200 }),
  row({ companyId: 'apple', mint: addr('cc'), name: 'Gamma', tier: 'dust', volume24hUsd: 50, liquidityUsd: 25 }),
  row({ companyId: 'apple', mint: addr('dd'), name: 'Faded', tier: 'faded', volume24hUsd: 5000, liquidityUsd: 5000 }),
  row({ companyId: 'tesla', mint: addr('ee'), name: 'Star coin', tier: 'moon', volume24hUsd: 7000, liquidityUsd: 7000 }),
  row({ companyId: 'apple', mint: addr('ff'), name: 'Other pad', originDex: 'stonkfun', tier: 'moon', volume24hUsd: 3000, liquidityUsd: 3000 }),
];

const ready = () => dataFrom({ companies: COMPANIES, chunks: [chunk(ROWS)] });
const heading = (): HTMLElement => screen.getByRole('heading', { level: 2 });

describe('the launchpad card (round-two design, 4)', () => {
  it('opens from the address in the side panel, headed by the launchpad name', () => {
    at('?launchpad=pump-fun');
    renderWith(fakeStore(ready()), <SidePanel />);
    expect(heading().textContent).toBe('pump.fun');
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
  });

  it('says it counts only coins that reference a stock and are in the sky now, and shows the five parts', () => {
    renderWith(fakeStore(ready()), <LaunchpadPanel dex="pump-fun" />);
    const card = screen.getByRole('region', { name: 'pump.fun' });
    expect(card.textContent).toContain('in the sky now');
    expect(card.textContent).toContain('Not everything it has ever launched');
    // 1. Moons and belt; 2. volume and liquidity summed (the faded coin and the star's coin are not counted).
    const figure = (label: string): string => within(card).getByText(label).closest('.figure')!.querySelector('.figure-value')!.textContent!;
    expect(figure('Moons')).toBe('1');
    expect(figure('Belt asteroids')).toBe('2');
    expect(figure('Combined 24h volume')).toBe('$1,050');
    expect(figure('Combined liquidity')).toBe('$1,225');
    // 3. Top planets, each a control that opens the planet.
    const planets = within(card).getByRole('table', { name: /planets/i });
    const planetRows = within(planets).getAllByRole('row').slice(1);
    expect(planetRows.map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent))).toEqual([
      ['NVDA', '2'],
      ['AAPL', '1'],
    ]);
    // 4. Its biggest coins by 24h volume, each with the three link icons, small.
    const coins = within(card).getByRole('table', { name: /biggest coins/i });
    const coinRows = within(coins).getAllByRole('row').slice(1);
    expect(coinRows.map((r) => r.querySelector('td')!.textContent)).toEqual(['Alpha', 'Beta', 'Gamma']);
    for (const r of coinRows) {
      expect(r.querySelector('.link-icons.link-icons-small')).not.toBeNull();
      expect(within(r).getByRole('link', { name: 'Solscan' })).toBeTruthy();
    }
    // 5. No site link while the hand-kept list has none.
    expect(within(card).queryByRole('link', { name: /site/i })).toBeNull();
    // The same source and age line as other cards.
    expect(within(card).getByText(sourceLine(SOURCE.pools, T0 - 1200, T0))).toBeTruthy();
  });

  it('a planet in its list selects the planet, which closes the launchpad', () => {
    at('?launchpad=pump-fun');
    renderWith(fakeStore(ready()), <SidePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'NVDA' }));
    expect(search().get('company')).toBe('nvidia');
    expect(search().get('launchpad')).toBeNull();
  });

  it('a coin in its list opens the coin', () => {
    at('?launchpad=pump-fun');
    renderWith(fakeStore(ready()), <SidePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Gamma' }));
    expect(search().get('company')).toBe('apple');
    expect(search().get('coin')).toBe(addr('cc'));
    expect(search().get('launchpad')).toBeNull();
  });

  it('links its own site only when the hand-kept list has one', () => {
    renderWith(fakeStore(ready()), <LaunchpadPanel dex="pump-fun" sites={{ 'pump-fun': 'https://pump.example/' }} />);
    const link = screen.getByRole('link', { name: 'Its own site' });
    expect(link.getAttribute('href')).toBe('https://pump.example/');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('asks for the tables and shows a loading line and no figures until they arrive', () => {
    const store = fakeStore({ ...dataFrom({ companies: COMPANIES }), tablesState: 'idle' });
    renderWith(store, <LaunchpadPanel dex="pump-fun" />);
    expect(store.needTables).toHaveBeenCalled();
    store.update({ tablesState: 'loading' });
    expect(screen.getByText('Loading the figures.')).toBeTruthy();
    expect(screen.queryByText('Moons')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says plainly when the figures could not be loaded', () => {
    renderWith(fakeStore({ ...dataFrom({ companies: COMPANIES }), tablesState: 'unavailable' }), <LaunchpadPanel dex="pump-fun" />);
    expect(screen.getByText('The figures could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('Moons')).toBeNull();
  });

  it('says none for a launchpad with nothing in the sky now: zeros, not an error', () => {
    renderWith(fakeStore(ready()), <LaunchpadPanel dex="meteora-dbc" />);
    const card = screen.getByRole('region', { name: 'Meteora' });
    expect(within(card).getByText('None of its coins are in the sky now.')).toBeTruthy();
    expect(within(card).getByText('Moons').closest('.figure')!.querySelector('.figure-value')!.textContent).toBe('0');
    expect(within(card).queryByRole('table')).toBeNull();
  });

  it('Close and Esc close it', () => {
    at('?launchpad=pump-fun');
    renderWith(fakeStore(ready()), <SidePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(search().get('launchpad')).toBeNull();
    at('?launchpad=pump-fun');
    cleanup();
    renderWith(fakeStore(ready()), <SidePanel />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(search().get('launchpad')).toBeNull();
  });

  it('is not open during a replay: a launchpad in the address is cleared, replacing the entry', () => {
    at('?launchpad=pump-fun');
    const replay = stillReplay();
    const pushes = vi.spyOn(window.history, 'pushState');
    renderWith(fakeStore(ready()), <SidePanel />, T0, replay);
    expect(heading().textContent).toBe('pump.fun');
    act(() => replay.dispatch({ type: 'seek', t: T0 - 86400 }));
    expect(search().get('launchpad')).toBeNull();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(pushes).not.toHaveBeenCalled();
    pushes.mockRestore();
  });

  it('a replay on when the address is opened drops the launchpad there too', () => {
    at('?launchpad=pump-fun');
    const replay = stillReplay();
    act(() => replay.dispatch({ type: 'seek', t: T0 - 86400 }));
    renderWith(fakeStore(ready()), <SidePanel />, T0, replay);
    expect(search().get('launchpad')).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
