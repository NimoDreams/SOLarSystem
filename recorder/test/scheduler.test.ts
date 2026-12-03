import { describe, expect, it } from 'vitest';
import { AccessEndedError } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { createGovernor } from '../src/governor.js';
import type { Job } from '../src/jobs.js';
import { runLoop } from '../src/loop.js';
import { createScheduler, resumeRecording } from '../src/scheduler.js';
import type { JobName } from '../src/governor.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
const EVERY: Record<JobName, number> = {
  newLaunches: 60, mostActive: 60, activeSweep: 1800, fullSweep: 43200, stockMarkets: 900, companyList: 86400,
};

function setup(o: { db?: Db; cap?: number; start?: number; throws?: Partial<Record<JobName, unknown>> } = {}) {
  const db = o.db ?? openDb(':memory:');
  let t = o.start ?? T;
  const clock = { now: () => t, advance: (s: number) => void (t += s) };
  const ran: string[] = [];
  const logs: string[] = [];
  const jobs: Job[] = (Object.keys(EVERY) as JobName[]).map((name) => ({
    name,
    everySec: EVERY[name],
    run: async () => {
      ran.push(name);
      if (o.throws && name in o.throws) throw o.throws[name];
    },
  }));
  const governor = createGovernor({ db, dailyCap: o.cap ?? 22000, now: clock.now });
  const scheduler = createScheduler({ jobs, governor, db, now: clock.now, log: (l) => logs.push(l) });
  const take = () => ran.splice(0);
  return { db, clock, ran, logs, governor, scheduler, take, jobs };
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

  it('on AccessEndedError records recording_ended_at, logs once, returns ended and never runs a job again', async () => {
    const s = setup({ throws: { newLaunches: new AccessEndedError('refused') } });
    expect(await s.scheduler.tick()).toBe('ended');
    expect(meta(s.db, 'recording_ended_at')).toBe(String(T));
    expect(s.logs.filter((l) => l === 'recording ended: CoinGecko access refused')).toHaveLength(1);
    s.take();
    s.clock.advance(100000);
    expect(await s.scheduler.tick()).toBe('ended');
    expect(s.take()).toEqual([]);
    expect(s.logs.filter((l) => l.startsWith('recording ended'))).toHaveLength(1);
  });

  it('starts in the ended state when recording_ended_at is already stored', async () => {
    const db = openDb(':memory:');
    db.prepare("insert into meta (key, value) values ('recording_ended_at', '5')").run();
    const s = setup({ db });
    expect(await s.scheduler.tick()).toBe('ended');
    expect(s.take()).toEqual([]);
    expect(meta(db, 'recording_ended_at')).toBe('5');
  });

  it('resumeRecording clears the ended state so a new scheduler runs jobs again', async () => {
    const db = openDb(':memory:');
    db.prepare("insert into meta (key, value) values ('recording_ended_at', '5')").run();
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

  it('stops between jobs when shouldStop turns true', async () => {
    const db = openDb(':memory:');
    const ran: string[] = [];
    let stop = false;
    const jobs: Job[] = (['newLaunches', 'mostActive'] as JobName[]).map((name) => ({
      name, everySec: 60, run: async () => { ran.push(name); stop = true; },
    }));
    const governor = createGovernor({ db, dailyCap: 100, now: () => T });
    const s = createScheduler({ jobs, governor, db, now: () => T, log: () => {}, shouldStop: () => stop });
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
