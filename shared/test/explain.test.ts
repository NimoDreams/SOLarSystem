import { describe, expect, it } from 'vitest';
import { explainEvent, explainHeat, explainTier, usd, utc, type TierFacts } from '../src/explain.js';
import { ALL_RULES, buildRules, RULE_VALUES, RULES, type RuleId } from '../src/rules.js';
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
  const day = 86400;
  it('explains a moon by the entry rule and its figures now', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 61200, volume24hUsd: 420, lastActiveAt: since }), RULES, since + 3600);
    expect(r.text).toBe(
      'Moon since 2 Dec 14:00 UTC: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $61,200, 24 hour volume $420.',
    );
    expect(r.pending).toBeNull();
    expect(r.ruleIds).toEqual(expect.arrayContaining(['moonLiquidityUsd', 'moonVolumeUsd']));
  });
  it('starts with Moon: when the tier start is not known', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 61200, volume24hUsd: 420 }), RULES, 0);
    expect(r.text).toBe('Moon: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $61,200, 24 hour volume $420.');
  });
  it('explains a moon under the demotion bar with a pending demotion', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 12900, volume24hUsd: 10, lowSince: low, lastActiveAt: low }), RULES, low + 60);
    expect(r.text).toContain('Now: liquidity $12,900');
    expect(r.pending).toBe('Liquidity has been under $15,000 since 3 Dec 09:00 UTC; it will be demoted if a fresh sweep reading at least 24 hours after that is still under.');
    expect(r.ruleIds).toEqual(expect.arrayContaining(['moonLiquidityUsd', 'moonDemoteLiquidityUsd', 'moonDemoteMinGapSec']));
  });
  it('gives no pending line to a low moon that has no low-since time', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 12900, lowSince: null }), RULES, 0);
    expect(r.pending).toBeNull();
  });
  it('says when a moon has not traded for more than a day', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 61200, volume24hUsd: 0, lastActiveAt: low }), RULES, low + day + 1);
    expect(r.pending).toBe('No trading since 3 Dec 09:00 UTC; it loses the title after 7 days without trading.');
    expect(r.ruleIds).toContain('moonSilentDays');
  });
  it('gives no silence line within a day of the last trade, or with no last trade time', () => {
    expect(explainTier(facts({ tier: 'moon', liquidityUsd: 61200, lastActiveAt: low }), RULES, low + day).pending).toBeNull();
    expect(explainTier(facts({ tier: 'moon', liquidityUsd: 61200, lastActiveAt: null }), RULES, low + 30 * day).pending).toBeNull();
  });
  it('prefers the low-since line when a moon is both low and silent', () => {
    const r = explainTier(facts({ tier: 'moon', liquidityUsd: 12900, lowSince: low, lastActiveAt: low - 3 * day }), RULES, low + day);
    expect(r.pending).toContain('Liquidity has been under $15,000 since 3 Dec 09:00 UTC');
  });
  it('never claims a number for a moon with null facts', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since }), RULES, 0);
    expect(r.text).toBe(
      'Moon since 2 Dec 14:00 UTC: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity not available, 24 hour volume not available.',
    );
    expect(r.pending).toBeNull();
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
    const low = explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 12900, lowSince: T('2026-12-03T09:00:00Z') }), RULES, 0);
    expect(low.text).toBe('Moon: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $12,900, 24 hour volume not available.');
    expect(low.pending).toContain('3 Dec 09:00 UTC');
    for (const tier of ['moon', 'asteroid', 'dust', 'faded'] as const) {
      expect(explainTier(facts({ tier, tierSince: null, liquidityUsd: 61200 }), RULES, 0).text).not.toMatch(/since\b.*(UTC|not available)|1 Jan/);
    }
  });
  it('follows the rule values', () => {
    const r = explainTier(facts({ tier: 'moon', liquidityUsd: 80000 }), buildRules({ moonLiquidityUsd: 75000, moonVolumeUsd: 7100 }), 0);
    expect(r.text).toContain('$75,000');
    expect(r.text).toContain('$7,100');
    const silent = explainTier(facts({ tier: 'moon', liquidityUsd: 80000, lastActiveAt: 0 }), buildRules({ moonSilentDays: 9 }), 2 * 86400);
    expect(silent.pending).toContain('after 9 days without trading');
  });
});

