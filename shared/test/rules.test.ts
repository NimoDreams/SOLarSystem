import { describe, expect, it } from 'vitest';
import { span, usd, RULES, RULE_VALUES, RULES_EPOCH, buildRules, type RuleId } from '../src/rules.js';

const ALL_IDS = Object.keys(RULE_VALUES) as RuleId[];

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
    expect(RULES.moonDemoteLiquidityUsd.value).toBe(15000);
    expect(RULES.moonVolumeUsd.value).toBe(5000);
    expect(RULES.moonVolumeUsd.unit).toBe('usd');
    expect(RULES.moonSilentDays.value).toBe(7);
    expect(RULES.moonSilentDays.unit).toBe('days');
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
  it('holds the new product values', () => {
    expect(RULE_VALUES).toMatchObject({ moonLiquidityUsd: 25000, moonDemoteLiquidityUsd: 15000, moonVolumeUsd: 5000, moonSilentDays: 7 });
    expect(RULES_EPOCH).toBe(2);
  });
  it('the moon rules state both halves of entry with values built from the data', () => {
    const r = buildRules({ moonLiquidityUsd: 31000, moonVolumeUsd: 7100, moonSilentDays: 9 });
    expect(r.moonLiquidityUsd.statement).toContain('$31,000');
    expect(r.moonLiquidityUsd.statement).toContain('$7,100');
    expect(r.moonSilentDays.statement).toContain('9 days');
  });
  it('the volume bar is needed to become a moon, not to stay one', () => {
    expect(RULES.moonVolumeUsd.statement).toContain('$5,000');
    expect(RULES.moonVolumeUsd.statement).toMatch(/not to stay/);
    expect(RULES.moonLiquidityUsd.reason).toMatch(/setup and test tokens/);
    expect(RULES.moonSilentDays.statement).toContain('7 days');
    expect(RULES.moonSilentDays.reason).toMatch(/people trade/);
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
    expect(RULES.moonLiquidityUsd.statement).toContain('$25,000');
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
    expect(r.moonDemoteLiquidityUsd.statement).toContain('$15,000');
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
  const DEMOTION = ['moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'] as const;
  const V5 = new Set(ALL_IDS.filter((id) => id !== 'moonVolumeUsd' && id !== 'moonSilentDays'));
  it('where the volume bar is in force (recorder-v6 data) the low reading may come from a sweep or a wider pass', () => {
    for (const id of DEMOTION) {
      expect(RULES[id].statement, id).toMatch(/a sweep or a wider pass/);
      expect(RULES[id].statement, id).not.toMatch(/full or active sweep/);
    }
  });
  it('where the volume bar is not in force the low reading is still said to come from a full or active sweep', () => {
    const v5 = buildRules({}, V5);
    for (const id of DEMOTION) {
      expect(v5[id].statement, id).toMatch(/full or active sweep/);
      expect(v5[id].statement, id).not.toMatch(/wider/);
    }
  });
  it('the demotion wait is the only way to lose the title for low liquidity, not the only way out: silence is another when in force', () => {
    expect(RULES.moonDemoteMinGapSec.statement).toMatch(/^A moon is demoted for low liquidity only by a fresh reading /);
    expect(RULES.moonDemoteMinGapSec.statement).not.toMatch(/is only demoted/);
    expect(RULES.moonDemoteMinGapSec.statement).toMatch(/not trading/);
    expect(buildRules({}, V5).moonDemoteMinGapSec.statement).toMatch(/^A moon is demoted for low liquidity only by a fresh reading /);
    expect(buildRules({}, V5).moonDemoteMinGapSec.statement).not.toMatch(/not trading/);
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
