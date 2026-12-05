import { describe, expect, it } from 'vitest';
import { span, usd, RULES, buildRules } from '../src/rules.js';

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
    const wait = `${RULES.moonDemoteMinGapSec.value / 3600} hours`;
    for (const id of ['moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'] as const) {
      expect(RULES[id].statement).toContain(bar);
      expect(RULES[id].statement).toContain(wait);
      expect(RULES[id].statement).toMatch(/first dropped/);
      expect(RULES[id].statement).toMatch(/fresh reading/);
    }
    expect(RULES.moonDemoteChecks.statement).toContain(`${RULES.moonDemoteChecks.value} readings`);
  });
  it('statements quote the current value', () => {
    expect(RULES.moonLiquidityUsd.statement).toContain('$50,000');
    expect(RULES.fadeAfterDays.statement).toContain('30 days');
  });
  it('span states whole hours as hours and anything else as minutes', () => {
    expect(span(86400)).toBe('24 hours');
    expect(span(3600)).toBe('1 hour');
    expect(span(1200)).toBe('20 minutes');
    expect(span(5400)).toBe('90 minutes');
    expect(span(60)).toBe('1 minute');
  });
});

describe('buildRules', () => {
  it('prints the values it is given', () => {
    const r = buildRules({ moonLiquidityUsd: 75000 });
    expect(r.moonLiquidityUsd.value).toBe(75000);
    expect(r.moonLiquidityUsd.statement).toContain('$75,000');
    expect(r.moonDemoteLiquidityUsd.statement).toContain('$25,000');
  });
  it('ignores values that are not finite numbers', () => {
    expect(buildRules({ fadeAfterDays: NaN }).fadeAfterDays.value).toBe(30);
    expect(buildRules({ fadeAfterDays: 'x' as unknown as number }).fadeAfterDays.value).toBe(30);
  });
  it('does not throw on a null or undefined argument', () => {
    expect(buildRules(null as never)).toEqual(RULES);
    expect(buildRules(undefined)).toEqual(RULES);
  });
  it('RULES equals buildRules()', () => {
    expect(RULES).toEqual(buildRules());
  });
  it('the surge rule states the cushioned comparison', () => {
    expect(RULES.surgeRatio.statement).toContain('$10,000');
  });
  it('the fade rule is not limited to dust', () => {
    expect(RULES.fadeAfterDays.statement).toMatch(/not a moon/);
  });
  it('the demotion rules say the readings come from sweeps', () => {
    for (const id of ['moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'] as const)
      expect(RULES[id].statement).toMatch(/sweep/);
  });
});

describe('usd', () => {
  it('prints whole dollars, rounded down so a reading just under a bar never prints as the bar', () => {
    expect(usd(61200)).toBe('$61,200');
    expect(usd(836785.695)).toBe('$836,785');
    expect(usd(49999.6)).toBe('$49,999');
    expect(usd(0.4)).toBe('$0');
    expect(usd(-0.4)).toBe('$0');
    expect(usd(-1200.7)).toBe('-$1,200');
  });
});
