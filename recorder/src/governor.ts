import type { Db } from './db.js';

export type JobName = 'newLaunches' | 'mostActive' | 'activeSweep' | 'fullSweep' | 'stockMarkets' | 'companyList' | 'stockTokensPlanets' | 'stockTokensStars' | 'tokenDetails' | 'wideActive';

export interface Governor {
  record(n?: number): void;
  usedToday(): number;
  allows(job: JobName): boolean;
}

/** Share of the daily cap at which a job stops being allowed. */
const THRESHOLDS: Record<JobName, number> = {
  stockTokensStars: 0.6,
  tokenDetails: 0.65,
  stockTokensPlanets: 0.7,
  companyList: 0.75,
  wideActive: 0.8,
  fullSweep: 0.85,
  stockMarkets: 0.9,
  activeSweep: 0.95,
  mostActive: 1.0,
  newLaunches: Infinity,
};

export function createGovernor(o: { db: Db; dailyCap: number; now: () => number }): Governor {
  const day = (): string => new Date(o.now() * 1000).toISOString().slice(0, 10);
  const upsert = o.db.prepare(
    'INSERT INTO api_calls (day, calls) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET calls = calls + excluded.calls',
  );
  const select = o.db.prepare('SELECT calls FROM api_calls WHERE day = ?');
  const usedToday = (): number => (select.get(day()) as { calls: number } | undefined)?.calls ?? 0;
  return {
    record: (n = 1) => void upsert.run(day(), n),
    usedToday,
    allows: (job) => job === 'newLaunches' || usedToday() < THRESHOLDS[job] * o.dailyCap,
  };
}
