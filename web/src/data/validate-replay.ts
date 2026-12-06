// Reader of replay/state.json: how each memecoin's tier and money changed over the recorded hours.
import { isSolanaAddress, REPLAY_MAX_STEPS, type ReplayCoinEntry, type ReplayStateFile } from '@solarsystem/shared';
import { companyId, each, file, list, num } from './validate-common.js';

/**
 * The most decoded bytes of a state file the page will read: a longer body is refused before it is hashed or
 * parsed. Far above the 2 MB gzipped (a few times that decoded) the plan allows before the step grows.
 */
export const REPLAY_MAX_BYTES = 32 * 1024 * 1024;
/** Far above any real file, and low enough that a corrupt one cannot make the page hold millions of entries. */
const MAX_COMPANIES = 5_000;
const MAX_COINS = 100_000;
/** The most [hour, code] pairs over all coins together; a file with more is refused whole. */
export const REPLAY_MAX_TOTAL_STEPS = 2_000_000;
/**
 * The largest hour, either side of `from`, a coin may name: over a century of hourly steps, and small enough that
 * `from + hour * stepSec` is always a safe integer.
 */
export const REPLAY_MAX_HOUR = 1_000_000;
/** The largest `from` read (seconds); with REPLAY_MAX_HOUR it keeps every step's time a safe integer. */
const MAX_FROM = 2 ** 52;
/** A state code packs a tier (2 bits) and two money levels (6 bits each). */
const CODE_LIMIT = 2 ** 14;
const STEP_SEC_MIN = 60;
const STEP_SEC_MAX = 86_400;

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

/** The flat [hour, code, ...] list, or null when its length, an hour's order or a code is wrong. */
function steps(x: unknown): number[] | null {
  const a = list(x);
  if (a === null || a.length < 2 || a.length > 2 * REPLAY_MAX_STEPS || a.length % 2 !== 0) return null;
  for (let i = 0; i < a.length; i += 2) {
    const hour = a[i];
    const code = a[i + 1];
    if (!isInt(hour) || Math.abs(hour) > REPLAY_MAX_HOUR || (i > 0 && hour <= (a[i - 2] as number))) return null;
    if (!isInt(code) || code < 0 || code >= CODE_LIMIT) return null;
  }
  return a as number[];
}

/**
 * A state file read from untrusted JSON, or null when its frame is wrong. Bad coins are dropped, the rest kept.
 * The file is refused whole when its coins together list more than REPLAY_MAX_TOTAL_STEPS pairs. A company id that
 * is not clean text of at most 200 characters stays in `companies` as '' so the other indexes hold; no coin kept
 * refers to it.
 */
export function readReplayState(json: unknown): ReplayStateFile | null {
  const o = file(json);
  if (o === null) return null;
  const builtAt = num(o['builtAt']);
  const stepSec = o['stepSec'];
  const from = o['from'];
  const companies = list(o['companies']);
  const coins = list(o['coins']);
  if (builtAt === null || !isInt(stepSec) || stepSec < STEP_SEC_MIN || stepSec > STEP_SEC_MAX) return null;
  if (from !== null && !(isInt(from) && from >= 0 && from <= MAX_FROM)) return null;
  if (companies === null || coins === null || companies.length > MAX_COMPANIES || coins.length > MAX_COINS) return null;
  // Counted before any coin is checked, over every step list the per-coin cap would let through, so a file cannot
  // make the page walk or keep more. A single over-long list is not counted: that coin alone is dropped.
  let pairs = 0;
  for (const c of coins) {
    const listed = list(list(c)?.[3]);
    if (listed !== null && listed.length <= 2 * REPLAY_MAX_STEPS) pairs += Math.floor(listed.length / 2);
  }
  if (pairs > REPLAY_MAX_TOTAL_STEPS) return null;
  // A company id is only ever a map key. A bad one keeps its place as '' and its coins are dropped.
  const ids = companies.map((c) => companyId(c) ?? '');
  const coin = (x: unknown): ReplayCoinEntry | null => {
    const a = list(x);
    if (a === null) return null;
    const [index, mint, mark] = a;
    if (!isInt(index) || index < 0 || index >= ids.length || ids[index] === '') return null;
    if (!isSolanaAddress(mint) || (mark !== 0 && mark !== 1)) return null;
    const s = steps(a[3]);
    return s === null ? null : [index, mint, mark, s];
  };
  return { version: 1, builtAt, from: from as number | null, stepSec, companies: ids, coins: each(coins, coin) };
}
