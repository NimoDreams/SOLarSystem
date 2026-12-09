import { buildRules } from '@solarsystem/shared';
import { cleanup, render } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { coinViews, companyViews, type CoinView } from '../src/data/merge.js';
import {
  ASTEROID_COLUMNS,
  coinRows,
  defaultSort,
  filterCoins,
  filterCompanies,
  MOON_COLUMNS,
  PLANET_COLUMNS,
  resolveSort,
  sortRows,
  STAR_COLUMNS,
  type CoinRow,
  type Column,
} from '../src/table/columns.js';
import { issuerColour, otherIssuerOrder } from '../src/table/issuers.js';
import { DEFAULT_VIEW, type View } from '../src/state/url.js';
import { NA } from '../src/format.js';
import { addr, company, row, system, T0 } from './data-fixtures.js';

const ids = <T>(cols: Column<T>[]): string[] => cols.map((c) => c.id);
const view = (o: Partial<View> = {}): View => ({ ...DEFAULT_VIEW, ...o });

const NVIDIA = company();
const TESLA = company({ id: 'tesla', symbol: 'tsla', name: 'Tesla', issuers: [{ id: 'ondo-tokenized-assets', name: 'Ondo Finance', tokens: [] }] });

/** Coin rows over two planets, as the tabs build them. */
function coins(rows: Parameters<typeof row>[0][]): CoinRow[] {
  const views: CoinView[] = coinViews({ system: system([NVIDIA, TESLA]), chunks: [{ version: 1, tableVersion: T0, chunk: 0, chunks: 1, rows: rows.map(row) }], moons: null, arrivals: null });
  return coinRows(views, companyViews(system([NVIDIA, TESLA]), buildRules()));
}

