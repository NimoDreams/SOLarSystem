import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { JOB_NAMES } from '../src/meta.js';
import { collectStatus, formatStatus } from '../src/status.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;

describe('collectStatus', () => {
  it('reports zeros on an empty database', () => {
    const s = collectStatus(openDb(':memory:'), { now: T, dailyCap: 22000 });
    expect(s).toMatchObject({ pools: 0, memecoinsByTier: {}, companiesWithSolanaToken: 0, planets: 0, unlistedStandIns: 0, accessRefusedSince: null, incompleteInARow: { activeSweep: 0, fullSweep: 0, wideActive: 0 }, eventsByKind: {}, callsToday: 0, dailyCap: 22000, dbBytes: null, recordingEndedAt: null });
    expect(Object.keys(s.jobLastRun).sort()).toEqual([...JOB_NAMES].sort());
    expect(Object.keys(s.jobFailures).sort()).toEqual([...JOB_NAMES].sort());
    expect(Object.keys(s.jobNextRetry).sort()).toEqual([...JOB_NAMES].sort());
    expect(s.jobLastRun['newLaunches']).toBeNull();
    expect(formatStatus(s)).toContain('API calls today:');
  });

  it('counts pools, tiers, planets, solana companies, events, calls and job times', () => {
    const db = openDb(':memory:');
    const co = db.prepare('insert into companies (id, unlisted, has_solana) values (?, ?, ?)');
    co.run('a', 0, 1); co.run('b', 0, 1); co.run('c', 0, 0); co.run('unlisted:X', 1, 1);
    const pool = db.prepare('insert into pools (address, base_mint, quote_mint, first_seen_at, updated_at) values (?, ?, ?, 1, 1)');
    pool.run('p1', 'm1', 'q'); pool.run('p2', 'm2', 'q');
    const mc = db.prepare("insert into memecoins (mint, company_id, tier, tier_since) values (?, ?, ?, 1)");
    mc.run('m1', 'a', 'moon'); mc.run('m2', 'a', 'dust'); mc.run('m3', 'unlisted:X', 'dust');
    const ev = db.prepare("insert into events (at, kind, mint, company_id) values (1, ?, 'm1', 'a')");
    ev.run('launch'); ev.run('launch'); ev.run('fade');
    db.prepare("insert into api_calls (day, calls) values ('2026-12-04', 123), ('2026-12-03', 999)").run();
    db.prepare("insert into meta (key, value) values ('job:newLaunches:last', ?), ('recording_ended_at', '77'), ('access_refused_since', '70'), ('job:activeSweep:incomplete', '3'), ('job:wideActive:incomplete', '4'), ('job:mostActive:failures', '2'), ('job:mostActive:retry_at', '900')").run(String(T));
    const s = collectStatus(db, { now: T, dailyCap: 1000 });
    expect(s.pools).toBe(2);
    expect(s.memecoinsByTier).toEqual({ dust: 2, moon: 1 });
    expect(s.companiesWithSolanaToken).toBe(2);
    expect(s.planets).toBe(1); // only a: unlisted stand-ins are not planets
    expect(s.unlistedStandIns).toBe(1);
    expect(s.eventsByKind).toEqual({ fade: 1, launch: 2 });
    expect(s.callsToday).toBe(123);
    expect(s.jobLastRun['newLaunches']).toBe(T);
    expect(s.recordingEndedAt).toBe(77);
    expect(s.accessRefusedSince).toBe(70);
    expect(s.jobFailures['mostActive']).toBe(2);
    expect(s.jobNextRetry['mostActive']).toBe(900);
    expect(formatStatus(s)).toMatch(/Last success mostActive:.*2 failures, next retry/);
    db.prepare("update meta set value = '1' where key = 'job:mostActive:failures'").run();
    expect(formatStatus(collectStatus(db, { now: T, dailyCap: 1000 }))).toMatch(/\(1 failure, next retry/);
    expect(s.incompleteInARow).toEqual({ activeSweep: 3, fullSweep: 0, wideActive: 4 });
    expect(formatStatus(s)).toMatch(/Incomplete sweeps in a row: *activeSweep 3, fullSweep 0, wideActive 4/);
    expect(formatStatus(s)).toContain('RECORDING ENDED AT');
    expect(formatStatus(s)).toContain('ACCESS REFUSED SINCE');
  });
});
