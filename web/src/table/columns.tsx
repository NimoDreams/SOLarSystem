// The columns of the four tables (design section 6), their sorting and their filters. Pure, apart from the cells' markup.
import type { ReactNode } from 'react';
import type { Tier } from '@solarsystem/shared';
import type { CoinView, CompanyView, SystemField } from '../data/merge.js';
import { age, changeMark, coinLabel, count, money, NA, percent, when } from '../format.js';
import type { Tab, View } from '../state/url.js';
import { IssuerChips, issuerName } from '../cards/IssuerChip.js';
import type { SOURCE } from '../cards/Figure.js';
import { capFigure } from '../cards/cap.js';
import { LaunchpadName } from '../cards/LaunchpadName.js';
import { TierBadge } from '../cards/TierBadge.js';
import { useData } from '../data/store.js';
import { knownRank } from './issuers.js';

export interface Column<T> {
  /** Stable and URL safe: it is written as `sort=id` or `sort=-id`. */
  id: string;
  heading: string;
  numeric: boolean;
  /** What the column sorts by; null is a value the data does not have and sorts last. */
  value: (row: T, now: number) => string | number | null;
  /** The cell's content; without it the value is shown as text. */
  cell?: (row: T, now: number) => ReactNode;
  /** The cell's title: the full text where the cell may cut it short. */
  title?: (row: T) => string;
  /** The first click on this heading sorts biggest first. */
  defaultDesc?: boolean;
  /** Where the column's figures come from; every cell of a column has the same source and file time. */
  source?: keyof typeof SOURCE;
  /** The field of a memecoin row this column shows that a body of system.json can overwrite (merge.ts). */
  liveField?: SystemField;
}

/** A memecoin row with what the tables show of its planet. */
export interface CoinRow extends CoinView {
  /** The planet's ticker, else its name, else its id. */
  planetLabel: string;
  planetTicker: string | null;
  planetName: string | null;
}

const ticker = (c: { symbol: string | null }): string | null => (c.symbol === null ? null : c.symbol.toUpperCase());

/** What a company is called in its row: its name, else its ticker, else its id. */
export const companyLabel = (c: CompanyView): string => c.name ?? ticker(c) ?? c.id;

/** A company named by its ticker, else its name, else its id, as in a memecoin's planet column. */
export const planetLabel = (c: { id: string; symbol: string | null; name: string | null }): string => ticker(c) ?? c.name ?? c.id;

/** Adds each coin's planet, looked up by company id. */
export function coinRows(coins: CoinView[], companies: CompanyView[]): CoinRow[] {
  const byId = new Map(companies.map((c) => [c.id, c]));
  return coins.map((c) => {
    const p = byId.get(c.companyId);
    return { ...c, planetLabel: p === undefined ? c.companyId : planetLabel(p), planetTicker: p === undefined ? null : ticker(p), planetName: p?.name ?? null };
  });
}

// ---- cells

/**
 * A 24h change as shown wherever one is: the figure with its sign, and for a rise or a fall a triangle before it, both
 * in the up or down colour. The triangle is hidden from screen readers, which read the sign.
 */
export function signed(n: number | null): ReactNode {
  const mark = changeMark(n);
  if (mark === '') return percent(n);
  return (
    <span className={mark === '\u25B2' ? 'up' : 'down'}>
      <span className="change-mark" aria-hidden="true">
        {mark}
      </span>
      {percent(n)}
    </span>
  );
}

/** A memecoin's name with its symbol beside it in italic when it has both. */
function coinName(r: CoinView): ReactNode {
  if (r.name !== null && r.symbol !== null) {
    return (
      <>
        {r.name} <i>{r.symbol}</i>
      </>
    );
  }
  return coinLabel(r);
}