describe('columns', () => {
  it('the four column sets are exactly the design lists, in order', () => {
    expect(ids(PLANET_COLUMNS)).toEqual(['name', 'ticker', 'type', 'issuers', 'heat', 'price', 'volume', 'mcap', 'coins', 'moons', 'launches']);
    expect(ids(MOON_COLUMNS)).toEqual(['name', 'planet', 'liquidity', 'volume', 'cap', 'change', 'age', 'origin', 'since']);
    expect(ids(ASTEROID_COLUMNS)).toEqual(['name', 'planet', 'tier', 'liquidity', 'volume', 'cap', 'age', 'origin', 'active']);
    expect(ids(STAR_COLUMNS)).toEqual(['name', 'ticker', 'type', 'issuers', 'price', 'mcap']);
  });

  it('headings say "all chains" for market cap and "Solana" for the Solana figures', () => {
    const heading = (id: string) => PLANET_COLUMNS.find((c) => c.id === id)!.heading;
    expect(heading('mcap')).toMatch(/all chains/);
    expect(heading('price')).toMatch(/Solana/);
    expect(heading('volume')).toMatch(/Solana/);
    expect(STAR_COLUMNS.find((c) => c.id === 'price')!.heading).toMatch(/Solana/);
  });

  it('every sort id is URL safe', () => {
    for (const c of [...PLANET_COLUMNS, ...MOON_COLUMNS, ...ASTEROID_COLUMNS, ...STAR_COLUMNS]) expect(c.id).toMatch(/^[a-z]+$/);
  });

  it('the default sorts, and an unknown sort column falls back to the default', () => {
    expect(defaultSort('planets')).toEqual({ col: 'heat', desc: false });
    expect(defaultSort('moons')).toEqual({ col: 'liquidity', desc: true });
    expect(defaultSort('asteroids')).toEqual({ col: 'volume', desc: true });
    expect(defaultSort('stars')).toEqual({ col: 'mcap', desc: true });
    expect(resolveSort('moons', MOON_COLUMNS, null).col.id).toBe('liquidity');
    expect(resolveSort('moons', MOON_COLUMNS, { col: 'nonsense', desc: false })).toMatchObject({ desc: true });
    expect(resolveSort('moons', MOON_COLUMNS, { col: 'nonsense', desc: false }).col.id).toBe('liquidity');
    expect(resolveSort('moons', MOON_COLUMNS, { col: 'age', desc: false })).toMatchObject({ desc: false });
  });

  it('nulls sort last ascending and descending', () => {
    const rows = coins([
      { mint: addr('a'), liquidityUsd: 5 },
      { mint: addr('b'), liquidityUsd: null },
      { mint: addr('c'), liquidityUsd: 1 },
    ]);
    const liq = MOON_COLUMNS.find((c) => c.id === 'liquidity')!;
    const key = (r: CoinRow) => r.mint;
    expect(sortRows(rows, liq, false, T0, key).map((r) => r.liquidityUsd)).toEqual([1, 5, null]);
    expect(sortRows(rows, liq, true, T0, key).map((r) => r.liquidityUsd)).toEqual([5, 1, null]);
  });

  it('sorts text after lower-casing, by code unit', () => {
    const rows = coins([
      { mint: addr('a'), name: 'beta' },
      { mint: addr('b'), name: 'Alpha' },
      { mint: addr('c'), name: 'alpha2' },
    ]);
    const name = MOON_COLUMNS.find((c) => c.id === 'name')!;
    expect(sortRows(rows, name, false, T0, (r) => r.mint).map((r) => r.name)).toEqual(['Alpha', 'alpha2', 'beta']);
  });

  it('sorting is stable across equal values: ties go by row key in both directions', () => {
    const rows = coins([
      { mint: addr('c'), liquidityUsd: 7 },
      { mint: addr('a'), liquidityUsd: 7 },
      { mint: addr('b'), liquidityUsd: 7 },
    ]);
    const liq = MOON_COLUMNS.find((c) => c.id === 'liquidity')!;
    const key = (r: CoinRow) => r.mint;
    expect(sortRows(rows, liq, false, T0, key).map(key)).toEqual([addr('a'), addr('b'), addr('c')]);
    expect(sortRows(rows, liq, true, T0, key).map(key)).toEqual([addr('a'), addr('b'), addr('c')]);
    expect(sortRows([...rows].reverse(), liq, true, T0, key).map(key)).toEqual([addr('a'), addr('b'), addr('c')]);
  });

  it('the default asteroid filter hides faded and shows it when asked', () => {
    const rows = coins([
      { mint: addr('a'), tier: 'asteroid' },
      { mint: addr('b'), tier: 'dust' },
      { mint: addr('c'), tier: 'faded' },
    ]);
    expect(filterCoins(rows, view(), T0).map((r) => r.tier)).toEqual(['asteroid', 'dust']);
    expect(filterCoins(rows, view({ tiers: ['faded'] }), T0).map((r) => r.tier)).toEqual(['faded']);
    expect(filterCoins(rows, view({ tiers: ['asteroid', 'dust', 'faded'] }), T0)).toHaveLength(3);
  });

  it('filters by planet, origin, age range and minimum liquidity; a null liquidity fails a minimum', () => {
    const rows = coins([
      { mint: addr('a'), companyId: 'nvidia', originDex: 'pump-fun', firstPoolCreatedAt: T0 - 2 * 86400, liquidityUsd: 100 },
      { mint: addr('b'), companyId: 'tesla', originDex: 'raydium', firstPoolCreatedAt: T0 - 10 * 86400, liquidityUsd: 5000 },
      { mint: addr('c'), companyId: 'tesla', originDex: 'pump-fun', firstPoolCreatedAt: null, liquidityUsd: null },
    ]);
    const mints = (v: Partial<View>) => filterCoins(rows, view(v), T0).map((r) => r.mint);
    expect(mints({ planet: 'tesla' })).toEqual([addr('b'), addr('c')]);
    expect(mints({ origin: 'pump-fun' })).toEqual([addr('a'), addr('c')]);
    expect(mints({ ageMinDays: 5 })).toEqual([addr('b')]);
    expect(mints({ ageMaxDays: 5 })).toEqual([addr('a')]);
    expect(mints({ ageMinDays: 1, ageMaxDays: 3 })).toEqual([addr('a')]);
    expect(mints({ minLiquidityUsd: 1000 })).toEqual([addr('b')]);
    expect(mints({ minLiquidityUsd: 0 })).toEqual([addr('a'), addr('b')]);
  });

  it('the text filter finds by name, symbol, ticker, company name and mint prefix', () => {
    const rows = coins([
      { mint: addr('Dog'), companyId: 'nvidia', name: 'Doge Rocket', symbol: 'DROCK' },
      { mint: addr('Cat'), companyId: 'tesla', name: 'Cat', symbol: 'MEOW' },
    ]);
    const names = (q: string) => filterCoins(rows, view({ q, tiers: ['asteroid'] }), T0).map((r) => r.name);
    expect(names('rocket')).toEqual(['Doge Rocket']);
    expect(names('meow')).toEqual(['Cat']);
    expect(names('TSLA')).toEqual(['Cat']);
    expect(names('nvidia')).toEqual(['Doge Rocket']);
    expect(names('Catxx')).toEqual(['Cat']);
    // A mint matches by exact prefix only: case counts and the middle does not.
    expect(names('catxx')).toEqual([]);
    expect(names('xxxxxxx')).toEqual([]);
    expect(names('')).toEqual(['Doge Rocket', 'Cat']);
  });

  it('the text filter finds companies by name, ticker and a token mint prefix', () => {
    const companies = companyViews(system([NVIDIA, TESLA]), buildRules());
    const found = (q: string) => filterCompanies(companies, view({ q })).map((c) => c.id);
    expect(found('nvda')).toEqual(['nvidia']);
    expect(found('tes')).toEqual(['tesla']);
    expect(found('stockx')).toEqual(['nvidia']);
    expect(found('')).toEqual(['nvidia', 'tesla']);
  });

  it('a coin row names its planet by ticker, then name, then id', () => {
    const rows = coinRows(
      coinViews({ system: system([]), chunks: [{ version: 1, tableVersion: T0, chunk: 0, chunks: 1, rows: [row({ companyId: 'gone' })] }], moons: null, arrivals: null }),
      companyViews(system([company({ id: 'x', symbol: null, name: 'X Corp' })]), buildRules()),
    );
    expect(rows[0]!.planetLabel).toBe('gone');
    const named = coinRows(rows, companyViews(system([company({ id: 'gone', symbol: null, name: 'Gone Inc' })]), buildRules()));
    expect(named[0]!.planetLabel).toBe('Gone Inc');
    expect(coins([{}])[0]!.planetLabel).toBe('NVDA');
  });
});

