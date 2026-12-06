import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FACTORIES } from '../src/factories.js';
import { GLOSSARY, LIMITS } from '../src/glossary.js';
import { buildRules, span, usd, type Rule, type RuleId } from '../src/rules.js';
import { ROLLING_WINDOW, SCHEDULE } from '../src/schedule.js';
import { SOURCES } from '../src/sources.js';

describe('SOURCES', () => {
  it('every job has a source and every source names real intervals', () => {
    const jobs = ['newLaunches', 'mostActive', 'activeSweep', 'fullSweep', 'stockMarkets', 'companyList', 'stockTokensPlanets', 'stockTokensStars', 'tokenDetails', 'wideActive'];
    expect(SOURCES.map((s) => s.job).sort()).toEqual([...jobs].sort());
    for (const s of SOURCES) {
      expect(s.every.length).toBeGreaterThan(0);
      for (const k of s.every) expect(SCHEDULE[k]).toBeGreaterThan(0);
      expect(s.endpoint.startsWith('/')).toBe(true);
    }
  });
  it('prints no interval, page count or number in what a source supplies, but the rolling window of its figures', () => {
    for (const s of SOURCES) expect(s.supplies.replaceAll(ROLLING_WINDOW, '')).not.toMatch(/\d|minute|hour|day|week|once|twice/i);
  });
  it('says what a source supplies, not how many calls it takes', () => {
    for (const s of SOURCES) expect(s.supplies, s.id).not.toMatch(/\bcalls?\b/i);
  });
  it('the wider collection reads the token pools of stock tokens the main listing does not return', () => {
    const s = SOURCES.find((x) => x.job === 'wideActive')!;
    expect(s.endpoint).toBe('/onchain/networks/solana/tokens/{mint}/pools');
    expect(s.every).toEqual(['wideActiveSec']);
    expect(s.supplies).toMatch(/either way round/);
  });
  it('the wider collection reads tokens known to carry traded pools every pass and the others in turn', () => {
    const s = SOURCES.find((x) => x.job === 'wideActive')!;
    expect(s.supplies).toMatch(/covers thinly or not at all/);
    expect(s.supplies).toMatch(/Stock tokens known to carry traded pools are read on every pass, the others in turn, so a token with nothing traded yet can wait several passes\./);
  });
  it('the wider collection needs the volume bar in force: they ship together', () => {
    expect(SOURCES.filter((s) => s.requires !== undefined).map((s) => [s.job, s.requires])).toEqual([['wideActive', 'moonVolumeUsd']]);
  });
  it('says a rolling figure is over the last 24 hours, never daily', () => {
    for (const id of ['new-launches', 'most-active', 'active-sweep', 'stock-tokens-planets']) {
      const s = SOURCES.find((x) => x.id === id)!;
      expect(s.supplies, id).toContain(ROLLING_WINDOW);
    }
    for (const s of SOURCES) expect(s.supplies, s.id).not.toMatch(/daily|last day/i);
  });
});

