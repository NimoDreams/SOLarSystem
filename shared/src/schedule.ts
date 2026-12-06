// How often each recorder job runs, in seconds unless the name says otherwise.
// The recorder runs on these and the web app prints them.
export const SCHEDULE = {
  newLaunchesSec: 60,
  mostActiveSec: 60,
  activeSweepMinSec: 1800,
  fullSweepMinSec: 43200,
  stockMarketsSec: 900,
  companyListSec: 86400,
  companyFullRefreshSec: 604800,
  stockTokensPlanetsSec: 900,
  stockTokensStarsSec: 21600,
  tokenDetailsRunSec: 600,
  wideActiveSec: 7200,
  tokenDetailsPerRun: 6,
  moonDetailsSec: 21600,
  asteroidDetailsSec: 86400,
  publishSec: 60,
  tablesSec: 1800,
  replaySec: 1800,
} as const;

/**
 * The window of the rolling daily figures (24 hour volume, launches in 24 hours), as interface text says it.
 * It is CoinGecko's window, not a rule value, so it is the one place these words are typed.
 */
export const ROLLING_WINDOW = 'the last 24 hours';

const DAY_SEC = 86400;
const whole = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/**
 * How often token details are read at a given count of moons and asteroids, from SCHEDULE alone. Each run reads
 * a few tokens; moons are due every moonDetailsSec and go first, asteroids share what is left. A full round of the
 * asteroids takes at least asteroidDaysAtBest days, and never less than an asteroid's wait before it is due again
 * (null when there are none, or nothing is left for them).
 */
export function detailsCadence(counts: { moon: number; asteroid: number }): {
  moonEverySec: number;
  infoCallsPerDay: number;
  moonCallsPerDay: number;
  asteroidCallsPerDay: number;
  asteroidDaysAtBest: number | null;
} {
  const infoCallsPerDay = Math.floor(DAY_SEC / SCHEDULE.tokenDetailsRunSec) * SCHEDULE.tokenDetailsPerRun;
  const moonCallsPerDay = Math.min(infoCallsPerDay, whole(counts.moon) * (DAY_SEC / SCHEDULE.moonDetailsSec));
  const asteroidCallsPerDay = infoCallsPerDay - moonCallsPerDay;
  const asteroids = whole(counts.asteroid);
  return {
    moonEverySec: SCHEDULE.moonDetailsSec,
    infoCallsPerDay,
    moonCallsPerDay,
    asteroidCallsPerDay,
    // Never under the wait before an asteroid is due again, however few there are.
    asteroidDaysAtBest:
      asteroids === 0 || asteroidCallsPerDay <= 0
        ? null
        : Math.max(asteroids / asteroidCallsPerDay, SCHEDULE.asteroidDetailsSec / DAY_SEC),
  };
}
