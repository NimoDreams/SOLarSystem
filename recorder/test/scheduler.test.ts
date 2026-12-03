import { describe, expect, it } from 'vitest';
import { AbortedError, AccessEndedError } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { createGovernor } from '../src/governor.js';
import { buildJobs, type Job } from '../src/jobs.js';
import { runLoop } from '../src/loop.js';
import { createScheduler, resumeRecording } from '../src/scheduler.js';
import type { JobName } from '../src/governor.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
const EVERY: Record<JobName, number> = {
  newLaunches: 60, mostActive: 60, activeSweep: 1800, fullSweep: 43200, stockMarkets: 900, companyList: 86400,
};

function setup(o: { db?: Db; cap?: number; start?: number; throws?: Partial<Record<JobName, unknown>>; signal?: AbortSignal } = {}) {
  const db = o.db ?? openDb(':memory:');
  let t = o.start ?? T;
  const clock = { now: () => t, advance: (s: number) => void (t += s) };
  const ran: string[] = [];
  const logs: string[] = [];
  const throws: Partial<Record<JobName, unknown>> = { ...o.throws };
  const jobs: Job[] = (Object.keys(EVERY) as JobName[]).map((name) => ({
    name,
    everySec: EVERY[name],
    run: async () => {
      ran.push(name);
      if (name in throws) throw throws[name];
    },
  }));
  const governor = createGovernor({ db, dailyCap: o.cap ?? 22000, now: clock.now });
  const scheduler = createScheduler({ jobs, governor, db, now: clock.now, log: (l) => logs.push(l), ...(o.signal ? { signal: o.signal } : {}) });
  const take = () => ran.splice(0);
  return { db, clock, ran, logs, governor, scheduler, take, jobs, throws };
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

  it('logs a failing job by name and message, keeps going, and still advances its last run', async () => {
    const s = setup({ throws: { mostActive: new Error('boom') } });
    await s.scheduler.tick();
    expect(s.logs).toContain('job mostActive failed: boom');
    expect(s.take()).toEqual(['companyList', 'newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep']);
    expect(meta(s.db, 'job:mostActive:last')).toBe(String(T));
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

    it('enters probing, runs only newLaunches every 600 s, and makes no other calls in between', async () => {
      const s = setup({ throws: { newLaunches: refuse() } });
      expect(await s.scheduler.tick()).toBe('probing');
      expect(meta(s.db, 'access_refused_since')).toBe(String(T));
      expect(s.logs).toContain('access refused: probing');
      s.take();
      s.clock.advance(599);
      expect(await s.scheduler.tick()).toBe('probing');
      expect(s.take()).toEqual([]);
      s.clock.advance(1);
      expect(await s.scheduler.tick()).toBe('probing');
      expect(s.take()).toEqual(['newLaunches']);
    });

    it('restores on a successful probe and returns to normal', async () => {
      const s = setup({ throws: { newLaunches: refuse() } });
      await s.scheduler.tick();
      s.take();
      delete s.throws.newLaunches;
      s.clock.advance(600);
      expect(await s.scheduler.tick()).toBe('ok');
      expect(s.logs).toContain('access restored');
      expect(meta(s.db, 'access_refused_since')).toBeUndefined();
      expect(meta(s.db, 'recording_ended_at')).toBeUndefined();
      expect(s.take()).toEqual(['newLaunches']);
      s.clock.advance(60);
      expect(await s.scheduler.tick()).toBe('ok');
      expect(s.take()).toEqual(['newLaunches', 'mostActive', 'stockMarkets', 'activeSweep', 'fullSweep']);
    });

    it('after 3,600 s of refusal records recording_ended_at as the first refusal, logs once, and probes hourly', async () => {
      const s = setup({ throws: { newLaunches: refuse() } });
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
      s.take();
      s.clock.advance(2999); // the last probe was at +3,000
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.take()).toEqual([]);
      s.clock.advance(1);
      expect(await s.scheduler.tick()).toBe('ended');
      expect(s.take()).toEqual(['newLaunches']);
      expect(s.logs.filter((l) => l === 'recording ended: CoinGecko access refused')).toHaveLength(1);
      // and it recovers from the ended state too
      delete s.throws.newLaunches;
      s.clock.advance(3600);
      expect(await s.scheduler.tick()).toBe('ok');
      expect(meta(s.db, 'recording_ended_at')).toBeUndefined();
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
  });

  it('after a long gap one tick runs activeSweep and fullSweep back to back, and a moon at 19,000 gets one low check, not two', async () => {
    const db = openDb(':memory:');
    let liquidity = 26000;
    const spec = (a: string) => ({
      attributes: { address: a, pool_created_at: new Date((T - 600) * 1000).toISOString(), reserve_in_usd: String(liquidity), volume_usd: { h24: '500' }, base_token_price_usd: '1' },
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
    const s = createScheduler({ jobs: buildJobs(cg, db, { sleep: async () => {}, now: () => t }), governor, db, now: () => t, log: (l) => log.push(l) });
    await s.tick();
    expect(db.prepare('select tier from memecoins').get()).toEqual({ tier: 'moon' });
    t += 13 * 3600; // long enough that both sweeps are due in the same tick
    liquidity = 19000;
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
    const s = createScheduler({ jobs, governor, db, now: () => T, log: () => {}, signal: ac.signal });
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
