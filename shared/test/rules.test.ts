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
    expect(RULES.moonLiquidityUsd.value).toBe(25000);
    expect(RULES.moonDemoteLiquidityUsd.value).toBe(20000);
    expect(RULES.moonDemoteChecks.value).toBe(2);
    expect(RULES.moonDemoteMinGapSec.value).toBe(1200);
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
  it('the demotion gap rule derives its minutes from the value', () => {
    expect(RULES.moonDemoteMinGapSec.statement).toContain('20 minutes');
    expect(RULES.moonDemoteMinGapSec.reason).toContain('20 minutes');
  });
  it('statements quote the current value', () => {
    expect(RULES.moonLiquidityUsd.statement).toContain('$25,000');
    expect(RULES.fadeAfterDays.statement).toContain('30 days');
  });
});
