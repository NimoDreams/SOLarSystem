import type { Body } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import type { CoinView } from '../../src/data/merge.js';
import { hash01 } from '../../src/scene/sky/hash.js';
import { SCENE } from '../../src/scene/legend.js';
import { buildMoons, moonBehindGlobe, moonOrbitStep, moonPosition, outermostMoonOrbit } from '../../src/scene/sky/moons.js';
import { planet } from './sky-fixtures.js';

const row = (mint: string, tierSince: number | null, volume24hUsd: number | null, name: string | null = null): CoinView =>
  ({ mint, name, tierSince, volume24hUsd, companyId: 'p', tier: 'moon' }) as CoinView;
/** A moon body with a volume; the rows supply seniority. */
const moonBody = (mint: string, volume: number | null = 1): Body => [mint, 0, 1000, 50_000, volume];
/** Moon bodies and rows for the same mints, in seniority order given by `since`. */
const both = (list: Array<[string, number | null, number | null]>): [Body[], CoinView[]] => [
  list.map(([m, , v]) => moonBody(m, v)),
  list.map(([m, since, v]) => row(m, since, v)),
];

describe('buildMoons', () => {
  it('orders moons by seniority (longest a moon innermost, unknown last), then mint', () => {
    const [bodies, rows] = both([['c', null, 1], ['b', 200, 1], ['a', 100, 1], ['z', 200, 1], ['d', null, 1]]);
    expect(buildMoons(bodies, rows, 40).map((m) => m.mint)).toEqual(['a', 'b', 'z', 'c', 'd']);
  });
  it('draws exactly the moon bodies: a body with no row is drawn nameless and last, a row with no body is not drawn', () => {
    const bodies: Body[] = [moonBody('no-row'), moonBody('named'), ['asteroid', 1, 1000, 10, 10], ['dust', 2, 1000, 1, 0], moonBody('a-no-row')];
    const rows = [row('named', 500, 1, 'Named'), row('gone', 100, 1, 'Not a moon body now'), row('asteroid', 50, 1, 'Was a moon')];
    const ms = buildMoons(bodies, rows, 40);
    expect(ms.map((m) => [m.mint, m.name])).toEqual([
      ['named', 'Named'],
      ['a-no-row', null],
      ['no-row', null],
    ]);
    expect(buildMoons([], rows, 40)).toEqual([]);
  });
  it("takes the volume from the body, then from the row, else draws the smallest moon", () => {
    const bodies: Body[] = [moonBody('b', 1e6), moonBody('r', null), moonBody('n', null)];
    const rows = [row('b', 1, 1000), row('r', 2, 1e6), row('n', 3, null)];
    const [b, r, n] = buildMoons(bodies, rows, 40);
    expect(b!.radius).toBeCloseTo(10, 12);
    expect(r!.radius).toBeCloseTo(10, 12);
    expect(n!.radius).toBe(3);
  });
  it('starts orbits at 2.95 r and steps out 0.48 r per moon', () => {
    const [bodies, rows] = both([['a', 1, 1], ['b', 2, 1], ['c', 3, 1]]);
    expect(buildMoons(bodies, rows, 40).map((m) => m.orbit)).toEqual([2.95, 2.95 + 0.48, 2.95 + 0.96].map((v) => expect.closeTo(v, 12)));
  });
  it('buildMoons spaces 9 moons evenly from 2.95 to 5.35, in seniority order', () => {
    const [bodies, rows] = both(Array.from({ length: 9 }, (_, i) => [`m${i}`, 100 + i, 1]));
    const ms = buildMoons(bodies, rows, 40);
    expect(ms.map((m) => m.mint)).toEqual(Array.from({ length: 9 }, (_, i) => `m${i}`));
    expect(ms[0]!.orbit).toBeCloseTo(2.95, 10);
    expect(ms[8]!.orbit).toBeCloseTo(5.35, 10);
    expect(ms[4]!.orbit - ms[3]!.orbit).toBeCloseTo(0.3, 10);
  });
  it('buildMoons gives 200 moons 200 distinct, finite orbits', () => {
    const [bodies, rows] = both(Array.from({ length: 200 }, (_, i) => [`m${String(i).padStart(3, '0')}`, i, 1]));
    const orbits = buildMoons(bodies, rows, 40).map((m) => m.orbit);
    expect(new Set(orbits).size).toBe(200);
    expect(orbits.every(Number.isFinite)).toBe(true);
  });
  it('sizes a moon from 3 px at $1,000 to a quarter of the planet radius at $1,000,000, by logarithm', () => {
    const [bodies, rows] = both([['a', 1, null], ['b', 2, 1000], ['c', 3, 1e6], ['d', 4, 1e9], ['e', 5, Math.sqrt(1e3 * 1e6)], ['f', 6, 0]]);
    const [a, b, c, d, e, f] = buildMoons(bodies, rows, 40);
    expect(a!.radius).toBe(3);
    expect(b!.radius).toBeCloseTo(3, 12);
    expect(c!.radius).toBeCloseTo(10, 12);
    expect(d!.radius).toBeCloseTo(10, 12);
    expect(e!.radius).toBeCloseTo(6.5, 9);
    expect(f!.radius).toBe(3);
  });
  it('never draws a moon under 3 px, even beside a small planet', () => {
    const [m] = buildMoons([moonBody('a', 1e9)], [], 7);
    expect(m!.radius).toBe(3);
  });
  it('slows from 0.12 rad/s for the first moon to 0.05 for the eighth and beyond', () => {
    const [bodies, rows] = both(Array.from({ length: 10 }, (_, k): [string, number, number] => [`m${k}`, k, 1]));
    const ms = buildMoons(bodies, rows, 40);
    expect(ms[0]!.speed).toBeCloseTo(0.12, 12);
    expect(ms[7]!.speed).toBeCloseTo(0.05, 12);
    expect(ms[9]!.speed).toBeCloseTo(0.05, 12);
    expect(ms[3]!.speed).toBeCloseTo(0.12 - (0.07 * 3) / 7, 12);
  });
  it('keeps the name and takes the phase from the mint', () => {
    const [m] = buildMoons([moonBody('abc')], [row('abc', 1, 1, 'Moon Coin')], 20);
    expect(m!.name).toBe('Moon Coin');
    expect(m!.phase).toBeCloseTo(2 * Math.PI * hash01('abc', 'phase'), 12);
  });
});