describe('issuer colours', () => {
  it('known issuers by name or id, further issuers in order, then grey', () => {
    expect(issuerColour({ id: 'xstocks-ecosystem', name: 'xStocks' }, 0)).toBe('--issuer-xstocks');
    expect(issuerColour({ id: 'x', name: 'Ondo Finance' }, 0)).toBe('--issuer-ondo');
    expect(issuerColour({ id: 'backpack-securities-ecosystem', name: null }, 0)).toBe('--issuer-backpack');
    expect(issuerColour({ id: 'a', name: 'A' }, 0)).toBe('--issuer-4');
    expect(issuerColour({ id: 'b', name: 'B' }, 1)).toBe('--issuer-5');
    expect(issuerColour({ id: 'c', name: 'C' }, 2)).toBe('--issuer-6');
    expect(issuerColour({ id: 'd', name: 'D' }, 3)).toBe('--issuer-unknown');
    expect(issuerColour({ id: 'unknown', name: null }, 0)).toBe('--issuer-unknown');
    expect(issuerColour({ id: 'ondo-tokenized-assets', name: 'Ondo Finance' }, 0)).toBe('--issuer-ondo');
    expect(issuerColour({ id: 'q', name: '  BACKPACK Securities ' }, 0)).toBe('--issuer-backpack');
  });

  it('a known name inside another name is another issuer', () => {
    expect(issuerColour({ id: 'not-ondo-partners', name: 'Not Ondo Partners' }, 0)).toBe('--issuer-4');
    expect(issuerColour({ id: 'xstocks-copy', name: 'xStocks Copy' }, 1)).toBe('--issuer-5');
  });

  it('orders further issuers by how many companies they issue for, then id', () => {
    const c = (id: string, issuers: string[]) => company({ id, issuers: issuers.map((i) => ({ id: i, name: i, tokens: [] })) });
    const order = otherIssuerOrder([c('a', ['zeta', 'xstocks-ecosystem']), c('b', ['beta', 'zeta']), c('c', ['alpha', 'unknown'])]);
    expect([...order.entries()]).toEqual([
      ['zeta', 0],
      ['alpha', 1],
      ['beta', 2],
    ]);
  });
});

