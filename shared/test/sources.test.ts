import { describe, expect, it } from 'vitest';
import { GLOSSARY, LIMITS } from '../src/glossary.js';
import { buildRules, span, usd, type Rule, type RuleId } from '../src/rules.js';
import { SCHEDULE } from '../src/schedule.js';
import { SOURCES } from '../src/sources.js';

describe('SOURCES', () => {
  it('every job has a source and every source names real intervals', () => {
    const jobs = ['newLaunches', 'mostActive', 'activeSweep', 'fullSweep', 'stockMarkets', 'companyList', 'stockTokensPlanets', 'stockTokensStars', 'tokenDetails'];
    expect(SOURCES.map((s) => s.job).sort()).toEqual([...jobs].sort());
    for (const s of SOURCES) {
      expect(s.every.length).toBeGreaterThan(0);
      for (const k of s.every) expect(SCHEDULE[k]).toBeGreaterThan(0);
      expect(s.endpoint.startsWith('/')).toBe(true);
    }
  });
  it('prints no interval, page count or number in what a source supplies', () => {
    for (const s of SOURCES) expect(s.supplies).not.toMatch(/\d|minute|hour|day|week|once|twice/i);
  });
});

describe('GLOSSARY and LIMITS', () => {
  const altered = {
    moonLiquidityUsd: 61234,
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

  it('uses distinct, unusual values for the check', () => {
    expect(new Set(Object.values(altered)).size).toBe(12);
    for (const [id, v] of Object.entries(altered)) expect(buildRules()[id as RuleId].value).not.toBe(v);
  });
  it('holds no typed threshold: no default value appears when the values change', () => {
    for (const e of entries) for (const d of defaults) expect(holds(e.text, d), `${e.name} types ${d}`).toBe(false);
  });
  it('prints every rule an entry names, with the value it was given', () => {
    for (const e of entries) for (const id of e.ruleIds) expect(holds(e.text, phrase(rules[id])), `${e.name} omits ${id}`).toBe(true);
  });
  it('covers every design term and marks the sky-only ones', () => {
    expect(GLOSSARY.map((g) => g.id)).toEqual(['planet', 'star', 'moon', 'asteroid', 'dust', 'faded', 'belt', 'factory', 'constellation']);
    expect(GLOSSARY.filter((g) => g.shownIn === 'sky').map((g) => g.id)).toEqual(['belt', 'factory', 'constellation']);
    expect(LIMITS.filter((l) => l.shownIn === 'sky').map((l) => l.id)).toEqual(['replay-start', 'constellations']);
    for (const l of LIMITS) expect(l.text(buildRules()).length).toBeGreaterThan(10);
  });
});
