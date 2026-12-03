import { RULES, type RuleId } from './rules.js';

export type Tier = 'moon' | 'asteroid' | 'dust' | 'faded';

export interface TierInput {
  liquidityUsd: number;
  volume24hUsd: number;
  /** Unix seconds, UTC. */
  lastActiveAt: number;
  /** Unix seconds, UTC. */
  now: number;
  previousTier: Tier | null;
  lowLiquidityStreak: number;
  /** Whether this sweep counts as one of the checks toward demotion. */
  countsAsCheck: boolean;
}

export interface TierResult {
  tier: Tier;
  lowLiquidityStreak: number;
  pendingDemotion: boolean;
  reason: { ruleId: RuleId; values: Record<string, number> };
}

const DAY = 86400;
const clean = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);

export function decideTier(i: TierInput): TierResult {
  const liquidityUsd = clean(i.liquidityUsd);
  const volume24hUsd = clean(i.volume24hUsd);
  const streakIn = Math.floor(clean(i.lowLiquidityStreak));

  const moonBar = RULES.moonLiquidityUsd.value;
  const demoteBar = RULES.moonDemoteLiquidityUsd.value;
  const demoteChecks = RULES.moonDemoteChecks.value;
  const demoteReason: TierResult['reason'] = {
    ruleId: 'moonDemoteLiquidityUsd',
    values: { liquidityUsd, threshold: demoteBar, checks: demoteChecks },
  };

  if (liquidityUsd >= moonBar) {
    return {
      tier: 'moon',
      lowLiquidityStreak: 0,
      pendingDemotion: false,
      reason: { ruleId: 'moonLiquidityUsd', values: { liquidityUsd, threshold: moonBar } },
    };
  }

  let demoted = false;
  if (i.previousTier === 'moon') {
    if (liquidityUsd >= demoteBar) {
      return { tier: 'moon', lowLiquidityStreak: 0, pendingDemotion: false, reason: demoteReason };
    }
    const streak = i.countsAsCheck ? streakIn + 1 : streakIn;
    if (streak < demoteChecks) {
      return { tier: 'moon', lowLiquidityStreak: streak, pendingDemotion: true, reason: demoteReason };
    }
    demoted = true;
  }

  const activeBar = RULES.activeVolumeUsd.value;
  const fadeBar = RULES.fadeAfterDays.value;
  const idleSeconds = clean(i.now) - clean(i.lastActiveAt);
  let tier: Tier;
  let reason: TierResult['reason'];
  if (volume24hUsd >= activeBar) {
    tier = 'asteroid';
    reason = { ruleId: 'activeVolumeUsd', values: { volume24hUsd, threshold: activeBar } };
  } else if (idleSeconds > fadeBar * DAY) {
    tier = 'faded';
    reason = { ruleId: 'fadeAfterDays', values: { daysSinceActive: Math.floor(idleSeconds / DAY), threshold: fadeBar } };
  } else {
    tier = 'dust';
    reason = { ruleId: 'activeVolumeUsd', values: { volume24hUsd, threshold: activeBar } };
  }
  return { tier, lowLiquidityStreak: 0, pendingDemotion: false, reason: demoted ? demoteReason : reason };
}
