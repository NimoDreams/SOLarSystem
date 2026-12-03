import { describe, expect, it } from 'vitest';
import { decideTier, type TierInput } from '../src/tiers.js';

const now = 1_800_000_000;
const base: Omit<TierInput, 'liquidityUsd'> = {
  volume24hUsd: 0, lastActiveAt: now, now, previousTier: null, lowLiquidityStreak: 0, countsAsCheck: true,
};
const d = (o: Partial<TierInput> & { liquidityUsd: number }) => decideTier({ ...base, ...o });

describe('decideTier', () => {
  it('classifies by liquidity, volume and age', () => {
    expect(d({ liquidityUsd: 25000 }).tier).toBe('moon');
    expect(d({ liquidityUsd: 24999, volume24hUsd: 1 }).tier).toBe('asteroid');
    expect(d({ liquidityUsd: 3000, volume24hUsd: 0.99 }).tier).toBe('dust');
    expect(d({ liquidityUsd: 3000, lastActiveAt: now - 30 * 86400 - 1 }).tier).toBe('faded');
    expect(d({ liquidityUsd: 3000, lastActiveAt: now - 30 * 86400 }).tier).toBe('dust');
  });
  it('only dust can fade', () => {
    expect(d({ liquidityUsd: 3000, volume24hUsd: 5, lastActiveAt: 0 }).tier).toBe('asteroid');
  });
  it('keeps a moon above the demotion bar', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 21000 })).toMatchObject({ tier: 'moon', lowLiquidityStreak: 0, pendingDemotion: false });
  });
  it('counts a low check and demotes on the second', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 19000 })).toMatchObject({ tier: 'moon', lowLiquidityStreak: 1, pendingDemotion: true });
    expect(d({ previousTier: 'moon', liquidityUsd: 19000, lowLiquidityStreak: 1, volume24hUsd: 5 }))
      .toMatchObject({ tier: 'asteroid', lowLiquidityStreak: 0, pendingDemotion: false });
    expect(d({ previousTier: 'moon', liquidityUsd: 19000, lowLiquidityStreak: 1 }).tier).toBe('dust');
  });
  it('does not count a sweep that is not a check', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 19000, lowLiquidityStreak: 1, countsAsCheck: false }))
      .toMatchObject({ tier: 'moon', lowLiquidityStreak: 1, pendingDemotion: true });
  });
  it('resets the streak on recovery', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 26000, lowLiquidityStreak: 1 }).lowLiquidityStreak).toBe(0);
  });
  it('explains itself with the deciding rule and values', () => {
    expect(d({ previousTier: 'moon', liquidityUsd: 19000, lowLiquidityStreak: 1 }).reason)
      .toEqual({ ruleId: 'moonDemoteLiquidityUsd', values: { liquidityUsd: 19000, threshold: 20000, checks: 2 } });
    expect(d({ liquidityUsd: 30000 }).reason).toEqual({ ruleId: 'moonLiquidityUsd', values: { liquidityUsd: 30000, threshold: 25000 } });
    expect(d({ liquidityUsd: 100, volume24hUsd: 3 }).reason).toEqual({ ruleId: 'activeVolumeUsd', values: { volume24hUsd: 3, threshold: 1 } });
    expect(d({ liquidityUsd: 100, lastActiveAt: now - 31 * 86400 }).reason.ruleId).toBe('fadeAfterDays');
  });
  it('treats bad numbers as zero', () => {
    expect(d({ liquidityUsd: NaN }).tier).toBe('dust');
    expect(d({ liquidityUsd: -5, volume24hUsd: NaN }).tier).toBe('dust');
    expect(d({ liquidityUsd: Infinity }).tier).toBe('dust');
  });
});
