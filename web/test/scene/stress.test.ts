import { buildRules, type Body } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { companyViews } from '../../src/data/merge.js';
import { MOONS_LABEL, moonsTarget, repeatBodies, repeatMoons, STRESS_LABEL, stressTarget, testSceneNote, testSceneNoteFor } from '../../src/scene/stress.js';
import { addr, body, company, meta, planetEntry, system } from '../data-fixtures.js';

const views = (bodies: Body[][]) =>
  companyViews(
    system(bodies.map((b, i) => company({ id: `c${i}`, planet: planetEntry({ bodies: b }) }))),
    buildRules(meta().rules),
  );

describe('the dev-only stress switch', () => {
  it('reads a whole number of bodies from ?stress=, and nothing else', () => {
    expect(stressTarget('?stress=20000')).toBe(20000);
    for (const s of ['', '?stress=', '?stress=0', '?stress=-5', '?stress=1e4', '?stress=9999999', '?stress=abc']) expect(stressTarget(s), s).toBeNull();
  });

  it('repeats belt bodies (never moons) with new mints until exactly the target exist', () => {
    const companies = views([
      [body(addr('m1'), 0, 1e5, 1e4), body(addr('a1'), 1, 100, 10), body(addr('d1'), 2, 1, 0)],
      [body(addr('a2'), 1, 100, 10)],
    ]);
    const out = repeatBodies(companies, 50);
    const all = out.flatMap((c) => c.planet?.bodies ?? []);
    const pieces = all.filter((b) => b[1] !== 0);
    expect(pieces).toHaveLength(50);
    expect(all.filter((b) => b[1] === 0)).toHaveLength(1);
    expect(new Set(all.map((b) => b[0])).size).toBe(all.length);
    // Already at or over the target: nothing changes.
    expect(repeatBodies(companies, 2).flatMap((c) => c.planet?.bodies ?? [])).toHaveLength(4);
  });
});

describe('the dev-only crowded moons switch', () => {
  it('reads 1 to 40 moons from ?moons=, and nothing else', () => {
    expect(moonsTarget('?moons=12')).toBe(12);
    expect(moonsTarget('?moons=40')).toBe(40);
    for (const s of ['', '?moons=0', '?moons=41', '?moons=1e1', '?moons=-3', '?moons=abc']) expect(moonsTarget(s), s).toBeNull();
    expect(MOONS_LABEL).toBe('Test scene: sample moons repeated');
  });

  it('repeats a planet\'s moons with new mints up to the count, and touches nothing else', () => {
    const companies = views([
      [body(addr('m1'), 0, 1e5, 1e4), body(addr('m2'), 0, 5e4, 1e3), body(addr('a1'), 1, 100, 10)],
      [body(addr('a2'), 1, 100, 10)],
      [body(addr('m3'), 0, 1e5, 1e4), body(addr('m4'), 0, 1e5, 1e4), body(addr('m5'), 0, 1e5, 1e4)],
    ]);
    const out = repeatMoons(companies, 3);
    const moonsOf = (c: (typeof out)[number]) => (c.planet?.bodies ?? []).filter((b) => b[1] === 0);
    expect(moonsOf(out[0]!)).toHaveLength(3);
    expect(new Set(moonsOf(out[0]!).map((b) => b[0])).size).toBe(3);
    expect(moonsOf(out[0]!)[2]![0]).toBe(`${moonsOf(out[0]!)[0]![0]}~1`);
    expect((out[0]!.planet?.bodies ?? []).filter((b) => b[1] === 1)).toEqual(companies[0]!.planet?.bodies.filter((b) => b[1] === 1));
    expect(out[1]).toBe(companies[1]);
    expect(out[2]).toBe(companies[2]);
    const nine = repeatMoons(companies, 9);
    expect(moonsOf(nine[0]!)).toHaveLength(9);
    expect(new Set((nine[0]!.planet?.bodies ?? []).map((b) => b[0])).size).toBe(nine[0]!.planet?.bodies.length);
    expect(moonsOf(nine[2]!)).toHaveLength(9);
  });
});

describe('the dev-only test scene note', () => {
  it('is null when no test scene is on', () => {
    expect(testSceneNote(null, null, null)).toBeNull();
  });

  it('names each scene alone', () => {
    expect(testSceneNote(100, null, null)).toBe(STRESS_LABEL);
    expect(testSceneNote(null, 'Replay label', null)).toBe('Replay label');
    expect(testSceneNote(null, null, 12)).toBe(MOONS_LABEL);
  });

  it('joins the stress or replay label with the moons label', () => {
    expect(testSceneNote(100, null, 12)).toBe(`${STRESS_LABEL}; ${MOONS_LABEL}`);
    expect(testSceneNote(null, 'Replay label', 12)).toBe(`Replay label; ${MOONS_LABEL}`);
  });

  it('lets the stress label win over the replay label', () => {
    expect(testSceneNote(100, 'Replay label', null)).toBe(STRESS_LABEL);
  });
});

describe('the test scene note read from the address', () => {
  it('is null for none and names the scenes that are on', () => {
    expect(testSceneNoteFor('')).toBeNull();
    expect(testSceneNoteFor('?moons=14')).toBe(MOONS_LABEL);
    expect(testSceneNoteFor('?stress=100&moons=14')).toBe(`${STRESS_LABEL}; ${MOONS_LABEL}`);
  });
});
