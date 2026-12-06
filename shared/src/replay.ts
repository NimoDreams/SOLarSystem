/** The replay state file: how a memecoin's tier and money changed over the recorded hours. */

/** Seconds per replay step: states are published to this resolution. */
export const REPLAY_STEP_SEC = 3600;
export const REPLAY_MAX_LEVEL = 63;
/** A coin's steps are capped at this many pairs, newest kept (about a year of hourly changes). */
export const REPLAY_MAX_STEPS = 9000;

const CODE_LIMIT = 2 ** 14;

/** 0 for null, not finite, or under $1; else 1 + round(2 * log2(usd)), at most REPLAY_MAX_LEVEL. */
export function usdLevel(usd: number | null): number {
  if (usd === null || !Number.isFinite(usd) || usd < 1) return 0;
  return Math.min(REPLAY_MAX_LEVEL, 1 + Math.round(2 * Math.log2(usd)));
}

/** null for level 0; else 2 ** ((level - 1) / 2). */
export function levelUsd(level: number): number | null {
  return level === 0 ? null : 2 ** ((level - 1) / 2);
}

const clampLevel = (level: number): number =>
  Number.isFinite(level) ? Math.min(REPLAY_MAX_LEVEL, Math.max(0, Math.floor(level))) : 0;

/** tier code (0 moon, 1 asteroid, 2 dust, 3 faded) | liquidity level << 2 | volume level << 8. */
export function packState(tier: 0 | 1 | 2 | 3, liquidityLevel: number, volumeLevel: number): number {
  return tier | (clampLevel(liquidityLevel) << 2) | (clampLevel(volumeLevel) << 8);
}

export function unpackState(code: number): { tier: 0 | 1 | 2 | 3; liquidityLevel: number; volumeLevel: number } {
  if (!Number.isInteger(code) || code < 0 || code >= CODE_LIMIT) throw new RangeError(`not a replay state code: ${code}`);
  return { tier: (code & 3) as 0 | 1 | 2 | 3, liquidityLevel: (code >> 2) & 63, volumeLevel: (code >> 8) & 63 };
}

/** [index into companies, mint, 1 when any observation was reconstructed, steps]. */
export type ReplayCoinEntry = [number, string, 0 | 1, number[]];

export interface ReplayStateFile {
  version: 1;
  builtAt: number;
  /** Start of the hour of the first observation the recorder made itself; null when it has made none. */
  from: number | null;
  stepSec: number;
  /** Company ids, sorted; coins refer to them by index. */
  companies: string[];
  /**
   * Ordered by company index, then mint. `steps` is a flat list of pairs, [hour, code, hour, code, ...]: `hour`
   * counts steps from `from` (negative for a reconstructed observation before it), strictly ascending; `code` is
   * packState's. A state holds from the start of its hour until the next pair.
   */
  coins: ReplayCoinEntry[];
}
