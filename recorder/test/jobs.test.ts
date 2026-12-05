import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, type CgClient } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import * as ingest from '../src/ingest.js';
import { buildJobs, buildProbe, sweepInterval, type Job } from '../src/jobs.js';
import { SCHEDULE } from '@solarsystem/shared';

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
  raw: Map<string, unknown>;
  onGet?: (key: string) => void;
}
function fake(pages: (sort: string, page: number) => Spec[]): Fake {
  const calls: string[] = [];
  const fail = new Set<string>();
  const raw = new Map<string, unknown>();
  const self: { onGet?: (key: string) => void } = {};
  const cg: CgClient = {
    async get(path, params) {
      const key = `${path}|${params?.sort}|${params?.page}`;
      calls.push(key);
      self.onGet?.(key);
      if (fail.has(key)) throw new Error('boom');
      if (raw.has(key)) return raw.get(key);
      if (path === '/onchain/pools/megafilter') return body(pages(String(params?.sort), Number(params?.page)));
      if (path === '/rwas/list') return [];
      if (path === '/rwas/markets') return [];
      throw new Error(`unexpected ${path}`);
    },
  };
  return Object.assign(self, { cg, calls, fail, raw }) as Fake;
}
const pageCalls = (f: Fake, sort: string) => f.calls.filter((c) => c.includes(`|${sort}|`)).map((c) => Number(c.split('|')[2]));
const rows = (prefix: string, n: number, volume = 100): Spec[] => Array.from({ length: n }, (_, i) => ({ address: `${prefix}${i}`, volume }));
const job = (jobs: Job[], name: string): Job => jobs.find((j) => j.name === name)!;
const noSleep = async () => {};
let clockT = T;
const o = { sleep: noSleep, now: () => clockT };
const meta = (db: Db, k: string) => (db.prepare('select value from meta where key = ?').get(k) as { value: string } | undefined)?.value;

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  clockT = T;
  vi.mocked(ingest.ingestPools).mockClear();
  vi.mocked(ingest.finishSweep).mockClear();
});

