import { AbortedError } from './aborted.js';
import { AccessEndedError } from './cg.js';
import type { Db } from './db.js';
import type { Governor, JobName } from './governor.js';
import type { Job } from './jobs.js';
import { deleteMeta, getMeta, setMeta } from './meta.js';

const ORDER: JobName[] = ['newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep', 'companyList'];
const ENDED_KEY = 'recording_ended_at';
const REFUSED_KEY = 'access_refused_since';
const PROBE_KEY = 'access_probe_last';
/** Start time of the last successful run; failures never touch it. */
const lastKey = (name: string): string => `job:${name}:last`;
const failuresKey = (name: string): string => `job:${name}:failures`;
const retryKey = (name: string): string => `job:${name}:retry_at`;
/** Set while a job runs; still set at start means the process died mid-job. */
const runningKey = (name: string): string => `job:${name}:running`;

/** First retry delay after a failure; it doubles with each consecutive failure, up to the job's own interval. */
const RETRY_BASE_SEC = 300;
const PROBE_EVERY_SEC = 600;
const ENDED_PROBE_EVERY_SEC = 3600;
/** Refusal this long without a break means CoinGecko access has ended. */
const ENDED_AFTER_SEC = 3600;

export type TickResult = 'ok' | 'probing' | 'ended';
export interface Scheduler {
  tick(): Promise<TickResult>;
}

export function createScheduler(o: {
  jobs: Job[];
  governor: Governor;
  db: Db;
  now: () => number;
  log: (l: string) => void;
  /** One raw API call made while access is refused; resolving means access is back. */
  probe: (signal?: AbortSignal) => Promise<void>;
  /** Aborting stops the running job and the tick; the job is retried on the next start. */
  signal?: AbortSignal;
}): Scheduler {
  const skippedOn = new Map<string, string>();
  const byName = new Map(o.jobs.map((j) => [j.name, j]));
  const everySec = (j: Job): number => (typeof j.everySec === 'function' ? j.everySec() : j.everySec);
  const refusedSince = (): number | undefined => getMeta(o.db, REFUSED_KEY) ?? getMeta(o.db, ENDED_KEY);
  const state = (): TickResult => (getMeta(o.db, ENDED_KEY) !== undefined ? 'ended' : refusedSince() !== undefined ? 'probing' : 'ok');

  const start = state();
  if (start !== 'ok') o.log(`starting in state ${start}: CoinGecko access was refused, probing`);

  function recordFailure(name: string, every: number, at: number): void {
    // retry after 5, 10, 20 ... minutes, never later than the job's own interval
    const failures = (getMeta(o.db, failuresKey(name)) ?? 0) + 1;
    setMeta(o.db, failuresKey(name), failures);
    setMeta(o.db, retryKey(name), at + Math.min(every, RETRY_BASE_SEC * 2 ** Math.min(failures - 1, 20)));
  }

  // A running key still set means the process died mid-job; one for a job no longer in the list is just dropped.
  const runningKeys = o.db.prepare("SELECT key FROM meta WHERE key LIKE 'job:%:running'").all() as Array<{ key: string }>;
  for (const { key } of runningKeys) {
    const job = byName.get(key.slice('job:'.length, -':running'.length) as JobName);
    deleteMeta(o.db, key);
    if (!job) continue;
    recordFailure(job.name, everySec(job), o.now());
    o.log(`job ${job.name} was interrupted: backing off`);
  }

  const sequence = (): Job[] => {
    const names = ORDER.filter((n) => byName.has(n));
    // company list goes first, but only the very first time it ever runs
    if (byName.has('companyList') && getMeta(o.db, lastKey('companyList')) === undefined) names.unshift('companyList');
    return names.map((n) => byName.get(n)!);
  };

  function refused(at: number): TickResult {
    if (getMeta(o.db, REFUSED_KEY) === undefined) setMeta(o.db, REFUSED_KEY, getMeta(o.db, ENDED_KEY) ?? at);
    setMeta(o.db, PROBE_KEY, at);
    o.log('access refused: probing');
    return state();
  }

  function markSuccess(name: string, at: number): void {
    setMeta(o.db, lastKey(name), at);
    deleteMeta(o.db, retryKey(name));
    deleteMeta(o.db, failuresKey(name));
  }

  /**
   * While access is refused the only call is the probe, every 10 minutes (hourly once ended). Only a resolved probe
   * leaves the state and only a refused one can end the recording; an inconclusive one moves nothing but its time.
   */
  async function probe(): Promise<TickResult> {
    const at = o.now();
    const since = refusedSince()!;
    const ended = getMeta(o.db, ENDED_KEY) !== undefined;
    const last = getMeta(o.db, PROBE_KEY);
    if (last !== undefined && at - last < (ended ? ENDED_PROBE_EVERY_SEC : PROBE_EVERY_SEC)) return state();
    try {
      await o.probe(o.signal);
    } catch (e) {
      // a probe stopped by shutdown never happened
      if (e instanceof AbortedError) return state();
      setMeta(o.db, PROBE_KEY, at);
      if (e instanceof AccessEndedError) {
        // only a refusal that has lasted this long ends the recording
        if (!ended && at - since >= ENDED_AFTER_SEC) {
          setMeta(o.db, ENDED_KEY, since);
          o.log('recording ended: CoinGecko access refused');
        }
      } else {
        o.log(`probe inconclusive: ${e instanceof Error ? e.message : String(e)}`);
      }
      return state();
    }
    deleteMeta(o.db, REFUSED_KEY);
    deleteMeta(o.db, ENDED_KEY);
    deleteMeta(o.db, PROBE_KEY);
    o.log('access restored');
    return 'ok';
  }

  return {
    async tick() {
      if (refusedSince() !== undefined) return probe();
      for (const job of sequence()) {
        if (o.signal?.aborted) break;
        const last = getMeta(o.db, lastKey(job.name));
        const retryAt = getMeta(o.db, retryKey(job.name));
        const at = o.now();
        const every = everySec(job);
        const due = retryAt !== undefined ? at >= retryAt : last === undefined || at - last >= every;
        if (!due) continue;
        if (!o.governor.allows(job.name)) {
          const day = new Date(at * 1000).toISOString().slice(0, 10);
          if (skippedOn.get(job.name) !== day) {
            skippedOn.set(job.name, day);
            o.log(`job ${job.name} skipped: daily budget`);
          }
          continue;
        }
        const t0 = Date.now();
        setMeta(o.db, runningKey(job.name), at);
        try {
          await job.run(at, o.signal);
          markSuccess(job.name, at);
          o.log(`job ${job.name} ok in ${Date.now() - t0}ms`);
        } catch (e) {
          if (e instanceof AbortedError) {
            o.log(`job ${job.name} aborted`);
            break;
          }
          if (e instanceof AccessEndedError) return refused(o.now());
          recordFailure(job.name, every, o.now());
          o.log(`job ${job.name} failed: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
          deleteMeta(o.db, runningKey(job.name));
        }
      }
      return 'ok';
    },
  };
}

/** Clears the refused state so a restarted recorder tries CoinGecko again. Returns whether it was set. */
export function resumeRecording(db: Db): boolean {
  const had = deleteMeta(db, ENDED_KEY);
  const refused = deleteMeta(db, REFUSED_KEY);
  deleteMeta(db, PROBE_KEY);
  return had || refused;
}
