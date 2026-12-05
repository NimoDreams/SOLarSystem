import { buildRules, RULE_VALUES, ROLLING_WINDOW, type RuleId } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { LEGEND, SCENE, type SceneValues } from '../../src/scene/legend.js';

/** SCENE with every number doubled. */
const doubledScene = Object.fromEntries(
  Object.entries(SCENE).map(([k, v]) => [k, Array.isArray(v) ? v.map((x: number) => 2 * x) : 2 * (v as number)]),
) as unknown as SceneValues;
const doubledRules = buildRules(Object.fromEntries(Object.entries(RULE_VALUES).map(([k, v]) => [k, 2 * v])) as Record<RuleId, number>);

/** The runs of digits in a text, with their separators. The rolling window is a name from shared, not a number. */
const numbers = (text: string): string[] => text.replaceAll(ROLLING_WINDOW, '').match(/\d(?:[\d,.]*\d)?/g) ?? [];

describe('LEGEND', () => {
  it('has one entry for each thing the sky shows, in order', () => {
    expect(LEGEND.map((e) => e.id)).toEqual([
      'planet-size',
      'planet-direction',
      'halo',
      'rings',
      'body-colour',
      'belt-position',
      'belt-brightness',
      'gold-pieces',
      'moons',
      'stars',
      'factories',
      'not-drawn',
    ]);
    for (const e of LEGEND) {
      expect(e.title.length, e.id).toBeGreaterThan(2);
      expect(e.text().length, e.id).toBeGreaterThan(40);
    }
  });

  it('prints no number that SCENE or RULES does not hold', () => {
    for (const e of LEGEND) {
      const real = numbers(e.text());
      const doubled = numbers(e.text(doubledScene, doubledRules));
      expect(doubled, e.id).toHaveLength(real.length);
      real.forEach((n, i) => expect(doubled[i], `${e.id}: ${n}`).not.toBe(n));
    }
  });

  it('the check finds a typed number', () => {
    const typed = (s: SceneValues): string => `Up to ${s.maxFlights} flights, glide over 3 seconds.`;
    const real = numbers(typed(SCENE));
    const doubled = numbers(typed(doubledScene));
    expect(real.filter((n, i) => doubled[i] === n)).toEqual(['3']);
  });

  it('prints the scales the plan names, from SCENE', () => {
    const all = LEGEND.map((e) => e.text()).join(' ');
    for (const s of ['$100,000', '$500', '$25,000', '$1,000', '$1,000,000', '$10 million', '$1 trillion', '180 days', '14%', '24 hours', '5 minutes', '3 seconds', '12 ']) {
      expect(all, s).toContain(s);
    }
  });

  it('says where planets sit as the layout places them: the hottest ahead, the quietest behind, in loose rows counted from SCENE', () => {
    const entry = LEGEND.find((e) => e.id === 'planet-direction')!;
    const text = entry.text();
    expect(SCENE.rowElevationsDeg).toHaveLength(3);
    expect(text).toContain('The hottest planet is straight ahead');
    expect(text).toContain('the quietest meet behind you');
    expect(text).toContain('three loose rows');
    expect(text).not.toMatch(/to its (right|left)/);
    const four = entry.text({ ...SCENE, rowElevationsDeg: [0, 1, 2, 3] });
    expect(four).toContain('four loose rows');
    expect(four).not.toContain('three');
  });

  it('speaks plainly: no dashes for pauses, no talk of quota or cost', () => {
    for (const e of LEGEND) {
      const t = e.text();
      expect(t, e.id).not.toMatch(/—|–| - /);
      expect(t, e.id).not.toMatch(/quota|budget|rate limit|calls? (a|per|each) day|\d[\d,]* calls|cost/i);
      expect(t, e.id).not.toMatch(/radians|rad\/s|hash|gnomonic|azimuth|NaN/i);
    }
  });
});
