// What the sky looked like at a past moment: each memecoin placed by its launch time, its recorded states (the replay
// state file) and, where nothing was recorded, its present state (plan 5, calls 3 and 4). Pure: the table rows and
// the state file come in, bodies and events go out. Built once per data change; asked up to REPLAY.stepHz times a
// second while playing, so one planet's bodies never scan another planet's coins and steps are decoded lazily.
import { FACTORIES, levelUsd, REPLAY_MAX_LEVEL, TIER_CODES, unpackState, type Body, type ReplayStateFile } from '@solarsystem/shared';
import type { CoinView, CompanyView } from '../data/merge.js';
import { SCENE } from '../scene/legend.js';
import type { SceneEvent } from '../scene/types.js';
import { REPLAY } from './config.js';

const DAY = 86400;
const FACTORY_DEX: ReadonlySet<string> = new Set(FACTORIES.map((f) => f.dex));
/** Whole dollars, or null for a figure the data does not carry. */
const dollars = (x: number | null): number | null => (x !== null && Number.isFinite(x) ? Math.round(x) : null);
const MOON = TIER_CODES.moon;
const FADED = TIER_CODES.faded;
/** Whole dollars of each money level, null for level 0 (a figure the data does not carry). */
const LEVEL_DOLLARS: ReadonlyArray<number | null> = Array.from({ length: REPLAY_MAX_LEVEL + 1 }, (_, l) => dollars(levelUsd(l)));

/** A coin's steps from the state file, decoded on first use. Money is in whole dollars, null when not carried. */
interface Steps {
  times: Float64Array;
  tiers: Uint8Array;
  liquidity: Array<number | null>;
  volume: Array<number | null>;
}

/** One coin that can be replayed: a table row with a finite launch time, and its entry in the state file if any. */
interface Coin {
  row: CoinView;
  launch: number;
  /** The state file's flat [hour, code, ...] list; null when the file does not list it (or has no recorded period). */
  raw: number[] | null;
  reconstructed: boolean;
  decoded: Steps | null;
}

const PRIVATE = Symbol('history');

interface Inner {
  /** `from` and `stepSec` of the state file. */
  stepFrom: number;
  stepSec: number;
  fadeSec: number;
  /** Every coin, in launch order then mint: parallel to `launchTimes`. */
  byLaunch: Coin[];
  /** Each company's coins, in launch order then mint. */
  byCompany: Map<string, Coin[]>;
  byKey: Map<string, Coin>;
  /** The coins that are or were moons at some time: the only ones moonRowsAt looks at. */
  moonish: Coin[];
  /** The coins whose steps go into or out of a moon: the only ones tierChangesBetween looks at. */
  changing: Coin[];
}

export interface History {
  /** Start of recorded states; null when there are none (launches only everywhere). */
  recordedFrom: number | null;
  /** Launch times, ascending, of every coin that can be replayed. */
  launchTimes: Float64Array;
}

type Built = History & { [PRIVATE]: Inner };

/** The same key coinViews uses: a mint is base58, so the first '|' ends it. */
const keyOf = (companyId: string, mint: string): string => `${mint}|${companyId}`;

const byLaunchThenMint = (a: Coin, b: Coin): number => a.launch - b.launch || (a.row.mint < b.row.mint ? -1 : a.row.mint > b.row.mint ? 1 : 0);


