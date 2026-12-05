import { activity, heat } from './planet.js';
import { cleanText } from './text.js';
import { span, usd, type Rule, type RuleId } from './rules.js';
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
/** " A moon since <time>." when the start is known, else nothing: an unknown start is left unsaid, never guessed. */
const moonSince = (t: number | null): string => (t === null ? '' : ` A moon since ${utc(t)}.`);

/** Why a coin is in its tier, in words, from the facts and the rule values only. */
export function explainTier(f: TierFacts, rules: Record<RuleId, Rule>, now: number): Explanation {
  void now;
  const B = usd(rules.moonLiquidityUsd.value);
  const D = usd(rules.moonDemoteLiquidityUsd.value);
  const G = span(rules.moonDemoteMinGapSec.value);
  const A = usd(rules.activeVolumeUsd.value);
  const F = rules.fadeAfterDays.value;
  const liq = f.liquidityUsd;
  switch (f.tier) {
    case 'moon': {
      if (liq !== null && liq >= rules.moonLiquidityUsd.value) {
        return {
          text: `Moon: liquidity ${usd(liq)}, at or above the ${B} bar${f.tierSince === null ? '' : ` since ${utc(f.tierSince)}`}.`,
          pending: null,
          ruleIds: ['moonLiquidityUsd'],
        };
      }
      if (liq === null) {
        return {
          text: `Moon: liquidity ${NA}.${moonSince(f.tierSince)}`,
          pending: null,
          ruleIds: ['moonLiquidityUsd', 'moonDemoteLiquidityUsd'],
        };
      }
      const underDemote = liq < rules.moonDemoteLiquidityUsd.value;
      const text = underDemote
        ? `Moon: liquidity ${usd(liq)} is under the ${B} entry bar and under ${D}, but it has not been demoted yet.${moonSince(f.tierSince)}`
        : `Moon: liquidity ${usd(liq)} is under the ${B} entry bar but not under ${D}, so it keeps the title.${moonSince(f.tierSince)}`;
      if (underDemote && f.lowSince !== null) {
        return {
          text,
          pending: `Liquidity has been under ${D} since ${utc(f.lowSince)}; it will be demoted if a fresh sweep reading at least ${G} after that is still under.`,
          ruleIds: ['moonLiquidityUsd', 'moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'],
        };
      }
      return { text, pending: null, ruleIds: ['moonLiquidityUsd', 'moonDemoteLiquidityUsd'] };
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
  o: { origin?: string | null } = {},
): Explanation {
  const d = e.detail ?? {};
  const count = (k: string): number | null => (Number.isInteger(d[k]) && d[k]! > 0 ? d[k]! : null);
  const num = (k: string): number | null => (typeof d[k] === 'number' && Number.isFinite(d[k]) ? d[k]! : null);
  switch (e.kind) {
    case 'launch': {
      const l = num('liquidityUsd');
      // The origin is API text: cleaned, and left out when nothing is left of it.
      const origin = cleanText(o.origin ?? null);
      const launched = origin === null ? 'Launched' : `Launched on ${origin}`;
      return { text: l === null ? `${launched}; liquidity ${NA}.` : `${launched} with ${usd(l)} of liquidity.`, pending: null, ruleIds: [] };
    }
    case 'promoted':
      return {
        text: `Became a moon: liquidity ${money(num('liquidityUsd'))}, at or above the ${usd(num('threshold') ?? rules.moonLiquidityUsd.value)} bar.`,
        pending: null,
        ruleIds: ['moonLiquidityUsd'],
      };
    case 'demoted':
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
