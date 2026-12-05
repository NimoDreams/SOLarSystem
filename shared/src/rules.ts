// The product rules, as data. The recorder applies them and the web app prints
// them, so a threshold changed here changes its explanation with it.
// Thresholds are written as literals only in this file.

export type RuleId =
  | 'moonLiquidityUsd'
  | 'moonVolumeUsd'
  | 'moonSilentDays'
  | 'moonDemoteLiquidityUsd'
  | 'moonDemoteChecks'
  | 'moonDemoteMinGapSec'
  | 'activeVolumeUsd'
  | 'fadeAfterDays'
  | 'heatLaunchUsd'
  | 'heatCushionUsd'
  | 'heatRatioCap'
  | 'surgeRatio'
  | 'surgeActivityUsd'
  | 'normDays';

export interface Rule {
  id: RuleId;
  value: number;
  unit: 'usd' | 'days' | 'checks' | 'ratio' | 'count' | 'seconds';
  /** The rule in plain words, quoting its current value. */
  statement: string;
  /** Why the rule is what it is. */
  reason: string;
}

/**
 * Whole US dollars: "$61,200". Cents are cut, never rounded up, so a reading just under a bar (all bars are
 * whole dollars) never prints as the bar itself: $49,999.60 is "$49,999", not "$50,000".
 */
export const usd = (n: number): string => {
  const whole = Math.trunc(n);
  return whole === 0 ? '$0' : `${whole < 0 ? '-' : ''}$${Math.abs(whole).toLocaleString('en-US')}`;
};

/** A length of time in plain words: whole hours when it is one, minutes otherwise. */
export const span = (sec: number): string => {
  const hours = sec >= 3600 && sec % 3600 === 0;
  const n = hours ? sec / 3600 : sec / 60;
  return `${n} ${hours ? 'hour' : 'minute'}${n === 1 ? '' : 's'}`;
};

/** Raised whenever a rule change must be applied to stored tiers once. */
export const RULES_EPOCH = 2;

export const RULE_VALUES: Readonly<Record<RuleId, number>> = Object.freeze({
  moonLiquidityUsd: 25000,
  moonVolumeUsd: 5000,
  moonSilentDays: 7,
  moonDemoteLiquidityUsd: 15000,
  moonDemoteChecks: 2,
  moonDemoteMinGapSec: 86400,
  activeVolumeUsd: 1,
  fadeAfterDays: 30,
  heatLaunchUsd: 1000,
  heatCushionUsd: 10000,
  heatRatioCap: 20,
  surgeRatio: 3,
  surgeActivityUsd: 25000,
  normDays: 7,
});

/**
 * Every rule. A published meta names the rules its recorder runs: one it does not name is not in force there
 * (recorder-v5 has no volume bar and no silence limit), and no explanation may state it.
 */
export const ALL_RULES: ReadonlySet<RuleId> = new Set(Object.keys(RULE_VALUES) as RuleId[]);

/**
 * The rules with the given values (any that is not a finite number falls back to the default); statements and
 * reasons print them. A statement names another rule only when that rule is in force.
 */
