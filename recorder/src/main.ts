import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createCgClient } from './cg.js';
import { openDb } from './db.js';
import { loadApiKey } from './env.js';
import { createGovernor } from './governor.js';
import { buildJobs, buildProbe } from './jobs.js';
import { runLoop } from './loop.js';
import { displayPath, resolveDbPath } from './paths.js';
import { applyRuleChange } from './rule-change.js';
import { createScheduler, resumeRecording } from './scheduler.js';
import { abortableSleep } from './sleep.js';

const USAGE = 'Usage: recorder [--minutes N]\n  env: SOLARSYSTEM_DB, SOLARSYSTEM_DAILY_CAP, SOLARSYSTEM_RESUME=1';
const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);
const now = (): number => Math.floor(Date.now() / 1000);

function parseArgs(argv: string[]): { minutes?: number } | 'help' | null {
  if (argv.length === 0) return {};
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) return 'help';
  if (argv.length === 2 && argv[0] === '--minutes') {
    const n = Number(argv[1]);
    if (Number.isFinite(n) && n > 0) return { minutes: n };
  }
  return null;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args === 'help') {
    console.log(USAGE);
    return 0;
  }
  if (args === null) {
    console.error(USAGE);
    return 2;
  }
  const cap = Number(process.env['SOLARSYSTEM_DAILY_CAP'] ?? 22000);
  if (!Number.isFinite(cap) || cap <= 0) {
    console.error('SOLARSYSTEM_DAILY_CAP must be a positive number');
    return 2;
  }
  let apiKey: string;
  try {
    apiKey = loadApiKey();
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'CoinGecko key not found');
    return 1;
  }
  const dbPath = resolveDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = openDb(dbPath);
  try {
    if (process.env['SOLARSYSTEM_RESUME'] === '1') {
      if (resumeRecording(db)) log('SOLARSYSTEM_RESUME=1: cleared the access-refused state, resuming');
    }
    // a change of the moon rule is applied to the stored moons once, before the first tick
    applyRuleChange(db, now(), log);
    const governor = createGovernor({ db, dailyCap: cap, now });
    const ac = new AbortController();
    const sleep = (ms: number): Promise<void> => abortableSleep(ms, ac.signal);
    const cg = createCgClient({ apiKey, governor, sleep, log, signal: ac.signal });
    const jobs = buildJobs(cg, db, { sleep, now, dailyCap: cap, log });
    const scheduler = createScheduler({ jobs, governor, db, now, log, probe: buildProbe(cg), signal: ac.signal });
    const stop = (): void => {
      log('stopping, the running job is abandoned and retried on the next start');
      ac.abort();
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    log(`recorder started, database ${displayPath(dbPath)}`);
    await runLoop({ scheduler, sleep, now, signal: ac.signal, ...(args.minutes !== undefined ? { minutes: args.minutes } : {}) });
    log('recorder stopped');
    return 0;
  } finally {
    db.close();
  }
}

main().then(
  (code) => { process.exitCode = code; },
  (e) => {
    console.error(`fatal: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  },
);
