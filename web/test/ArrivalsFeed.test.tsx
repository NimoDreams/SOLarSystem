import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArrivalsFeed } from '../src/cards/ArrivalsFeed.js';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { SOURCE, sourceLine } from '../src/cards/Figure.js';
import { when } from '../src/format.js';
import { SCENE } from '../src/scene/legend.js';
import { at, dataFrom, fakeStore, renderWith, search, stillReplay } from './cards-helpers.js';
import { addr, arrival, company, T0 } from './data-fixtures.js';

beforeEach(() => {
  at('');
  // Tall enough that the feed over the sky starts open (jsdom's window is 768 px tall).
  vi.stubGlobal('innerHeight', SCENE.feedFoldBelowPx);
});
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
  vi.unstubAllGlobals();
});

const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.feed-row')];
const reasonOf = (b: HTMLElement): HTMLElement => document.getElementById(b.getAttribute('aria-controls')!)!;

function feed(events: Parameters<typeof arrival>[0][]) {
  const store = fakeStore(dataFrom({ companies: [company()], arrivals: events.map((e) => arrival(e)) }));
  renderWith(store, <ArrivalsFeed />);
  return store;
}

describe('the arrivals feed', () => {
  it('dims while a replay is on screen and stays usable', () => {
    const replay = stillReplay();
    renderWith(fakeStore(dataFrom({ companies: [company()], arrivals: [arrival({ name: 'Newcomer' })] })), <ArrivalsFeed fold="sky" />, T0, replay);
    const feed = screen.getByRole('region', { name: 'New arrivals' });
    expect(feed.classList.contains('feed-replaying')).toBe(false);
    act(() => replay.dispatch({ type: 'seek', t: T0 - 86400 }));
    expect(feed.classList.contains('feed-replaying')).toBe(true);
    expect(feed.hasAttribute('inert')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Newcomer' }));
    expect(search().get('coin')).toBe(addr('new'));
    act(() => replay.dispatch({ type: 'live' }));
    expect(feed.classList.contains('feed-replaying')).toBe(false);
  });

  it('shows launches newest first with the coin, a gold arrow, the planet, the origin and the age', () => {
    feed([
      { at: T0 - 3600, mint: addr('old'), name: 'Older' },
      { at: T0 - 120, mint: addr('new'), name: 'Newcomer', originDex: 'pump-fun' },
      { at: T0 - 600, mint: addr('mid'), name: null, symbol: null, originDex: null },
    ]);
    expect(screen.getByText('New arrivals')).toBeTruthy();
    const [first, second, third] = rows();
    expect(first!.textContent).toContain('Newcomer');
    expect(first!.querySelector('.feed-arrow')!.getAttribute('aria-hidden')).toBe('true');
    expect(first!.textContent).toContain('launched on');
    expect(first!.textContent).toContain('NVDA');
    expect(first!.textContent).toContain('pump-fun, 2 min ago');
    expect(second!.textContent).toContain(`${addr('mid').slice(0, 4)}\u2026`);
    expect(second!.textContent).toContain('origin not available, 10 min ago');
    expect(third!.textContent).toContain('Older');
  });

  it("a launch's launchpad is a control that opens its card when it is one of the five, plain text otherwise and in a replay", () => {
    const replay = stillReplay();
    const events = [
      { at: T0 - 120, mint: addr('new'), name: 'Newcomer', originDex: 'pump-fun' },
      { at: T0 - 600, mint: addr('odd'), name: 'Odd', originDex: 'evil.example' },
    ].map((e) => arrival(e));
    renderWith(fakeStore(dataFrom({ companies: [company()], arrivals: events })), <ArrivalsFeed />, T0, replay);
    expect(screen.queryByRole('button', { name: 'evil.example' })).toBeNull();
    expect(rows()[1]!.textContent).toContain('evil.example, 10 min ago');
    fireEvent.click(screen.getByRole('button', { name: 'pump-fun' }));
    expect(search().get('launchpad')).toBe('pump-fun');
    expect(search().get('company')).toBeNull();
    act(() => replay.dispatch({ type: 'seek', t: T0 - 86400 }));
    expect(screen.queryByRole('button', { name: 'pump-fun' })).toBeNull();
    expect(rows()[0]!.textContent).toContain('pump-fun, 2 min ago');
  });

  it('the coin opens its card and the ticker opens its planet', () => {
    feed([{ mint: addr('new'), name: 'Newcomer' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Newcomer' }));
    expect(search().get('company')).toBe('nvidia');
    expect(search().get('coin')).toBe(addr('new'));
    fireEvent.click(screen.getByRole('button', { name: 'NVDA' }));
    expect(search().get('company')).toBe('nvidia');
    expect(search().get('coin')).toBeNull();
  });

  it('a launch explains itself with its origin', () => {
    feed([{ detail: { liquidityUsd: 2500 }, originDex: 'pump-fun' }]);
    const why = screen.getByRole('button', { name: /Why/ });
    fireEvent.click(why);
    expect(why.getAttribute('aria-expanded')).toBe('true');
    expect(reasonOf(why).textContent).toContain('Launched on pump-fun with $2,500 of liquidity.');
  });

  it('a launch reason links to How it works at sky-factories, a new planet at body-planet', () => {
    feed([
      { mint: addr('new'), name: 'Newcomer' },
      { kind: 'star_to_planet', at: T0 - 1800, name: null, symbol: null },
    ]);
    const [launch, star] = rows();
    for (const [r, to] of [
      [launch!, '?how=sky-factories'],
      [star!, '?how=body-planet'],
    ] as const) {
      const why = within(r).getByRole('button', { name: /Why/ });
      fireEvent.click(why);
      const links = within(reasonOf(why)).getAllByRole('link');
      expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([['How this works', to]]);
      fireEvent.click(why);
    }
  });

  it('the feed says where it comes from and when, and each time names its moment in UTC', () => {
    const data = dataFrom({ companies: [company()], arrivals: [arrival({ at: T0 - 120, name: 'Newcomer' })] });
    renderWith(fakeStore({ ...data, publishedAt: { system: T0, moons: null, arrivals: T0 - 60 } }), <ArrivalsFeed fold="sky" />);
    const region = screen.getByRole('region', { name: 'New arrivals' });
    const note = region.lastElementChild!;
    expect(note.classList.contains('panel-note')).toBe(true);
    expect(note.textContent).toBe(sourceLine(SOURCE.recorded, T0 - 60, T0));
    const time = rows()[0]!.querySelector('[title]')!;
    expect(time.getAttribute('title')).toBe(when(T0 - 120));
    expect(time.textContent).toContain('2 min ago');
  });

  it('the feed explains a promotion with the values stored with the event', () => {
    feed([
      { kind: 'promoted', name: 'Rising', mint: addr('rise'), ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 61234, threshold: 45000 } },
      { kind: 'demoted', at: T0 - 900, name: 'Falling', mint: addr('fall'), detail: { liquidityUsd: 21900, threshold: 25000, checks: 2 } },
      { kind: 'star_to_planet', at: T0 - 1800, name: null, symbol: null },
    ]);
    const [promoted, demoted, star] = rows();
    expect(promoted!.textContent).toContain('Rising became a moon of NVDA');
    expect(demoted!.textContent).toContain('Falling is no longer a moon of NVDA');
    expect(star!.textContent).toContain('NVDA became a planet');
    const why = within(promoted!).getByRole('button', { name: /Why/ });
    fireEvent.click(why);
    expect(reasonOf(why).textContent).toContain('Became a moon: liquidity $61,234, at or above the $45,000 bar.');
    expect(within(reasonOf(why)).getByRole('link', { name: 'How this works' }).getAttribute('href')).toBe('?how=rule-moonLiquidityUsd');
  });

  it('each Why button has its own name', () => {
    feed([
      { mint: addr('one'), name: 'One' },
      { mint: addr('two'), name: 'Two', at: T0 - 300 },
      { kind: 'promoted', mint: addr('rise'), name: 'Rising', at: T0 - 600, detail: { liquidityUsd: 60000 } },
    ]);
    const names = screen.getAllByRole('button', { name: /^Why/ }).map((b) => b.textContent);
    expect(names).toEqual(['Why: One launched', 'Why: Two launched', 'Why: Rising became a moon']);
    expect(new Set(names).size).toBe(3);
  });

  it('a row new since the last poll flashes, and nothing flashes on the first load', () => {
    const store = feed([{ mint: addr('one'), name: 'One' }]);
    expect(rows().filter((r) => r.classList.contains('feed-new'))).toEqual([]);
    store.update(dataFrom({ companies: [company()], arrivals: [arrival({ at: T0 - 10, mint: addr('two'), name: 'Two' }), arrival({ mint: addr('one'), name: 'One' })] }));
    const fresh = rows().filter((r) => r.classList.contains('feed-new'));
    expect(fresh.map((r) => r.textContent!.includes('Two'))).toEqual([true]);
  });
});

describe('the arrivals feed: folding', () => {
  const data = () => dataFrom({ companies: [company()], arrivals: [arrival({ name: 'Newcomer' })] });
  const tall = (px: number): void => void vi.stubGlobal('innerHeight', px);

  it('over the sky it has a button that folds it and opens it again', () => {
    tall(SCENE.feedFoldBelowPx);
    renderWith(fakeStore(data()), <ArrivalsFeed fold="sky" />);
    const region = screen.getByRole('region', { name: 'New arrivals' });
    const button = within(region).getByRole('button', { name: 'Hide new arrivals' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const list = region.querySelector('.feed-list')!;
    expect(button.getAttribute('aria-controls')).toBe(list.id);
    expect(region.querySelector('.feed-source')).not.toBeNull();
    fireEvent.click(button);
    // Folded: the list and its source line leave the tree; the title row and its button stay.
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.textContent).toBe('Show new arrivals');
    expect(region.querySelector('.feed-list')).toBeNull();
    expect(region.querySelector('.feed-source')).toBeNull();
    expect(rows()).toEqual([]);
    expect(within(region).getByRole('heading', { name: 'New arrivals' })).toBeTruthy();
    expect(region.classList.contains('feed-folded')).toBe(true);
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.textContent).toBe('Hide new arrivals');
    expect(rows()).toHaveLength(1);
    expect(region.querySelector('.feed-source')).not.toBeNull();
    expect(region.classList.contains('feed-folded')).toBe(false);
  });

  it('starts folded when the window is under feedFoldBelowPx tall, open otherwise', () => {
    tall(SCENE.feedFoldBelowPx - 1);
    renderWith(fakeStore(data()), <ArrivalsFeed fold="sky" />);
    expect(screen.getByRole('button', { name: 'Show new arrivals' }).getAttribute('aria-expanded')).toBe('false');
    expect(rows()).toEqual([]);
    cleanup();
    tall(SCENE.feedFoldBelowPx);
    renderWith(fakeStore(data()), <ArrivalsFeed fold="sky" />);
    expect(screen.getByRole('button', { name: 'Hide new arrivals' }).getAttribute('aria-expanded')).toBe('true');
    expect(rows()).toHaveLength(1);
  });

  it('on the tables page it behaves as before', () => {
    tall(SCENE.feedFoldBelowPx - 1);
    // Wide: the open list in its column, with no fold button.
    renderWith(fakeStore(data()), <ArrivalsFeed />);
    const region = screen.getByRole('region', { name: 'New arrivals' });
    expect(within(region).queryByRole('button', { name: /new arrivals/ })).toBeNull();
    expect(region.classList.contains('feed-sky')).toBe(false);
    expect(rows()).toHaveLength(1);
    cleanup();
    // Narrow: a disclosure, closed until opened.
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
    renderWith(fakeStore(data()), <ArrivalsFeed fold="tables" />);
    const details = document.querySelector('details.feed-collapsed')!;
    expect(details.querySelector('summary')!.textContent).toBe('New arrivals');
    expect(details.hasAttribute('open')).toBe(false);
    expect(screen.queryByRole('button', { name: /new arrivals/ })).toBeNull();
  });
});
