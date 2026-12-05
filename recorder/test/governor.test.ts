import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { createGovernor } from '../src/governor.js';

function setup() {
  const db = openDb(':memory:');
  let t = Date.parse('2026-12-04T10:00:00Z') / 1000;
  const clock = { set: (iso: string) => void (t = Date.parse(iso) / 1000) };
  const g = createGovernor({ db, dailyCap: 100, now: () => t });
  return { db, g, clock };
}

describe('openDb', () => {
  it('creates schema v1', () => {
    const db = openDb(':memory:');
    expect(db.prepare("select value from meta where key='schema_version'").get()).toEqual({ value: '2' });
    expect(openDb(':memory:')).toBeTruthy();
  });
});

describe('governor', () => {
  it('stops jobs at their thresholds and resets on a new UTC day', () => {
    const { db, g, clock } = setup();
    g.record(75);
    expect(g.allows('companyList')).toBe(false);
    expect(g.allows('fullSweep')).toBe(true);
    g.record(10);
    expect(g.allows('fullSweep')).toBe(false);
    expect(g.allows('stockMarkets')).toBe(true);
    g.record(5);
    expect(g.allows('stockMarkets')).toBe(false);
    expect(g.allows('activeSweep')).toBe(true);
    g.record(5);
    expect(g.allows('activeSweep')).toBe(false);
    expect(g.allows('mostActive')).toBe(true);
    g.record(5);
    expect(g.usedToday()).toBe(100);
    expect(g.allows('mostActive')).toBe(false);
    expect(g.allows('newLaunches')).toBe(true);
    expect(db.prepare('select calls from api_calls where day=?').get('2026-12-04')).toEqual({ calls: 100 });
    clock.set('2026-12-05T00:00:00Z');
    expect(g.usedToday()).toBe(0);
    expect(g.allows('companyList')).toBe(true);
  });
  it('record defaults to 1 and persists immediately', () => {
    const { db, g } = setup();
    g.record();
    expect(db.prepare('select calls from api_calls').get()).toEqual({ calls: 1 });
  });
});

describe('governor: the stock token jobs', () => {
  it('the new jobs stop first', () => {
    const { g } = setup();
    g.record(59);
    expect(g.allows('stockTokensStars')).toBe(true);
    g.record(1);
    expect(g.allows('stockTokensStars')).toBe(false);
    expect(g.allows('tokenDetails')).toBe(true);
    g.record(5);
    expect(g.allows('tokenDetails')).toBe(false);
    expect(g.allows('stockTokensPlanets')).toBe(true);
    g.record(5);
    expect(g.allows('stockTokensPlanets')).toBe(false);
    expect(g.allows('companyList')).toBe(true);
    g.record(5);
    expect(g.allows('companyList')).toBe(false);
  });
});

describe('governor: the wider collection', () => {
  it('wideActive stops at 80% of the cap', () => {
    const { g } = setup();
    g.record(79);
    expect(g.allows('wideActive')).toBe(true);
    g.record(1);
    expect(g.allows('wideActive')).toBe(false);
    expect(g.allows('fullSweep')).toBe(true);
  });
});
