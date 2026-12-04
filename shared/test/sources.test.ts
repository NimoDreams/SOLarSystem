import { describe, expect, it } from 'vitest';
import { GLOSSARY, LIMITS } from '../src/glossary.js';
import { buildRules } from '../src/rules.js';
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
});

describe('GLOSSARY and LIMITS', () => {
  it('holds no typed threshold', () => {
    const a = buildRules();
    const b = buildRules({ moonLiquidityUsd: 77777, moonDemoteLiquidityUsd: 33333, fadeAfterDays: 41, activeVolumeUsd: 7 });
    const moon = GLOSSARY.find((g) => g.id === 'moon')!;
    expect(moon.text(b)).toContain('$77,777');
    expect(moon.text(b)).not.toContain('$50,000');
    expect(GLOSSARY.find((g) => g.id === 'faded')!.text(b)).toContain('41');
    for (const g of GLOSSARY) for (const id of g.ruleIds) expect(a[id]).toBeDefined();
  });
  it('covers every design term and marks the sky-only ones', () => {
    expect(GLOSSARY.map((g) => g.id)).toEqual(['planet', 'star', 'moon', 'asteroid', 'dust', 'faded', 'belt', 'factory', 'constellation']);
    expect(GLOSSARY.filter((g) => g.shownIn === 'sky').map((g) => g.id)).toEqual(['belt', 'factory', 'constellation']);
    expect(LIMITS.filter((l) => l.shownIn === 'sky').map((l) => l.id)).toEqual(['replay-start', 'constellations']);
    for (const l of LIMITS) expect(l.text(buildRules()).length).toBeGreaterThan(10);
  });
});
