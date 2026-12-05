import { describe, expect, it } from 'vitest';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { createGovernor } from '../src/governor.js';
import { buildJobs, type Job } from '../src/jobs.js';
import { runLoop } from '../src/loop.js';
import { createScheduler, resumeRecording } from '../src/scheduler.js';
import type { JobName } from '../src/governor.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
// The six jobs these tests run; the stock token jobs have their own tests.
const EVERY: Partial<Record<JobName, number>> = {
  newLaunches: 60, mostActive: 60, activeSweep: 1800, fullSweep: 43200, stockMarkets: 900, companyList: 86400,
};

function setup(
  o: { db?: Db; cap?: number; start?: number; throws?: Partial<Record<JobName, unknown>>; signal?: AbortSignal; probeError?: unknown } = {},
) {
  const db = o.db ?? openDb(':memory:');
  let t = o.start ?? T;
  const clock = { now: () => t, advance: (s: number) => void (t += s) };
  const ran: string[] = [];
  const logs: string[] = [];
  const throws: Partial<Record<JobName, unknown>> = { ...o.throws };
  const jobs: Job[] = (Object.keys(EVERY) as JobName[]).map((name) => ({
    name,
    everySec: EVERY[name]!,
    run: async () => {
      ran.push(name);
      if (name in throws) throw throws[name];
    },
  }));
  let probeError = o.probeError;
  let probeCalls = 0;
  const probe = async () => {
    probeCalls++;
    if (probeError !== undefined) throw probeError;
  };
  const governor = createGovernor({ db, dailyCap: o.cap ?? 22000, now: clock.now });
  const scheduler = createScheduler({ jobs, governor, db, now: clock.now, log: (l) => logs.push(l), probe, ...(o.signal ? { signal: o.signal } : {}) });
  const take = () => ran.splice(0);
  const probes = () => probeCalls;
  const setProbeError = (e: unknown) => void (probeError = e);
  return { db, clock, ran, logs, governor, scheduler, take, jobs, throws, probes, setProbeError };
}
const count = (a: string[], n: string) => a.filter((x) => x === n).length;
const meta = (db: Db, k: string) => (db.prepare('select value from meta where key = ?').get(k) as { value: string } | undefined)?.value;

