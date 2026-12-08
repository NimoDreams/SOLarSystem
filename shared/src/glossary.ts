import { FACTORIES } from './factories.js';
import { ALL_RULES, span, usd, type Rule, type RuleId } from './rules.js';
import { ROLLING_WINDOW } from './schedule.js';

type Rules = Record<RuleId, Rule>;

/** Where an entry is shown: in the tables from plan 3 on, or only once the sky, the constellations or replay is on. */
export type ShownIn = 'tables' | 'sky' | 'constellations' | 'replay';

/** Items in words: "a, b and c". */
const inWords = (items: readonly string[]): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)!}`;

export interface GlossaryEntry {
  id: 'planet' | 'star' | 'moon' | 'asteroid' | 'dust' | 'faded' | 'belt' | 'factory' | 'constellation';
  title: string;
  /** The entry in words, from the rule values; it states only the rules in force (default: all). */
  text: (rules: Rules, inForce?: ReadonlySet<RuleId>) => string;
  ruleIds: RuleId[];
  /** Whether the tables (plan 3) show it, or only the sky, the constellations or replay once each is on. */
  shownIn: ShownIn;
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    id: 'planet',
    title: 'Planet',
    shownIn: 'tables',
    ruleIds: ['heatLaunchUsd', 'heatCushionUsd', 'heatRatioCap', 'surgeRatio', 'surgeActivityUsd', 'normDays'],
    text: (r) =>
      'A planet is a company, one tokenized stock, ETF or commodity with at least one Solana token, that has at least one memecoin ever recorded. ' +
      'It stays a planet even if all its memecoins have faded. ' +
      `Its activity is its memecoins' volume over ${ROLLING_WINDOW} plus ${usd(r.heatLaunchUsd.value)} for each memecoin launched in ${ROLLING_WINDOW}. ` +
      `Its usual activity is the daily average of that over the trailing ${r.normDays.value} days. ` +
      `Its heat compares the two, each with ${usd(r.heatCushionUsd.value)} added, capped at ${r.heatRatioCap.value} times. ` +
      `A planet is surging when that comparison reaches ${r.surgeRatio.value} times and its activity is at least ${usd(r.surgeActivityUsd.value)}.`,
  },
  {
    id: 'star',
    title: 'Star',
    shownIn: 'tables',
    ruleIds: [],
    text: () =>
      'A star is a company with no memecoin recorded. When its first memecoin is recorded it becomes a planet, and that shows in the arrivals feed.',
  },
  {
    id: 'moon',
    title: 'Moon',
    shownIn: 'tables',
    ruleIds: ['moonLiquidityUsd', 'moonVolumeUsd', 'moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec', 'moonSilentDays'],
    text: (r, inForce = ALL_RULES) => {
      const volume = inForce.has('moonVolumeUsd');
      const silence = inForce.has('moonSilentDays');
      const D = usd(r.moonDemoteLiquidityUsd.value);
      return (
        `A memecoin becomes a moon when its deepest pool holds at least ${usd(r.moonLiquidityUsd.value)} of liquidity` +
        (volume ? ` and it has traded at least ${usd(r.moonVolumeUsd.value)} in ${ROLLING_WINDOW}. ` : '. ') +
        (silence ? 'A moon loses the title in two ways only. One: a' : 'A moon loses the title only when a') +
        (volume ? ' sweep or a wider pass' : ' full or active sweep') +
        ` sees its liquidity under ${D} ` +
        `and a fresh reading at least ${span(r.moonDemoteMinGapSec.value)} after that still shows it under: ${r.moonDemoteChecks.value} readings in all. ` +
        'If it recovers in between, the wait starts again. ' +
        (silence ? `Two: it has not traded for ${r.moonSilentDays.value} days. ` : '') +
        (volume ? `A moon keeps the title on a quiet day, and between ${D}` : `Between ${D}`) +
        ` and ${usd(r.moonLiquidityUsd.value)} of liquidity a moon stays a moon.`
      );
    },
  },
  {
    id: 'asteroid',
    title: 'Asteroid',
    shownIn: 'tables',
    ruleIds: ['activeVolumeUsd'],
    text: (r) => `An asteroid is a memecoin that is not a moon and has traded at least ${usd(r.activeVolumeUsd.value)} in ${ROLLING_WINDOW}.`,
  },
  {
    id: 'dust',
    title: 'Dust',
    shownIn: 'tables',
    ruleIds: ['activeVolumeUsd'],
    text: (r) => `Dust is a memecoin that is not a moon and has traded under ${usd(r.activeVolumeUsd.value)} in ${ROLLING_WINDOW}.`,
  },
  {
    id: 'faded',
    title: 'Faded',
    shownIn: 'tables',
    ruleIds: ['fadeAfterDays', 'activeVolumeUsd'],
    text: (r) =>
      `A memecoin is faded when it is not a moon, has under ${usd(r.activeVolumeUsd.value)} of volume over ${ROLLING_WINDOW}, and was last active more than ${r.fadeAfterDays.value} days ago. ` +
      'Faded memecoins stay in the tables, and one that trades again returns to its tier.',
  },
  {
    id: 'belt',
    title: 'Asteroid belt',
    shownIn: 'sky',
    ruleIds: [],
    text: () =>
      "A belt is all of a planet's asteroids and dust. Position is age: new launches enter at the outer edge and drift inward as they age. Brightness is activity. Asteroids are drawn larger than dust.",
  },
  {
    id: 'factory',
    title: 'Rocket launchpad',
    shownIn: 'sky',
    ruleIds: [],
    text: () =>
      'A launchpad is where memecoins are made, drawn as a rocket on its pad that fires each new memecoin toward its planet. ' +
      `There are ${FACTORIES.length}: ${inWords(FACTORIES.map((f) => f.dex))}. ` +
      'A memecoin from any other origin has no launchpad in the sky and appears at the outer edge of its belt. Launchpads fire on first launch only. ' +
      "Opening one, in the sky or by its name where a memecoin's origin is shown, shows what it has in the sky now: its moons and belt asteroids, never a lifetime total.",
  },
  {
    id: 'constellation',
    title: 'Constellation',
    shownIn: 'constellations',
    ruleIds: [],
    text: () =>
      'A constellation is a hand-made shape whose points are real tokenized stocks, with a name and a tribute line. Stars outside any constellation form the background field.',
  },
];

