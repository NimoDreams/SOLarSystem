import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CgClient } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import * as ingest from '../src/ingest.js';
import { buildJobs, type Job } from '../src/jobs.js';

vi.mock('../src/ingest.js', async (orig) => {
  const actual = await orig<typeof import('../src/ingest.js')>();
  return { ...actual, ingestPools: vi.fn(actual.ingestPools), finishSweep: vi.fn(actual.finishSweep) };
});

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;

interface Spec {
  address: string;
  volume: number;
}
/** Builds a megafilter page body in the shape the parser reads. */
function body(specs: Spec[]): unknown {
  return {
    data: specs.map((s) => ({
      attributes: {
        address: s.address,
        pool_created_at: new Date((T - 600) * 1000).toISOString(),
        reserve_in_usd: '3000',
        volume_usd: { h24: String(s.volume) },
        base_token_price_usd: '0.5',
      },
      relationships: {
        base_token: { data: { id: `b-${s.address}`, type: 'token' } },
        quote_token: { data: { id: 'q', type: 'token' } },
        dex: { data: { id: 'pump-fun', type: 'dex' } },
      },
    })),
    included: [
      ...specs.map((s) => ({ id: `b-${s.address}`, type: 'token', attributes: { address: `M-${s.address}`, symbol: 'MEME', name: 'Meme' } })),
      { id: 'q', type: 'token', attributes: { address: 'QUOTE', symbol: 'TSLAx', name: 'Tesla' } },
    ],
  };
}

interface Fake {
  cg: CgClient;
  calls: string[];
  fail: Set<string>;
}
function fake(pages: (sort: string, page: number) => Spec[]): Fake {
  const calls: string[] = [];
  const fail = new Set<string>();
  const cg: CgClient = {
    async get(path, params) {
      const key = `${path}|${params?.sort}|${params?.page}`;
      calls.push(key);
      if (fail.has(key)) throw new Error('boom');
      if (path === '/onchain/pools/megafilter') return body(pages(String(params?.sort), Number(params?.page)));
      if (path === '/rwas/list') return [];
      if (path === '/rwas/markets') return [];
      throw new Error(`unexpected ${path}`);
    },
  };
  return { cg, calls, fail };
}
const pageCalls = (f: Fake, sort: string) => f.calls.filter((c) => c.includes(`|${sort}|`)).map((c) => Number(c.split('|')[2]));
const rows = (prefix: string, n: number, volume = 100): Spec[] => Array.from({ length: n }, (_, i) => ({ address: `${prefix}${i}`, volume }));
const job = (jobs: Job[], name: string): Job => jobs.find((j) => j.name === name)!;
const noSleep = async () => {};
const meta = (db: Db, k: string) => (db.prepare('select value from meta where key = ?').get(k) as { value: string } | undefined)?.value;

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  vi.mocked(ingest.ingestPools).mockClear();
  vi.mocked(ingest.finishSweep).mockClear();
});

