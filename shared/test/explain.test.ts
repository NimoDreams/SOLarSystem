import { describe, expect, it } from 'vitest';
import { explainEvent, explainHeat, explainTier, usd, utc, type TierFacts } from '../src/explain.js';
import { buildRules, RULES } from '../src/rules.js';
import { activity, heat } from '../src/planet.js';

const T = (iso: string): number => Date.parse(iso) / 1000;
const facts = (o: Partial<TierFacts>): TierFacts => ({
  tier: 'asteroid', tierSince: 0, liquidityUsd: null, volume24hUsd: null, lastActiveAt: null, lowSince: null, ...o,
});

describe('usd and utc', () => {
  it('prints whole dollars', () => {
    expect(usd(61200)).toBe('$61,200');
  });
  it('prints a UTC date', () => {
    expect(utc(T('2026-12-02T14:00:00Z'))).toBe('2 Dec 14:00 UTC');
    expect(utc(T('2026-11-01T09:05:00Z'))).toBe('1 Nov 09:05 UTC');
    expect(utc(T('2026-01-31T00:00:00Z'))).toBe('31 Jan 00:00 UTC');
  });
});

describe('explainTier', () => {
  const since = T('2026-12-02T14:00:00Z');
  const low = T('2026-12-03T09:00:00Z');
  it('explains a moon at or above the bar', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 61200 }), RULES, 0);
    expect(r.text).toBe('Moon: liquidity $61,200, at or above the $50,000 bar since 2 Dec 14:00 UTC.');
    expect(r.pending).toBeNull();
    expect(r.ruleIds).toEqual(['moonLiquidityUsd']);
  });
  it('explains a held moon between the bars', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 31000 }), RULES, 0);
    expect(r.text).toBe('Moon: liquidity $31,000 is under the $50,000 entry bar but not under $25,000, so it keeps the title. A moon since 2 Dec 14:00 UTC.');
    expect(r.pending).toBeNull();
    expect(r.ruleIds).toEqual(expect.arrayContaining(['moonLiquidityUsd', 'moonDemoteLiquidityUsd']));
  });
  it('explains a moon under the demotion bar with a pending demotion', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 21900, lowSince: low }), RULES, 0);
    expect(r.text).toContain('$21,900');
    expect(r.text).toContain('A moon since 2 Dec 14:00 UTC.');
    expect(r.pending).toBe('Liquidity has been under $25,000 since 3 Dec 09:00 UTC; it will be demoted if a fresh sweep reading at least 24 hours after that is still under.');
    expect(r.ruleIds).toEqual(expect.arrayContaining(['moonLiquidityUsd', 'moonDemoteLiquidityUsd', 'moonDemoteMinGapSec']));
  });
  it('gives no pending line to a low moon that has no low-since time', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 21900, lowSince: null }), RULES, 0);
    expect(r.pending).toBeNull();
    expect(r.text).toContain('A moon since 2 Dec 14:00 UTC.');
  });
  it('never claims a number for a moon with no liquidity', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since }), RULES, 0);
    expect(r.text).toContain('not available');
    expect(r.text).not.toMatch(/\$\d.*\$\d.*\$\d/);
  });
  it('explains an asteroid', () => {
    const r = explainTier(facts({ tier: 'asteroid', volume24hUsd: 420 }), RULES, 0);
    expect(r.text).toBe('Asteroid: not a moon, and 24 hour volume $420 is at least $1.');
    expect(r.ruleIds).toEqual(['activeVolumeUsd']);
  });
  it('explains dust', () => {
    const r = explainTier(facts({ tier: 'dust', volume24hUsd: 0, lastActiveAt: low }), RULES, 0);
    expect(r.text).toBe('Dust: not a moon, and 24 hour volume is under $1. Last active 3 Dec 09:00 UTC; it fades 30 days after that.');
    expect(r.ruleIds).toEqual(['activeVolumeUsd', 'fadeAfterDays']);
  });
  it('explains faded', () => {
    const r = explainTier(facts({ tier: 'faded', lastActiveAt: T('2026-11-01T09:00:00Z') }), RULES, 0);
    expect(r.text).toBe('Faded: no trading since 1 Nov 09:00 UTC, more than 30 days ago. It returns if it trades again.');
    expect(r.ruleIds).toEqual(['fadeAfterDays']);
  });
  it('prints not available for a missing fact, never a number', () => {
    expect(explainTier(facts({ tier: 'asteroid' }), RULES, 0).text).toContain('not available');
    expect(explainTier(facts({ tier: 'dust' }), RULES, 0).text).toContain('not available');
    expect(explainTier(facts({ tier: 'faded' }), RULES, 0).text).toContain('not available');
  });
  it('leaves out the since clause when the tier start is not known, and invents no time', () => {
    expect(explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 61200 }), RULES, 0).text).toBe('Moon: liquidity $61,200, at or above the $50,000 bar.');
    expect(explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 31000 }), RULES, 0).text).toBe(
      'Moon: liquidity $31,000 is under the $50,000 entry bar but not under $25,000, so it keeps the title.',
    );
    const low = explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 21900, lowSince: T('2026-12-03T09:00:00Z') }), RULES, 0);
    expect(low.text).toBe('Moon: liquidity $21,900 is under the $50,000 entry bar and under $25,000, but it has not been demoted yet.');
    expect(low.pending).toContain('3 Dec 09:00 UTC');
    expect(explainTier(facts({ tier: 'moon', tierSince: null }), RULES, 0).text).toBe('Moon: liquidity not available.');
    for (const tier of ['moon', 'asteroid', 'dust', 'faded'] as const) {
      expect(explainTier(facts({ tier, tierSince: null, liquidityUsd: 61200 }), RULES, 0).text).not.toMatch(/since\b.*(UTC|not available)|1 Jan/);
    }
  });
  it('follows the rule values', () => {
    const r = explainTier(facts({ tier: 'moon', liquidityUsd: 80000 }), buildRules({ moonLiquidityUsd: 75000 }), 0);
    expect(r.text).toContain('$75,000');
  });
});