describe('moonOrbitStep', () => {
  it('is today’s step up to the full count', () => {
    for (const n of [0, 1, 2, 6]) expect(moonOrbitStep(n)).toBe(0.48);
  });
  it('packs orbits so the outermost stays where the sixth was, however many moons', () => {
    for (const n of [7, 11, 12, 20, 40, 200]) expect(outermostMoonOrbit(n)).toBeCloseTo(5.35, 10);
  });
  it('is today\'s spacing up to six moons', () => {
    expect(outermostMoonOrbit(0)).toBe(0);
    expect(outermostMoonOrbit(1)).toBe(2.95);
    expect(outermostMoonOrbit(6)).toBeCloseTo(5.35, 10);
  });
  it('keeps every orbit distinct, finite and in seniority order at 40 and 200 moons', () => {
    for (const n of [40, 200]) {
      const list: Array<[string, number | null, number | null]> = Array.from({ length: n }, (_, i) => [`m${String(i).padStart(3, '0')}`, i + 1, 1]);
      const [bodies, rows] = both(list);
      const ms = buildMoons(bodies, rows, 40);
      expect(ms.map((m) => m.mint)).toEqual(list.map(([m]) => m));
      for (const m of ms) expect(Number.isFinite(m.orbit)).toBe(true);
      for (let k = 1; k < n; k++) expect(ms[k]!.orbit).toBeGreaterThan(ms[k - 1]!.orbit);
      expect(ms[n - 1]!.orbit).toBeCloseTo(5.35, 10);
    }
  });
  it('reads its numbers from the scene it is given', () => {
    // 0.48 times 3, over 4.
    expect(moonOrbitStep(5, { ...SCENE, moonOrbitFull: 4 })).toBeCloseTo(0.36, 10);
    expect(outermostMoonOrbit(9, { ...SCENE, moonOrbitFull: 4 })).toBeCloseTo(2.95 + 0.48 * 3, 10);
  });
});

describe('moonPosition with a turn (round-two design, 5)', () => {
  const belt = { inner: 1.55, outer: 2.45, squash: 0.4, tilt: 0.2 };
  const m = { mint: 'a', name: null, orbit: 3, radius: 4, share: 0, speed: 0.1, phase: 1 };
  it('a turn of 0.3 puts the moon where a moon of phase 0.3 greater is', () => {
    for (const t of [0, 7, 123.5]) {
      const a = moonPosition(belt, m, t, 0.3);
      const b = moonPosition(belt, { ...m, phase: m.phase + 0.3 }, t);
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.y).toBeCloseTo(b.y, 9);
      expect(a.near).toBe(b.near);
    }
  });
  it('with no turn it is where it always was', () => {
    expect(moonPosition(belt, m, 42, 0)).toEqual(moonPosition(belt, m, 42));
    expect(moonPosition(belt, m, 42)).toEqual(piecePointAt(belt, m.orbit, m.phase + m.speed * 42));
  });
});

/** A point on the tilted ellipse of radius `rho`, as the belt draws it. */
function piecePointAt(b: { squash: number; tilt: number }, rho: number, angle: number) {
  const x0 = rho * Math.cos(angle);
  const y0 = rho * Math.sin(angle) * b.squash;
  return { x: x0 * Math.cos(b.tilt) - y0 * Math.sin(b.tilt), y: x0 * Math.sin(b.tilt) + y0 * Math.cos(b.tilt), near: Math.sin(angle) > 0 };
}

describe('moonBehindGlobe (close-up round, 5)', () => {
  const p = planet('p', { az: 0, el: 0 }, 30);
  it('is true on the far half with the centre inside the globe, false outside it, on the near half, or exactly on its edge', () => {
    expect(moonBehindGlobe(p, { x: 0.3, y: -0.4, near: false })).toBe(true);
    expect(moonBehindGlobe(p, { x: 0.72, y: -0.96, near: false })).toBe(false);
    expect(moonBehindGlobe(p, { x: 0.3, y: 0.4, near: true })).toBe(false);
    expect(moonBehindGlobe(p, { x: 0.6, y: -0.8, near: false })).toBe(false);
    expect(moonBehindGlobe(p, { x: 0, y: -1, near: false })).toBe(false);
    expect(moonBehindGlobe(p, { x: 0, y: -0.999999, near: false })).toBe(true);
  });
  it('is the same for a planet of any size: the distance is in planet radii', () => {
    const big = planet('big', { az: 0, el: 0 }, 80);
    expect(moonBehindGlobe(big, { x: 0, y: -0.5, near: false })).toBe(true);
    expect(moonBehindGlobe(big, { x: 0, y: -1.2, near: false })).toBe(false);
  });
  it('is false for a place that is not a number', () => {
    expect(moonBehindGlobe(p, { x: NaN, y: 0, near: false })).toBe(false);
  });
});
