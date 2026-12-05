import Database from 'better-sqlite3';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Db } from './db.js';
import { JOB_NAMES, getMeta } from './meta.js';
import { displayPath, resolveDbPath } from './paths.js';


export interface Status {
  pools: number;
  memecoinsByTier: Record<string, number>;
  companiesWithSolanaToken: number;
  /** Companies (not unlisted stand-ins) with at least one memecoin. */
  planets: number;
  unlistedStandIns: number;
  eventsByKind: Record<string, number>;
  callsToday: number;
  dailyCap: number;
  /** Start time of each job's last successful run. */
  jobLastRun: Record<string, number | null>;
  jobFailures: Record<string, number>;
  jobNextRetry: Record<string, number | null>;
  dbBytes: number | null;
  recordingEndedAt: number | null;
  accessRefusedSince: number | null;
  /**
   * Sweeps that ended incomplete or failed since the last complete one; the signal that a sweep is stuck. For the
   * wider collection: passes in a row in which at least one stock token was not read to its end.
   */
  incompleteInARow: { activeSweep: number; fullSweep: number; wideActive: number };
}

const count = (db: Db, sql: string): number => (db.prepare(sql).get() as { n: number }).n;
function group(db: Db, sql: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of db.prepare(sql).all() as Array<{ k: string; n: number }>) out[r.k] = r.n;
  return out;
}

export function collectStatus(db: Db, o: { now: number; dailyCap: number; dbPath?: string }): Status {
  const metaNum = (key: string): number | null => getMeta(db, key) ?? null;
  const day = new Date(o.now * 1000).toISOString().slice(0, 10);
  const calls = db.prepare('SELECT calls FROM api_calls WHERE day = ?').get(day) as { calls: number } | undefined;
  let dbBytes: number | null = null;
  if (o.dbPath && existsSync(o.dbPath)) {
    dbBytes = statSync(o.dbPath).size;
    if (existsSync(`${o.dbPath}-wal`)) dbBytes += statSync(`${o.dbPath}-wal`).size;
  }
  return {
    pools: count(db, 'SELECT COUNT(*) AS n FROM pools'),
    memecoinsByTier: group(db, 'SELECT tier AS k, COUNT(*) AS n FROM memecoins GROUP BY tier ORDER BY tier'),
    companiesWithSolanaToken: count(db, 'SELECT COUNT(*) AS n FROM companies WHERE has_solana = 1 AND unlisted = 0'),
    planets: count(
      db,
      'SELECT COUNT(DISTINCT m.company_id) AS n FROM memecoins m JOIN companies c ON c.id = m.company_id WHERE c.unlisted = 0',
    ),
    unlistedStandIns: count(
      db,
      'SELECT COUNT(DISTINCT m.company_id) AS n FROM memecoins m JOIN companies c ON c.id = m.company_id WHERE c.unlisted = 1',
    ),
    eventsByKind: group(db, 'SELECT kind AS k, COUNT(*) AS n FROM events GROUP BY kind ORDER BY kind'),
    callsToday: calls?.calls ?? 0,
    dailyCap: o.dailyCap,
    jobLastRun: Object.fromEntries(JOB_NAMES.map((j) => [j, metaNum(`job:${j}:last`)])),
    jobFailures: Object.fromEntries(JOB_NAMES.map((j) => [j, metaNum(`job:${j}:failures`) ?? 0])),
    jobNextRetry: Object.fromEntries(JOB_NAMES.map((j) => [j, metaNum(`job:${j}:retry_at`)])),
    dbBytes,
    recordingEndedAt: metaNum('recording_ended_at'),
    accessRefusedSince: metaNum('access_refused_since'),
    incompleteInARow: {
      activeSweep: metaNum('job:activeSweep:incomplete') ?? 0,
      fullSweep: metaNum('job:fullSweep:incomplete') ?? 0,
      wideActive: metaNum('job:wideActive:incomplete') ?? 0,
    },
  };
}

const iso = (t: number | null): string => (t === null ? 'never' : new Date(t * 1000).toISOString());
const kv = (k: string, v: string | number): string => `${`${k}:`.padEnd(30)}${v}`;
const breakdown = (r: Record<string, number>): string =>
  Object.keys(r).length === 0 ? 'none' : Object.entries(r).map(([k, n]) => `${k} ${n}`).join(', ');

export function formatStatus(s: Status): string {
  const lines = [
    kv('Pools', s.pools),
    kv('Memecoins by tier', breakdown(s.memecoinsByTier)),
    kv('Companies with Solana token', s.companiesWithSolanaToken),
    kv('Planets', s.planets),
    kv('Unlisted stand-ins', s.unlistedStandIns),
    kv('Events by kind', breakdown(s.eventsByKind)),
    kv('API calls today', `${s.callsToday} of ${s.dailyCap}`),
    kv('Database size', s.dbBytes === null ? 'unknown' : `${(s.dbBytes / 1048576).toFixed(1)} MB`),
    ...Object.entries(s.jobLastRun).map(([j, t]) => {
      const f = s.jobFailures[j] ?? 0;
      const retry = s.jobNextRetry[j] ?? null;
      const extra = [f > 0 ? `${f} ${f === 1 ? 'failure' : 'failures'}` : '', retry !== null ? `next retry ${iso(retry)}` : ''].filter(Boolean).join(', ');
      return kv(`Last success ${j}`, extra ? `${iso(t)} (${extra})` : iso(t));
    }),
  ];
  lines.push(kv('Incomplete sweeps in a row', `activeSweep ${s.incompleteInARow.activeSweep}, fullSweep ${s.incompleteInARow.fullSweep}, wideActive ${s.incompleteInARow.wideActive}`));
  if (s.accessRefusedSince !== null) lines.push(kv('ACCESS REFUSED SINCE', iso(s.accessRefusedSince)));
  if (s.recordingEndedAt !== null) lines.push(kv('RECORDING ENDED AT', iso(s.recordingEndedAt)));
  return lines.join('\n');
}

function main(): number {
  const path = resolveDbPath();
  const cap = Number(process.env['SOLARSYSTEM_DAILY_CAP'] ?? 22000);
  if (!existsSync(path)) {
    console.error(`No database at ${displayPath(path)}`);
    return 1;
  }
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const s = collectStatus(db, { now: Math.floor(Date.now() / 1000), dailyCap: Number.isFinite(cap) && cap > 0 ? cap : 22000, dbPath: path });
    console.log(formatStatus(s));
    return 0;
  } catch (e) {
    console.error(`Could not read status: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) process.exitCode = main();