describe('money in explanations is whole dollars', () => {
  it('explainTier, explainEvent and explainHeat never print cents', () => {
    const cents = /\$[\d,]+\.\d/;
    const tiers = [
      explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 836785.695 }), RULES, 0),
      explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 49999.6, lowSince: 0 }), RULES, 0),
      explainTier(facts({ tier: 'asteroid', volume24hUsd: 420.55 }), RULES, 0),
    ];
    expect(tiers[0]!.text).toBe('Moon: liquidity $836,785, at or above the $50,000 bar.');
    expect(tiers[1]!.text).toContain('$49,999 is under the $50,000 entry bar');
    expect(tiers[2]!.text).toBe('Asteroid: not a moon, and 24 hour volume $420 is at least $1.');
    const events = [
      explainEvent({ kind: 'launch', ruleId: null, detail: { liquidityUsd: 2486.4259 } }, RULES),
      explainEvent({ kind: 'promoted', ruleId: null, detail: { liquidityUsd: 61234.99, threshold: 50000.5 } }, RULES),
      explainEvent({ kind: 'demoted', ruleId: null, detail: { liquidityUsd: 21900.2, threshold: 25000 } }, RULES),
    ];
    expect(events[0]!.text).toBe('Launched with $2,486 of liquidity.');
    expect(events[1]!.text).toBe('Became a moon: liquidity $61,234, at or above the $50,000 bar.');
    const heat = explainHeat({ volume24hUsd: 12345.678, launches24h: 1, usualActivityUsd: 999.99, daysRecorded: 3 }, RULES);
    for (const t of [...tiers, ...events, heat].map((x) => x.text)) expect(t).not.toMatch(cents);
    expect(heat.text).toContain('$12,345 of 24 hour volume');
  });
});