describe('the sources of the columns', () => {
  it('every numeric column of the four tables names a source', () => {
    for (const c of [...PLANET_COLUMNS, ...STAR_COLUMNS, ...MOON_COLUMNS, ...ASTEROID_COLUMNS]) if (c.numeric) expect(c.source, c.id).toBeDefined();
  });

  it('the columns name the sources the design gives them', () => {
    const sources = Object.fromEntries([...PLANET_COLUMNS, ...STAR_COLUMNS, ...MOON_COLUMNS, ...ASTEROID_COLUMNS].map((c) => [c.heading, c.source ?? null]));
    expect(sources).toEqual({
      Name: null,
      Ticker: null,
      Type: null,
      Issuers: null,
      Planet: null,
      'Heat rank': 'recorded',
      'Solana price': 'pools',
      'Solana 24h volume': 'pools',
      'Market cap (all chains)': 'markets',
      'Paired memecoins': 'recorded',
      Moons: 'recorded',
      'Launches in 24h': 'recorded',
      Liquidity: 'pools',
      '24h volume': 'pools',
      'Market cap': 'pools',
      '24h change': 'pools',
      Age: 'pools',
      Origin: 'pools',
      'Moon since': 'recorded',
      Tier: 'recorded',
      'Last active': 'recorded',
    });
  });
});

describe('the 24h change cell', () => {
  afterEach(cleanup);
  const change = MOON_COLUMNS.find((c) => c.id === 'change')!;
  const cellOf = (pct: number | null): HTMLElement =>
    render(createElement(Fragment, null, change.cell!(coins([{ mint: addr('chg'), tier: 'moon', change24hPct: pct }])[0]!, T0))).container;

  it('marks a rise with an up triangle before the figure, hidden from screen readers, in the same up span', () => {
    const cell = cellOf(1.63);
    const up = cell.querySelector('span.up')!;
    expect(up.textContent).toBe('\u25B2+1.63%');
    const mark = up.querySelector('[aria-hidden="true"]')!;
    expect(mark.textContent).toBe('\u25B2');
    expect(up.firstChild).toBe(mark);
  });

  it('marks a fall with a down triangle', () => {
    const down = cellOf(-0.66).querySelector('span.down')!;
    expect(down.textContent).toBe('\u25BC-0.66%');
    expect(down.querySelector('[aria-hidden="true"]')!.textContent).toBe('\u25BC');
  });

  it('gives no mark and no colour to a change it writes as zero, or to a missing one', () => {
    for (const pct of [0, -0.001, null]) {
      const cell = cellOf(pct);
      expect(cell.querySelector('.up, .down, [aria-hidden="true"]')).toBeNull();
      expect(cell.textContent).not.toMatch(/[\u25B2\u25BC]/);
    }
  });
});

describe('the Market cap column', () => {
  const cols: [string, Column<CoinRow>][] = [
    ['moons', MOON_COLUMNS.find((c) => c.id === 'cap')!],
    ['asteroids', ASTEROID_COLUMNS.find((c) => c.id === 'cap')!],
  ];
  const key = (r: CoinRow) => r.mint;
  const rows = () =>
    coins([
      { mint: addr('a'), marketCapUsd: 5000, fdvUsd: 90000 },
      { mint: addr('b'), marketCapUsd: null, fdvUsd: 7000 },
      { mint: addr('c'), marketCapUsd: null, fdvUsd: null },
      { mint: addr('d'), marketCapUsd: 20000, fdvUsd: null },
    ]);

  it.each(cols)('is a sortable numeric column headed Market cap, after 24h volume (%s)', (tab, col) => {
    expect(col.heading).toBe('Market cap');
    expect(col.numeric).toBe(true);
    expect(col.defaultDesc).toBe(true);
    expect(col.source).toBe('pools');
    const list = tab === 'moons' ? MOON_COLUMNS : ASTEROID_COLUMNS;
    expect(list[list.findIndex((c) => c.id === 'volume') + 1]).toBe(col);
  });

  it.each(cols)('sorts by the value shown, missing last in both directions (%s)', (_tab, col) => {
    expect(sortRows(rows(), col, true, T0, key).map(key)).toEqual([addr('d'), addr('b'), addr('a'), addr('c')]);
    expect(sortRows(rows(), col, false, T0, key).map(key)).toEqual([addr('a'), addr('b'), addr('d'), addr('c')]);
  });

  it.each(cols)('a cell holding an FDV says FDV in the small-caps label; a market cap does not (%s)', (_tab, col) => {
    const [a, b, c] = rows();
    const html = (r: CoinRow) => render(createElement(Fragment, null, col.cell!(r, T0))).container;
    const fdv = html(b!);
    expect(fdv.textContent).toContain('FDV');
    expect(fdv.textContent).toContain('$7,000');
    expect(fdv.querySelector('.fdv-mark')!.textContent).toBe('FDV');
    cleanup();
    const cap = html(a!);
    expect(cap.textContent).toBe('$5,000');
    expect(cap.querySelector('.fdv-mark')).toBeNull();
    cleanup();
    expect(html(c!).textContent).toBe(NA);
  });
});
