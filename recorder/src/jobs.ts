import { AbortedError } from './aborted.js';
import type { CgClient } from './cg.js';
import type { Db } from './db.js';
import type { JobName } from './governor.js';
import { canBeMemecoin, finishSweep, ingestPools } from './ingest.js';
import { getMeta, setMeta } from './meta.js';
import { fetchPage, fetchPageDetailed, type Sort } from './megafilter.js';
import { refreshCompanies, refreshMarkets } from './rwa.js';
import { refreshStockTokens, planetMints, starMints } from './stock-tokens.js';
import { refreshTokenDetails } from './token-details.js';
import { wideActive } from './wide.js';
import { RULES, SCHEDULE } from '@solarsystem/shared';

export interface Job {
  name: JobName;
  everySec: number | (() => number);
  run(now: number, signal?: AbortSignal): Promise<void>;
}

const PAGE_PAUSE_MS = 150;
/** Pages of "most active" read each minute: 2, not 3, which pays for the wider collection. */
const MOST_ACTIVE_PAGES = 2;
const ACTIVE_SWEEP_MAX_PAGES = 400;
const FULL_SWEEP_MAX_PAGES = 2000;
const FULL_REFRESH_AFTER_SEC = SCHEDULE.companyFullRefreshSec;
const DAY = 86400;
const LAST_FULL_REFRESH_KEY = 'companyList:last_full';
const PREV_COMPLETE_ACTIVE_KEY = 'activeSweep:prev_complete_start';

const MIN_EVERY = { activeSweep: SCHEDULE.activeSweepMinSec, fullSweep: SCHEDULE.fullSweepMinSec } as const;
/** Share of the daily cap a sweep may use on average, in percent. */
const BUDGET_PERCENT = { activeSweep: 45, fullSweep: 12 } as const;

export const pagesKey = (name: string): string => `job:${name}:pages`;
export const incompleteKey = (name: string): string => `job:${name}:incomplete`;

/** Sweeps slow down as they get longer, so that they keep to their share of the daily budget. */
export function sweepInterval(name: 'activeSweep' | 'fullSweep', pages: number | undefined, dailyCap: number): number {
  const min = MIN_EVERY[name];
  if (pages === undefined) return min;
  return Math.max(min, Math.ceil((pages * DAY * 100) / (BUDGET_PERCENT[name] * dailyCap)));
}

/**
 * The access probe used while CoinGecko refuses: one raw megafilter call whose body is ignored. The client owns
 * the shutdown signal, so an abort surfaces from it as AbortedError.
 */
export function buildProbe(cg: CgClient): (signal?: AbortSignal) => Promise<void> {
  return async (signal) => {
    if (signal?.aborted) throw new AbortedError();
    await cg.get('/onchain/pools/megafilter', { networks: 'solana', quote_token_preset: 'rwa_stock', page: 1 });
  };
}