describe('explainEvent', () => {
  it('explains a launch', () => {
    expect(explainEvent({ kind: 'launch', ruleId: null, detail: { liquidityUsd: 4100 } }, RULES).text).toBe('Launched with $4,100 of liquidity.');
    expect(explainEvent({ kind: 'launch', ruleId: null, detail: {} }, RULES).text).toBe('Launched; liquidity not available.');
  });
  it("names a launch's origin when given, as cleaned text", () => {
    const e = { kind: 'launch', ruleId: null, detail: { liquidityUsd: 4100 } };
    expect(explainEvent(e, RULES, { origin: 'pump-fun' }).text).toBe('Launched on pump-fun with $4,100 of liquidity.');
    expect(explainEvent({ ...e, detail: {} }, RULES, { origin: 'pump-fun' }).text).toBe('Launched on pump-fun; liquidity not available.');
    expect(explainEvent(e, RULES, { origin: null }).text).toBe('Launched with $4,100 of liquidity.');
    expect(explainEvent(e, RULES, { origin: '  \u200B ' }).text).toBe('Launched with $4,100 of liquidity.');
    expect(explainEvent(e, RULES, { origin: 'a\u202Eb' }).text).toBe('Launched on ab with $4,100 of liquidity.');
  });
  it('explains a promotion', () => {
    const r = explainEvent({ kind: 'promoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 61200, threshold: 50000 } }, RULES);
    expect(r.text).toBe('Became a moon: liquidity $61,200, at or above the $50,000 bar.');
    expect(r.ruleIds).toEqual(['moonLiquidityUsd']);
  });
  it('falls back to the rule values when a detail key is absent', () => {
    const r = explainEvent({ kind: 'promoted', ruleId: null, detail: {} }, buildRules({ moonLiquidityUsd: 75000 }));
    expect(r.text).toBe('Became a moon: liquidity not available, at or above the $75,000 bar.');
  });
  it('explains a demotion', () => {
    const r = explainEvent({ kind: 'demoted', ruleId: 'moonDemoteLiquidityUsd', detail: { liquidityUsd: 21900, threshold: 25000, checks: 2 } }, RULES);
    expect(r.text).toBe('Demoted: liquidity $21,900, still under $25,000 on 2 sweep readings at least 24 hours apart.');
    expect(r.pending).toBeNull();
    expect(r.ruleIds).toContain('moonDemoteLiquidityUsd');
    expect(explainEvent({ kind: 'demoted', ruleId: null, detail: {} }, RULES).text).toContain('$25,000 on 2 sweep readings');
  });
  it('cleans an unknown kind and never returns a non-string', () => {
    const k = 'a' + String.fromCodePoint(0x202e) + 'b';
    expect(explainEvent({ kind: k, ruleId: null, detail: {} }, RULES).text).toBe('ab');
    for (const bad of [{}, 42, null]) {
      expect(explainEvent({ kind: bad as unknown as string, ruleId: null, detail: {} }, RULES).text).toBe('not available');
    }
  });
  it('uses checks from the detail only when it is a positive integer', () => {
    for (const checks of [0, -1, 1.5, Number.NaN]) {
      expect(explainEvent({ kind: 'demoted', ruleId: null, detail: { checks } }, RULES).text).toContain('on 2 sweep readings');
    }
    expect(explainEvent({ kind: 'demoted', ruleId: null, detail: { checks: 3 } }, RULES).text).toContain('on 3 sweep readings');
  });
  it('explains a star becoming a planet', () => {
    expect(explainEvent({ kind: 'star_to_planet', ruleId: null, detail: {} }, RULES).text).toBe('Its first memecoin was recorded, so this stock became a planet.');
  });
  it('gives an unknown kind as plain text with no rules', () => {
    expect(explainEvent({ kind: 'weird<kind>', ruleId: null, detail: {} }, RULES)).toEqual({ text: 'weird<kind>', pending: null, ruleIds: [] });
  });
});

describe('explainHeat', () => {
  it('compares activity with the usual level', () => {
    const r = explainHeat({ volume24hUsd: 50000, launches24h: 3, usualActivityUsd: 10000, daysRecorded: 7 }, RULES);
    expect(r.activityUsd).toBe(53000);
    expect(r.ratio).toBeCloseTo(63000 / 20000, 10);
    expect(r.surging).toBe(true);
    expect(r.newPlanet).toBe(false);
    expect(r.text).toContain('$53,000');
    expect(r.text).toContain('$10,000');
    expect(r.ruleIds).toEqual(expect.arrayContaining(['heatLaunchUsd', 'heatCushionUsd', 'surgeRatio']));
  });
  it('needs real money to surge, and caps the ratio', () => {
    const small = explainHeat({ volume24hUsd: 20000, launches24h: 0, usualActivityUsd: 0, daysRecorded: 7 }, RULES);
    expect(small.surging).toBe(false);
    const big = explainHeat({ volume24hUsd: 9e9, launches24h: 0, usualActivityUsd: 0, daysRecorded: 7 }, RULES);
    expect(big.ratio).toBe(20);
  });
  it('compares a new planet with itself', () => {
    const r = explainHeat({ volume24hUsd: 90000, launches24h: 0, usualActivityUsd: 0, daysRecorded: 0 }, RULES);
    expect(r.newPlanet).toBe(true);
    expect(r.ratio).toBe(1);
    expect(r.surging).toBe(false);
    expect(r.text).toContain('not known yet');
  });
  it('uses the same formula as planet heat, including input cleaning', () => {
    for (const volume24hUsd of [Number.NaN, -500, 12345]) {
      const r = explainHeat({ volume24hUsd, launches24h: 2, usualActivityUsd: 100, daysRecorded: 7 }, RULES);
      const h = heat(activity(volume24hUsd, 2), 100);
      expect(r.ratio).toBe(h.ratio);
      expect(r.surging).toBe(h.surging);
    }
  });
  it('follows the given rules for the surge verdict', () => {
    const p = { volume24hUsd: 40000, launches24h: 0, usualActivityUsd: 20000, daysRecorded: 7 };
    expect(explainHeat(p, RULES).surging).toBe(false);
    expect(explainHeat(p, buildRules({ surgeRatio: 1.5 })).surging).toBe(true);
  });
  it('says when the ratio is capped', () => {
    const r = explainHeat({ volume24hUsd: 9e9, launches24h: 0, usualActivityUsd: 0, daysRecorded: 7 }, RULES);
    expect(r.text).toContain('cap of 20 times');
    expect(explainHeat({ volume24hUsd: 100, launches24h: 0, usualActivityUsd: 0, daysRecorded: 7 }, RULES).text).not.toContain('cap');
  });
});