export interface Limit {
  id: string;
  text: (rules: Rules) => string;
  shownIn: ShownIn;
  /** A rule that ships with this limit: where that rule is not in force (an older recorder), the limit does not hold and is not shown. */
  requires?: RuleId;
}

/** What the app cannot tell you, stated plainly (design section 6a). */
export const LIMITS: readonly Limit[] = [
  { id: 'data-age', shownIn: 'tables', text: () => 'The data is up to a minute old, and some of it is older: every figure says how old it is.' },
  {
    id: 'details-age',
    shownIn: 'tables',
    text: (r) =>
      "Token details (holders, authorities, locked liquidity) are read in turn: moons first, then asteroids, never for dust or faded tokens. " +
      "A moon's details can be hours old and an asteroid's days old; the token details section says how often each is read. Every token's details say how old they are, and a token with no details yet says so. " +
      `A moon is demoted for low liquidity only on readings ${span(r.moonDemoteMinGapSec.value)} apart, so a drop can take that long to show.`,
  },
  {
    id: 'not-memecoins',
    shownIn: 'tables',
    // Listed assets, currencies and the owner's excluded tokens are left out from recorder-v6 on, which ships with the volume bar.
    requires: 'moonVolumeUsd',
    text: () =>
      'A token that is itself a listed tokenized asset, or one of the currencies stocks are quoted in, is not counted as a memecoin, even when it is pooled against a company\'s token. ' +
      "A short fixed list of other tokenized assets that CoinGecko's stock list does not carry is left out too.",
  },
  {
    id: 'wide-collection',
    shownIn: 'tables',
    // The wider collection ships together with the volume bar, in recorder-v6.
    requires: 'moonVolumeUsd',
    text: () =>
      "For stocks whose tokens CoinGecko's main pool listing does not cover, only memecoins that trade are collected: their dust is incomplete, and a new memecoin appears only once it trades.",
  },
  { id: 'pool-listing', shownIn: 'tables', text: () => "CoinGecko's pool listing may omit pools, so a memecoin can have more liquidity or volume than shown." },
  {
    id: 'zero-values',
    shownIn: 'tables',
    text: () => 'A liquidity or volume shown as zero can mean the listing gave no value for it, not that there was none.',
  },
  {
    id: 'replay-start',
    shownIn: 'replay',
    text: () => "Replay before the recorder's start date shows launches only, reconstructed from pool creation times.",
  },
  {
    id: 'replay-reconstructed',
    shownIn: 'replay',
    text: () =>
      "A memecoin's history that was rebuilt afterwards rather than recorded as it happened is labelled reconstructed wherever it is shown.",
  },
  {
    id: 'cross-chain',
    shownIn: 'tables',
    text: () => "A company's market cap is cross-chain, not Solana-only. Its Solana price, liquidity and volume are shown separately.",
  },
  {
    id: 'unlisted',
    shownIn: 'tables',
    text: () => 'A quote token missing from the RWA list is shown as an unlisted company with thinner data until the list maps it.',
  },
  { id: 'constellations', shownIn: 'constellations', text: () => 'Constellations are hand-made tributes, not data.' },
];