export function buildJobs(
  cg: CgClient,
  db: Db,
  o: {
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    dailyCap?: number;
    log?: (line: string) => void;
  } = {},
): Job[] {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const clock = o.now ?? ((): number => Math.floor(Date.now() / 1000));
  const dailyCap = o.dailyCap ?? 22000;
  const log = o.log ?? ((): void => {});
  const lastLoggedInterval = new Map<string, number>();
  const knownPool = db.prepare('SELECT 1 FROM pools WHERE address = ?');

  /**
   * Pages 1..lastPage; with onlyWhileAllNew, continues only past a page whose rows are all unknown pools. A row
   * that cannot be a memecoin is never stored, so it is neither new nor known: it is left out of the judgement,
   * and a page made only of such rows is not "all new".
   */
  async function partial(now: number, sort: Sort, lastPage: number, onlyWhileAllNew: boolean): Promise<void> {
    for (let page = 1; page <= lastPage; page++) {
      const rows = await fetchPage(cg, sort, page);
      const kept = rows.filter((r) => canBeMemecoin(db, r.baseMint));
      const allNew = kept.length > 0 && kept.every((r) => !knownPool.get(r.address));
      ingestPools(db, rows, { now, sweep: 'partial' });
      if (rows.length === 0 || (onlyWhileAllNew && !allNew)) return;
    }
  }

  async function sweep(
    name: 'activeSweep' | 'fullSweep',
    kind: 'active' | 'full',
    sort: Sort,
    maxPages: number,
    sweepStartedAt: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const prevComplete = kind === 'active' ? getMeta(db, PREV_COMPLETE_ACTIVE_KEY) : undefined;
    const seen = new Set<string>();
    let complete = false;
    let pages = 0;
    let failure: unknown;
    try {
      for (let page = 1; page <= maxPages; page++) {
        if (signal?.aborted) throw new AbortedError();
        const { rows, rawCount } = await fetchPageDetailed(cg, sort, page);
        if (rawCount === null || (rawCount > 0 && rows.length === 0)) {
          throw new Error(`${name} page ${page} ${rawCount === null ? 'has no data array' : 'has no parseable rows'}`);
        }
        pages = page;
        for (const r of rows) seen.add(r.address);
        if (rows.length > 0) ingestPools(db, rows, { now: clock(), sweep: kind, sweepStartedAt });
        const last = rows[rows.length - 1];
        const volume = last?.volume24hUsd ?? null;
        if (rawCount === 0 || (kind === 'active' && volume !== null && volume < RULES.activeVolumeUsd.value)) {
          complete = true;
          break;
        }
        if (page < maxPages) await sleep(PAGE_PAUSE_MS);
      }
    } catch (e) {
      failure = e;
    }
    try {
      finishSweep(db, {
        now: clock(),
        sweep: kind,
        seen,
        sweepStartedAt,
        complete: complete && failure === undefined,
        ...(prevComplete !== undefined ? { zeroOlderThan: prevComplete } : {}),
      });
    } catch (e) {
      if (failure === undefined) failure = e;
    }
    if (failure instanceof AbortedError) throw failure;
    if (complete && failure === undefined) {
      setMeta(db, pagesKey(name), pages);
      setMeta(db, incompleteKey(name), 0);
      if (kind === 'active') setMeta(db, PREV_COMPLETE_ACTIVE_KEY, sweepStartedAt);
      const every = sweepInterval(name, pages, dailyCap);
      if (every > MIN_EVERY[name] && lastLoggedInterval.get(name) !== every) {
        lastLoggedInterval.set(name, every);
        log(`${name} interval lengthened to ${every}s (${pages} pages)`);
      }
      return;
    }
    setMeta(db, incompleteKey(name), (getMeta(db, incompleteKey(name)) ?? 0) + 1);
    if (failure !== undefined) throw failure;
  }

  const sweepEvery = (name: 'activeSweep' | 'fullSweep') => (): number => sweepInterval(name, getMeta(db, pagesKey(name)), dailyCap);

  return [
    { name: 'newLaunches', everySec: SCHEDULE.newLaunchesSec, run: (now) => partial(now, 'pool_created_at_desc', 2, true) },
    { name: 'mostActive', everySec: SCHEDULE.mostActiveSec, run: (now) => partial(now, 'h24_volume_usd_desc', MOST_ACTIVE_PAGES, false) },
    {
      name: 'activeSweep',
      everySec: sweepEvery('activeSweep'),
      run: (now, signal) => sweep('activeSweep', 'active', 'h24_volume_usd_desc', ACTIVE_SWEEP_MAX_PAGES, now, signal),
    },
    {
      name: 'fullSweep',
      everySec: sweepEvery('fullSweep'),
      run: (now, signal) => sweep('fullSweep', 'full', 'pool_created_at_desc', FULL_SWEEP_MAX_PAGES, now, signal),
    },
    {
      name: 'stockMarkets',
      everySec: SCHEDULE.stockMarketsSec,
      run: async (now) => {
        await refreshMarkets(cg, db, now);
      },
    },
    {
      name: 'companyList',
      everySec: SCHEDULE.companyListSec,
      run: async (now, signal) => {
        const lastFull = getMeta(db, LAST_FULL_REFRESH_KEY);
        const full = lastFull === undefined || now - lastFull > FULL_REFRESH_AFTER_SEC;
        await refreshCompanies(cg, db, { now, full, sleep, log, ...(signal ? { signal } : {}) });
        if (full) setMeta(db, LAST_FULL_REFRESH_KEY, now);
      },
    },
    {
      name: 'stockTokensPlanets',
      everySec: SCHEDULE.stockTokensPlanetsSec,
      run: async (now, signal) => {
        await refreshStockTokens(cg, db, { now, mints: planetMints(db), sleep, log, ...(signal ? { signal } : {}) });
      },
    },
    {
      name: 'stockTokensStars',
      everySec: SCHEDULE.stockTokensStarsSec,
      run: async (now, signal) => {
        await refreshStockTokens(cg, db, { now, mints: starMints(db), sleep, log, ...(signal ? { signal } : {}) });
      },
    },
    {
      name: 'tokenDetails',
      everySec: SCHEDULE.tokenDetailsRunSec,
      run: async (now, signal) => {
        await refreshTokenDetails(cg, db, { now, sleep, ...(signal ? { signal } : {}) });
      },
    },
    {
      name: 'wideActive',
      everySec: SCHEDULE.wideActiveSec,
      run: async (_now, signal) => {
        const r = await wideActive(cg, db, { now: clock, sleep, log, ...(signal ? { signal } : {}) });
        if (r.complete) setMeta(db, pagesKey('wideActive'), r.pages);
      },
    },
  ];
}
