import { activity, heat } from './planet.js';
import { cleanText } from './text.js';
import { ALL_RULES, span, usd, type Rule, type RuleId } from './rules.js';
import type { Tier } from './tiers.js';

export { usd } from './rules.js';

export interface TierFacts {
  tier: Tier;
  /** When the tier began; null when the data does not say, and the explanation then names no time. */
  tierSince: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  lastActiveAt: number | null;
  lowSince: number | null;
}
export interface Explanation {
  text: string;
  pending: string | null;
  ruleIds: RuleId[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NA = 'not available';
const two = (n: number): string => String(n).padStart(2, '0');

/** A time in UTC: "2 Dec 14:00 UTC". */
export function utc(t: number): string {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

const money = (n: number | null | undefined): string => (typeof n === 'number' && Number.isFinite(n) ? usd(n) : NA);
const when = (t: number | null): string => (t === null ? NA : utc(t));
const DAY = 86400;

/** Which rules the data's recorder runs: a rule not in force is never stated, linked or used as a fallback. Default: all. */
export interface InForce {
  inForce?: ReadonlySet<RuleId>;
}

/** Why a coin is in its tier, in words, from the facts and the rule values only. */
export function explainTier(f: TierFacts, rules: Record<RuleId, Rule>, now: number, o: InForce = {}): Explanation {
  const inForce = o.inForce ?? ALL_RULES;
  const r = explainTierText(f, rules, now, inForce);
  // A link goes only to a rule the page explains.
  return { ...r, ruleIds: r.ruleIds.filter((id) => inForce.has(id)) };
}

function explainTierText(f: TierFacts, rules: Record<RuleId, Rule>, now: number, inForce: ReadonlySet<RuleId>): Explanation {
  const B = usd(rules.moonLiquidityUsd.value);
  const V = usd(rules.moonVolumeUsd.value);
  const D = usd(rules.moonDemoteLiquidityUsd.value);
  const G = span(rules.moonDemoteMinGapSec.value);
  const A = usd(rules.activeVolumeUsd.value);
  const F = rules.fadeAfterDays.value;
  switch (f.tier) {
    case 'moon': {
      // An unknown start is left unsaid, never guessed.
      const head = f.tierSince === null ? 'Moon' : `Moon since ${utc(f.tierSince)}`;
      const volume = inForce.has('moonVolumeUsd');
      const entry = volume ? `at least ${B} of liquidity and ${V} of 24 hour volume` : `at least ${B} of liquidity`;
      const text = `${head}: it had ${entry}. Now: liquidity ${money(f.liquidityUsd)}, 24 hour volume ${money(f.volume24hUsd)}.`;
      const ruleIds: RuleId[] = volume ? ['moonLiquidityUsd', 'moonVolumeUsd'] : ['moonLiquidityUsd'];
      const liq = f.liquidityUsd;
      if (liq !== null && liq < rules.moonDemoteLiquidityUsd.value && f.lowSince !== null) {
        return {
          text,
          pending: `Liquidity has been under ${D} since ${utc(f.lowSince)}; it will be demoted if a fresh sweep reading at least ${G} after that is still under.`,
          ruleIds: [...ruleIds, 'moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'],
        };
      }
      if (inForce.has('moonSilentDays') && f.lastActiveAt !== null && now - f.lastActiveAt > DAY) {
        return {
          text,
          pending: `No trading since ${utc(f.lastActiveAt)}; it loses the title after ${rules.moonSilentDays.value} days without trading.`,
          ruleIds: [...ruleIds, 'moonSilentDays'],
        };
      }
      return { text, pending: null, ruleIds };
    }
    case 'asteroid':
      return {
        text:
          f.volume24hUsd === null
            ? `Asteroid: not a moon, and 24 hour volume is ${NA}.`
            : `Asteroid: not a moon, and 24 hour volume ${usd(f.volume24hUsd)} is at least ${A}.`,
        pending: null,
        ruleIds: ['activeVolumeUsd'],
      };
    case 'dust':
      return {
        text: `Dust: not a moon, and 24 hour volume is under ${A}. Last active ${when(f.lastActiveAt)}; it fades ${F} days after that.`,
        pending: null,
        ruleIds: ['activeVolumeUsd', 'fadeAfterDays'],
      };
    case 'faded':
      return {
        text:
          f.lastActiveAt === null
            ? `Faded: last trading time ${NA}; the rule is no trading for more than ${F} days. It returns if it trades again.`
            : `Faded: no trading since ${utc(f.lastActiveAt)}, more than ${F} days ago. It returns if it trades again.`,
        pending: null,
        ruleIds: ['fadeAfterDays'],
      };
    default:
      return { text: NA, pending: null, ruleIds: [] };
  }
}

/** What an event in the feed means, in words. Values come from the event's detail, then from the rules. */
export function explainEvent(
  e: { kind: string; ruleId: string | null; detail: Record<string, number> },
  rules: Record<RuleId, Rule>,
  o: { origin?: string | null } & InForce = {},
): Explanation {
  const inForce = o.inForce ?? ALL_RULES;
  const r = explainEventText(e, rules, o.origin ?? null, inForce);
  // A link goes only to a rule the page explains.
  return { ...r, ruleIds: r.ruleIds.filter((id) => inForce.has(id)) };
}

function explainEventText(
  e: { kind: string; ruleId: string | null; detail: Record<string, number> },
  rules: Record<RuleId, Rule>,
  originText: string | null,
  inForce: ReadonlySet<RuleId>,
): Explanation {
  const d = e.detail ?? {};
  const count = (k: string): number | null => (Number.isInteger(d[k]) && d[k]! > 0 ? d[k]! : null);
  const num = (k: string): number | null => (typeof d[k] === 'number' && Number.isFinite(d[k]) ? d[k]! : null);
  switch (e.kind) {
    case 'launch': {
      const l = num('liquidityUsd');
      // The origin is API text: cleaned, and left out when nothing is left of it.
      const origin = cleanText(originText);
      const launched = origin === null ? 'Launched' : `Launched on ${origin}`;
      return { text: l === null ? `${launched}; liquidity ${NA}.` : `${launched} with ${usd(l)} of liquidity.`, pending: null, ruleIds: [] };
    }
    case 'promoted': {
      const bar = usd(num('threshold') ?? rules.moonLiquidityUsd.value);
      const volume = num('volume24hUsd');
      // An event written before the volume bar holds liquidity only, and is explained by liquidity only; so is
      // every promotion where the volume bar is not in force.
      if (volume === null || !inForce.has('moonVolumeUsd')) {
        return { text: `Became a moon: liquidity ${money(num('liquidityUsd'))}, at or above the ${bar} bar.`, pending: null, ruleIds: ['moonLiquidityUsd'] };
      }
      return {
        text: `Became a moon: liquidity ${money(num('liquidityUsd'))} and 24 hour volume ${usd(volume)}, at or above ${bar} and ${usd(num('volumeThreshold') ?? rules.moonVolumeUsd.value)}.`,
        pending: null,
        ruleIds: ['moonLiquidityUsd', 'moonVolumeUsd'],
      };
    }
    case 'demoted':
      if (e.ruleId === 'moonSilentDays') {
        return { text: `Demoted: no trading for ${count('threshold') ?? rules.moonSilentDays.value} days.`, pending: null, ruleIds: ['moonSilentDays'] };
      }
      if (e.ruleId === 'moonVolumeUsd' || e.ruleId === 'moonLiquidityUsd') {
        // The one-time pass when the rule changed: say which half failed, from the event's own values.
        const B = num('threshold') ?? rules.moonLiquidityUsd.value;
        // A bar the event does not hold comes from the rules only when it is in force there.
        const V = num('volumeThreshold') ?? (inForce.has('moonVolumeUsd') ? rules.moonVolumeUsd.value : null);
        const liq = num('liquidityUsd');
        const vol = num('volume24hUsd');
        const ruleIds: RuleId[] = ['moonLiquidityUsd', 'moonVolumeUsd'];
        // Name only the half that failed; with nothing known to have failed, name no figure.
        const failed: string[] = [];
        if (liq !== null && liq < B) failed.push(`liquidity ${usd(liq)} is under ${usd(B)}`);
        if (vol !== null && V !== null && vol < V) failed.push(`24 hour volume ${usd(vol)} is under ${usd(V)}`);
        return {
          text: failed.length === 0 ? 'Demoted when the rule changed.' : `Demoted when the rule changed: ${failed.join(' and ')}.`,
          pending: null,
          ruleIds,
        };
      }
      return {
        text: `Demoted: liquidity ${money(num('liquidityUsd'))}, still under ${usd(num('threshold') ?? rules.moonDemoteLiquidityUsd.value)} on ${count('checks') ?? rules.moonDemoteChecks.value} sweep readings at least ${span(rules.moonDemoteMinGapSec.value)} apart.`,
        pending: null,
        ruleIds: ['moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'],
      };
    case 'star_to_planet':
      return { text: 'Its first memecoin was recorded, so this stock became a planet.', pending: null, ruleIds: [] };
    default:
      return { text: cleanText(e.kind) ?? NA, pending: null, ruleIds: [] };
  }
}

/** How a planet's heat is worked out, with the numbers it used. */
export function explainHeat(
  p: { volume24hUsd: number; launches24h: number; usualActivityUsd: number; daysRecorded: number },
  rules: Record<RuleId, Rule>,
): Explanation & { activityUsd: number; ratio: number; surging: boolean; newPlanet: boolean } {
  const launchUsd = rules.heatLaunchUsd.value;
  const cushion = rules.heatCushionUsd.value;
  const activityUsd = activity(p.volume24hUsd, p.launches24h, rules);
  const newPlanet = p.daysRecorded === 0;
  const parts = `${money(p.volume24hUsd)} of 24 hour volume plus ${p.launches24h} launch${p.launches24h === 1 ? '' : 'es'} at ${usd(launchUsd)} each`;
  const ruleIds: RuleId[] = ['heatLaunchUsd', 'heatCushionUsd', 'heatRatioCap', 'surgeRatio', 'surgeActivityUsd', 'normDays'];
  if (newPlanet) {
    return {
      text: `Activity ${usd(activityUsd)} (${parts}). Its usual level is not known yet, so it is compared with itself: ratio 1.`,
      pending: null,
      ruleIds,
      activityUsd,
      ratio: 1,
      surging: false,
      newPlanet,
    };
  }
  const { ratio, surging } = heat(activityUsd, p.usualActivityUsd, rules);
  const shown = Math.round(ratio * 10) / 10;
  const capped = ratio === rules.heatRatioCap.value ? ` That is the cap of ${rules.heatRatioCap.value} times.` : '';
  return {
    text: `Activity ${usd(activityUsd)} (${parts}) against a usual ${usd(p.usualActivityUsd)} a day: ${shown} times usual once ${usd(cushion)} is added to each.${capped} ${surging ? 'It is surging.' : 'It is not surging.'}`,
    pending: null,
    ruleIds,
    activityUsd,
    ratio,
    surging,
    newPlanet,
  };
}
