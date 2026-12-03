import type { CgClient } from './cg.js';
import type { Db } from './db.js';
import type { JobName } from './governor.js';
import { finishSweep, ingestPools, type SweepKind } from './ingest.js';
import { fetchPage, type Sort } from './megafilter.js';
import { refreshCompanies, refreshMarkets } from './rwa.js';

export interface Job {
  name: JobName;
  everySec: number;
  run(now: number): Promise<void>;
}

const PAGE_PAUSE_MS = 150;
const ACTIVE_SWEEP_MAX_PAGES = 400;
const FULL_SWEEP_MAX_PAGES = 2000;
const FULL_REFRESH_AFTER_SEC = 7 * 86400;
const LAST_SWEEP_KEY = 'sweep:last_started_at';
const LAST_FULL_REFRESH_KEY = 'companyList:last_full';

function getMeta(db: Db, key: string): number | undefined {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string | null } | undefined;
  const n = row?.value == null ? NaN : Number(row.value);
  return Number.isFinite(n) ? n : undefined;
}
function setMeta(db: Db, key: string, value: number): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

/** Two sweeps must never share a start second: the demotion check counts distinct sweeps. */
function beginSweep(db: Db, now: number): number {
  const prev = getMeta(db, LAST_SWEEP_KEY);
  const started = prev !== undefined && now <= prev ? prev + 1 : now;
  setMeta(db, LAST_SWEEP_KEY, started);
  return started;
}

export function buildJobs(cg: CgClient, db: Db, o: { sleep?: (ms: number) => Promise<void> } = {}): Job[] {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const knownPool = db.prepare('SELECT 1 FROM pools WHERE address = ?');

  /** Pages firstPage..lastPage; with onlyWhileAllNew, continues only past a page made entirely of unknown pools. */
  async function partial(now: number, sort: Sort, lastPage: number, onlyWhileAllNew: boolean): Promise<void> {
    for (let page = 1; page <= lastPage; page++) {
      const rows = await fetchPage(cg, sort, page);
      const allNew = rows.length > 0 && rows.every((r) => !knownPool.get(r.address));
      ingestPools(db, rows, { now, sweep: 'partial' });
      if (rows.length === 0 || (onlyWhileAllNew && !allNew)) return;
    }
  }

  async function sweep(now: number, kind: 'active' | 'full', sort: Sort, maxPages: number): Promise<void> {
    const sweepStartedAt = beginSweep(db, now);
    const seen = new Set<string>();
    let complete = false;
    try {
      for (let page = 1; page <= maxPages; page++) {
        const rows = await fetchPage(cg, sort, page);
        for (const r of rows) seen.add(r.address);
        const kindArg: SweepKind = kind;
        ingestPools(db, rows, { now, sweep: kindArg, sweepStartedAt });
        const last = rows[rows.length - 1];
        const done = rows.length === 0 || (kind === 'active' && last !== undefined && (last.volume24hUsd ?? 0) < 1);
        if (done) {
          complete = true;
          break;
        }
        if (page < maxPages) await sleep(PAGE_PAUSE_MS);
      }
    } catch (e) {
      try {
        finishSweep(db, { now, sweep: kind, seen, sweepStartedAt, complete: false });
      } catch {
        // the fetch error is the one worth reporting
      }
      throw e;
    }
    finishSweep(db, { now, sweep: kind, seen, sweepStartedAt, complete });
  }

  return [
    { name: 'newLaunches', everySec: 60, run: (now) => partial(now, 'pool_created_at_desc', 2, true) },
    { name: 'mostActive', everySec: 60, run: (now) => partial(now, 'h24_volume_usd_desc', 3, false) },
    { name: 'activeSweep', everySec: 1800, run: (now) => sweep(now, 'active', 'h24_volume_usd_desc', ACTIVE_SWEEP_MAX_PAGES) },
    { name: 'fullSweep', everySec: 43200, run: (now) => sweep(now, 'full', 'pool_created_at_desc', FULL_SWEEP_MAX_PAGES) },
    {
      name: 'stockMarkets',
      everySec: 900,
      run: async (now) => {
        await refreshMarkets(cg, db, now);
      },
    },
    {
      name: 'companyList',
      everySec: 86400,
      run: async (now) => {
        const lastFull = getMeta(db, LAST_FULL_REFRESH_KEY);
        const full = lastFull === undefined || now - lastFull > FULL_REFRESH_AFTER_SEC;
        await refreshCompanies(cg, db, { now, full, sleep });
        if (full) setMeta(db, LAST_FULL_REFRESH_KEY, now);
      },
    },
  ];
}
