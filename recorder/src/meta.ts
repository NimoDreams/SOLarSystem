import type { Db } from './db.js';
import type { JobName } from './governor.js';

/** Meta keys the scheduler writes. They live here, not in scheduler.ts, so a reader can use them without importing the scheduler. */
export const ENDED_KEY = 'recording_ended_at';
export const REFUSED_KEY = 'access_refused_since';
/** Start time of a job's last successful run; failures never touch it. */
export const lastKey = (name: string): string => `job:${name}:last`;
/** Page count of a job's last complete run. */
export const pagesKey = (name: string): string => `job:${name}:pages`;
/** Runs in a row that ended incomplete or failed; reset by a complete one. */
export const incompleteKey = (name: string): string => `job:${name}:incomplete`;
export const JOB_NAMES: readonly JobName[] = ['newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep', 'companyList', 'stockTokensPlanets', 'stockTokensStars', 'tokenDetails', 'wideActive'];

export function getMeta(db: Db, key: string): number | undefined {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string | null } | undefined;
  const n = row?.value == null ? NaN : Number(row.value);
  return Number.isFinite(n) ? n : undefined;
}

export function setMeta(db: Db, key: string, value: number): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

/** A meta value kept as text (a mint, say); undefined when the key is unset or empty. */
export function getMetaText(db: Db, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string | null } | undefined;
  return row?.value == null || row.value === '' ? undefined : row.value;
}

export function setMetaText(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function deleteMeta(db: Db, key: string): boolean {
  return db.prepare('DELETE FROM meta WHERE key = ?').run(key).changes > 0;
}
