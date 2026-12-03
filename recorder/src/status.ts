import Database from 'better-sqlite3';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Db } from './db.js';

const JOBS = ['newLaunches', 'mostActive', 'activeSweep', 'fullSweep', 'stockMarkets', 'companyList'];

export interface Status {
  pools: number;
  memecoinsByTier: Record<string, number>;
  companiesWithSolanaToken: number;
  planets: number;
  eventsByKind: Record<string, number>;
  callsToday: number;
  dailyCap: number;
  jobLastRun: Record<string, number | null>;
  dbBytes: number | null;
  recordingEndedAt: number | null;
}

const count = (db: Db, sql: string): number => (db.prepare(sql).get() as { n: number }).n;
function group(db: Db, sql: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of db.prepare(sql).all() as Array<{ k: string; n: number }>) out[r.k] = r.n;
  return out;
}

export function collectStatus(db: Db, o: { now: number; dailyCap: number; dbPath?: string }): Status {
  const meta = db.prepare('SELECT value FROM meta WHERE key = ?');
  const metaNum = (key: string): number | null => {
    const v = (meta.get(key) as { value: string | null } | undefined)?.value;
    const n = v == null ? NaN : Number(v);
    return Number.isFinite(n) ? n : null;
  };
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
    planets: count(db, 'SELECT COUNT(DISTINCT company_id) AS n FROM memecoins'),
    eventsByKind: group(db, 'SELECT kind AS k, COUNT(*) AS n FROM events GROUP BY kind ORDER BY kind'),
    callsToday: calls?.calls ?? 0,
    dailyCap: o.dailyCap,
    jobLastRun: Object.fromEntries(JOBS.map((j) => [j, metaNum(`job:${j}:last`)])),
    dbBytes,
    recordingEndedAt: metaNum('recording_ended_at'),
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
    kv('Events by kind', breakdown(s.eventsByKind)),
    kv('API calls today', `${s.callsToday} of ${s.dailyCap}`),
    kv('Database size', s.dbBytes === null ? 'unknown' : `${(s.dbBytes / 1048576).toFixed(1)} MB`),
    ...Object.entries(s.jobLastRun).map(([j, t]) => kv(`Last run ${j}`, iso(t))),
  ];
  if (s.recordingEndedAt !== null) lines.push(kv('RECORDING ENDED AT', iso(s.recordingEndedAt)));
  return lines.join('\n');
}

function main(): number {
  const path = resolve(process.env['SOLARSYSTEM_DB'] ?? './data/solarsystem.db');
  const cap = Number(process.env['SOLARSYSTEM_DAILY_CAP'] ?? 22000);
  if (!existsSync(path)) {
    console.error(`No database at ${path}`);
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