describe('GLOSSARY and LIMITS', () => {
  const altered = {
    moonLiquidityUsd: 61234,
    moonVolumeUsd: 6789,
    moonSilentDays: 11,
    moonDemoteLiquidityUsd: 31234,
    moonDemoteChecks: 3,
    moonDemoteMinGapSec: 129600,
    activeVolumeUsd: 7,
    fadeAfterDays: 41,
    heatLaunchUsd: 1750,
    heatCushionUsd: 12500,
    heatRatioCap: 17,
    surgeRatio: 4.5,
    surgeActivityUsd: 33333,
    normDays: 9,
  } satisfies Record<RuleId, number>;
  const rules = buildRules(altered);
  const phrase = (r: Rule): string => {
    switch (r.unit) {
      case 'usd': return usd(r.value);
      case 'days': return `${r.value} days`;
      case 'checks': return `${r.value} readings`;
      case 'ratio': return `${r.value} times`;
      case 'seconds': return span(r.value);
      default: return `${r.value}`;
    }
  };
  const defaults = Object.values(buildRules()).map(phrase);
  const entries = [
    ...GLOSSARY.map((g) => ({ name: g.id, text: g.text(rules), ruleIds: g.ruleIds })),
    ...LIMITS.map((l) => ({ name: l.id, text: l.text(rules), ruleIds: [] as RuleId[] })),
  ];
  const holds = (text: string, p: string): boolean =>
    p.startsWith('$') ? new RegExp(`${p.replace(/[$]/g, '\\$')}(?![\\d,])`).test(text) : text.includes(p);
  /** The default values a text types. The rolling window of the daily figures is a name, not a rule value, so it is taken out first. */
  // Blind spot: a demotion wait typed with the exact rolling-window words ("the last 24 hours") would be stripped and pass.
  const typedDefaults = (text: string): string[] => defaults.filter((d) => holds(text.replaceAll(ROLLING_WINDOW, ''), d));

  it('uses distinct, unusual values for the check', () => {
    expect(new Set(Object.values(altered)).size).toBe(14);
    for (const [id, v] of Object.entries(altered)) expect(buildRules()[id as RuleId].value).not.toBe(v);
  });
  it('holds no typed threshold: no default value appears when the values change', () => {
    for (const e of entries) expect(typedDefaults(e.text), e.name).toEqual([]);
  });
  it('still finds the demotion wait typed beside the rolling window', () => {
    expect(defaults).toContain('24 hours');
    expect(typedDefaults(`Volume over ${ROLLING_WINDOW}.`)).toEqual([]);
    expect(typedDefaults(`Volume over ${ROLLING_WINDOW}; readings 24 hours apart.`)).toEqual(['24 hours']);
    expect(typedDefaults(`Readings 24 hours apart.`)).toEqual(['24 hours']);
  });
  it('says a rolling figure is over the last 24 hours, never the last day', () => {
    for (const id of ['planet', 'asteroid', 'dust', 'faded']) {
      expect(GLOSSARY.find((g) => g.id === id)!.text(rules), id).toContain(ROLLING_WINDOW);
    }
    for (const e of entries) expect(e.text, e.name).not.toMatch(/last day|daily volume/i);
  });
  it('prints every rule an entry names, with the value it was given', () => {
    for (const e of entries) for (const id of e.ruleIds) expect(holds(e.text, phrase(rules[id])), `${e.name} omits ${id}`).toBe(true);
  });
  it('covers every design term and marks the sky-only ones', () => {
    expect(GLOSSARY.map((g) => g.id)).toEqual(['planet', 'star', 'moon', 'asteroid', 'dust', 'faded', 'belt', 'factory', 'constellation']);
    expect(GLOSSARY.filter((g) => g.shownIn === 'sky').map((g) => g.id)).toEqual(['belt', 'factory']);
    expect(GLOSSARY.filter((g) => g.shownIn === 'constellations').map((g) => g.id)).toEqual(['constellation']);
    expect(GLOSSARY.filter((g) => g.shownIn === 'replay')).toEqual([]);
    expect(LIMITS.filter((l) => l.shownIn === 'sky')).toEqual([]);
    expect(LIMITS.filter((l) => l.shownIn === 'constellations').map((l) => l.id)).toEqual(['constellations']);
    expect(LIMITS.filter((l) => l.shownIn === 'replay').map((l) => l.id)).toEqual(['replay-start', 'replay-reconstructed']);
    for (const l of LIMITS) expect(l.text(buildRules()).length).toBeGreaterThan(10);
  });
  it('the moon entry states entry and both ways out, from the rule values', () => {
    const moon = GLOSSARY.find((g) => g.id === 'moon')!;
    expect(moon.ruleIds).toEqual(expect.arrayContaining(['moonLiquidityUsd', 'moonVolumeUsd', 'moonDemoteLiquidityUsd', 'moonSilentDays']));
    const text = moon.text(rules);
    for (const p of ['$61,234', '$6,789', '$31,234', '11 days']) expect(text).toContain(p);
  });
  it('the limits that hold from recorder-v6 on need the volume bar in force', () => {
    expect(LIMITS.filter((l) => l.requires !== undefined).map((l) => [l.id, l.requires])).toEqual([
      ['not-memecoins', 'moonVolumeUsd'],
      ['wide-collection', 'moonVolumeUsd'],
    ]);
  });
  it('speaks of the liquidity demotion only where it names the demotion wait (silence is a second way)', () => {
    const details = LIMITS.find((l) => l.id === 'details-age')!.text(rules);
    expect(details).toContain(`A moon is demoted for low liquidity only on readings ${span(129600)} apart`);
    expect(rules.moonDemoteMinGapSec.reason).toContain(`loses the title for low liquidity only after staying low for ${span(129600)}`);
    expect(rules.moonDemoteMinGapSec.reason).not.toMatch(/should lose the title only/);
  });
  it('the moon entry states no rule that is not in force', () => {
    const moon = GLOSSARY.find((g) => g.id === 'moon')!;
    const inForce = new Set((Object.keys(altered) as RuleId[]).filter((id) => id !== 'moonVolumeUsd' && id !== 'moonSilentDays'));
    const text = moon.text(rules, inForce);
    for (const p of ['$61,234', '$31,234', '3 readings', span(129600)]) expect(text).toContain(p);
    expect(text).not.toContain('$6,789');
    expect(text).not.toContain('11 days');
    expect(text).not.toMatch(/two ways|quiet day|has not traded/);
    expect(moon.text(rules, new Set([...inForce, 'moonSilentDays']))).toContain('11 days');
    expect(moon.text(rules, new Set([...inForce, 'moonVolumeUsd']))).toContain('$6,789');
  });
  it('the moon entry says the low reading comes from a sweep or a wider pass only where the wider pass exists', () => {
    const moon = GLOSSARY.find((g) => g.id === 'moon')!;
    expect(moon.text(rules)).toMatch(/a sweep or a wider pass sees its liquidity under \$31,234/);
    expect(moon.text(rules)).not.toMatch(/full or active sweep/);
    const v5 = new Set((Object.keys(altered) as RuleId[]).filter((id) => id !== 'moonVolumeUsd' && id !== 'moonSilentDays'));
    expect(moon.text(rules, v5)).toMatch(/a full or active sweep sees its liquidity under \$31,234/);
    expect(moon.text(rules, v5)).not.toMatch(/wider/);
  });
  it('says in the tables, in words, that listed assets and quote currencies are not memecoins', () => {
    const l = LIMITS.find((x) => x.id === 'not-memecoins')!;
    expect(l.shownIn).toBe('tables');
    const text = l.text(rules);
    expect(text).toMatch(/listed tokenized asset/);
    expect(text).toMatch(/currencies/);
    expect(text).toMatch(/short fixed list of other tokenized assets that CoinGecko's stock list does not carry is left out too\./);
    expect(text).not.toMatch(/\d/);
  });
  it('says in the tables, in words, that the dust of stocks the main listing does not cover is incomplete', () => {
    const l = LIMITS.find((x) => x.id === 'wide-collection')!;
    expect(l.shownIn).toBe('tables');
    const text = l.text(rules);
    expect(text).toMatch(/dust/);
    expect(text).toMatch(/trade/);
    expect(text).not.toMatch(/\d/);
  });
  it('says in the tables that a zero liquidity or volume can mean the listing gave no value, in words', () => {
    const zero = LIMITS.filter((l) => l.shownIn === 'tables' && /\bzero\b/.test(l.text(rules)));
    expect(zero).toHaveLength(1);
    const text = zero[0]!.text(rules);
    expect(text).toMatch(/liquidity/i);
    expect(text).toMatch(/volume/i);
    expect(text).toMatch(/no value/i);
    expect(text).not.toMatch(/[\d$]/);
  });
  it('builds the factory entry from FACTORIES: their count and dex ids, nothing typed', () => {
    const factory = GLOSSARY.find((g) => g.id === 'factory')!;
    const text = factory.text(rules);
    expect(text).toContain(`There are ${FACTORIES.length}: `);
    for (const f of FACTORIES) expect(text).toContain(f.dex);
    expect(text).toContain(`${FACTORIES.at(-2)!.dex} and ${FACTORIES.at(-1)!.dex}.`);
    expect(text.match(/\d+/g)).toEqual([String(FACTORIES.length)]);
  });
  it('types no launchpad in the glossary source: the factory entry reads FACTORIES', () => {
    const src = readFileSync(fileURLToPath(new URL('../src/glossary.ts', import.meta.url)), 'utf8');
    for (const f of FACTORIES) expect(src.includes(f.dex), f.dex).toBe(false);
    expect(src).not.toMatch(/\bfive\b/i);
  });
});