const issuersText = (c: CompanyView): string =>
  [...c.issuers]
    .sort((a, b) => (knownRank(a) ?? 9) - (knownRank(b) ?? 9) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(issuerName)
    .join(', ');

const since = (t: number | null, now: number): number | null => (t === null ? null : Math.max(0, now - t));

/** A row's tier badge, explained with the rules the recorder ran with. */
function RowTierBadge({ row, now }: { row: CoinRow; now: number }) {
  const { rules, rulesInForce } = useData();
  return <TierBadge facts={row} rules={rules} now={now} inForce={rulesInForce} />;
}

// ---- the columns shared by the company tables

const C = {
  name: { id: 'name', heading: 'Name', numeric: false, value: companyLabel, title: companyLabel },
  ticker: { id: 'ticker', heading: 'Ticker', numeric: false, value: ticker, title: (c) => ticker(c) ?? NA },
  type: { id: 'type', heading: 'Type', numeric: false, value: (c) => c.assetType, title: (c) => c.assetType ?? NA },
  issuers: { id: 'issuers', heading: 'Issuers', numeric: false, value: issuersText, cell: (c) => <IssuerChips issuers={c.issuers} />, title: issuersText },
  price: { id: 'price', heading: 'Solana price', numeric: true, value: (c) => c.solana.priceUsd, cell: (c) => money(c.solana.priceUsd), defaultDesc: true, source: 'pools' },
  mcap: { id: 'mcap', heading: 'Market cap (all chains)', numeric: true, value: (c) => c.marketCapUsd, cell: (c) => money(c.marketCapUsd), defaultDesc: true, source: 'markets' },
} satisfies Record<string, Column<CompanyView>>;

const counts = (c: CompanyView) => c.planet?.counts ?? null;

export const PLANET_COLUMNS: Column<CompanyView>[] = [
  C.name,
  C.ticker,
  C.type,
  C.issuers,
  { id: 'heat', heading: 'Heat rank', numeric: true, value: (c) => c.heatRank, cell: (c) => (c.unlisted ? 'unlisted' : count(c.heatRank)), source: 'recorded' },
  C.price,
  { id: 'volume', heading: 'Solana 24h volume', numeric: true, value: (c) => c.solana.volume24hUsd, cell: (c) => money(c.solana.volume24hUsd), defaultDesc: true, source: 'pools' },
  C.mcap,
  {
    id: 'coins',
    heading: 'Paired memecoins',
    numeric: true,
    value: (c) => {
      const n = counts(c);
      return n === null ? null : n.moon + n.asteroid + n.dust + n.faded;
    },
    defaultDesc: true,
    source: 'recorded',
  },
  { id: 'moons', heading: 'Moons', numeric: true, value: (c) => counts(c)?.moon ?? null, defaultDesc: true, source: 'recorded' },
  { id: 'launches', heading: 'Launches in 24h', numeric: true, value: (c) => c.planet?.launches24h ?? null, defaultDesc: true, source: 'recorded' },
];

export const STAR_COLUMNS: Column<CompanyView>[] = [C.name, C.ticker, C.type, C.issuers, C.price, C.mcap];

// ---- the memecoin tables

const M = {
  name: { id: 'name', heading: 'Name', numeric: false, value: (r) => coinLabel(r), cell: coinName, title: (r) => coinLabel(r) },
  planet: { id: 'planet', heading: 'Planet', numeric: false, value: (r) => r.planetLabel, title: (r) => r.planetLabel },
  liquidity: { id: 'liquidity', heading: 'Liquidity', numeric: true, value: (r) => r.liquidityUsd, cell: (r) => money(r.liquidityUsd), defaultDesc: true, source: 'pools', liveField: 'liquidityUsd' },
  volume: { id: 'volume', heading: '24h volume', numeric: true, value: (r) => r.volume24hUsd, cell: (r) => money(r.volume24hUsd), defaultDesc: true, source: 'pools', liveField: 'volume24hUsd' },
  cap: {
    id: 'cap',
    heading: 'Market cap',
    numeric: true,
    value: (r) => capFigure(r).value,
    cell: (r) => {
      const f = capFigure(r);
      return f.label === 'FDV' ? (
        <>
          <span className="fdv-mark">FDV</span> {money(f.value)}
        </>
      ) : (
        money(f.value)
      );
    },
    defaultDesc: true,
    source: 'pools',
  },
  age: { id: 'age', heading: 'Age', numeric: true, value: (r, now) => since(r.firstPoolCreatedAt, now), cell: (r, now) => age(r.firstPoolCreatedAt, now), source: 'pools' },
  origin: {
    id: 'origin',
    heading: 'Origin',
    numeric: false,
    value: (r) => r.originDex,
    cell: (r) => (r.originDex === null ? NA : <LaunchpadName dex={r.originDex} />),
    title: (r) => r.originDex ?? NA,
    source: 'pools',
  },
} satisfies Record<string, Column<CoinRow>>;

export const MOON_COLUMNS: Column<CoinRow>[] = [
  M.name,
  M.planet,
  M.liquidity,
  M.volume,
  M.cap,
  { id: 'change', heading: '24h change', numeric: true, value: (r) => r.change24hPct, cell: (r) => signed(r.change24hPct), defaultDesc: true, source: 'pools' },
  M.age,
  M.origin,
  { id: 'since', heading: 'Moon since', numeric: true, value: (r) => r.tierSince, cell: (r) => when(r.tierSince), defaultDesc: true, source: 'recorded' },
];

export const ASTEROID_COLUMNS: Column<CoinRow>[] = [
  M.name,
  M.planet,
  { id: 'tier', heading: 'Tier', numeric: false, value: (r) => r.tier, cell: (r, now) => <RowTierBadge row={r} now={now} />, source: 'recorded', liveField: 'tier' },
  M.liquidity,
  M.volume,
  M.cap,
  M.age,
  M.origin,
  { id: 'active', heading: 'Last active', numeric: true, value: (r, now) => since(r.lastActiveAt, now), cell: (r, now) => age(r.lastActiveAt, now), source: 'recorded' },
];

// ---- the time of a memecoin cell

/** Whether a row's figure in this column came from this minute's system.json rather than the row's own file. */
const fromSystem = (r: CoinRow, c: Column<CoinRow>): boolean => r.fromSystem === 'all' || (c.liveField !== undefined && r.fromSystem.includes(c.liveField));

/** The time of a memecoin cell: system.json's for a figure a body supplied, else the time of the file the rows came from. */
export const coinTime =
  (file: number | null, system: number | null) =>
  (r: CoinRow, c: Column<CoinRow>): number | null =>
    fromSystem(r, c) ? system : file;

/** What of a memecoin table is newer than its file: the headings a body overwrote, and whether a row is known only from a body. */
export interface Newer {
  headings: readonly string[];
  /** Some row is not yet in the full list: every figure of it is from system.json. */
  unlisted: boolean;
  at: number | null;
}

/** The newer figures among these rows, or undefined when none is, or when both files have the same time. */
export function newerFigures(rows: readonly CoinRow[], columns: readonly Column<CoinRow>[], file: number | null, system: number | null): Newer | undefined {
  if (file === system) return undefined;
  const merged = rows.filter((r) => r.fromSystem !== 'all' && r.fromSystem.length > 0);
  const headings = columns.filter((c) => c.source !== undefined && c.liveField !== undefined && merged.some((r) => fromSystem(r, c))).map((c) => c.heading);
  const unlisted = rows.some((r) => r.fromSystem === 'all');
  return headings.length === 0 && !unlisted ? undefined : { headings, unlisted, at: system };
}

// ---- sorting

const DEFAULT_SORTS: Record<Tab, { col: string; desc: boolean }> = {
  planets: { col: 'heat', desc: false },
  moons: { col: 'liquidity', desc: true },
  asteroids: { col: 'volume', desc: true },
  stars: { col: 'mcap', desc: true },
};

export const defaultSort = (tab: Tab): { col: string; desc: boolean } => DEFAULT_SORTS[tab];

/** The sort a tab shows: the view's when it names one of the tab's columns, else the tab's default. */
export function resolveSort<T>(tab: Tab, columns: Column<T>[], sort: View['sort']): { col: Column<T>; desc: boolean } {
  const chosen = sort === null ? undefined : columns.find((c) => c.id === sort.col);
  if (chosen !== undefined && sort !== null) return { col: chosen, desc: sort.desc };
  const d = DEFAULT_SORTS[tab];
  return { col: columns.find((c) => c.id === d.col) ?? columns[0]!, desc: d.desc };
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function compareValues(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return byCodeUnit(String(a).toLowerCase(), String(b).toLowerCase());
}

/** Rows sorted by a column. Nulls go last in both directions; ties go by row key, then by input order. */
export function sortRows<T>(rows: T[], col: Column<T>, desc: boolean, now: number, key?: (r: T) => string): T[] {
  const keyed = rows.map((row, i) => {
    const v = col.value(row, now);
    return { row, i, v: typeof v === 'number' && !Number.isFinite(v) ? null : v, k: key?.(row) ?? '' };
  });
  keyed.sort((x, y) => {
    if (x.v === null || y.v === null) {
      if (x.v !== y.v) return x.v === null ? 1 : -1;
    } else {
      const c = compareValues(x.v, y.v);
      if (c !== 0) return desc ? -c : c;
    }
    return byCodeUnit(x.k, y.k) || x.i - y.i;
  });
  return keyed.map((x) => x.row);
}

// ---- filters

/** The tiers the Asteroids tab shows when the view names none. */
export const DEFAULT_TIERS: readonly Tier[] = ['asteroid', 'dust'];

const contains = (text: string | null, q: string): boolean => text !== null && text.toLowerCase().includes(q);

/** The text filter over companies: name or ticker, case-insensitively, or the exact start of a token mint. */
export function filterCompanies(rows: CompanyView[], v: View): CompanyView[] {
  const q = v.q;
  if (q === '') return rows;
  const lower = q.toLowerCase();
  return rows.filter((c) => contains(c.name, lower) || contains(c.symbol, lower) || c.issuers.some((i) => i.tokens.some((t) => t.mint.startsWith(q))));
}

const DAY = 86400;

/** The memecoin filters of a view: text, planet, tiers (default asteroid and dust), origin, age in days and minimum liquidity. */
export function filterCoins(rows: CoinRow[], v: View, now: number): CoinRow[] {
  const q = v.q;
  const lower = q.toLowerCase();
  const tiers = new Set<Tier>(v.tiers ?? DEFAULT_TIERS);
  const ageBound = v.ageMinDays !== null || v.ageMaxDays !== null;
  return rows.filter((r) => {
    if (!tiers.has(r.tier)) return false;
    if (v.planet !== null && r.companyId !== v.planet) return false;
    if (v.origin !== null && r.originDex !== v.origin) return false;
    if (v.minLiquidityUsd !== null && (r.liquidityUsd === null || r.liquidityUsd < v.minLiquidityUsd)) return false;
    if (ageBound) {
      if (r.firstPoolCreatedAt === null) return false;
      const days = (now - r.firstPoolCreatedAt) / DAY;
      if (v.ageMinDays !== null && days < v.ageMinDays) return false;
      if (v.ageMaxDays !== null && days > v.ageMaxDays) return false;
    }
    if (q === '') return true;
    return contains(r.name, lower) || contains(r.symbol, lower) || contains(r.planetTicker, lower) || contains(r.planetName, lower) || r.mint.startsWith(q);
  });
}
