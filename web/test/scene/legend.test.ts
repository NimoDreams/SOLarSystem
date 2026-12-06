import { buildRules, RULE_VALUES, ROLLING_WINDOW, type RuleId } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { LEGEND, REPLAY_LEGEND, SCENE, type ReplayValues, type SceneValues } from '../../src/scene/legend.js';

/** SCENE with every number doubled. */
const doubledScene = Object.fromEntries(
  Object.entries(SCENE).map(([k, v]) => [k, Array.isArray(v) ? v.map((x: number) => 2 * x) : 2 * (v as number)]),
) as unknown as SceneValues;
// The recording step is worded "by the hour" (no digit) at one hour: it is doubled in a test of its own.
const doubledReplay = {
  ...(Object.fromEntries(Object.entries(REPLAY_LEGEND).map(([k, v]) => [k, 2 * v])) as unknown as ReplayValues),
  stepSec: REPLAY_LEGEND.stepSec,
};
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
      'constellations',
      'factories',
      'not-drawn',
      'keys',
      'replay',
    ]);
    expect(LEGEND.filter((e) => e.shownIn === 'replay').map((e) => e.id)).toEqual(['replay']);
    expect(LEGEND.filter((e) => e.shownIn === 'constellations').map((e) => e.id)).toEqual(['constellations']);
    for (const e of LEGEND) {
      expect(e.title.length, e.id).toBeGreaterThan(2);
      expect(e.text().length, e.id).toBeGreaterThan(40);
    }
  });

  it('prints no number that SCENE or RULES does not hold', () => {
    for (const e of LEGEND) {
      const real = numbers(e.text());
      const doubled = numbers(e.text(doubledScene, doubledRules, doubledReplay));
      expect(doubled, e.id).toHaveLength(real.length);
      real.forEach((n, i) => expect(doubled[i], `${e.id}: ${n}`).not.toBe(n));
    }
  });

  it('explains replay from REPLAY, SCHEDULE and the state step: the ruler, both speeds, the hour, the money step, what is today\'s and launches only', () => {
    const t = LEGEND.find((e) => e.id === 'replay')!.text();
    for (const s of ['30 days', '12 seconds', '1 hour of data a second', '24 hours', '30 minutes', '19%', "today's", 'pool creation time', 'UTC']) {
      expect(t, s).toContain(s);
    }
    expect(REPLAY_LEGEND.moneyShare).toBeCloseTo(0.19, 2);
    // States to the hour, from REPLAY_STEP_SEC: another step changes the words.
    const replay = LEGEND.find((e) => e.id === 'replay')!;
    expect(t).toContain('States were recorded by the hour');
    expect(replay.text(SCENE, undefined, { ...REPLAY_LEGEND, stepSec: 7200 })).toContain('States were recorded every 2 hours');
    expect(replay.text(SCENE, undefined, { ...REPLAY_LEGEND, stepSec: 1800 })).toContain('States were recorded every 30 minutes');
  });

  it('explains the constellations: real stocks moved from their place, an arbitrary choice, tributes not data, the zoom from SCENE', () => {
    const entry = LEGEND.find((e) => e.id === 'constellations')!;
    expect(entry.title).toBe('Constellations');
    const t = entry.text();
    expect(t).toContain(`${String(SCENE.constellationZoom)} times`);
    for (const s of ['real tokenized stock', 'its own place', 'means nothing', 'arbitrary', 'tributes, not data']) expect(t, s).toContain(s);
    expect(entry.text({ ...SCENE, constellationZoom: 2.5 })).toContain('2.5 times');
  });

  it('names the keys of the sky as they are built: arrows, Page Down and Page Up, Esc and /', () => {
    const entry = LEGEND.find((e) => e.id === 'keys')!;
    expect(entry.shownIn).toBeUndefined();
    const t = entry.text();
    for (const s of ['arrow keys', 'Page Down and Page Up', 'hottest first', 'Esc', 'memecoin card first, then the selected company, then a selected constellation', 'The / key', 'search box', 'compass strip', 'search and the tables']) {
      expect(t, s).toContain(s);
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