describe('buildJobs', () => {
  it('declares the intervals', () => {
    const jobs = buildJobs(fake(() => []).cg, db, { sleep: noSleep });
    expect(Object.fromEntries(jobs.map((j) => [j.name, j.everySec]))).toEqual({
      newLaunches: 60, mostActive: 60, activeSweep: 1800, fullSweep: 43200, stockMarkets: 900, companyList: 86400,
    });
  });

  it('newLaunches fetches page 2 only when all 20 rows on page 1 were unknown pools', async () => {
    const f = fake((_s, page) => rows(`p${page}-`, 20));
    const jobs = buildJobs(f.cg, db, { sleep: noSleep });
    await job(jobs, 'newLaunches').run(T);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1, 2]);
    // page 1 is now all known, so a rerun stops after it
    f.calls.length = 0;
    await job(jobs, 'newLaunches').run(T + 60);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1]);
  });

  it('newLaunches stays on page 1 when any row was already known', async () => {
    const f = fake((_s, page) => (page === 1 ? rows('a', 20) : rows('b', 20)));
    const jobs = buildJobs(f.cg, db, { sleep: noSleep });
    await job(jobs, 'newLaunches').run(T); // pools a0..a19 now known
    const f2 = fake((_s, page) => (page === 1 ? [...rows('a', 19), { address: 'fresh', volume: 1 }] : rows('c', 20)));
    await job(buildJobs(f2.cg, db, { sleep: noSleep }), 'newLaunches').run(T + 60);
    expect(pageCalls(f2, 'pool_created_at_desc')).toEqual([1]);
  });

  it('mostActive reads volume-sorted pages 1 to 3 as partial ingests', async () => {
    const f = fake((_s, page) => rows(`v${page}-`, 5));
    await job(buildJobs(f.cg, db, { sleep: noSleep }), 'mostActive').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toEqual([1, 2, 3]);
    expect(vi.mocked(ingest.ingestPools).mock.calls.every((c) => c[2].sweep === 'partial')).toBe(true);
  });

  it('activeSweep stops after the first page whose last row has volume under 1, then zeroes unseen active pools', async () => {
    const seed = fake((_s, _p) => [{ address: 'OLD', volume: 500 }]);
    await job(buildJobs(seed.cg, db, { sleep: noSleep }), 'mostActive').run(T - 5000);
    expect(db.prepare("select volume_24h_usd v from pools where address = 'OLD'").get()).toEqual({ v: 500 });

    const f = fake((_s, page) => (page === 1 ? rows('x', 3, 400) : page === 2 ? [...rows('y', 2, 50), { address: 'z', volume: 0.5 }] : rows('never', 3)));
    await job(buildJobs(f.cg, db, { sleep: noSleep }), 'activeSweep').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toEqual([1, 2]);
    expect(db.prepare("select volume_24h_usd v from pools where address = 'OLD'").get()).toEqual({ v: 0 });
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ sweep: 'active', complete: true });
  });

  it('fullSweep stops at the first empty page', async () => {
    const f = fake((_s, page) => (page <= 3 ? rows(`f${page}-`, 4) : []));
    await job(buildJobs(f.cg, db, { sleep: noSleep }), 'fullSweep').run(T);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1, 2, 3, 4]);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ sweep: 'full', complete: true });
  });

  it('a page fetch that throws mid-sweep still finishes the sweep as incomplete and rethrows', async () => {
    const f = fake((_s, page) => rows(`m${page}-`, 3, 400));
    f.fail.add('/onchain/pools/megafilter|h24_volume_usd_desc|3');
    await expect(job(buildJobs(f.cg, db, { sleep: noSleep }), 'activeSweep').run(T)).rejects.toThrow('boom');
    const fin = vi.mocked(ingest.finishSweep).mock.calls;
    expect(fin).toHaveLength(1);
    expect(fin[0]![1]).toMatchObject({ sweep: 'active', complete: false });
    expect([...fin[0]![1].seen].sort()).toEqual(['m1-0', 'm1-1', 'm1-2', 'm2-0', 'm2-1', 'm2-2']);
  });

  it('hitting the page cap is an incomplete sweep', async () => {
    const f = fake((_s, page) => rows(`c${page}-`, 1, 400));
    await job(buildJobs(f.cg, db, { sleep: noSleep }), 'activeSweep').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toHaveLength(400);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ complete: false });
  });

  it('passes the same sweepStartedAt to every page and the finish, and distinct starts to consecutive sweeps', async () => {
    const f = fake((_s, page) => (page <= 2 ? rows(`s${page}-`, 2) : []));
    const jobs = buildJobs(f.cg, db, { sleep: noSleep });
    await job(jobs, 'fullSweep').run(T);
    const first = [...vi.mocked(ingest.ingestPools).mock.calls.map((c) => c[2].sweepStartedAt), vi.mocked(ingest.finishSweep).mock.calls[0]![1].sweepStartedAt];
    expect(first.length).toBe(4);
    expect(new Set(first)).toEqual(new Set([T]));
    vi.mocked(ingest.ingestPools).mockClear();
    vi.mocked(ingest.finishSweep).mockClear();
    await job(jobs, 'activeSweep').run(T); // same second as the previous sweep
    const second = vi.mocked(ingest.finishSweep).mock.calls[0]![1].sweepStartedAt;
    expect(second).toBe(T + 1);
    expect(vi.mocked(ingest.ingestPools).mock.calls.every((c) => c[2].sweepStartedAt === T + 1)).toBe(true);
  });

  it('pauses 150 ms between sweep pages through the injected sleep', async () => {
    const sleeps: number[] = [];
    const f = fake((_s, page) => (page <= 3 ? rows(`d${page}-`, 2) : []));
    await job(buildJobs(f.cg, db, { sleep: async (ms) => void sleeps.push(ms) }), 'fullSweep').run(T);
    expect(sleeps).toEqual([150, 150, 150]);
  });

  it('companyList is a full refresh only when the last full one is over 7 days old', async () => {
    const f = fake(() => []);
    const jobs = buildJobs(f.cg, db, { sleep: noSleep });
    await job(jobs, 'companyList').run(T);
    expect(meta(db, 'companyList:last_full')).toBe(String(T));
    await job(jobs, 'companyList').run(T + 86400);
    expect(meta(db, 'companyList:last_full')).toBe(String(T));
    await job(jobs, 'companyList').run(T + 7 * 86400 + 1);
    expect(meta(db, 'companyList:last_full')).toBe(String(T + 7 * 86400 + 1));
  });
});
