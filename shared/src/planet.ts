import { clean } from './clean.js';
import { RULES, type Rule, type RuleId } from './rules.js';

// Formula constants (not rules): how much each input contributes to a planet's weight.
const LIQUIDITY_WEIGHT = 0.4;
const VOLUME_WEIGHT = 0.4;
const COUNT_WEIGHT = 0.2;

const log = (n: number): number => Math.log10(1 + clean(n));

/** Planet size: a log-scaled blend of liquidity, average daily volume and pair count. */
export function weight(p: { liquidityUsd: number; avgDailyVolume7dUsd: number; count: number }): number {
  return LIQUIDITY_WEIGHT * log(p.liquidityUsd) + VOLUME_WEIGHT * log(p.avgDailyVolume7dUsd) + COUNT_WEIGHT * log(p.count);
}

/** Recent activity in USD terms: 24h volume plus a fixed value per new launch. */
export function activity(volume24hUsd: number, launches24h: number, rules: Record<RuleId, Rule> = RULES): number {
  return clean(volume24hUsd) + clean(launches24h) * rules.heatLaunchUsd.value;
}

/** Heat of a planet: activity against its own norm, with a cushion so tiny bases do not explode. */
export function heat(
  activityNow: number,
  norm: number,
  rules: Record<RuleId, Rule> = RULES,
): { heat: number; ratio: number; surging: boolean } {
  const a = clean(activityNow);
  const cushion = rules.heatCushionUsd.value;
  const ratio = Math.min(rules.heatRatioCap.value, (a + cushion) / (clean(norm) + cushion));
  return {
    heat: Math.log10(1 + a) * ratio,
    ratio,
    surging: ratio >= rules.surgeRatio.value && a >= rules.surgeActivityUsd.value,
  };
}

/** 1-based dense rank, 1 = hottest; ties broken by id ascending. With duplicate ids the hottest entry is kept. */
export function rankByHeat(xs: { id: string; heat: number }[]): Map<string, number> {
  const best = new Map<string, number>();
  for (const x of xs) {
    const h = clean(x.heat);
    const seen = best.get(x.id);
    if (seen === undefined || h > seen) best.set(x.id, h);
  }
  const sorted = [...best].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  return new Map(sorted.map(([id], i) => [id, i + 1]));
}
