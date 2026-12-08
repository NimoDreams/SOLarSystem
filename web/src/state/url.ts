import { cleanText, isSolanaAddress, type Tier } from '@solarsystem/shared';
import { launchpadNamed } from '../cards/launchpad.js';
import { isConstellationId } from '../constellations/defs.js';

export type Tab = 'planets' | 'moons' | 'asteroids' | 'stars';

/** What the wide page shows: the sky alone, or the tables' drawer raised over it. */
export type Mode = 'sky' | 'tables';

export interface View {
  /** `view=tables` in the URL; the sky is the default and is not written. The tables-only page ignores it. */
  mode: Mode;
  tab: Tab;
  sort: { col: string; desc: boolean } | null;
  q: string;
  planet: string | null;
  tiers: Tier[] | null;
  origin: string | null;
  ageMinDays: number | null;
  ageMaxDays: number | null;
  minLiquidityUsd: number | null;
  company: string | null;
  coin: string | null;
  /** An approved constellation's id. Whether the company is one of its stars is checked where the data is. */
  constellation: string | null;
  /**
   * A launchpad's dex id, one of the five in FACTORIES (round-two design, 4). Exclusive with a company, a coin and a
   * constellation: a link that names one of those as well drops the launchpad.
   */
  launchpad: string | null;
  /** '' is the How it works page; 'rule-fadeAfterDays' is a section of it; null is no page. */
  how: string | null;
}

export const DEFAULT_VIEW: View = {
  mode: 'sky',
  tab: 'planets',
  sort: null,
  q: '',
  planet: null,
  tiers: null,
  origin: null,
  ageMinDays: null,
  ageMaxDays: null,
  minLiquidityUsd: null,
  company: null,
  coin: null,
  constellation: null,
  launchpad: null,
  how: null,
};

const TABS: readonly Tab[] = ['planets', 'moons', 'asteroids', 'stars'];
// The canonical order of the tier list in a URL.
const TIER_ORDER: readonly Tier[] = ['moon', 'asteroid', 'dust', 'faded'];
const MAX_NUMBER = 1e12;
const Q_MAX = 64;
const TEXT_MAX = 120;
const SORT_COL = /^[a-zA-Z0-9_]{1,40}$/;
const HOW = /^[a-zA-Z0-9-]{0,40}$/;
// Plain decimals only: no sign, no exponent, no "Infinity".
const PLAIN_NUMBER = /^\d{1,13}(\.\d{1,6})?$/;

function toNumber(s: string): number | null {
  if (!PLAIN_NUMBER.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= MAX_NUMBER ? n : null;
}

function parseAge(s: string): [number | null, number | null] {
  const i = s.indexOf('-');
  if (i < 0) return [null, null];
  const min = toNumber(s.slice(0, i));
  const max = toNumber(s.slice(i + 1));
  if (min !== null && max !== null && min > max) return [null, null];
  return [min, max];
}

/** Reads a query string into a view. Never throws; whatever it does not understand is dropped. */
export function parseView(search: string): View {
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(search);
  } catch {
    return { ...DEFAULT_VIEW };
  }
  const view: View = { ...DEFAULT_VIEW };

  // Anything but `tables` is the sky, as a URL from before the sky (no `view` at all) is.
  if (p.get('view') === 'tables') view.mode = 'tables';

  const tab = p.get('tab');
  if (tab !== null && (TABS as readonly string[]).includes(tab)) view.tab = tab as Tab;

  const sort = p.get('sort');
  if (sort !== null) {
    const desc = sort.startsWith('-');
    const col = desc ? sort.slice(1) : sort;
    if (SORT_COL.test(col)) view.sort = { col, desc };
  }

  view.q = cleanText(p.get('q'), Q_MAX) ?? '';
  view.planet = cleanText(p.get('planet'), TEXT_MAX);
  view.origin = cleanText(p.get('origin'), TEXT_MAX);
  view.company = cleanText(p.get('company'), TEXT_MAX);

  const tier = p.get('tier');
  if (tier !== null) {
    const wanted = new Set(tier.split(','));
    const tiers = TIER_ORDER.filter((t) => wanted.has(t));
    view.tiers = tiers.length > 0 ? tiers : null;
  }

  const age = p.get('age');
  if (age !== null) [view.ageMinDays, view.ageMaxDays] = parseAge(age);

  const liq = p.get('liq');
  if (liq !== null) view.minLiquidityUsd = toNumber(liq);

  const coin = p.get('coin');
  if (view.company !== null && isSolanaAddress(coin)) view.coin = coin;

  const constellation = p.get('constellation');
  if (isConstellationId(constellation)) view.constellation = constellation;

  // Equality with one of the five only: anything else, `__proto__` included, is dropped.
  const launchpad = launchpadNamed(p.get('launchpad'));
  if (launchpad !== null && view.company === null && view.constellation === null) view.launchpad = launchpad.dex;

  const how = p.get('how');
  if (how !== null && HOW.test(how)) view.how = how;

  return view;
}

const enc = encodeURIComponent;

/**
 * Writes a view as a query string: '' for the default view, else '?' and the parameters in a
 * fixed order: view, tab, sort, q, planet, tier, origin, age, liq, company, coin, constellation, launchpad, how. A default value
 * is left out (view=sky and tab=planets too); how '' is written as `how=` and how null is left out.
 */
export function toSearch(v: View): string {
  const parts: string[] = [];
  if (v.mode !== DEFAULT_VIEW.mode) parts.push(`view=${enc(v.mode)}`);
  if (v.tab !== DEFAULT_VIEW.tab) parts.push(`tab=${enc(v.tab)}`);
  if (v.sort) parts.push(`sort=${v.sort.desc ? '-' : ''}${enc(v.sort.col)}`);
  if (v.q !== '') parts.push(`q=${enc(v.q)}`);
  if (v.planet !== null) parts.push(`planet=${enc(v.planet)}`);
  if (v.tiers !== null) {
    const tiers = TIER_ORDER.filter((t) => v.tiers?.includes(t));
    if (tiers.length > 0) parts.push(`tier=${tiers.join(',')}`);
  }
  if (v.origin !== null) parts.push(`origin=${enc(v.origin)}`);
  if (v.ageMinDays !== null || v.ageMaxDays !== null) {
    parts.push(`age=${v.ageMinDays ?? ''}-${v.ageMaxDays ?? ''}`);
  }
  if (v.minLiquidityUsd !== null) parts.push(`liq=${v.minLiquidityUsd}`);
  if (v.company !== null) parts.push(`company=${enc(v.company)}`);
  if (v.coin !== null) parts.push(`coin=${enc(v.coin)}`);
  if (v.constellation !== null) parts.push(`constellation=${enc(v.constellation)}`);
  if (v.launchpad !== null) parts.push(`launchpad=${enc(v.launchpad)}`);
  if (v.how !== null) parts.push(`how=${enc(v.how)}`);
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}
