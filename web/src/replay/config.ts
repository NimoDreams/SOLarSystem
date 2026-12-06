// Every number that shapes replay: the ruler, the play speeds, the snap to live, and the caps on what one step shows.
export const REPLAY = {
  rulerDays: 30,
  /** Seconds the whole ruler takes at the fast speed. */
  playSec: 12,
  /** Seconds of data per second at the slow speed. */
  slowRate: 3600,
  /** The last share of the ruler that snaps to live. */
  snapShare: 0.015,
  /** How many times a second the sky is rebuilt while playing. */
  stepHz: 10,
  /** The most play time one tick may add, in seconds of wall clock. */
  maxTickSec: 0.25,
  /** Seconds per arrow-key step, and per shifted step. */
  keyStepSec: 3600,
  keyBigStepSec: 86400,
  /** Rings per step beyond the flights. */
  maxRings: 40,
  /** A coin's life is shown on a ruler at least this long. */
  lifeMinSec: 3600,
} as const;
