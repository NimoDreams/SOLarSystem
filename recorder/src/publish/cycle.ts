import { gzipSync } from 'node:zlib';
import { CACHE_SECONDS, SCHEDULE, keys, type MetaFile } from '@solarsystem/shared';
import type { Db } from '../db.js';
import { buildArrivals, buildMeta, buildMoons, buildPlanets, buildSystem, buildTables, contentHash, encode, type PlanetNorm } from './build.js';
import { describeError, failureStreak } from './errors.js';
import type { Heartbeat } from './heartbeat.js';
import { buildReplayState } from './replay.js';
import type { SampleStore } from './samples.js';
import type { Sink } from './sink.js';
import { takeSnapshot } from './snapshot.js';

export interface Publisher {
  cycle(now: number): Promise<{ written: string[]; skipped: number }>;
}

export function createPublisher(o: {
  db: Db;
  samples: SampleStore;
  sink: Sink;
  heartbeat: Heartbeat;
  log: (line: string) => void;
  /** Seconds between table rebuilds; default SCHEDULE.tablesSec. */
  tablesEverySec?: number;
  /** Seconds between replay state rebuilds; default SCHEDULE.replaySec. */
  replayEverySec?: number;
}): Publisher {
  const tablesEvery = o.tablesEverySec ?? SCHEDULE.tablesSec;
  const replayEvery = o.replayEverySec ?? SCHEDULE.replaySec;
  /** The hash of the bytes last put successfully, per key. */
  const putHashes = new Map<string, string>();
  let tables: MetaFile['files']['tables'] = null;
  let lastTablesAt: number | null = null;
  /** The last replay state file put successfully; null before the first. */
  let replay: MetaFile['files']['replay'] = null;
  /** When a replay build was last tried, whether it succeeded or not. */
  let lastReplayAt: number | null = null;
  let prev: { apiCallsTotal: number; lastRecordedAt: number | null } | null = null;
  let lastChangeAt: number | null = null;

  /** A failed put says which file and what kind of failure, never the SDK's message (it holds account and bucket names). */
  async function putFile(key: string, bytes: Buffer, cache: number): Promise<void> {
    try {
      await o.sink.put(key, bytes, cache);
    } catch (e) {
      throw new Error(`put ${key}: ${describeError(e)}`);
    }
  }

  async function run(now: number): Promise<{ written: string[]; skipped: number }> {
    const s = takeSnapshot(o.db, now);
    if (prev === null || prev.apiCallsTotal !== s.apiCallsTotal || prev.lastRecordedAt !== s.lastRecordedAt) lastChangeAt = now;
    prev = { apiCallsTotal: s.apiCallsTotal, lastRecordedAt: s.lastRecordedAt };

    // The sample store is a nicety (history for "usual activity"): its failure never stops publishing.
    if (s.memecoins.length > 0) {
      try {
        o.samples.record(s);
      } catch (e) {
        o.log(`could not record a planet sample: ${describeError(e)}`);
      }
    }
    let norms = new Map<string, PlanetNorm>();
    try {
      norms = o.samples.norms(now);
    } catch (e) {
      o.log(`could not read planet history, publishing without it: ${describeError(e)}`);
    }

    const written: string[] = [];
    let skipped = 0;
    const put = async (key: string, bytes: Buffer, cache: number): Promise<string> => {
      const hash = contentHash(bytes);
      if (putHashes.get(key) === hash) {
        skipped++;
        return hash;
      }
      await putFile(key, bytes, cache);
      putHashes.set(key, hash);
      written.push(key);
      return hash;
    };

    const system = await put(keys.system, encode(buildSystem(s, norms)), CACHE_SECONDS.system);
    const arrivals = await put(keys.arrivals, encode(buildArrivals(s)), CACHE_SECONDS.arrivals);
    const planets: Record<string, string> = {};
    for (const [id, file] of buildPlanets(s)) planets[id] = await put(keys.planet(id), encode(file), CACHE_SECONDS.planet);

    const moons = await put(keys.moons, encode(buildMoons(s)), CACHE_SECONDS.moons);

    // Replay is a nicety: nothing in this block may stop publishing. A failure keeps the last good file named
    // and is retried after replayEvery, not every minute.
    if (lastReplayAt === null || now - lastReplayAt >= replayEvery) {
      lastReplayAt = now;
      try {
        const started = Date.now();
        const state = buildReplayState(o.db, now);
        const bytes = encode(state);
        const ms = Date.now() - started;
        const hash = await put(keys.replayState, bytes, CACHE_SECONDS.replay);
        replay = { state: hash, builtAt: now };
        const steps = state.coins.reduce((n, c) => n + c[3].length / 2, 0);
        o.log(`replay state: ${state.coins.length} coins, ${steps} steps, ${gzipSync(bytes).length} bytes gzipped, ${ms} ms`);
      } catch (e) {
        o.log(`replay state failed: ${describeError(e)}`);
      }
    }

    if (lastTablesAt === null || now - lastTablesAt >= tablesEvery) {
      const chunks = buildTables(s, now);
      for (const chunk of chunks) {
        // chunks are never "unchanged": a new version has new paths
        await putFile(keys.table(now, chunk.chunk), encode(chunk), CACHE_SECONDS.table);
        written.push(keys.table(now, chunk.chunk));
      }
      tables = { version: now, chunks: chunks.length };
      lastTablesAt = now;
    }

    // Last, and always: it never names a file that is not already in place.
    const meta = buildMeta(s, { system, arrivals, moons, planets, tables, replay });
    await putFile(keys.meta, encode(meta), CACHE_SECONDS.meta);
    written.push(keys.meta);
    return { written, skipped };
  }

  return {
    async cycle(now) {
      const started = Date.now();
      let result: { written: string[]; skipped: number };
      try {
        result = await run(now);
      } catch (e) {
        await report(0, now);
        throw e;
      }
      o.log(`published ${result.written.length} files, ${result.skipped} unchanged, ${Date.now() - started} ms`);
      await report(1, now);
      return result;
    },
  };

  async function report(publishedOk: 0 | 1, now: number): Promise<void> {
    try {
      await o.heartbeat.report({ publishedOk, recorderIdleSec: lastChangeAt === null ? 0 : Math.max(0, now - lastChangeAt) });
    } catch (e) {
      o.log(`heartbeat failed: ${describeError(e)}`);
    }
  }
}

/**
 * The publisher's loop: one cycle every `intervalMs` until a stop is asked for. Returns the exit code:
 * 1 after `maxFailed` failed cycles in a row (systemd then restarts the unit, which gives the next cycle a
 * fresh database handle and credentials), 0 when stopped. A failure that arrives with a stop already
 * requested is the stop's doing (the sink refuses puts then), so it is not logged and never counts as the last straw.
 */
export async function runCycles(o: {
  publisher: Publisher;
  signal: AbortSignal;
  now: () => number;
  log: (line: string) => void;
  intervalMs: number;
  maxFailed: number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}): Promise<number> {
  const streak = failureStreak(o.maxFailed);
  while (!o.signal.aborted) {
    const started = Date.now();
    try {
      await o.publisher.cycle(o.now());
      streak.ok();
    } catch (e) {
      if (!o.signal.aborted) {
        o.log(`publish cycle failed: ${describeError(e)}`);
        if (streak.fail()) {
          o.log(`${o.maxFailed} publish cycles failed in a row, exiting so that systemd restarts the publisher`);
          return 1;
        }
      }
    }
    await o.sleep(Math.max(0, started + o.intervalMs - Date.now()), o.signal);
  }
  return 0;
}
