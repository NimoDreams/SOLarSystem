import { describe, expect, it } from 'vitest';
import { RULES } from '../src/rules.js';

describe('RULES', () => {
  it('gives every rule a statement and a reason', () => {
    for (const r of Object.values(RULES)) {
      expect(r.statement.length).toBeGreaterThan(20);
      expect(r.reason.length).toBeGreaterThan(20);
    }
  });
  it('keys match ids', () => {
    for (const [k, r] of Object.entries(RULES)) expect(r.id).toBe(k);
  });
  it('holds the product values', () => {
    expect(RULES.moonLiquidityUsd.value).toBe(50000);
    expect(RULES.moonDemoteLiquidityUsd.value).toBe(25000);
    expect(RULES.moonDemoteChecks.value).toBe(2);
    expect(RULES.moonDemoteMinGapSec.value).toBe(86400);
    expect(RULES.moonDemoteMinGapSec.unit).toBe('seconds');
    expect(RULES.activeVolumeUsd.value).toBe(1);
    expect(RULES.fadeAfterDays.value).toBe(30);
    expect(RULES.heatLaunchUsd.value).toBe(1000);
    expect(RULES.heatCushionUsd.value).toBe(10000);
    expect(RULES.heatRatioCap.value).toBe(20);
    expect(RULES.surgeRatio.value).toBe(3);
    expect(RULES.surgeActivityUsd.value).toBe(25000);
    expect(RULES.normDays.value).toBe(7);
  });
  it('the demotion gap rule states its wait in hours, built from the value', () => {
    expect(RULES.moonDemoteMinGapSec.statement).toContain('24 hours');
    expect(RULES.moonDemoteMinGapSec.reason).toContain('24 hours');
  });
  it('the three demotion rules state the low-since behaviour with numbers built from the values', () => {
    const bar = `$${RULES.moonDemoteLiquidityUsd.value.toLocaleString('en-US')}`;
    const minutes = `${RULES.moonDemoteMinGapSec.value / 3600} hours`;
    for (const id of ['moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'] as const) {
      expect(RULES[id].statement).toContain(bar);
      expect(RULES[id].statement).toContain(minutes);
      expect(RULES[id].statement).toMatch(/first dropped/);
      expect(RULES[id].statement).toMatch(/fresh reading/);
    }
    expect(RULES.moonDemoteChecks.statement).toContain(`${RULES.moonDemoteChecks.value} readings`);
  });
  it('statements quote the current value', () => {
    expect(RULES.moonLiquidityUsd.statement).toContain('$50,000');
    expect(RULES.fadeAfterDays.statement).toContain('30 days');
  });
});
