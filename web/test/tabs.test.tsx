import { buildRules, keys } from '@solarsystem/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Fetcher } from '../src/data/fetch.js';
import { coinViews, companyViews } from '../src/data/merge.js';
import { createStore, StoreProvider, type Data, type Store } from '../src/data/store.js';
import { NowProvider } from '../src/state/now.js';
import { TablesPage } from '../src/table/TablesPage.js';
import { SOURCE, sourceLine } from '../src/cards/Figure.js';
import { ASTEROID_COLUMNS, MOON_COLUMNS, PLANET_COLUMNS, STAR_COLUMNS, type Column } from '../src/table/columns.js';
import { tableSourceText } from '../src/table/TableSource.js';
import { age, when } from '../src/format.js';
import { addr, body, company, meta, planetEntry, row, sampleFiles, system, T0 } from './data-fixtures.js';

const BASE = '/data/v1/';

/** A store that never starts: its data is whatever `get` returns. */
function fakeStore(data: Partial<Data>): Store & { needTables: Mock<() => void> } {
  const idle = createStore({
    fetcher: () => Promise.reject(new Error('no network in tests')),
    base: BASE,
    now: () => 0,
    sample: false,
    setTimer: (() => 0) as unknown as typeof setTimeout,
    isHidden: () => false,
  });
  const snapshot: Data = { ...idle.get(), ...data };
  return { ...idle, get: () => snapshot, subscribe: () => () => {}, needTables: vi.fn<() => void>() };
}

const page = (store: Store, now = T0) =>
  render(
    <StoreProvider store={store}>
      <NowProvider value={now}>
        <TablesPage />
      </NowProvider>
    </StoreProvider>,
  );

const at = (search: string): void => history.replaceState(null, '', `/${search}`);
const caption = (): string => screen.getByRole('table').querySelector('caption')!.textContent!;
const bodyRows = (): HTMLElement[] => screen.getAllByRole('row').filter((r) => r.getAttribute('data-key') !== null);
const query = (name: string): string | null => new URLSearchParams(window.location.search).get(name);
/** Lets the filters' write delay pass (the tests that type use fake timers). */
const pause = (): void =>
  act(() => {
    vi.advanceTimersByTime(250);
  });
const fakeTimers = (): void => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
};

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the tabs over the sample', () => {
  let store: Store;

  beforeAll(async () => {
    const files = sampleFiles();
    const fetcher: Fetcher = async (url) => {
      const bytes = files.get(url.slice(BASE.length));
      return bytes === undefined ? { ok: false, status: 404, bytes: new Uint8Array() } : { ok: true, status: 200, bytes: new Uint8Array(bytes) };
    };
    store = createStore({ fetcher, base: BASE, now: () => Date.UTC(2026, 11, 5), sample: true, setTimer: (() => 0) as unknown as typeof setTimeout, isHidden: () => false });
    store.start();
    await vi.waitFor(() => expect(store.get().meta).not.toBeNull(), { timeout: 5000 });
    expect(files.has(keys.meta)).toBe(true);
  });

  afterAll(() => store.stop());

  it('each tab renders the sample without an error and shows a row count', async () => {
    const d = store.get();
    const planets = d.companies.filter((c) => c.kind === 'planet').length;
    const stars = d.companies.filter((c) => c.kind === 'star').length;

    page(store, 1_796_430_000);
    expect(caption()).toBe(`Planets: ${planets.toLocaleString('en-US')} of ${planets.toLocaleString('en-US')}`);
    expect(bodyRows().length).toBe(Math.min(planets, 40));
    cleanup();

    at('?tab=stars');
    page(store);
    expect(caption()).toBe(`Stars: ${stars.toLocaleString('en-US')} of ${stars.toLocaleString('en-US')}`);
    cleanup();

    at('?tab=moons');
    page(store);
    const m = d.moons.length.toLocaleString('en-US');
    expect(caption()).toBe(`Moons: ${m} of ${m}`);
    cleanup();

    at('?tab=asteroids');
    page(store);
    await waitFor(() => expect(store.get().tablesState).toBe('ready'), { timeout: 5000 });
    const coins = store.get().coins;
    const notMoons = coins.filter((c) => c.tier !== 'moon').length;
    const shown = coins.filter((c) => c.tier === 'asteroid' || c.tier === 'dust').length;
    await waitFor(() => expect(caption()).toBe(`Asteroids: ${shown.toLocaleString('en-US')} of ${notMoons.toLocaleString('en-US')}`));
    expect(bodyRows().length).toBeLessThanOrEqual(60);
  });

  it('the Asteroids tab says when the full list is from', async () => {
    at('?tab=asteroids');
    page(store);
    await waitFor(() => expect(screen.getByText(/^Full list as of \d{1,2} [A-Z][a-z]{2} \d\d:\d\d UTC; live figures each minute\.$/)).toBeTruthy(), { timeout: 5000 });
  });

  it('the Planets tab is sorted by heat rank by default and shows stand-ins as unlisted', () => {
    page(store);
    const heat = bodyRows().map((r) => r.querySelectorAll('td')[4]!.textContent);
    expect(screen.getByRole('columnheader', { name: /Heat rank/ }).getAttribute('aria-sort')).toBe('ascending');
    expect(heat.slice(0, 3)).toEqual(['1', '2', '3']);
    cleanup();
    // A stand-in has no heat rank: it sorts last and says unlisted.
    const standIn = store.get().companies.find((c) => c.kind === 'planet' && c.unlisted)!;
    expect(standIn).toBeDefined();
    at(`?q=${encodeURIComponent(standIn.name ?? standIn.symbol ?? '')}`);
    page(store);
    const r = bodyRows().find((x) => x.getAttribute('data-key') === standIn.id)!;
    expect(r.querySelectorAll('td')[4]!.textContent).toBe('unlisted');
  });
});

