import { clean } from './clean.js';
import { RULES } from './rules.js';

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
export function activity(volume24hUsd: number, launches24h: number): number {
  return clean(volume24hUsd) + clean(launches24h) * RULES.heatLaunchUsd.value;
}

/** Heat of a planet: activity against its own norm, with a cushion so tiny bases do not explode. */
export function heat(activityNow: number, norm: number): { heat: number; ratio: number; surging: boolean } {
  const a = clean(activityNow);
  const cushion = RULES.heatCushionUsd.value;
  const ratio = Math.min(RULES.heatRatioCap.value, (a + cushion) / (clean(norm) + cushion));
  return {
    heat: Math.log10(1 + a) * ratio,
    ratio,
    surging: ratio >= RULES.surgeRatio.value && a >= RULES.surgeActivityUsd.value,
  };
}

/** 1-based dense rank, 1 = hottest; ties broken by id ascending. */
export function rankByHeat(xs: { id: string; heat: number }[]): Map<string, number> {
  const sorted = [...xs].sort((x, y) => clean(y.heat) - clean(x.heat) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return new Map(sorted.map((x, i) => [x.id, i + 1]));
}
