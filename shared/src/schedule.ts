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
  tokenDetailsPerRun: 6,
  moonDetailsSec: 21600,
  asteroidDetailsSec: 86400,
  publishSec: 60,
  tablesSec: 1800,
} as const;