describe('the tabs over fixtures', () => {
  const NVIDIA = company({
    planet: planetEntry({ counts: { moon: 1, asteroid: 1, dust: 0, faded: 0 }, bodies: [body(addr('moon'), 0, null, 900), body(addr('rock'), 1, 3000, 500)] }),
  });
  const STAR = company({
    id: 'dimco',
    symbol: 'dim',
    name: 'Dim Co',
    kind: 'star',
    planet: undefined as never,
    priceUsd: null,
    marketCapUsd: null,
    assetType: null,
    issuers: [{ id: 'xstocks-ecosystem', name: 'xStocks', tokens: [{ mint: addr('dimx'), symbol: 'dimx', priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null }] }],
  });
  delete (STAR as { planet?: unknown }).planet;
  const sys = system([NVIDIA, STAR]);
  const rules = buildRules();
  const moonRow = row({ mint: addr('moon'), tier: 'moon', name: 'Moony', symbol: 'MOO', liquidityUsd: null, change24hPct: null });
  const rockRow = row({ mint: addr('rock'), tier: 'asteroid', name: '<img src=x onerror=1>', symbol: null });
  const fadedRow = row({ mint: addr('gone'), tier: 'faded', name: 'Gone' });
  const coins = coinViews({ system: sys, chunks: [{ version: 1, tableVersion: T0 - 1200, chunk: 0, chunks: 1, rows: [moonRow, rockRow, fadedRow] }], moons: null, arrivals: null });
  const ready: Partial<Data> = {
    meta: meta(),
    rules,
    companies: companyViews(sys, rules),
    coins,
    moons: coins.filter((c) => c.tier === 'moon'),
    tablesAsOf: T0 - 1200,
    tablesState: 'ready',
  };

  it('a missing value reads "not available" and never 0', () => {
    at('?tab=stars');
    page(fakeStore(ready));
    const cells = [...bodyRows()[0]!.querySelectorAll('td')].map((c) => c.textContent);
    expect(cells).toEqual(['Dim Co', 'DIM', 'not available', 'xStocks', 'not available', 'not available']);
    cleanup();

    at('?tab=moons');
    page(fakeStore(ready));
    const moon = [...bodyRows()[0]!.querySelectorAll('td')].map((c) => c.textContent);
    expect(moon[2]).toBe('not available');
    expect(moon[4]).toBe('not available');
    expect(moon.join(' ')).not.toMatch(/\$0\b|^0$/);
  });

  it('a memecoin name shows its symbol beside it, in a single-line cell titled with the full name', () => {
    at('?tab=moons');
    page(fakeStore(ready));
    const cell = bodyRows()[0]!.querySelector('td')!;
    expect(cell.textContent).toBe('Moony MOO');
    expect(cell.querySelector('i')!.textContent).toBe('MOO');
    expect(cell.getAttribute('title')).toBe('Moony');
  });

  it("the Origin column names one of the five launchpads as a control of its own, which opens the launchpad and not the row", () => {
    at('?tab=moons');
    page(fakeStore(ready));
    const r = bodyRows()[0]!;
    const button = within(r).getByRole('button', { name: 'pump-fun' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(query('coin')).toBeNull();
    fireEvent.click(button);
    expect(query('launchpad')).toBe('pump-fun');
    expect(query('company')).toBeNull();
    expect(query('coin')).toBeNull();
  });

  it('before the first data it says it is loading', () => {
    page(fakeStore({}));
    expect(screen.getByText('Loading the latest data.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('the Asteroids tab asks for the tables, says while they load, and says when they cannot be loaded', () => {
    at('?tab=asteroids');
    const loading = fakeStore({ ...ready, coins: [], tablesState: 'loading', tablesAsOf: null });
    page(loading);
    expect(loading.needTables).toHaveBeenCalled();
    expect(screen.getByText('Loading the full list.')).toBeTruthy();
    cleanup();
    page(fakeStore({ ...ready, coins: [], tablesState: 'unavailable', tablesAsOf: null }));
    expect(screen.getByText('The full list could not be loaded. Moons and planets are still current.')).toBeTruthy();
  });

  it('the Moons tab does not wait for the tables when moons.json is published', () => {
    at('?tab=moons');
    const store = fakeStore({ ...ready, coins: [], tablesState: 'idle', tablesAsOf: null });
    page(store);
    expect(store.needTables).not.toHaveBeenCalled();
    expect(caption()).toBe('Moons: 1 of 1');
    cleanup();
    // A server without moons.json: the moons come from the tables.
    const old = fakeStore({ ...ready, meta: meta({}, { moons: '' }), moons: [], coins: [], tablesState: 'loading', tablesAsOf: null });
    page(old);
    expect(old.needTables).toHaveBeenCalled();
    expect(screen.getByText('Loading the full list.')).toBeTruthy();
  });

  it('each tab says, between its filters and its table, where its figures come from and the time of their file', () => {
    // Each case's system.json has its table's file time, so no figure is newer than the line says.
    const cases: [string, ReadonlyArray<Column<never>>, Data['publishedAt'], number][] = [
      ['', PLANET_COLUMNS, { system: T0 - 300, moons: T0 - 60, arrivals: T0 }, T0 - 300],
      ['?tab=stars', STAR_COLUMNS, { system: T0 - 300, moons: T0 - 60, arrivals: T0 }, T0 - 300],
      ['?tab=moons', MOON_COLUMNS, { system: T0 - 60, moons: T0 - 60, arrivals: T0 }, T0 - 60],
      ['?tab=asteroids', ASTEROID_COLUMNS, { system: T0 - 1200, moons: T0 - 60, arrivals: T0 }, T0 - 1200],
    ];
    for (const [search, columns, publishedAt, time] of cases) {
      at(search);
      page(fakeStore({ ...ready, publishedAt }));
      const line = screen.getByText(tableSourceText(columns, time, T0));
      expect(line.previousElementSibling!.classList.contains('filters')).toBe(true);
      expect(line.nextElementSibling!.querySelector('table')).not.toBeNull();
      // Every numeric cell says the same source and time as its hover title.
      const heads = [...screen.getAllByRole('columnheader')];
      const cells = [...bodyRows()[0]!.querySelectorAll('td')];
      columns.forEach((c, i) => {
        expect(heads[i]!.textContent).toContain(c.heading);
        if (c.numeric) expect(cells[i]!.getAttribute('title'), c.id).toBe(sourceLine(SOURCE[c.source!], time, T0));
      });
      cleanup();
    }
  });

  describe('memecoin figures this minute\'s system.json overwrote', () => {
    const SYSTEM = T0 - 300;
    const TABLES = T0 - 1200;
    const calmRow = row({ mint: addr('calm'), tier: 'asteroid', name: 'Calm', liquidityUsd: 100 });
    // The rock is live (its body gives tier, liquidity and volume), the calm coin is in no body, and the fresh coin is only in a body.
    const withBodies = (bodies: ReturnType<typeof body>[]) => {
      const s = system([company({ planet: planetEntry({ counts: { moon: 1, asteroid: 2, dust: 0, faded: 0 }, bodies }) })]);
      const cs = coinViews({ system: s, chunks: [{ version: 1, tableVersion: TABLES, chunk: 0, chunks: 1, rows: [moonRow, rockRow, calmRow] }], moons: null, arrivals: null });
      return { ...ready, companies: companyViews(s, rules), coins: cs, moons: cs.filter((c) => c.tier === 'moon' && c.live), publishedAt: { system: SYSTEM, moons: null, arrivals: T0 } } satisfies Partial<Data>;
    };
    const cellsOf = (mint: string): Record<string, string | null> => {
      const r = bodyRows().find((x) => x.getAttribute('data-key')!.startsWith(mint))!;
      const tds = [...r.querySelectorAll('td')];
      return Object.fromEntries(screen.getAllByRole('columnheader').map((h, i) => [h.textContent!.replace(/[▲▼]/g, ''), tds[i]!.getAttribute('title')]));
    };
    const line = (): string => document.querySelector('.table-source')!.textContent!;

    it('a live row\'s liquidity carries the system time; its age and a calm row\'s cells carry the tables\' time', () => {
      at('?tab=asteroids');
      page(fakeStore(withBodies([body(addr('moon'), 0, null, 900), body(addr('rock'), 1, 3000, 500)])));
      const rock = cellsOf(addr('rock'));
      expect(rock['Liquidity']).toBe(sourceLine(SOURCE.pools, SYSTEM, T0));
      expect(rock['24h volume']).toBe(sourceLine(SOURCE.pools, SYSTEM, T0));
      expect(rock['Age']).toBe(sourceLine(SOURCE.pools, TABLES, T0));
      expect(rock['Last active']).toBe(sourceLine(SOURCE.recorded, TABLES, T0));
      const calm = cellsOf(addr('calm'));
      for (const h of ['Liquidity', '24h volume', 'Age', 'Last active']) expect(calm[h], h).toContain(`As of ${when(TABLES)}`);
      expect(line()).toBe(
        `${tableSourceText(ASTEROID_COLUMNS, TABLES, T0)} For memecoins in the sky now, Tier, Liquidity and 24h volume are as of ${when(SYSTEM)}, ${age(SYSTEM, T0)} ago.`,
      );
    });

    it('a body with no reading leaves the table\'s figure and its time; a coin only in a body is as of system.json in every figure', () => {
      at('?tab=asteroids');
      page(fakeStore(withBodies([body(addr('rock'), 1, null, null), body(addr('fresh'), 1, 50, 5)])));
      const rock = cellsOf(addr('rock'));
      expect(rock['Liquidity']).toBe(sourceLine(SOURCE.pools, TABLES, T0));
      const fresh = cellsOf(addr('fresh'));
      for (const h of ['Liquidity', '24h volume', 'Age', 'Last active']) expect(fresh[h], h).toContain(`As of ${when(SYSTEM)}`);
      expect(line()).toBe(
        `${tableSourceText(ASTEROID_COLUMNS, TABLES, T0)} For memecoins in the sky now, Tier is as of ${when(SYSTEM)}, ${age(SYSTEM, T0)} ago, and so is every figure of a memecoin not yet in the full list.`,
      );
    });

    it('with no live row, or with both files of one time, the line is the plain one', () => {
      at('?tab=asteroids');
      page(fakeStore(withBodies([])));
      expect(line()).toBe(tableSourceText(ASTEROID_COLUMNS, TABLES, T0));
      cleanup();
      page(fakeStore({ ...withBodies([body(addr('rock'), 1, 3000, 500)]), publishedAt: { system: TABLES, moons: null, arrivals: T0 } }));
      expect(line()).toBe(tableSourceText(ASTEROID_COLUMNS, TABLES, T0));
    });

    it('the Moons tab without moons.json: the full list\'s time, with what the bodies overwrote as of system.json', () => {
      at('?tab=moons');
      page(fakeStore({ ...withBodies([body(addr('moon'), 0, null, 900)]), meta: meta({}, { moons: '' }) }));
      const moon = cellsOf(addr('moon'));
      expect(moon['Liquidity']).toBe(sourceLine(SOURCE.pools, TABLES, T0));
      expect(moon['24h volume']).toBe(sourceLine(SOURCE.pools, SYSTEM, T0));
      expect(moon['Moon since']).toBe(sourceLine(SOURCE.recorded, TABLES, T0));
      expect(line()).toBe(`${tableSourceText(MOON_COLUMNS, TABLES, T0)} For memecoins in the sky now, 24h volume is as of ${when(SYSTEM)}, ${age(SYSTEM, T0)} ago.`);
    });
  });

  it('without the time of the full list, the note says only that it is the full list', () => {
    at('?tab=asteroids');
    page(fakeStore({ ...ready, tablesAsOf: null }));
    expect(screen.getByText('Full list; live figures each minute.')).toBeTruthy();
  });

  it('the Asteroids tab never lists moons, and hides faded by default', () => {
    at('?tab=asteroids&tier=moon,asteroid');
    page(fakeStore(ready));
    expect(bodyRows().map((r) => r.getAttribute('data-key'))).toEqual([`${addr('rock')}|nvidia`]);
    cleanup();
    at('?tab=asteroids');
    page(fakeStore(ready));
    expect(caption()).toBe('Asteroids: 1 of 2');
  });

  it('a hostile name renders as inert text', () => {
    at('?tab=asteroids');
    const { container } = page(fakeStore(ready));
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<img src=x onerror=1>')).toBeTruthy();
  });

  it('clicking a row opens the company, and a memecoin row the coin too', () => {
    page(fakeStore(ready));
    fireEvent.click(bodyRows()[0]!);
    expect(new URLSearchParams(window.location.search).get('company')).toBe('nvidia');
    cleanup();
    at('?tab=asteroids');
    page(fakeStore(ready));
    fireEvent.keyDown(bodyRows()[0]!, { key: 'Enter' });
    const p = new URLSearchParams(window.location.search);
    expect([p.get('company'), p.get('coin')]).toEqual(['nvidia', addr('rock')]);
  });

  it('the tabs switch the view, and the active tab is selected', () => {
    page(fakeStore(ready));
    const tabs = screen.getByRole('tablist');
    expect(within(tabs).getByRole('tab', { name: 'Planets' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Stars' }));
    expect(window.location.search).toBe('?tab=stars');
    expect(within(tabs).getByRole('tab', { name: 'Stars' }).getAttribute('aria-selected')).toBe('true');
    expect(caption()).toMatch(/^Stars: /);
  });

  it('the text filter keeps what is typed while the URL holds the cleaned text', () => {
    fakeTimers();
    page(fakeStore(ready));
    const input = screen.getByLabelText('Filter') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'nv ' } });
    pause();
    expect(input.value).toBe('nv ');
    expect(new URLSearchParams(window.location.search).get('q')).toBe('nv');
    expect(caption()).toBe('Planets: 1 of 1');
    fireEvent.change(input, { target: { value: 'zzz' } });
    pause();
    expect(screen.getByText('Nothing matches these filters.')).toBeTruthy();
    // A change from elsewhere (Back, a tab change) replaces the draft.
    act(() => {
      history.pushState(null, '', '/?q=other');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(input.value).toBe('other');
  });

  it('the asteroid filters write the URL', () => {
    fakeTimers();
    at('?tab=asteroids');
    page(fakeStore(ready));
    fireEvent.click(screen.getByLabelText('faded'));
    expect(new URLSearchParams(window.location.search).get('tier')).toBe('asteroid,dust,faded');
    expect(caption()).toBe('Asteroids: 2 of 2');
    fireEvent.change(screen.getByLabelText('Planet'), { target: { value: 'nvidia' } });
    expect(new URLSearchParams(window.location.search).get('planet')).toBe('nvidia');
    fireEvent.change(screen.getByLabelText('Origin'), { target: { value: 'pump-fun' } });
    expect(new URLSearchParams(window.location.search).get('origin')).toBe('pump-fun');
    fireEvent.change(screen.getByLabelText('Minimum liquidity (USD)'), { target: { value: '5000' } });
    pause();
    expect(new URLSearchParams(window.location.search).get('liq')).toBe('5000');
    expect(screen.getByText('Nothing matches these filters.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Minimum liquidity (USD)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Minimum age (days)'), { target: { value: '0.5' } });
    fireEvent.change(screen.getByLabelText('Maximum age (days)'), { target: { value: '2' } });
    pause();
    expect(new URLSearchParams(window.location.search).get('age')).toBe('0.5-2');
    // A minimum above the maximum: no age bound filters, the drafts stay as typed, and both inputs say why.
    const minInput = screen.getByLabelText('Minimum age (days)') as HTMLInputElement;
    const maxInput = screen.getByLabelText('Maximum age (days)') as HTMLInputElement;
    fireEvent.change(minInput, { target: { value: '9' } });
    pause();
    expect(new URLSearchParams(window.location.search).get('age')).toBeNull();
    expect([minInput.value, maxInput.value]).toEqual(['9', '2']);
    expect([minInput.getAttribute('aria-invalid'), maxInput.getAttribute('aria-invalid')]).toEqual(['true', 'true']);
    expect(screen.getByText('Minimum is above maximum.')).toBeTruthy();
    // Faded is still chosen: both rows show, as no age bound applies.
    expect(caption()).toBe('Asteroids: 2 of 2');
    // Once the maximum allows it, both ends are written and the note goes.
    fireEvent.change(maxInput, { target: { value: '20' } });
    pause();
    expect(new URLSearchParams(window.location.search).get('age')).toBe('9-20');
    expect(minInput.hasAttribute('aria-invalid')).toBe(false);
    expect(screen.queryByText('Minimum is above maximum.')).toBeNull();
  });

  it('the text and number filters write the URL once typing pauses, at once on blur, and on unmount', () => {
    fakeTimers();
    at('?tab=asteroids');
    const { unmount } = page(fakeStore(ready));
    const input = screen.getByLabelText('Filter') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'n' } });
    fireEvent.change(input, { target: { value: 'nv' } });
    // The draft shows at once; the URL waits until typing pauses.
    expect(input.value).toBe('nv');
    expect(query('q')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(query('q')).toBeNull();
    pause();
    expect(query('q')).toBe('nv');
    const liquidity = screen.getByLabelText('Minimum liquidity (USD)');
    fireEvent.change(liquidity, { target: { value: '5000' } });
    expect(query('liq')).toBeNull();
    fireEvent.blur(liquidity);
    expect(query('liq')).toBe('5000');
    fireEvent.change(screen.getByLabelText('Minimum age (days)'), { target: { value: '3' } });
    expect(query('age')).toBeNull();
    unmount();
    expect(query('age')).toBe('3-');
  });

  it('a filter write still pending is dropped by Back and by a tab change, never applied to the new view', () => {
    fakeTimers();
    page(fakeStore(ready));
    const input = screen.getByLabelText('Filter') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'nv' } });
    // Back to an entry with the same (empty) text: the pending text is dropped and the input shows the view's.
    act(() => {
      history.pushState(null, '', '/?how=sources');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    pause();
    expect(window.location.search).toBe('?how=sources');
    expect(input.value).toBe('');
    // A tab change while a write is pending: the new tab starts with no text.
    fireEvent.change(screen.getByLabelText('Filter'), { target: { value: 'nv' } });
    fireEvent.click(within(screen.getByRole('tablist')).getByRole('tab', { name: 'Stars' }));
    pause();
    expect(window.location.search).toBe('?tab=stars&how=sources');
    expect((screen.getByLabelText('Filter') as HTMLInputElement).value).toBe('');
  });
});