describe('scheduler', () => {
  it('runs everything on the first tick, in order, then only what is due', async () => {
    const s = setup();
    await s.scheduler.tick();
    expect(s.take()).toEqual(['companyList', 'newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep']);
    s.clock.advance(59);
    await s.scheduler.tick();
    expect(s.take()).toEqual([]);
    s.clock.advance(1);
    await s.scheduler.tick();
    expect(s.take()).toEqual(['newLaunches', 'mostActive']);
  });

  it('runs a job that is overdue by many intervals only once', async () => {
    const s = setup();
    await s.scheduler.tick();
    s.take();
    s.clock.advance(6 * 3600);
    await s.scheduler.tick();
    const ran = s.take();
    expect(count(ran, 'newLaunches')).toBe(1);
    expect(count(ran, 'activeSweep')).toBe(1);
    expect(count(ran, 'companyList')).toBe(0);
  });

  it('runs companyList last once it has run before and is due again', async () => {
    const s = setup();
    await s.scheduler.tick();
    s.take();
    s.clock.advance(86400);
    await s.scheduler.tick();
    expect(s.take()).toEqual(['newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep', 'companyList']);
  });

  it('with the budget at 96%, skips activeSweep and fullSweep but runs newLaunches and mostActive', async () => {
    const s = setup({ cap: 100 });
    s.governor.record(96);
    await s.scheduler.tick();
    const ran = s.take();
    expect(ran).toContain('newLaunches');
    expect(ran).toContain('mostActive');
    expect(ran).not.toContain('activeSweep');
    expect(ran).not.toContain('fullSweep');
  });

  it('does not advance a budget-skipped job, logs once per day, and runs it when the budget allows', async () => {
    const s = setup({ cap: 100 });
    s.governor.record(96);
    await s.scheduler.tick();
    s.clock.advance(60);
    await s.scheduler.tick();
    expect(s.logs.filter((l) => l === 'job activeSweep skipped: daily budget')).toHaveLength(1);
    expect(meta(s.db, 'job:activeSweep:last')).toBeUndefined();
    s.take();
    // next UTC day: the counter is fresh, the skipped sweep runs at once and the line may be logged again later
    s.clock.advance(14 * 3600);
    await s.scheduler.tick();
    expect(s.take()).toContain('activeSweep');
  });

  it('logs one line per job run', async () => {
    const s = setup();
    await s.scheduler.tick();
    expect(s.logs.filter((l) => /^job newLaunches ok in \d+ms$/.test(l))).toHaveLength(1);
  });

  it('logs a failing job by name and message and keeps going; its last success time is untouched', async () => {
    const s = setup({ throws: { mostActive: new Error('boom') } });
    await s.scheduler.tick();
    expect(s.logs).toContain('job mostActive failed: boom');
    expect(s.take()).toEqual(['companyList', 'newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep']);
    expect(meta(s.db, 'job:mostActive:last')).toBeUndefined();
    expect(meta(s.db, 'job:mostActive:failures')).toBe('1');
    expect(meta(s.db, 'job:mostActive:retry_at')).toBe(String(T + 60));
  });

  it('a failing job is due again after 300 s, or after its own interval when that is shorter', async () => {
    const s = setup({ throws: { activeSweep: new Error('x'), newLaunches: new Error('y') } });
    await s.scheduler.tick();
    s.take();
    s.clock.advance(59);
    await s.scheduler.tick();
    expect(s.take()).toEqual([]);
    s.clock.advance(1);
    await s.scheduler.tick();
    expect(s.take()).toEqual(['newLaunches', 'mostActive']);
    s.clock.advance(239);
    await s.scheduler.tick();
    expect(s.take()).not.toContain('activeSweep');
    s.clock.advance(1);
    await s.scheduler.tick();
    expect(s.take()).toContain('activeSweep');
  });

  describe('interrupted jobs', () => {
    it('counts a job found running at start as one failure, doubling on a second restart', async () => {
      const db = openDb(':memory:');
      db.prepare("insert into meta (key, value) values ('job:fullSweep:running', '1')").run();
      const a = setup({ db });
      expect(a.logs).toContain('job fullSweep was interrupted: backing off');
      expect(meta(db, 'job:fullSweep:running')).toBeUndefined();
      expect(meta(db, 'job:fullSweep:failures')).toBe('1');
      expect(meta(db, 'job:fullSweep:retry_at')).toBe(String(T + 300));
      await a.scheduler.tick();
      const ran = a.take();
      expect(ran).not.toContain('fullSweep');
      expect(ran).toContain('newLaunches');
      db.prepare("insert into meta (key, value) values ('job:fullSweep:running', '2')").run();
      setup({ db });
      expect(meta(db, 'job:fullSweep:failures')).toBe('2');
      expect(meta(db, 'job:fullSweep:retry_at')).toBe(String(T + 600));
    });

    it('deletes a stale running key for a job no longer in the list, without recording a failure for it', () => {
      const db = openDb(':memory:');
      db.prepare("insert into meta (key, value) values ('job:gone:running', '1')").run();
      const s = setup({ db });
      expect(meta(db, 'job:gone:running')).toBeUndefined();
      expect(meta(db, 'job:gone:failures')).toBeUndefined();
      expect(meta(db, 'job:gone:retry_at')).toBeUndefined();
      expect(s.logs.some((l) => l.includes('gone'))).toBe(false);
    });

    it('clears the running key on success, failure and abort', async () => {
      const ac = new AbortController();
      const s = setup({ throws: { mostActive: new Error('x'), stockMarkets: new AbortedError() }, signal: ac.signal });
      await s.scheduler.tick();
      for (const n of ['newLaunches', 'mostActive', 'stockMarkets']) expect(meta(s.db, `job:${n}:running`)).toBeUndefined();
    });
  });

  describe('retry backoff', () => {
    /** Runs a job that always fails, ticking every 10 s, and returns the offsets (seconds) of its attempts. */
    async function attemptsOf(name: JobName, attempts: number, db?: Db) {
      const s = setup({ throws: { [name]: new Error('x') }, ...(db ? { db } : {}) });
      const times: number[] = [];
      let guard = 0;
      while (times.length < attempts && guard++ < 100000) {
        s.take();
        await s.scheduler.tick();
        if (s.take().includes(name)) times.push(s.clock.now() - T);
        s.clock.advance(10);
      }
      return { s, times };
    }
    const gaps = (t: number[]) => t.slice(1).map((x, i) => x - t[i]!);

    it('retries after 300, 600, 1200, 2400 s and never sooner; last stays the last success', async () => {
      const { s, times } = await attemptsOf('companyList', 5);
      expect(gaps(times)).toEqual([300, 600, 1200, 2400]);
      expect(meta(s.db, 'job:companyList:last')).toBeUndefined();
      expect(meta(s.db, 'job:companyList:failures')).toBe('5');
    });

    it('caps the delay at the job interval', async () => {
      const { times } = await attemptsOf('activeSweep', 6);
      expect(gaps(times)).toEqual([300, 600, 1200, 1800, 1800]);
    });

    it('a job with a 60 s interval retries after 60 s', async () => {
      const { times } = await attemptsOf('newLaunches', 3);
      expect(gaps(times)).toEqual([60, 60]);
    });

    it('success resets the counter and clears retry_at; last is the success start', async () => {
      const s = setup({ throws: { mostActive: new Error('x') } });
      await s.scheduler.tick();
      expect(meta(s.db, 'job:mostActive:retry_at')).toBe(String(T + 60));
      delete s.throws.mostActive;
      s.clock.advance(60);
      await s.scheduler.tick();
      expect(meta(s.db, 'job:mostActive:failures')).toBeUndefined();
      expect(meta(s.db, 'job:mostActive:retry_at')).toBeUndefined();
      expect(meta(s.db, 'job:mostActive:last')).toBe(String(T + 60));
    });

    it('preserves the backoff across a restart', async () => {
      const db = openDb(':memory:');
      const a = setup({ db, throws: { activeSweep: new Error('x') } });
      await a.scheduler.tick();
      expect(meta(db, 'job:activeSweep:retry_at')).toBe(String(T + 300));
      const b = setup({ db, start: T + 299, throws: { activeSweep: new Error('x') } });
      await b.scheduler.tick();
      expect(b.take()).not.toContain('activeSweep');
      b.clock.advance(1);
      await b.scheduler.tick();
      expect(b.take()).toContain('activeSweep');
      expect(meta(db, 'job:activeSweep:failures')).toBe('2');
      expect(meta(db, 'job:activeSweep:retry_at')).toBe(String(T + 300 + 600));
    });

    it('an abort changes neither failures nor retry_at', async () => {
      const s = setup({ throws: { mostActive: new Error('x') } });
      await s.scheduler.tick();
      s.throws.mostActive = new AbortedError();
      s.clock.advance(60);
      await s.scheduler.tick();
      expect(meta(s.db, 'job:mostActive:failures')).toBe('1');
      expect(meta(s.db, 'job:mostActive:retry_at')).toBe(String(T + 60));
    });

    it('a fullSweep whose page 70 always throws costs at most 12 attempts in 24 hours', async () => {
      const db = openDb(':memory:');
      let t = T;
      let pageCalls = 0;
      const cg = {
        async get(_p: string, params?: Record<string, string | number>) {
          pageCalls++;
          const page = Number(params?.page);
          if (page === 70) throw new Error('bad page');
          return { data: [{
            attributes: { address: `A${page}`, pool_created_at: new Date(T * 1000).toISOString(), reserve_in_usd: '10', volume_usd: { h24: '5' }, base_token_price_usd: '1' },
            relationships: { base_token: { data: { id: 'b', type: 'token' } }, quote_token: { data: { id: 'q', type: 'token' } }, dex: { data: { id: 'd', type: 'dex' } } },
          }], included: [
            { id: 'b', type: 'token', attributes: { address: `M${page}`, symbol: 'M', name: 'M' } },
            { id: 'q', type: 'token', attributes: { address: 'QQ', symbol: 'T', name: 'T' } },
          ] };
        },
      };
      const governor = createGovernor({ db, dailyCap: 22000, now: () => t });
      const full = buildJobs(cg, db, { sleep: async () => {}, now: () => t }).filter((j) => j.name === 'fullSweep');
      const s = createScheduler({ jobs: full, governor, db, now: () => t, log: () => {}, probe: async () => {} });
      for (; t < T + 86400; t += 60) await s.tick();
      expect(pageCalls).toBeLessThanOrEqual(12 * 70);
      expect(Number(meta(db, 'job:fullSweep:failures'))).toBeLessThanOrEqual(12);
    });
  });

  it('an aborted job leaves its last-run time alone', async () => {
    const ac = new AbortController();
    const s = setup({ throws: { newLaunches: new AbortedError() }, signal: ac.signal });
    await s.scheduler.tick();
    expect(meta(s.db, 'job:newLaunches:last')).toBeUndefined();
    expect(s.logs).toContain('job newLaunches aborted');
    expect(s.take()).toEqual(['companyList', 'newLaunches']);
  });

  describe('access refused', () => {
    const refuse = () => new AccessEndedError('refused');
    const keys = (db: Db) => ({
      refused: meta(db, 'access_refused_since'),
      ended: meta(db, 'recording_ended_at'),
      probe: meta(db, 'access_probe_last'),
    });
    /** A database already in the refused state, refused since `since`; `ended` also stores recording_ended_at. */
    const stored = (since: number, ended = false) => {
      const db = openDb(':memory:');
      db.prepare("insert into meta (key, value) values ('access_refused_since', ?)").run(String(since));
      if (ended) db.prepare("insert into meta (key, value) values ('recording_ended_at', ?)").run(String(since));
      return db;
    };

    it('enters probing on a refused job, then makes only the probe call every 600 s and runs no jobs', async () => {
      const s = setup({ throws: { newLaunches: refuse() }, probeError: refuse() });
      expect(await s.scheduler.tick()).toBe('probing');
      expect(meta(s.db, 'access_refused_since')).toBe(String(T));
      expect(s.logs).toContain('access refused: probing');
      s.take();
      s.clock.advance(599);
      expect(await s.scheduler.tick()).toBe('probing');
      expect(s.probes()).toBe(0);
      s.clock.advance(1);
      expect(await s.scheduler.tick()).toBe('probing');
      expect(s.probes()).toBe(1);
      expect(s.take()).toEqual([]);
    });

    it('restores on a resolved probe and returns to normal jobs', async () => {
      const s = setup({ throws: { newLaunches: refuse() } });
      await s.scheduler.tick();
      s.take();
      delete s.throws.newLaunches;
      s.clock.advance(600);
      expect(await s.scheduler.tick()).toBe('ok');
      expect(s.probes()).toBe(1);
      expect(s.logs).toContain('access restored');
      expect(keys(s.db)).toEqual({ refused: undefined, ended: undefined, probe: undefined });
      expect(s.take()).toEqual([]);
      s.clock.advance(5);
      expect(await s.scheduler.tick()).toBe('ok');
      expect(s.take()).toEqual(['newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep']);
    });

    it('after 3,600 s of refusal records recording_ended_at as the first refusal, logs once, and probes hourly', async () => {
      const s = setup({ throws: { newLaunches: refuse() }, probeError: refuse() });
      await s.scheduler.tick();
      s.take();
      let result = 'probing';
      for (let i = 0; i < 6; i++) {
        s.clock.advance(600);
        result = await s.scheduler.tick();
      }
      expect(result).toBe('ended');
      expect(meta(s.db, 'recording_ended_at')).toBe(String(T));
      expect(s.logs.filter((l) => l === 'recording ended: CoinGecko access refused')).toHaveLength(1);
      expect(s.probes()).toBe(6);
      s.clock.advance(3599); // the last probe was at +3,600
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.probes()).toBe(6);
      s.clock.advance(1);
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.probes()).toBe(7);
      expect(s.logs.filter((l) => l === 'recording ended: CoinGecko access refused')).toHaveLength(1);
      expect(meta(s.db, 'recording_ended_at')).toBe(String(T));
      expect(s.take()).toEqual([]);
    });

    it('while probing, an inconclusive probe changes nothing but the probe time and runs no jobs', async () => {
      const s = setup({ db: stored(T - 300), probeError: new Error('HTTP 503') });
      expect(await s.scheduler.tick()).toBe('probing');
      expect(s.probes()).toBe(1);
      expect(keys(s.db)).toEqual({ refused: String(T - 300), ended: undefined, probe: String(T) });
      expect(s.logs).toContain('probe inconclusive: HTTP 503');
      // an hour of inconclusive probes never ends the recording and never resumes the jobs
      for (let i = 0; i < 12; i++) {
        s.clock.advance(300);
        expect(await s.scheduler.tick()).toBe('probing');
      }
      expect(s.probes()).toBe(7);
      expect(keys(s.db)).toMatchObject({ refused: String(T - 300), ended: undefined });
      expect(s.take()).toEqual([]);
    });

    it('once ended, an inconclusive probe leaves recording_ended_at and access_refused_since exactly as they were', async () => {
      const s = setup({ db: stored(T - 7200, true), probeError: new TypeError('fetch failed') });
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.probes()).toBe(1);
      expect(keys(s.db)).toEqual({ refused: String(T - 7200), ended: String(T - 7200), probe: String(T) });
      s.clock.advance(3600);
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.probes()).toBe(2);
      expect(keys(s.db)).toEqual({ refused: String(T - 7200), ended: String(T - 7200), probe: String(T + 3600) });
      // the next normal-looking minute still runs nothing
      s.clock.advance(60);
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.take()).toEqual([]);
    });

    it('once ended, a resolved probe returns to normal and clears all three keys', async () => {
      const s = setup({ db: stored(T - 7200, true) });
      expect(await s.scheduler.tick()).toBe('ok');
      expect(keys(s.db)).toEqual({ refused: undefined, ended: undefined, probe: undefined });
      expect(s.logs).toContain('access restored');
    });

    it('a probe refused 3,600 s or more after the first refusal ends the recording, dated at that refusal', async () => {
      const s = setup({ db: stored(T - 7200), probeError: refuse() });
      expect(await s.scheduler.tick()).toBe('ended');
      expect(meta(s.db, 'recording_ended_at')).toBe(String(T - 7200));
      expect(meta(s.db, 'access_probe_last')).toBe(String(T));
    });

    it('a probe aborted by shutdown changes nothing, not even the probe time', async () => {
      const ac = new AbortController();
      const db = stored(T - 7200);
      db.prepare("insert into meta (key, value) values ('access_probe_last', ?)").run(String(T - 700));
      const s = setup({ db, probeError: new AbortedError(), signal: ac.signal });
      expect(await s.scheduler.tick()).toBe('probing');
      expect(s.probes()).toBe(1);
      expect(keys(db)).toEqual({ refused: String(T - 7200), ended: undefined, probe: String(T - 700) });
    });

    it('survives a restart: the new scheduler starts probing, logs its state and runs no regular jobs', async () => {
      const db = openDb(':memory:');
      const a = setup({ db, throws: { newLaunches: refuse() } });
      await a.scheduler.tick();
      const b = setup({ db, start: T + 100 });
      expect(b.logs.some((l) => l.includes('starting in state probing'))).toBe(true);
      expect(await b.scheduler.tick()).toBe('probing');
      expect(b.take()).toEqual([]);
    });

    it('starts ended when recording_ended_at is already stored, and logs it', async () => {
      const db = openDb(':memory:');
      db.prepare("insert into meta (key, value) values ('recording_ended_at', '5'), ('access_probe_last', ?)").run(String(T));
      const s = setup({ db });
      expect(s.logs.some((l) => l.includes('starting in state ended'))).toBe(true);
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.take()).toEqual([]);
      expect(meta(db, 'recording_ended_at')).toBe('5');
    });

    it('never runs a job, newLaunches included, while probing or ended, whatever the probe outcome', async () => {
      const s = setup({ throws: { newLaunches: refuse() }, probeError: refuse() });
      await s.scheduler.tick();
      s.take();
      const outcomes = [refuse(), new Error('HTTP 500'), new AbortedError(), refuse()];
      for (let i = 0; i < 300; i++) {
        s.setProbeError(outcomes[i % outcomes.length]);
        s.clock.advance(60);
        expect(await s.scheduler.tick()).not.toBe('ok');
      }
      expect(s.take()).toEqual([]);
      expect(s.probes()).toBeGreaterThan(0);
    });
  });

  it('after a long gap one tick runs activeSweep and fullSweep back to back, and a moon at 12,000 gets one low check, not two', async () => {
    const db = openDb(':memory:');
    let liquidity = 52000;
    const spec = (a: string) => ({
      attributes: { address: a, pool_created_at: new Date((T - 600) * 1000).toISOString(), reserve_in_usd: String(liquidity), volume_usd: { h24: '6000' }, base_token_price_usd: '1' },
      relationships: { base_token: { data: { id: 'b', type: 'token' } }, quote_token: { data: { id: 'q', type: 'token' } }, dex: { data: { id: 'd', type: 'dex' } } },
    });
    const cg = {
      async get(path: string, params?: Record<string, string | number>) {
        if (path === '/onchain/pools/megafilter') {
          if (Number(params?.page) > 1) return { data: [] };
          return {
            data: [spec('P1')],
            included: [
              { id: 'b', type: 'token', attributes: { address: 'M1', symbol: 'M', name: 'M' } },
              { id: 'q', type: 'token', attributes: { address: 'QUOTE', symbol: 'T', name: 'T' } },
            ],
          };
        }
        return [];
      },
    };
    let t = T;
    const governor = createGovernor({ db, dailyCap: 22000, now: () => t });
    const log: string[] = [];
    const s = createScheduler({ jobs: buildJobs(cg, db, { sleep: async () => {}, now: () => t }), governor, db, now: () => t, log: (l) => log.push(l), probe: async () => {} });
    await s.tick();
    expect(db.prepare('select tier from memecoins').get()).toEqual({ tier: 'moon' });
    t += 13 * 3600; // long enough that both sweeps are due in the same tick
    liquidity = 12000;
    await s.tick();
    expect(log.filter((l) => /^job (activeSweep|fullSweep) ok/.test(l))).toHaveLength(4); // two ticks, both sweeps each
    expect(db.prepare('select tier, low_liquidity_streak from memecoins').get()).toEqual({ tier: 'moon', low_liquidity_streak: 1 });
  });

  it('resumeRecording clears the ended state so a new scheduler runs jobs again', async () => {
    const db = openDb(':memory:');
    db.prepare("insert into meta (key, value) values ('recording_ended_at', '5'), ('access_refused_since', '5')").run();
    expect(resumeRecording(db)).toBe(true);
    expect(resumeRecording(db)).toBe(false);
    const s = setup({ db });
    expect(await s.scheduler.tick()).toBe('ok');
    expect(s.take()).toContain('newLaunches');
  });

  it('a new scheduler on the same database does not rerun jobs that are not yet due', async () => {
    const db = openDb(':memory:');
    const a = setup({ db });
    await a.scheduler.tick();
    const b = setup({ db, start: T + 30 });
    await b.scheduler.tick();
    expect(b.take()).toEqual([]);
  });

  it('stops between jobs once the signal aborts', async () => {
    const ac = new AbortController();
    const db = openDb(':memory:');
    const ran: string[] = [];
    const jobs: Job[] = (['newLaunches', 'mostActive'] as JobName[]).map((name) => ({
      name, everySec: 60, run: async () => { ran.push(name); ac.abort(); },
    }));
    const governor = createGovernor({ db, dailyCap: 100, now: () => T });
    const s = createScheduler({ jobs, governor, db, now: () => T, log: () => {}, probe: async () => {}, signal: ac.signal });
    await s.tick();
    expect(ran).toEqual(['newLaunches']);
  });
});