describe('money in explanations is whole dollars', () => {
  it('explainTier, explainEvent and explainHeat never print cents', () => {
    const cents = /\$[\d,]+\.\d/;
    const tiers = [
      explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 836785.695, volume24hUsd: 4999.9 }), RULES, 0),
      explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 14999.6, lowSince: 0 }), RULES, 0),
      explainTier(facts({ tier: 'asteroid', volume24hUsd: 420.55 }), RULES, 0),
    ];
    expect(tiers[0]!.text).toBe('Moon: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $836,785, 24 hour volume $4,999.');
    expect(tiers[1]!.pending).toContain('under $15,000');
    expect(tiers[1]!.text).toContain('liquidity $14,999');
    expect(tiers[2]!.text).toBe('Asteroid: not a moon, and 24 hour volume $420 is at least $1.');
    const events = [
      explainEvent({ kind: 'launch', ruleId: null, detail: { liquidityUsd: 2486.4259 } }, RULES),
      explainEvent({ kind: 'promoted', ruleId: null, detail: { liquidityUsd: 61234.99, threshold: 50000.5 } }, RULES),
      explainEvent({ kind: 'promoted', ruleId: null, detail: { liquidityUsd: 61234.99, threshold: 25000, volume24hUsd: 7400.8, volumeThreshold: 5000 } }, RULES),
      explainEvent({ kind: 'demoted', ruleId: null, detail: { liquidityUsd: 21900.2, threshold: 25000 } }, RULES),
    ];
    expect(events[0]!.text).toBe('Launched with $2,486 of liquidity.');
    expect(events[1]!.text).toBe('Became a moon: liquidity $61,234, at or above the $50,000 bar.');
    expect(events[2]!.text).toBe('Became a moon: liquidity $61,234 and 24 hour volume $7,400, at or above $25,000 and $5,000.');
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
  it('explains a promotion with both values from the event', () => {
    const r = explainEvent(
      { kind: 'promoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 61200, threshold: 25000, volume24hUsd: 7400, volumeThreshold: 5000 } },
      RULES,
    );
    expect(r.text).toBe('Became a moon: liquidity $61,200 and 24 hour volume $7,400, at or above $25,000 and $5,000.');
    expect(r.ruleIds).toEqual(['moonLiquidityUsd', 'moonVolumeUsd']);
  });
  it('takes the volume bar from the rules when a promotion with volume has none', () => {
    const r = explainEvent({ kind: 'promoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 61200, volume24hUsd: 7400 } }, buildRules({ moonVolumeUsd: 7100 }));
    expect(r.text).toBe('Became a moon: liquidity $61,200 and 24 hour volume $7,400, at or above $25,000 and $7,100.');
  });
  it('explains a promotion written before the volume bar, from liquidity alone', () => {
    const r = explainEvent({ kind: 'promoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 61200, threshold: 50000 } }, RULES);
    expect(r.text).toBe('Became a moon: liquidity $61,200, at or above the $50,000 bar.');
    expect(r.ruleIds).toEqual(['moonLiquidityUsd']);
  });
  it('explains a demotion for silence', () => {
    const r = explainEvent({ kind: 'demoted', ruleId: 'moonSilentDays', detail: { daysSinceActive: 8, threshold: 7 } }, RULES);
    expect(r.text).toBe('Demoted: no trading for 7 days.');
    expect(r.ruleIds).toEqual(['moonSilentDays']);
    expect(explainEvent({ kind: 'demoted', ruleId: 'moonSilentDays', detail: {} }, buildRules({ moonSilentDays: 9 })).text).toBe('Demoted: no trading for 9 days.');
  });
  it('explains a demotion when the rule changed, by the half that failed', () => {
    const vol = explainEvent(
      { kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { liquidityUsd: 400000, threshold: 25000, volume24hUsd: 0, volumeThreshold: 5000 } },
      RULES,
    );
    expect(vol.text).toBe('Demoted when the rule changed: 24 hour volume $0 is under $5,000.');
    expect(vol.ruleIds).toEqual(['moonLiquidityUsd', 'moonVolumeUsd']);
    const liq = explainEvent(
      { kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { liquidityUsd: 21900, threshold: 25000, volume24hUsd: 9000, volumeThreshold: 5000 } },
      RULES,
    );
    expect(liq.text).toBe('Demoted when the rule changed: liquidity $21,900 is under $25,000.');
    const liq2 = explainEvent({ kind: 'demoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 21900, threshold: 25000 } }, RULES);
    expect(liq2.text).toBe('Demoted when the rule changed: liquidity $21,900 is under $25,000.');
  });
  it('names both halves when both failed at the rule change', () => {
    const r = explainEvent(
      { kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { liquidityUsd: 21900, threshold: 25000, volume24hUsd: 120, volumeThreshold: 5000 } },
      RULES,
    );
    expect(r.text).toBe('Demoted when the rule changed: liquidity $21,900 is under $25,000 and 24 hour volume $120 is under $5,000.');
    const fromRules = explainEvent({ kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { liquidityUsd: 21900, volume24hUsd: 120 } }, buildRules({ moonLiquidityUsd: 31000, moonVolumeUsd: 7100 }));
    expect(fromRules.text).toBe('Demoted when the rule changed: liquidity $21,900 is under $31,000 and 24 hour volume $120 is under $7,100.');
  });
  it('names no figure in a rule-change demotion when both halves were met', () => {
    const r = explainEvent(
      { kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { liquidityUsd: 400000, threshold: 25000, volume24hUsd: 9000, volumeThreshold: 5000 } },
      RULES,
    );
    expect(r.text).toBe('Demoted when the rule changed.');
  });
  it('prints no number for a null fact in a rule-change demotion', () => {
    expect(explainEvent({ kind: 'demoted', ruleId: 'moonVolumeUsd', detail: {} }, RULES).text).toBe('Demoted when the rule changed.');
    expect(explainEvent({ kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { liquidityUsd: 400000 } }, RULES).text).toBe('Demoted when the rule changed.');
    expect(explainEvent({ kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { volume24hUsd: 0 } }, RULES).text).toBe(
      'Demoted when the rule changed: 24 hour volume $0 is under $5,000.',
    );
  });
  it('explains a demotion', () => {
    const r = explainEvent({ kind: 'demoted', ruleId: 'moonDemoteLiquidityUsd', detail: { liquidityUsd: 12900, threshold: 15000, checks: 2 } }, RULES);
    expect(r.text).toBe('Demoted: liquidity $12,900, still under $15,000 on 2 sweep readings at least 24 hours apart.');
    expect(r.pending).toBeNull();
    expect(r.ruleIds).toContain('moonDemoteLiquidityUsd');
    expect(explainEvent({ kind: 'demoted', ruleId: null, detail: {} }, RULES).text).toContain('$15,000 on 2 sweep readings');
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

describe('a promotion falls back to the rules it is given', () => {
  it('falls back to the rule values when a detail key is absent', () => {
    const rules = buildRules({ moonLiquidityUsd: 75000, moonVolumeUsd: 7100 });
    const old = explainEvent({ kind: 'promoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 80000 } }, rules);
    expect(old.text).toBe('Became a moon: liquidity $80,000, at or above the $75,000 bar.');
    const both = explainEvent({ kind: 'promoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 80000, volume24hUsd: 7400 } }, rules);
    expect(both.text).toBe('Became a moon: liquidity $80,000 and 24 hour volume $7,400, at or above $75,000 and $7,100.');
  });
});

describe('only the rules in force are explained (a recorder-v5 meta has no volume bar and no silence limit)', () => {
  // The twelve rules recorder-v5 publishes, with its moon bars.
  const V5 = new Set<RuleId>(['moonLiquidityUsd', 'moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec', 'activeVolumeUsd', 'fadeAfterDays', 'heatLaunchUsd', 'heatCushionUsd', 'heatRatioCap', 'surgeRatio', 'surgeActivityUsd', 'normDays']);
  const v5 = buildRules({ moonLiquidityUsd: 50000, moonDemoteLiquidityUsd: 25000 }, V5);
  const since = T('2026-12-02T14:00:00Z');
  const day = 86400;
  it('every rule is in force by default', () => {
    expect([...ALL_RULES].sort()).toEqual(Object.keys(RULE_VALUES).sort());
  });
  it('explains a moon by liquidity alone', () => {
    const r = explainTier(facts({ tier: 'moon', tierSince: since, liquidityUsd: 61200, volume24hUsd: 420, lastActiveAt: since }), v5, since + 3600, { inForce: V5 });
    expect(r.text).toBe('Moon since 2 Dec 14:00 UTC: it had at least $50,000 of liquidity. Now: liquidity $61,200, 24 hour volume $420.');
    expect(r.ruleIds).toEqual(['moonLiquidityUsd']);
    expect(explainTier(facts({ tier: 'moon', tierSince: null, liquidityUsd: 61200, volume24hUsd: 420 }), v5, 0, { inForce: V5 }).text).toBe(
      'Moon: it had at least $50,000 of liquidity. Now: liquidity $61,200, 24 hour volume $420.',
    );
  });
  it('gives no silence line, but still the low-since line', () => {
    const silent = explainTier(facts({ tier: 'moon', liquidityUsd: 61200, volume24hUsd: 0, lastActiveAt: since }), v5, since + 3 * day, { inForce: V5 });
    expect(silent.pending).toBeNull();
    expect(silent.ruleIds).not.toContain('moonSilentDays');
    const low = explainTier(facts({ tier: 'moon', liquidityUsd: 12900, lowSince: since, lastActiveAt: since }), v5, since + 3 * day, { inForce: V5 });
    expect(low.pending).toBe('Liquidity has been under $25,000 since 2 Dec 14:00 UTC; it will be demoted if a fresh sweep reading at least 24 hours after that is still under.');
  });
  it('links a tier only to rules in force', () => {
    const noChecks = new Set([...V5].filter((id) => id !== 'moonDemoteChecks'));
    const low = explainTier(facts({ tier: 'moon', liquidityUsd: 12900, lowSince: since }), v5, since + 60, { inForce: noChecks });
    expect(low.ruleIds).toEqual(['moonLiquidityUsd', 'moonDemoteLiquidityUsd', 'moonDemoteMinGapSec']);
    const dust = explainTier(facts({ tier: 'dust', volume24hUsd: 0 }), v5, 0, { inForce: new Set(['fadeAfterDays']) });
    expect(dust.ruleIds).toEqual(['fadeAfterDays']);
  });
  it('explains a promotion by liquidity alone, whatever the event holds', () => {
    const r = explainEvent(
      { kind: 'promoted', ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 61200, volume24hUsd: 7400 } },
      v5,
      { inForce: V5 },
    );
    expect(r.text).toBe('Became a moon: liquidity $61,200, at or above the $50,000 bar.');
    expect(r.ruleIds).toEqual(['moonLiquidityUsd']);
  });
  it('names no volume bar it was not given in a rule-change demotion, and links only rules in force', () => {
    const r = explainEvent({ kind: 'demoted', ruleId: 'moonVolumeUsd', detail: { liquidityUsd: 21900, threshold: 25000, volume24hUsd: 120 } }, v5, { inForce: V5 });
    expect(r.text).toBe('Demoted when the rule changed: liquidity $21,900 is under $25,000.');
    expect(r.ruleIds).toEqual(['moonLiquidityUsd']);
    const silent = explainEvent({ kind: 'demoted', ruleId: 'moonSilentDays', detail: { threshold: 7 } }, v5, { inForce: V5 });
    expect(silent.text).toBe('Demoted: no trading for 7 days.');
    expect(silent.ruleIds).toEqual([]);
  });
  it('the moon bar states liquidity alone when the volume bar is not in force', () => {
    expect(v5.moonLiquidityUsd.statement).toBe("A memecoin becomes a moon when the liquidity of its deepest pool is at least $50,000.");
    expect(v5.moonLiquidityUsd.reason).not.toMatch(/volume/i);
    expect(buildRules({ moonLiquidityUsd: 50000 }).moonLiquidityUsd.statement).toContain('24 hour volume');
  });
});
