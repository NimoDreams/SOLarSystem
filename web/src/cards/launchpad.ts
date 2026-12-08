// What a launchpad has in the sky now (round-two design, 4): summed in the browser from each memecoin row's
// `originDex`, which is untrusted text and is only ever compared with the five dex ids in FACTORIES. Pure: no React.
import { launchpadNamed } from '@solarsystem/shared';
import type { CoinView, CompanyView } from '../data/merge.js';

export interface LaunchpadSummary {
  dex: string;
  name: string;
  moons: number;
  belt: number;
  volume24hUsd: number;
  liquidityUsd: number;
  /** Up to five, most coins first, then company id. */
  planets: Array<{ companyId: string; symbol: string | null; name: string | null; count: number }>;
  /** Up to five, by 24h volume, then mint. */
  coins: CoinView[];
  /** Every counted coin's mint, and how many each planet has: Task 9's highlight. */
  mints: ReadonlySet<string>;
  counts: ReadonlyMap<string, number>;
}

/** How many planets and coins the card lists. */
export const LAUNCHPAD_TOP = 5;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** A figure the data does not have counts as nothing. */
const usd = (n: number | null): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

/**
 * What the launchpad `dex` has in the sky now: its coins that are not faded, on companies that are planets, split into
 * moons and belt (asteroids and dust), with their 24h volume and liquidity summed (a missing figure as 0), its top
 * planets and its biggest coins. Null when `dex` is not one of the five.
 */
export function launchpadSummary(dex: string, coins: ReadonlyArray<CoinView>, companies: ReadonlyArray<CompanyView>): LaunchpadSummary | null {
  const pad = launchpadNamed(dex);
  if (pad === null) return null;
  const planets = new Map<string, CompanyView>();
  for (const c of companies) if (c.kind === 'planet') planets.set(c.id, c);

  const counted = coins.filter((c) => c.originDex === pad.dex && c.tier !== 'faded' && planets.has(c.companyId));
  const counts = new Map<string, number>();
  let moons = 0;
  let volume24hUsd = 0;
  let liquidityUsd = 0;
  for (const c of counted) {
    if (c.tier === 'moon') moons += 1;
    volume24hUsd += usd(c.volume24hUsd);
    liquidityUsd += usd(c.liquidityUsd);
    counts.set(c.companyId, (counts.get(c.companyId) ?? 0) + 1);
  }

  const top = [...counts]
    .sort(([a, n], [b, m]) => m - n || byCodeUnit(a, b))
    .slice(0, LAUNCHPAD_TOP)
    .map(([companyId, count]) => {
      const p = planets.get(companyId)!;
      return { companyId, symbol: p.symbol, name: p.name, count };
    });
  const biggest = [...counted].sort((a, b) => usd(b.volume24hUsd) - usd(a.volume24hUsd) || byCodeUnit(a.mint, b.mint)).slice(0, LAUNCHPAD_TOP);

  return {
    dex: pad.dex,
    name: pad.name,
    moons,
    belt: counted.length - moons,
    volume24hUsd,
    liquidityUsd,
    planets: top,
    coins: biggest,
    mints: new Set(counted.map((c) => c.mint)),
    counts,
  };
}

/** The last summary `launchpadSummaryOf` made, with what it was made from. */
let last: { dex: string; coins: ReadonlyArray<CoinView>; companies: ReadonlyArray<CompanyView>; summary: LaunchpadSummary | null } | null = null;

/**
 * `launchpadSummary`, remembered for the last inputs: the card and the sky's highlight ask for the same launchpad
 * from the same arrays, and it is summed once for both. New arrays (a poll) or another launchpad sum it again.
 */
export function launchpadSummaryOf(dex: string, coins: ReadonlyArray<CoinView>, companies: ReadonlyArray<CompanyView>): LaunchpadSummary | null {
  if (last !== null && last.dex === dex && last.coins === coins && last.companies === companies) return last.summary;
  const summary = launchpadSummary(dex, coins, companies);
  last = { dex, coins, companies, summary };
  return summary;
}
