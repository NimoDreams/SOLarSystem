import { AccessEndedError } from './cg.js';
import type { Db } from './db.js';
import type { Governor, JobName } from './governor.js';
import type { Job } from './jobs.js';

const ORDER: JobName[] = ['newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep', 'companyList'];
const ENDED_KEY = 'recording_ended_at';
const lastKey = (name: string): string => `job:${name}:last`;

export interface Scheduler {
  tick(): Promise<'ok' | 'ended'>;
}

export function createScheduler(o: {
  jobs: Job[];
  governor: Governor;
  db: Db;
  now: () => number;
  log: (l: string) => void;
  /** Checked between jobs so a shutdown request does not wait for every due job. */
  shouldStop?: () => boolean;
}): Scheduler {
  const read = o.db.prepare('SELECT value FROM meta WHERE key = ?');
  const write = o.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const readNum = (key: string): number | undefined => {
    const v = (read.get(key) as { value: string | null } | undefined)?.value;
    const n = v == null ? NaN : Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const skippedOn = new Map<string, string>();
  let ended = read.get(ENDED_KEY) !== undefined;

  const byName = new Map(o.jobs.map((j) => [j.name, j]));
  const sequence = (): Job[] => {
    const names = ORDER.filter((n) => byName.has(n));
    // company list goes first, but only the very first time it ever runs
    if (byName.has('companyList') && readNum(lastKey('companyList')) === undefined) names.unshift('companyList');
    return names.map((n) => byName.get(n)!);
  };

  return {
    async tick() {
      if (ended) return 'ended';
      for (const job of sequence()) {
        if (o.shouldStop?.()) break;
        const last = readNum(lastKey(job.name));
        const at = o.now();
        if (last !== undefined && at - last < job.everySec) continue;
        if (!o.governor.allows(job.name)) {
          const day = new Date(at * 1000).toISOString().slice(0, 10);
          if (skippedOn.get(job.name) !== day) {
            skippedOn.set(job.name, day);
            o.log(`job ${job.name} skipped: daily budget`);
          }
          continue;
        }
        write.run(lastKey(job.name), String(at));
        const t0 = Date.now();
        try {
          await job.run(at);
          o.log(`job ${job.name} ok in ${Date.now() - t0}ms`);
        } catch (e) {
          if (e instanceof AccessEndedError) {
            if (read.get(ENDED_KEY) === undefined) write.run(ENDED_KEY, String(o.now()));
            o.log('recording ended: CoinGecko access refused');
            ended = true;
            return 'ended';
          }
          o.log(`job ${job.name} failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      return 'ok';
    },
  };
}

/** Clears the ended state so a restarted recorder tries CoinGecko again. Returns whether it was set. */
export function resumeRecording(db: Db): boolean {
  return db.prepare('DELETE FROM meta WHERE key = ?').run(ENDED_KEY).changes > 0;
}