describe('runLoop', () => {
  function loopSetup(results: Array<'ok' | 'ended'>) {
    let t = T;
    let ticks = 0;
    const sleeps: number[] = [];
    return {
      sleeps,
      ticks: () => ticks,
      scheduler: { tick: async () => results[Math.min(ticks++, results.length - 1)]! },
      sleep: async (ms: number) => { sleeps.push(ms); t += ms / 1000; },
      now: () => t,
    };
  }

  it('ends when --minutes is up', async () => {
    const l = loopSetup(['ok']);
    await runLoop({ scheduler: l.scheduler, sleep: l.sleep, now: l.now, minutes: 1, signal: new AbortController().signal });
    expect(l.ticks()).toBe(12); // 5 s apart for 60 s
  });

  it('keeps idling when ended, with no job activity, until the minutes are up', async () => {
    const l = loopSetup(['ended']);
    await runLoop({ scheduler: l.scheduler, sleep: l.sleep, now: l.now, minutes: 1, signal: new AbortController().signal });
    expect(l.ticks()).toBe(12);
    expect(l.sleeps.every((ms) => ms === 5000)).toBe(true);
  });

  it('ends after the current tick when the signal aborts', async () => {
    const ac = new AbortController();
    const l = loopSetup(['ok']);
    const scheduler = { tick: async () => { ac.abort(); return l.scheduler.tick(); } };
    await runLoop({ scheduler, sleep: l.sleep, now: l.now, signal: ac.signal });
    expect(l.ticks()).toBe(1);
    expect(l.sleeps).toEqual([]);
  });
});
