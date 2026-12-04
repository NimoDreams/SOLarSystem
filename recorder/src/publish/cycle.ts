import { CACHE_SECONDS, keys, type MetaFile } from '@solarsystem/shared';
import type { Db } from '../db.js';
import { buildArrivals, buildMeta, buildPlanets, buildSystem, buildTables, contentHash, encode, type PlanetNorm } from './build.js';
import { describeError } from './errors.js';
import type { Heartbeat } from './heartbeat.js';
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
  /** Seconds between table rebuilds; default 1800. */
  tablesEverySec?: number;
}): Publisher {
  const tablesEvery = o.tablesEverySec ?? 1800;
  /** The hash of the bytes last put successfully, per key. */
  const putHashes = new Map<string, string>();
  let tables: MetaFile['files']['tables'] = null;
  let lastTablesAt: number | null = null;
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
    const meta = buildMeta(s, { system, arrivals, planets, tables });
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
