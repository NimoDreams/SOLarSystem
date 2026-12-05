import { describe, expect, it } from 'vitest';
import { decideTier, type TierInput } from '../src/tiers.js';

const now = 1_800_000_000;
const DAY = 86400;
const base: Omit<TierInput, 'liquidityUsd'> = {
  volume24hUsd: 0, lastActiveAt: now, now, previousTier: null, lowLiquidityStreak: 0, countsAsCheck: true,
};
const d = (o: Partial<TierInput> & { liquidityUsd: number }) => decideTier({ ...base, ...o });

describe('decideTier', () => {
  it('classifies by liquidity, volume and age', () => {
    expect(d({ liquidityUsd: 25000, volume24hUsd: 5000 }).tier).toBe('moon');
    expect(d({ liquidityUsd: 24999, volume24hUsd: 5000 }).tier).toBe('asteroid');
    expect(d({ liquidityUsd: 3000, volume24hUsd: 0.99 }).tier).toBe('dust');
    expect(d({ liquidityUsd: 3000, lastActiveAt: now - 30 * 86400 - 1 }).tier).toBe('faded');
    expect(d({ liquidityUsd: 3000, lastActiveAt: now - 30 * 86400 }).tier).toBe('dust');
  });
  it('only dust can fade', () => {
    expect(d({ liquidityUsd: 3000, volume24hUsd: 5, lastActiveAt: 0 }).tier).toBe('asteroid');
  });
  it('keeps a moon above the demotion bar', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 20000 })).toMatchObject({ tier: 'moon', lowLiquidityStreak: 0, pendingDemotion: false });
  });
  it('counts a low check and demotes on the second', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 12000 })).toMatchObject({ tier: 'moon', lowLiquidityStreak: 1, pendingDemotion: true });
    expect(d({ previousTier: 'moon', liquidityUsd: 12000, lowLiquidityStreak: 1, volume24hUsd: 5 }))
      .toMatchObject({ tier: 'asteroid', lowLiquidityStreak: 0, pendingDemotion: false });
    expect(d({ previousTier: 'moon', liquidityUsd: 12000, lowLiquidityStreak: 1 }).tier).toBe('dust');
  });
  it('does not count a sweep that is not a check', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 12000, lowLiquidityStreak: 1, countsAsCheck: false }))
      .toMatchObject({ tier: 'moon', lowLiquidityStreak: 1, pendingDemotion: true });
  });
  it('resets the streak on recovery', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 52000, lowLiquidityStreak: 1 }).lowLiquidityStreak).toBe(0);
  });
  it('explains itself with the deciding rule and values', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 12000, lowLiquidityStreak: 1 }).reason)
      .toEqual({ ruleId: 'moonDemoteLiquidityUsd', values: { liquidityUsd: 12000, threshold: 15000, checks: 2 } });
    expect(d({ liquidityUsd: 60000, volume24hUsd: 7400 }).reason).toEqual({
      ruleId: 'moonLiquidityUsd', values: { liquidityUsd: 60000, threshold: 25000, volume24hUsd: 7400, volumeThreshold: 5000 },
    });
    expect(d({ previousTier: 'moon', liquidityUsd: 60000, lastActiveAt: now - 8 * DAY - 5 }).reason)
      .toEqual({ ruleId: 'moonSilentDays', values: { daysSinceActive: 8, threshold: 7 } });
    expect(d({ liquidityUsd: 100, volume24hUsd: 3 }).reason).toEqual({ ruleId: 'activeVolumeUsd', values: { volume24hUsd: 3, threshold: 1 } });
    expect(d({ liquidityUsd: 100, lastActiveAt: now - 31 * 86400 }).reason.ruleId).toBe('fadeAfterDays');
  });
  it('deep and traded is a moon', () => expect(d({ liquidityUsd: 25000, volume24hUsd: 5000 }).tier).toBe('moon'));
  it('deep but untraded is not', () => expect(d({ liquidityUsd: 400000, volume24hUsd: 0 }).tier).toBe('dust'));
  it('traded but shallow is not', () => expect(d({ liquidityUsd: 24999, volume24hUsd: 900000 }).tier).toBe('asteroid'));
  it('one dollar short of the volume bar is not', () => expect(d({ liquidityUsd: 25000, volume24hUsd: 4999 }).tier).toBe('asteroid'));
  it('a moon on a quiet day stays a moon', () =>
    expect(d({ previousTier: 'moon', liquidityUsd: 60000, volume24hUsd: 0, lastActiveAt: now - 6 * DAY })).toMatchObject({ tier: 'moon', pendingDemotion: false }));
  it('a moon silent for exactly 7 days keeps the title', () =>
    expect(d({ previousTier: 'moon', liquidityUsd: 60000, volume24hUsd: 0, lastActiveAt: now - 7 * DAY }).tier).toBe('moon'));
  it('a moon silent for more than 7 days is demoted for silence', () => {
    const r = d({ previousTier: 'moon', liquidityUsd: 60000, volume24hUsd: 0, lastActiveAt: now - 7 * DAY - 1 });
    expect(r.tier).toBe('dust');
    expect(r.reason.ruleId).toBe('moonSilentDays');
    expect(r).toMatchObject({ lowLiquidityStreak: 0, pendingDemotion: false });
  });
  it('silence is checked before low liquidity', () => {
    const r = d({ previousTier: 'moon', liquidityUsd: 100, volume24hUsd: 0, lowLiquidityStreak: 0, lastActiveAt: now - 8 * DAY });
    expect(r.tier).toBe('dust');
    expect(r.reason.ruleId).toBe('moonSilentDays');
  });
  it('a moon between the bars stays a moon', () => expect(d({ previousTier: 'moon', liquidityUsd: 15000, volume24hUsd: 10 }).tier).toBe('moon'));
  it('a moon under the demotion bar is pending, then demoted on the confirming check', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 14999, volume24hUsd: 10, lowLiquidityStreak: 0 })).toMatchObject({ tier: 'moon', pendingDemotion: true, lowLiquidityStreak: 1 });
    expect(d({ previousTier: 'moon', liquidityUsd: 14999, volume24hUsd: 10, lowLiquidityStreak: 1 }).tier).toBe('asteroid');
  });
  it('a reading that does not count never demotes', () =>
    expect(d({ previousTier: 'moon', liquidityUsd: 1, volume24hUsd: 10, lowLiquidityStreak: 1, countsAsCheck: false }).tier).toBe('moon'));
  it('treats bad numbers as zero', () => {
    expect(d({ liquidityUsd: NaN }).tier).toBe('dust');
    expect(d({ liquidityUsd: -5, volume24hUsd: NaN }).tier).toBe('dust');
    expect(d({ liquidityUsd: Infinity }).tier).toBe('dust');
    expect(d({ liquidityUsd: 60000, volume24hUsd: Infinity }).tier).toBe('dust');
  });
});
