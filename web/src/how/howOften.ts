// How each recorder interval is worded on the How it works page. Every period is printed from SCHEDULE, never
// typed: the wording says only what kind of pace a key sets.
import { SCHEDULE, span, type ShownIn } from '@solarsystem/shared';
import type { Features } from '../state/scene.js';

const DAY = 86400;

/** A period in plain words: minutes or hours as `span` writes them, and whole days from two days up. */
export function period(sec: number): string {
  return sec % DAY === 0 && sec >= 2 * DAY ? `${sec / DAY} days` : span(sec);
}

type Wording = ((p: string) => string) | null;

/**
 * The wording of each SCHEDULE key, given its period. A key that sets a minimum gap says "at least ... apart"; an
 * asteroid's period is not a promise (they are read in turn), so it names none. Null: not a pace a source shows.
 */
export const HOW_OFTEN: Readonly<Record<keyof typeof SCHEDULE, Wording>> = {
  newLaunchesSec: (p) => `every ${p}`,
  mostActiveSec: (p) => `every ${p}`,
  activeSweepMinSec: (p) => `at least ${p} apart, longer while the listing is long`,
  fullSweepMinSec: (p) => `at least ${p} apart, longer while the listing is long`,
  stockMarketsSec: (p) => `every ${p}`,
  companyListSec: (p) => `the list every ${p}`,
  companyFullRefreshSec: (p) => `every asset's details every ${p}`,
  stockTokensPlanetsSec: (p) => `every ${p}`,
  stockTokensStarsSec: (p) => `every ${p}`,
  tokenDetailsRunSec: (p) => `a few tokens every ${p}`,
  wideActiveSec: (p) => `a pass every ${p}`,
  moonDetailsSec: (p) => `each moon about every ${p}`,
  asteroidDetailsSec: () => 'each asteroid in turn, as the token details section says',
  tokenDetailsPerRun: null,
  publishSec: null,
  tablesSec: null,
  replaySec: null,
};

/** How often a source is read, from its SCHEDULE keys. */
export const howOften = (keys: ReadonlyArray<keyof typeof SCHEDULE>): string =>
  keys.flatMap((k) => {
    const w = HOW_OFTEN[k];
    return w === null ? [] : [w(period(SCHEDULE[k]))];
  }).join('; ');

/** The entries the page shows: the tables' ones always, the others only once their feature is on. */
export const shownNow = <T extends { shownIn: ShownIn }>(entries: readonly T[], features: Features): T[] =>
  entries.filter((e) => e.shownIn === 'tables' || features[e.shownIn]);
