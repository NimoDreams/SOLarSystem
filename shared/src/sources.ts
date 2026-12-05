import type { RuleId } from './rules.js';
import { ROLLING_WINDOW, type SCHEDULE } from './schedule.js';

/** One recorder job: the CoinGecko endpoint it reads, what that supplies, and which SCHEDULE entries set its pace. */
export interface Source {
  id: string;
  endpoint: string;
  supplies: string;
  every: Array<keyof typeof SCHEDULE>;
  job: string;
  /** A rule that ships with this source: where that rule is not in force (an older recorder), the source is not run and is not shown. */
  requires?: RuleId;
}

export const SOURCES: readonly Source[] = [
  {
    id: 'new-launches',
    job: 'newLaunches',
    endpoint: '/onchain/pools/megafilter',
    supplies: `The newest Solana pools quoted in a company token, newest first: their liquidity, volume over ${ROLLING_WINDOW}, price and creation time. The next page is read too when the first held only new pools.`,
    every: ['newLaunchesSec'],
  },
  {
    id: 'most-active',
    job: 'mostActive',
    endpoint: '/onchain/pools/megafilter',
    supplies: `The top pages of those pools sorted by volume over ${ROLLING_WINDOW}, so the busiest pools are always fresh.`,
    every: ['mostActiveSec'],
  },
  {
    id: 'active-sweep',
    job: 'activeSweep',
    endpoint: '/onchain/pools/megafilter',
    supplies: `Every pool with any volume over ${ROLLING_WINDOW}, read volume-first until a page falls under the active bar. It lets the recorder see liquidity drops and pools that went quiet.`,
    every: ['activeSweepMinSec'],
  },
  {
    id: 'full-sweep',
    job: 'fullSweep',
    endpoint: '/onchain/pools/megafilter',
    supplies: 'Every pool, newest first, until the listing is empty. It finds pools the other reads missed and reads the quiet ones.',
    every: ['fullSweepMinSec'],
  },
  {
    id: 'stock-markets',
    job: 'stockMarkets',
    endpoint: '/rwas/markets',
    supplies: `Each tokenized stock's cross-chain price and market cap, and its figures over ${ROLLING_WINDOW}.`,
    every: ['stockMarketsSec'],
  },
  {
    id: 'company-list',
    job: 'companyList',
    endpoint: '/rwas/list',
    supplies: 'The list of tokenized assets and their ids. Details of one asset (its issuers and Solana mints) come from /rwas/{id}, read for new or changed ids and, now and then, for all of them.',
    every: ['companyListSec', 'companyFullRefreshSec'],
  },
  {
    id: 'stock-tokens-planets',
    job: 'stockTokensPlanets',
    endpoint: '/onchain/networks/solana/tokens/multi/{mints}',
    supplies: `The Solana price, liquidity and volume over ${ROLLING_WINDOW} of the stock tokens of companies that have memecoins.`,
    every: ['stockTokensPlanetsSec'],
  },
  {
    id: 'stock-tokens-stars',
    job: 'stockTokensStars',
    endpoint: '/onchain/networks/solana/tokens/multi/{mints}',
    supplies: 'The same Solana figures for the stock tokens of companies with no memecoin yet, read less often.',
    every: ['stockTokensStarsSec'],
  },
  {
    id: 'token-details',
    job: 'tokenDetails',
    endpoint: '/onchain/networks/solana/tokens/{mint}/info',
    supplies:
      'Holder count, the share held by the largest holders, and whether mint and freeze authority are still set. Locked liquidity comes from /onchain/networks/solana/pools/multi/{addresses}. Moons refresh first, then asteroids in turn.',
    every: ['tokenDetailsRunSec', 'moonDetailsSec', 'asteroidDetailsSec'],
  },
  {
    id: 'wide-active',
    job: 'wideActive',
    endpoint: '/onchain/networks/solana/tokens/{mint}/pools',
    supplies:
      `The traded pools of the stock tokens the main listing covers thinly or not at all, paired either way round, read volume-first until the pools stop trading: their liquidity, volume over ${ROLLING_WINDOW}, price and creation time. ` +
      'Stock tokens known to carry traded pools are read on every pass, the others in turn, so a token with nothing traded yet can wait several passes.',
    every: ['wideActiveSec'],
    // The wider collection ships together with the volume bar, in recorder-v6.
    requires: 'moonVolumeUsd',
  },
];