export function buildRules(values: Partial<Record<RuleId, number>> = {}, inForce: ReadonlySet<RuleId> = ALL_RULES): Record<RuleId, Rule> {
  const volume = inForce.has('moonVolumeUsd');
  const silence = inForce.has('moonSilentDays');
  // the wider pass ships with the volume bar (recorder-v6); its readings count toward a demotion too
  const lowSeenBy = volume ? 'a sweep or a wider pass' : 'a full or active sweep';
  const V = { ...RULE_VALUES };
  for (const id of Object.keys(RULE_VALUES) as RuleId[]) {
    const v = values?.[id];
    if (typeof v === 'number' && Number.isFinite(v)) V[id] = v;
  }
  return {
    moonLiquidityUsd: {
      id: 'moonLiquidityUsd',
      value: V.moonLiquidityUsd,
      unit: 'usd',
      statement: volume
        ? `A memecoin becomes a moon when the liquidity of its deepest pool is at least ${usd(V.moonLiquidityUsd)} and its 24 hour volume is at least ${usd(V.moonVolumeUsd)}.`
        : `A memecoin becomes a moon when the liquidity of its deepest pool is at least ${usd(V.moonLiquidityUsd)}.`,
      reason:
        'Liquidity decides a moon, not market cap, because market cap is missing on almost all pools and fully diluted value is misleading.' +
        (volume ? ' Volume is needed too, because liquidity alone crowned setup and test tokens that nobody trades.' : ''),
    },
    moonVolumeUsd: {
      id: 'moonVolumeUsd',
      value: V.moonVolumeUsd,
      unit: 'usd',
      statement: `A memecoin needs at least ${usd(V.moonVolumeUsd)} of 24 hour volume, as well as the liquidity, to become a moon. It is needed to become a moon, not to stay one: a moon keeps the title on a quiet day.`,
      reason: 'Liquidity alone crowned setup and test tokens that nobody trades.',
    },
    moonSilentDays: {
      id: 'moonSilentDays',
      value: V.moonSilentDays,
      unit: 'days',
      statement: `A moon that has not traded for ${V.moonSilentDays} days loses the title.`,
      reason: 'A moon is a memecoin people trade.',
    },
    moonDemoteLiquidityUsd: {
      id: 'moonDemoteLiquidityUsd',
      value: V.moonDemoteLiquidityUsd,
      unit: 'usd',
      statement: `A moon is demoted when its liquidity has been seen under ${usd(V.moonDemoteLiquidityUsd)} by ${lowSeenBy} and a fresh reading at least ${span(V.moonDemoteMinGapSec)} after it first dropped still shows it under ${usd(V.moonDemoteLiquidityUsd)}.`,
      reason:
        'Moons are meant to be the main memecoins of a company, so the title is hard to lose: the demotion bar is well below the promotion bar, and a token hovering near either line does not flip between moon and asteroid.',
    },
    moonDemoteChecks: {
      id: 'moonDemoteChecks',
      value: V.moonDemoteChecks,
      unit: 'checks',
      statement: `A moon is demoted after ${V.moonDemoteChecks} readings under ${usd(V.moonDemoteLiquidityUsd)}: the reading (by ${lowSeenBy}) where its liquidity first dropped under it, and a fresh reading at least ${span(V.moonDemoteMinGapSec)} later that still shows it under.`,
      reason: 'Waiting for more than one low reading stops a single bad reading from making a moon flicker in and out.',
    },
    moonDemoteMinGapSec: {
      id: 'moonDemoteMinGapSec',
      value: V.moonDemoteMinGapSec,
      unit: 'seconds',
      statement:
        `A moon is demoted for low liquidity only by a fresh reading at least ${span(V.moonDemoteMinGapSec)} after its liquidity first dropped under ${usd(V.moonDemoteLiquidityUsd)}, as seen by ${lowSeenBy}. If it recovers in between, the clock starts again at the next drop.` +
        (silence ? ' A moon can also lose the title for not trading.' : ''),
      reason: `A brief dip in liquidity should not demote a moon: a moon loses the title for low liquidity only after staying low for ${span(V.moonDemoteMinGapSec)}.`,
    },
    activeVolumeUsd: {
      id: 'activeVolumeUsd',
      value: V.activeVolumeUsd,
      unit: 'usd',
      statement: `A memecoin that is not a moon is an asteroid when its 24 hour volume is at least ${usd(V.activeVolumeUsd)}, and dust otherwise.`,
      reason:
        'A dollar of volume is the smallest sign that anyone traded the token in the last day, so it separates live tokens from dead ones.',
    },
    fadeAfterDays: {
      id: 'fadeAfterDays',
      value: V.fadeAfterDays,
      unit: 'days',
      statement: `A memecoin that is not a moon and has under ${usd(V.activeVolumeUsd)} of volume in 24 hours becomes faded when it was last active more than ${V.fadeAfterDays} days ago.`,
      reason:
        'Tokens with no trading for a month are unlikely to come back, so they leave the scene but stay in the tables, and they return if they trade again.',
    },
    heatLaunchUsd: {
      id: 'heatLaunchUsd',
      value: V.heatLaunchUsd,
      unit: 'usd',
      statement: `Each memecoin launched in the last 24 hours adds ${usd(V.heatLaunchUsd)} to its planet's activity.`,
      reason:
        'New launches show a corner heating up before volume arrives, so they count as activity even while their volume is small.',
    },
    heatCushionUsd: {
      id: 'heatCushionUsd',
      value: V.heatCushionUsd,
      unit: 'usd',
      statement: `A planet's activity and its usual activity each get ${usd(V.heatCushionUsd)} added before they are compared.`,
      reason: 'Without a cushion, a tiny planet could rank first on a few hundred dollars of volume.',
    },
    heatRatioCap: {
      id: 'heatRatioCap',
      value: V.heatRatioCap,
      unit: 'ratio',
      statement: `A planet's activity ratio is capped at ${V.heatRatioCap} times its usual activity.`,
      reason: 'The cap keeps one extreme day from drowning out every other planet in the ranking.',
    },
    surgeRatio: {
      id: 'surgeRatio',
      value: V.surgeRatio,
      unit: 'ratio',
      statement: `A planet is surging when its activity plus ${usd(V.heatCushionUsd)} is at least ${V.surgeRatio} times its usual activity plus ${usd(V.heatCushionUsd)}.`,
      reason:
        'A planet that is several times busier than usual is doing something unusual for that planet, whatever its size.',
    },
    surgeActivityUsd: {
      id: 'surgeActivityUsd',
      value: V.surgeActivityUsd,
      unit: 'usd',
      statement: `A planet is only surging when its activity is also at least ${usd(V.surgeActivityUsd)}.`,
      reason: 'A large ratio on a very small base is noise, so a surge also needs real money moving.',
    },
    normDays: {
      id: 'normDays',
      value: V.normDays,
      unit: 'days',
      statement: `A planet's usual activity is its daily average over the trailing ${V.normDays} days, or over the days recorded if fewer.`,
      reason: 'A week smooths out single busy or quiet days while still following changes in a planet over time.',
    },
  };
}

export const RULES: Record<RuleId, Rule> = buildRules();