/** The first index whose value is greater than `x` (the count of values at or below `x`). */
function upperBound(a: ArrayLike<number>, x: number, lo = 0, hi = a.length): number {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((a[mid] as number) <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The first index whose value is at or above `x`. */
function lowerBound(a: ArrayLike<number>, x: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((a[mid] as number) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function decode(inner: Inner, c: Coin): Steps {
  if (c.decoded !== null) return c.decoded;
  const raw = c.raw as number[];
  const n = raw.length / 2;
  const s: Steps = { times: new Float64Array(n), tiers: new Uint8Array(n), liquidity: new Array(n), volume: new Array(n) };
  for (let i = 0; i < n; i++) {
    const { tier, liquidityLevel, volumeLevel } = unpackState(raw[2 * i + 1] as number);
    s.times[i] = inner.stepFrom + (raw[2 * i] as number) * inner.stepSec;
    s.tiers[i] = tier;
    s.liquidity[i] = LEVEL_DOLLARS[liquidityLevel] ?? null;
    s.volume[i] = LEVEL_DOLLARS[volumeLevel] ?? null;
  }
  c.decoded = s;
  return s;
}

/** The index of the pair that decides a coin's state at `t` (rule 2), or -1 when its present state does (rule 3). */
function pairAt(h: Built, c: Coin, t: number): number {
  if (c.raw === null) return -1;
  const s = decode(h[PRIVATE], c);
  const i = upperBound(s.times, t) - 1;
  if (i >= 0) return i;
  // No pair that early: the first pair holds from the recorder's start; before it, the present state does.
  return t >= (h.recordedFrom as number) ? 0 : -1;
}

/** A coin's body at `t`, or null when it is not one. Its launch is at or before `t`. */
function bodyAt(h: Built, c: Coin, t: number): Body | null {
  const i = pairAt(h, c, t);
  if (i >= 0) {
    const s = c.decoded as Steps;
    const tier = s.tiers[i] as number;
    return tier === FADED ? null : [c.row.mint, tier as 0 | 1 | 2, c.launch, s.liquidity[i] ?? null, s.volume[i] ?? null];
  }
  const r = c.row;
  let tier: number = TIER_CODES[r.tier];
  if (tier === FADED) {
    // The fade rule applied to what is recorded: dust until fadeAfterDays after its last activity.
    if (r.lastActiveAt === null || !Number.isFinite(r.lastActiveAt) || !(t < r.lastActiveAt + h[PRIVATE].fadeSec)) return null;
    tier = TIER_CODES.dust;
  }
  return [r.mint, tier as 0 | 1 | 2, c.launch, dollars(r.liquidityUsd), dollars(r.volume24hUsd)];
}

export function buildHistory(i: { coins: ReadonlyArray<CoinView>; state: ReplayStateFile | null; fadeAfterDays: number }): History {
  const st = i.state !== null && i.state.from !== null ? i.state : null;
  const byKey = new Map<string, Coin>();
  for (const row of i.coins) {
    const launch = row.firstPoolCreatedAt;
    if (launch === null || !Number.isFinite(launch)) continue;
    byKey.set(keyOf(row.companyId, row.mint), { row, launch, raw: null, reconstructed: false, decoded: null });
  }
  if (st !== null) {
    for (const [index, mint, mark, steps] of st.coins) {
      const id = st.companies[index];
      if (id === undefined || id === '') continue;
      // A coin with no table row (launched since the last table build, or relinked) is never drawn.
      const c = byKey.get(keyOf(id, mint));
      if (c === undefined) continue;
      c.raw = steps;
      c.reconstructed = mark === 1;
    }
  }
  const byLaunch = [...byKey.values()].sort(byLaunchThenMint);
  const byCompany = new Map<string, Coin[]>();
  const moonish: Coin[] = [];
  const changing: Coin[] = [];
  for (const c of byLaunch) {
    const list = byCompany.get(c.row.companyId);
    if (list === undefined) byCompany.set(c.row.companyId, [c]);
    else list.push(c);
    let moon = c.row.tier === 'moon';
    let notMoon = false;
    for (let k = 1; c.raw !== null && k < c.raw.length; k += 2) {
      if (((c.raw[k] as number) & 3) === MOON) moon = true;
      else notMoon = true;
    }
    if (moon) moonish.push(c);
    if (moon && notMoon) changing.push(c);
  }
  const inner: Inner = {
    stepFrom: st?.from ?? 0,
    stepSec: st?.stepSec ?? 0,
    fadeSec: i.fadeAfterDays * DAY,
    byLaunch,
    byCompany,
    byKey,
    moonish,
    changing,
  };
  const built: Built = { recordedFrom: st?.from ?? null, launchTimes: Float64Array.from(byLaunch, (c) => c.launch), [PRIVATE]: inner };
  return built;
}

const inner = (h: History): Inner => (h as Built)[PRIVATE];

/** The bodies of one planet at `t`, in the order system.json uses (launch time, then mint). */
export function bodiesAt(h: History, companyId: string, t: number): Body[] {
  const coins = inner(h).byCompany.get(companyId);
  if (coins === undefined || !Number.isFinite(t)) return [];
  const out: Body[] = [];
  for (const c of coins) {
    if (c.launch > t) break;
    const b = bodyAt(h as Built, c, t);
    if (b !== null) out.push(b);
  }
  return out;
}

/** Today's companies with each planet's bodies as they were at `t`; everything else is today's. */
export function companiesAt(companies: ReadonlyArray<CompanyView>, h: History, t: number): CompanyView[] {
  return companies.map((c) => (c.planet === undefined ? c : { ...c, planet: { ...c.planet, bodies: bodiesAt(h, c.id, t) } }));
}

/** The table rows of the coins that were moons at `t`, each with `tierSince` set to when that began (null in the launches-only period). */
export function moonRowsAt(h: History, t: number): CoinView[] {
  const b = h as Built;
  const out: CoinView[] = [];
  if (!Number.isFinite(t)) return out;
  for (const c of inner(h).moonish) {
    if (c.launch > t) continue;
    const i = pairAt(b, c, t);
    let since: number | null;
    if (i >= 0) {
      const s = c.decoded as Steps;
      if (s.tiers[i] !== MOON) continue;
      // Back to the step that made it a moon; a run that starts at its first pair began before anything recorded it.
      let k = i;
      while (k > 0 && s.tiers[k - 1] === MOON) k -= 1;
      since = k > 0 ? (s.times[k] as number) : null;
    } else {
      if (c.row.tier !== 'moon') continue;
      // Its state never changed while recorded: today's date holds when it is not after `t`.
      const recorded = b.recordedFrom !== null && t >= b.recordedFrom;
      since = recorded && Number.isFinite(c.row.tierSince) && (c.row.tierSince as number) <= t ? c.row.tierSince : null;
    }
    const lowSince = c.row.lowSince !== null && c.row.lowSince <= t ? c.row.lowSince : null;
    out.push({ ...c.row, tier: 'moon', tierSince: since, lowSince });
  }
  // As moons.json orders them: by company id, then mint.
  return out.sort((x, y) => (x.companyId < y.companyId ? -1 : x.companyId > y.companyId ? 1 : x.mint < y.mint ? -1 : x.mint > y.mint ? 1 : 0));
}

/** Launches with t0 < launch <= t1, oldest first, as scene events: at most SCENE.maxFlights fly, at most REPLAY.maxRings more ring, the rest are left out. */
export function launchesBetween(h: History, t0: number, t1: number, o: { flights: boolean }): SceneEvent[] {
  const out: SceneEvent[] = [];
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || !(t1 > t0)) return out;
  const coins = inner(h).byLaunch;
  const end = upperBound(h.launchTimes, t1);
  let flights = 0;
  let rings = 0;
  for (let i = upperBound(h.launchTimes, t0); i < end; i++) {
    if (rings >= REPLAY.maxRings && (!o.flights || flights >= SCENE.maxFlights)) break;
    const r = (coins[i] as Coin).row;
    const factory = r.originDex !== null && FACTORY_DEX.has(r.originDex) ? r.originDex : null;
    const flight = o.flights && factory !== null && flights < SCENE.maxFlights;
    if (flight) flights += 1;
    else if (rings < REPLAY.maxRings) rings += 1;
    else continue;
    out.push({ kind: 'launch', companyId: r.companyId, mint: r.mint, factory, flight });
  }
  return out;
}

/** Coins that became or stopped being moons with t0 < step time <= t1 (recorded period only). */
export function tierChangesBetween(h: History, t0: number, t1: number): SceneEvent[] {
  const found: Array<{ at: number; e: SceneEvent }> = [];
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || !(t1 > t0)) return [];
  const n = inner(h);
  for (const c of n.changing) {
    const s = decode(n, c);
    for (let k = Math.max(1, upperBound(s.times, t0)); k < s.times.length && (s.times[k] as number) <= t1; k++) {
      const was = s.tiers[k - 1] === MOON;
      const is = s.tiers[k] === MOON;
      // A change before the coin's launch is not shown: it is not in the sky yet.
      if (was === is || (s.times[k] as number) < c.launch) continue;
      found.push({ at: s.times[k] as number, e: { kind: is ? 'promoted' : 'demoted', companyId: c.row.companyId, mint: c.row.mint } });
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.e);
}

/** Launches per ruler day: `days` counts for [to - days * 86400, to), oldest first. */
export function dayBars(h: History, to: number, days: number): number[] {
  if (!Number.isFinite(to) || !Number.isInteger(days) || days <= 0) return [];
  const out = new Array<number>(days);
  let prev = lowerBound(h.launchTimes, to - days * DAY);
  for (let d = 0; d < days; d++) {
    const next = lowerBound(h.launchTimes, to - (days - d - 1) * DAY);
    out[d] = next - prev;
    prev = next;
  }
  return out;
}

/** Whether one coin has reconstructed observations. */
export function isReconstructed(h: History, companyId: string, mint: string): boolean {
  return inner(h).byKey.get(keyOf(companyId, mint))?.reconstructed ?? false;
}