describe('buildJobs', () => {
  it('declares the intervals', () => {
    const jobs = buildJobs(fake(() => []).cg, db, o);
    expect(Object.fromEntries(jobs.map((j) => [j.name, typeof j.everySec === 'function' ? j.everySec() : j.everySec]))).toEqual({
      newLaunches: 60, mostActive: 60, activeSweep: 1800, fullSweep: 43200, stockMarkets: 900, companyList: 86400, stockTokensPlanets: 900, stockTokensStars: 21600, tokenDetails: 600, wideActive: 7200,
    });
    expect(jobs.map((j) => j.name)).toHaveLength(10);
  });

  it('buildJobs returns ten jobs; most active reads 2 pages; wideActive runs every SCHEDULE.wideActiveSec, last', async () => {
    const jobs = buildJobs(fake(() => []).cg, db, o);
    expect(jobs).toHaveLength(10);
    expect(jobs.at(-1)!.name).toBe('wideActive');
    expect(job(jobs, 'wideActive').everySec).toBe(SCHEDULE.wideActiveSec);
    const f = fake((_s, page) => rows(`w${page}-`, 20));
    await job(buildJobs(f.cg, db, o), 'mostActive').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toEqual([1, 2]);
  });

  it('the wideActive job reads the token pools of each target and records the pages of a complete pass', async () => {
    const s = 'Sk'.padEnd(40, 'k');
    db.prepare("insert into company_tokens (mint, company_id, symbol) values (?, 'c', 'SK')").run(s);
    db.prepare('insert into stock_tokens (mint, liquidity_usd, fetched_at) values (?, 10, 1)').run(s);
    const paths: string[] = [];
    const logs: string[] = [];
    const cg: CgClient = { async get(path) { paths.push(path); return { data: [] }; } };
    await job(buildJobs(cg, db, { ...o, log: (l) => logs.push(l) }), 'wideActive').run(T);
    expect(paths).toEqual([`/onchain/networks/solana/tokens/${s}/pools`]);
    expect(meta(db, 'job:wideActive:pages')).toBe('1');
    expect(meta(db, 'wideActive:prev_complete_start')).toBe(String(T));
    expect(logs).toEqual(['wideActive: hot 0/0, cold 1/1, 1 of 1 tokens read to their end, 1 pages, 0 pools, 0 refresh calls, complete']);
  });

  it('the stock token jobs read the planets\' and the stars\' mints, and stop when aborted', async () => {
    const m = (c: string): string => `Xs${c}`.padEnd(40, 'k');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run(m('a'), 'planet');
    db.prepare('insert into company_tokens (mint, company_id) values (?, ?)').run(m('b'), 'star');
    db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values ('x', 'planet', 'dust', 1)").run();
    const paths: string[] = [];
    const cg: CgClient = { async get(path) { paths.push(path); return { data: [] }; } };
    const jobs = buildJobs(cg, db, o);
    await job(jobs, 'stockTokensPlanets').run(T);
    await job(jobs, 'stockTokensStars').run(T);
    expect(paths).toEqual([`/onchain/networks/solana/tokens/multi/${m('a')}`, `/onchain/networks/solana/tokens/multi/${m('b')}`]);
    const ac = new AbortController();
    ac.abort();
    await expect(job(jobs, 'stockTokensStars').run(T, ac.signal)).rejects.toThrow(AbortedError);
    expect(paths).toHaveLength(2);
  });

  it('the token details job reads one token and one pool, and stops when aborted', async () => {
    const m = 'Mm'.padEnd(40, 'k');
    const p = 'Pp'.padEnd(40, 'k');
    db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values (?, 'c', 'asteroid', 1)").run(m);
    db.prepare('insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at) values (?, ?, ?, 1, 1)').run(p, m, 'unlisted-quote');
    db.prepare("update memecoins set company_id = 'unlisted:unlisted-quote'").run();
    const paths: string[] = [];
    const cg: CgClient = { async get(path) { paths.push(path); return path.endsWith('/info') ? { data: { attributes: {} } } : { data: [] }; } };
    const jobs = buildJobs(cg, db, o);
    await job(jobs, 'tokenDetails').run(T);
    expect(paths).toEqual([`/onchain/networks/solana/tokens/${m}/info`, `/onchain/networks/solana/pools/multi/${p}`]);
    expect(db.prepare('select count(*) as n from token_details').get()).toEqual({ n: 1 });
    const ac = new AbortController();
    ac.abort();
    await expect(job(jobs, 'tokenDetails').run(T + 1, ac.signal)).rejects.toThrow(AbortedError);
  });

  it('newLaunches fetches page 2 only when all 20 rows on page 1 were unknown pools', async () => {
    const f = fake((_s, page) => rows(`p${page}-`, 20));
    const jobs = buildJobs(f.cg, db, o);
    await job(jobs, 'newLaunches').run(T);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1, 2]);
    // page 1 is now all known, so a rerun stops after it
    f.calls.length = 0;
    await job(jobs, 'newLaunches').run(T + 60);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1]);
  });

  it('newLaunches stays on page 1 when any row was already known', async () => {
    const f = fake((_s, page) => (page === 1 ? rows('a', 20) : rows('b', 20)));
    const jobs = buildJobs(f.cg, db, o);
    await job(jobs, 'newLaunches').run(T); // pools a0..a19 now known
    const f2 = fake((_s, page) => (page === 1 ? [...rows('a', 19), { address: 'fresh', volume: 1 }] : rows('c', 20)));
    await job(buildJobs(f2.cg, db, o), 'newLaunches').run(T + 60);
    expect(pageCalls(f2, 'pool_created_at_desc')).toEqual([1]);
  });

  it('newLaunches stops after a page made only of pools that cannot be memecoins: a skipped row is neither new nor known', async () => {
    const ins = db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values (?, 'nvidia', 't', 'X')");
    for (let i = 0; i < 20; i++) ins.run(`M-s${i}`);
    const f = fake((_s, page) => (page === 1 ? rows('s', 20) : rows('n', 20)));
    const jobs = buildJobs(f.cg, db, o);
    await job(jobs, 'newLaunches').run(T);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1]);
    // and again: the skipped rows are never stored, yet they never count as new
    f.calls.length = 0;
    await job(jobs, 'newLaunches').run(T + 60);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1]);
    expect((db.prepare('select count(*) n from pools').get() as { n: number }).n).toBe(0);
  });

  it('newLaunches judges "all new" on the rows that can be memecoins', async () => {
    const ins = db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values (?, 'nvidia', 't', 'X')");
    for (let i = 0; i < 5; i++) ins.run(`M-s${i}`);
    const f = fake((_s, page) => (page === 1 ? [...rows('s', 5), ...rows('u', 15)] : rows('n', 20)));
    await job(buildJobs(f.cg, db, o), 'newLaunches').run(T);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1, 2]);
  });

  it('mostActive reads volume-sorted pages 1 to 2 as partial ingests', async () => {
    const f = fake((_s, page) => rows(`v${page}-`, 5));
    await job(buildJobs(f.cg, db, o), 'mostActive').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toEqual([1, 2]);
    expect(vi.mocked(ingest.ingestPools).mock.calls.every((c) => c[2].sweep === 'partial')).toBe(true);
  });

  it('activeSweep stops after the first page whose last row has volume under 1', async () => {
    const f = fake((_s, page) => (page === 1 ? rows('x', 3, 400) : page === 2 ? [...rows('y', 2, 50), { address: 'z', volume: 0.5 }] : rows('never', 3)));
    await job(buildJobs(f.cg, db, o), 'activeSweep').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toEqual([1, 2]);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ sweep: 'active', complete: true });
  });

  it('a null volume on the last row does not end an active sweep', async () => {
    const f = fake((_s, page) => (page <= 2 ? rows(`n${page}-`, 2, 400) : rows('end', 1, 0.5)));
    f.raw.set('/onchain/pools/megafilter|h24_volume_usd_desc|1', { ...(body(rows('n1-', 2, 400)) as object), data: (body(rows('n1-', 2, 400)) as any).data.map((d: any) => ({ ...d, attributes: { ...d.attributes, volume_usd: { h24: null } } })) });
    await job(buildJobs(f.cg, db, o), 'activeSweep').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toEqual([1, 2, 3]);
  });

  it('a body without a data array fails the sweep as incomplete and zeroes nothing', async () => {
    // two complete sweeps first, so zeroing is armed
    const seed = fake((_s, page) => (page === 1 ? [{ address: 'OLD', volume: 500 }, { address: 'low', volume: 0.5 }] : []));
    await job(buildJobs(seed.cg, db, o), 'mostActive').run(T - 9000);
    await job(buildJobs(seed.cg, db, o), 'activeSweep').run(T - 5000);
    vi.mocked(ingest.finishSweep).mockClear();
    const f = fake(() => rows('q', 3, 400));
    f.raw.set('/onchain/pools/megafilter|h24_volume_usd_desc|2', { error: 'rate limited' });
    clockT = T;
    await expect(job(buildJobs(f.cg, db, o), 'activeSweep').run(T)).rejects.toThrow(/page 2 has no data array/);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ complete: false });
    expect(db.prepare("select volume_24h_usd v from pools where address = 'OLD'").get()).toEqual({ v: 500 });
    expect(meta(db, 'job:activeSweep:incomplete')).toBe('1');
  });

  it('a page of 20 raw rows that all fail to parse is an incomplete sweep, an empty data array is the end', async () => {
    const f = fake(() => rows('q', 3, 400));
    f.raw.set('/onchain/pools/megafilter|pool_created_at_desc|1', { data: Array.from({ length: 20 }, () => ({})) });
    await expect(job(buildJobs(f.cg, db, o), 'fullSweep').run(T)).rejects.toThrow(/no parseable rows/);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ complete: false });
    const g = fake(() => []);
    g.raw.set('/onchain/pools/megafilter|pool_created_at_desc|1', { data: [] });
    await job(buildJobs(g.cg, db, o), 'fullSweep').run(T + 100);
    expect(vi.mocked(ingest.finishSweep).mock.calls[1]![1]).toMatchObject({ complete: true });
  });

  it('active sweep zeroing: the first complete sweep zeroes nothing, a pool missed by two sweeps is zeroed, a refreshed one is not', async () => {
    const seed = fake(() => [{ address: 'OLD', volume: 500 }, { address: 'KEEP', volume: 500 }]);
    await job(buildJobs(seed.cg, db, o), 'mostActive').run(T - 5000);
    const vol = (a: string) => (db.prepare('select volume_24h_usd v from pools where address = ?').get(a) as { v: number }).v;
    const sweepOnly = fake((_s, page) => (page === 1 ? [{ address: 'x', volume: 300 }, { address: 'z', volume: 0.5 }] : []));
    clockT = T;
    await job(buildJobs(sweepOnly.cg, db, o), 'activeSweep').run(T); // A
    expect(vol('OLD')).toBe(500);
    // KEEP is refreshed by a partial ingest after A began
    clockT = T + 100;
    const keep = fake(() => [{ address: 'KEEP', volume: 500 }]);
    await job(buildJobs(keep.cg, db, o), 'mostActive').run(T + 100);
    clockT = T + 2000;
    await job(buildJobs(sweepOnly.cg, db, o), 'activeSweep').run(T + 2000); // B
    expect(vol('OLD')).toBe(0);
    expect(vol('KEEP')).toBe(500);
  });

  it('fullSweep stops at the first empty page', async () => {
    const f = fake((_s, page) => (page <= 3 ? rows(`f${page}-`, 4) : []));
    await job(buildJobs(f.cg, db, o), 'fullSweep').run(T);
    expect(pageCalls(f, 'pool_created_at_desc')).toEqual([1, 2, 3, 4]);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ sweep: 'full', complete: true });
  });

  it('a page fetch that throws mid-sweep still finishes the sweep as incomplete and rethrows', async () => {
    const f = fake((_s, page) => rows(`m${page}-`, 3, 400));
    f.fail.add('/onchain/pools/megafilter|h24_volume_usd_desc|3');
    await expect(job(buildJobs(f.cg, db, o), 'activeSweep').run(T)).rejects.toThrow('boom');
    const fin = vi.mocked(ingest.finishSweep).mock.calls;
    expect(fin).toHaveLength(1);
    expect(fin[0]![1]).toMatchObject({ sweep: 'active', complete: false });
    expect([...fin[0]![1].seen].sort()).toEqual(['m1-0', 'm1-1', 'm1-2', 'm2-0', 'm2-1', 'm2-2']);
  });

  it('hitting the page cap is an incomplete sweep', async () => {
    const f = fake((_s, page) => rows(`c${page}-`, 1, 400));
    await job(buildJobs(f.cg, db, o), 'activeSweep').run(T);
    expect(pageCalls(f, 'h24_volume_usd_desc')).toHaveLength(400);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ complete: false });
    expect(meta(db, 'job:activeSweep:incomplete')).toBe('1');
    expect(meta(db, 'job:activeSweep:pages')).toBeUndefined();
  });

  it('gives every page a fresh now while sweepStartedAt stays constant', async () => {
    const f = fake((_s, page) => (page <= 2 ? rows(`s${page}-`, 2) : []));
    let tick = T;
    const jobs = buildJobs(f.cg, db, { sleep: noSleep, now: () => (tick += 10) });
    await job(jobs, 'fullSweep').run(T);
    const calls = vi.mocked(ingest.ingestPools).mock.calls;
    expect(calls.map((c) => c[2].sweepStartedAt)).toEqual([T, T]);
    expect(calls.map((c) => c[2].now)).toEqual([T + 10, T + 20]);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ sweepStartedAt: T, now: T + 30 });
  });

  it('an abort during a sweep finishes it as incomplete and throws AbortedError without counting a failure', async () => {
    const ac = new AbortController();
    const f = fake((_s, page) => rows(`a${page}-`, 2, 400));
    f.onGet = (key) => { if (key.endsWith('|2')) ac.abort(); };
    await expect(job(buildJobs(f.cg, db, o), 'activeSweep').run(T, ac.signal)).rejects.toBeInstanceOf(AbortedError);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ complete: false });
    expect(pageCalls(f, 'h24_volume_usd_desc')).toEqual([1, 2]);
    expect(meta(db, 'job:activeSweep:incomplete')).toBeUndefined();
  });

  it('an AccessEndedError in the middle of a sweep still finishes it as incomplete', async () => {
    const f = fake((_s, page) => rows(`e${page}-`, 2, 400));
    f.onGet = (key) => { if (key.endsWith('|2')) throw new AccessEndedError('refused'); };
    await expect(job(buildJobs(f.cg, db, o), 'fullSweep').run(T)).rejects.toBeInstanceOf(AccessEndedError);
    expect(vi.mocked(ingest.finishSweep).mock.calls[0]![1]).toMatchObject({ sweep: 'full', complete: false });
  });

  it('a failed sweep counts up, a complete one resets and records its page count', async () => {
    const f = fake((_s, page) => (page === 1 ? rows('i', 2, 400) : []));
    f.fail.add('/onchain/pools/megafilter|h24_volume_usd_desc|1');
    const jobs = buildJobs(f.cg, db, o);
    await expect(job(jobs, 'activeSweep').run(T)).rejects.toThrow('boom');
    await expect(job(jobs, 'activeSweep').run(T + 1)).rejects.toThrow('boom');
    expect(meta(db, 'job:activeSweep:incomplete')).toBe('2');
    f.fail.clear();
    await job(jobs, 'activeSweep').run(T + 2);
    expect(meta(db, 'job:activeSweep:incomplete')).toBe('0');
    expect(meta(db, 'job:activeSweep:pages')).toBe('2');
  });

  it('lengthens the sweep intervals with the page count of the last complete run', () => {
    const interval = (name: 'activeSweep' | 'fullSweep', pages: number | undefined) => sweepInterval(name, pages, 22000);
    expect(interval('activeSweep', undefined)).toBe(1800);
    expect(interval('activeSweep', 100)).toBe(1800);
    expect(interval('activeSweep', 300)).toBe(2619);
    expect(interval('fullSweep', 1000)).toBe(43200);
    expect(interval('fullSweep', 2000)).toBe(65455);
    const logs: string[] = [];
    const jobs = buildJobs(fake(() => []).cg, db, { ...o, dailyCap: 22000, log: (l) => logs.push(l) });
    const every = (n: string) => (job(jobs, n).everySec as () => number)();
    expect(every('activeSweep')).toBe(1800);
    db.prepare("insert into meta (key, value) values ('job:activeSweep:pages', '300')").run();
    expect(every('activeSweep')).toBe(2619);
  });

  it('logs when a completed sweep ends up with an interval above its minimum', async () => {
    const logs: string[] = [];
    const f = fake((_s, page) => (page <= 300 ? rows(`l${page}-`, 1, 400) : []));
    await job(buildJobs(f.cg, db, { ...o, log: (l) => logs.push(l) }), 'fullSweep').run(T);
    expect(logs).toEqual([]); // 300 full-sweep pages stay under the minimum interval
    const g = fake((_s, page) => (page <= 300 ? rows(`m${page}-`, 1, 400) : rows('end', 1, 0.5)));
    await job(buildJobs(g.cg, db, { ...o, log: (l) => logs.push(l) }), 'activeSweep').run(T + 5);
    expect(logs).toEqual([`activeSweep interval lengthened to ${sweepInterval('activeSweep', 301, 22000)}s (301 pages)`]);
    // an unchanged value is not logged again
    const jobs = buildJobs(g.cg, db, { ...o, log: (l) => logs.push(l) });
    await job(jobs, 'activeSweep').run(T + 10);
    await job(jobs, 'activeSweep').run(T + 20);
    expect(logs).toHaveLength(2);
  });

  it('pauses 150 ms between sweep pages through the injected sleep', async () => {
    const sleeps: number[] = [];
    const f = fake((_s, page) => (page <= 3 ? rows(`d${page}-`, 2) : []));
    await job(buildJobs(f.cg, db, { sleep: async (ms) => void sleeps.push(ms) }), 'fullSweep').run(T);
    expect(sleeps).toEqual([150, 150, 150]);
  });

  it('companyList is a full refresh only when the last full one is over 7 days old', async () => {
    const f = fake(() => []);
    const jobs = buildJobs(f.cg, db, o);
    await job(jobs, 'companyList').run(T);
    expect(meta(db, 'companyList:last_full')).toBe(String(T));
    await job(jobs, 'companyList').run(T + 86400);
    expect(meta(db, 'companyList:last_full')).toBe(String(T));
    await job(jobs, 'companyList').run(T + 7 * 86400 + 1);
    expect(meta(db, 'companyList:last_full')).toBe(String(T + 7 * 86400 + 1));
  });
});

describe('buildProbe', () => {
  it('makes exactly one megafilter call with the probe parameters and ignores the body', async () => {
    const calls: Array<[string, Record<string, string | number> | undefined]> = [];
    const cg: CgClient = {
      async get(path, params) {
        calls.push([path, params]);
        return { anything: 'at all' };
      },
    };
    await expect(buildProbe(cg)()).resolves.toBeUndefined();
    expect(calls).toEqual([['/onchain/pools/megafilter', { networks: 'solana', quote_token_preset: 'rwa_stock', page: 1 }]]);
  });

  it('passes the client rejection through unchanged', async () => {
    const refused = new AccessEndedError('refused');
    const cg: CgClient = { get: async () => { throw refused; } };
    await expect(buildProbe(cg)()).rejects.toBe(refused);
  });
});
