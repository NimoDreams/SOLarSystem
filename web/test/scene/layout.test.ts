import { buildRules, FACTORIES, keys } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import {
  factoryDirs,
  layoutPlanets,
  relayout,
  starDir,
  systemBox,
  type PlanetIn,
  type PlanetPlace,
  type SystemIn,
} from '../../src/scene/sky/layout.js';
import { companyViews } from '../../src/data/merge.js';
import { readMeta, readSystem } from '../../src/data/validate.js';
import { SCENE } from '../../src/scene/legend.js';
import { beltShape } from '../../src/scene/sky/belt.js';
import { hash01 } from '../../src/scene/sky/hash.js';
import { labelDrop } from '../../src/scene/sky/labelMetrics.js';
import { buildSky, systemsOf } from '../../src/scene/sky/model.js';
import { outermostMoonOrbit } from '../../src/scene/sky/moons.js';
import { planetOnScreen, viewportOf, wrapAz } from '../../src/scene/sky/project.js';
import { issuerRing } from '../../src/scene/sky/rings.js';
import { sampleFiles } from '../data-fixtures.js';

type P = PlanetIn;

const ROWS = SCENE.rowElevationsDeg.length;
const RAD = Math.PI / 180;
/** `n` planets of one weight, ranked in order, without moons or belts. */
const equal = (n: number, prefix = 'p', moons = 0, belt = false): P[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, weight: 5, heatRank: i + 1, moons, belt }));
const bySlot = (m: ReadonlyMap<string, PlanetPlace>) => [...m.entries()].map(([id, p]) => ({ id, ...p })).sort((a, b) => a.slot - b.slot);
/** The shortest signed way from one azimuth to another. */
const delta = (from: number, to: number): number => {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
};
const box = (id: string, place: PlanetPlace, s: SystemIn) => systemBox(id, place.radius, s.moons, s.belt);
/** An angle on the sky for scene units at the landing zoom. */
const ang = (u: number) => (Math.atan(u / SCENE.focalRef) * 180) / Math.PI;
/** The id-independent worst case of a belt's tilt and squash. */
const K_MAX = Math.hypot(Math.sin(SCENE.beltTiltMax), (SCENE.beltSquashMin + SCENE.beltSquashRange) * Math.cos(SCENE.beltTiltMax));
/** Half the tallest box any planet can have: the largest, with six moons or more, at the worst tilt and squash. */
const TALLEST = ang(SCENE.radiusMax * 5.35 * K_MAX + SCENE.radiusMax * SCENE.moonRadiusShare);
/** Each row's start, as the rule gives it, for a row holding `count` planets. */
const rowStart = (row: number, count: number): number =>
  ([0, SCENE.rowStartShift, -SCENE.rowStartShift, SCENE.rowStartShiftLowest][row]! * 360) / count;
/** How far a planet wishes to drift from its row's height, from its id. */
const wishOf = (id: string): number => (2 * hash01(id, 'row-el') - 1) * SCENE.rowDriftDeg;
/** `n` planets of SCENE.radiusMax with six moons and a belt, and one small one so the rest are at the largest radius. */
const allLargest = (n: number): P[] => [
  ...Array.from({ length: n }, (_, i) => ({ id: `w${i}`, weight: 10, heatRank: i + 1, moons: 6, belt: true })),
  { id: 'small', weight: 0, heatRank: null, moons: 0, belt: false },
];

/** A small seeded generator (mulberry32): the same skies every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A generated sky: `n` planets, weights and ranks mixed and some null, 0..maxMoons moons, belts or not. */
function sky(seed: number, n: number, maxMoons: number): P[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => ({
    id: `s${seed}-${i}`,
    weight: r() < 0.1 ? null : Math.round(r() * 1000),
    heatRank: r() < 0.2 ? null : 1 + Math.floor(r() * 3 * n),
    moons: Math.floor(r() * (maxMoons + 1)),
    belt: r() < 0.7,
  }));
}

/** Each row's total claim, worked out by the rule from the places and systems given. */
function claimsByRow(ps: ReadonlyArray<SystemIn>, places: ReadonlyMap<string, PlanetPlace>): number[] {
  const totals = new Array<number>(ROWS).fill(0);
  for (const p of ps) {
    const place = places.get(p.id)!;
    const row = place.slot % ROWS;
    const b = box(p.id, place, p);
    totals[row]! += (2 * ang(b.halfWidth) + ang(SCENE.systemGap)) / Math.cos((Math.abs(SCENE.rowElevationsDeg[row]!) + SCENE.rowDriftDeg) * RAD);
  }
  return totals;
}

/** Every pair of planets whose boxes are closer than the gap both in azimuth and in elevation. */
function tooClose(ps: ReadonlyArray<SystemIn>, places: ReadonlyMap<string, PlanetPlace>, skip?: (a: PlanetPlace, b: PlanetPlace) => boolean): string[] {
  const bad: string[] = [];
  const gap = ang(SCENE.systemGap);
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = places.get(ps[i]!.id)!;
      const b = places.get(ps[j]!.id)!;
      if (skip?.(a, b)) continue;
      const ba = box(ps[i]!.id, a, ps[i]!);
      const bb = box(ps[j]!.id, b, ps[j]!);
      const cosEl = Math.cos(Math.max(Math.abs(a.dir.el), Math.abs(b.dir.el)) * RAD);
      const clearAz = Math.abs(wrapAz(a.dir.az - b.dir.az)) * cosEl >= ang(ba.halfWidth) + ang(bb.halfWidth) + gap - 1e-9;
      const clearEl = Math.abs(a.dir.el - b.dir.el) >= ang(ba.halfHeight) + ang(bb.halfHeight) + gap - 1e-9;
      if (!clearAz && !clearEl) bad.push(`${ps[i]!.id} / ${ps[j]!.id}`);
    }
  }
  return bad;
}

describe('systemBox', () => {
  it('is the reach plus the largest moon, the ellipse’s height for the planet’s tilt and squash, and never less than the ring', () => {
    const id = 'box-1';
    const r = 20;
    const shape = beltShape(id, r);
    const k = Math.hypot(Math.sin(shape.tilt), shape.squash * Math.cos(shape.tilt));
    const moon = Math.max(SCENE.moonRadiusMin, r * SCENE.moonRadiusShare);
    const reach = r * outermostMoonOrbit(3);
    expect(systemBox(id, r, 3, true)).toEqual({ halfWidth: reach + moon, halfHeight: reach * k + moon });
    // Twenty moons reach no further than six.
    expect(systemBox(id, r, 20, false)).toEqual(systemBox(id, r, 6, false));
    // A belt alone: its outer edge, no moon.
    const belt = r * shape.outer;
    const ring = issuerRing(r, SCENE.issuerRingWidest)!;
    const edge = ring.radius + ring.width;
    expect(systemBox(id, r, 0, true)).toEqual({ halfWidth: Math.max(belt, edge), halfHeight: Math.max(belt * k, edge) });
    // Neither: the widest issuer ring a planet of its size can wear.
    expect(systemBox(id, r, 0, false)).toEqual({ halfWidth: edge, halfHeight: edge });
    expect(systemBox(id, r, 0, false).halfWidth).toBeGreaterThan(r);
  });
});

describe('layoutPlanets', () => {
  it('the rows fit two of the tallest possible boxes plus the gap', () => {
    expect(ROWS).toBe(4);
    const rows = [...SCENE.rowElevationsDeg].sort((a, b) => a - b);
    for (let i = 1; i < rows.length; i++) expect(rows[i]! - rows[i - 1]!).toBeGreaterThanOrEqual(2 * TALLEST + ang(SCENE.systemGap));
    // No planet's box is taller than that.
    for (let i = 0; i < 200; i++) {
      const b = systemBox(`t${i}`, SCENE.radiusMax, 40, true);
      expect(ang(b.halfHeight)).toBeLessThanOrEqual(TALLEST + 1e-12);
    }
  });

  it('keeps the band between the launchpads and the constellations', () => {
    expect(Math.max(...SCENE.rowElevationsDeg) + TALLEST).toBeLessThan(SCENE.rowDriftTopDeg);
    expect(SCENE.rowDriftTopDeg).toBe(21.7);
    expect(Math.min(...SCENE.rowElevationsDeg) - TALLEST).toBeGreaterThan(SCENE.factoryElevationDeg + 2);
    expect(SCENE.factoryElevationDeg).toBe(-29);
    expect(SCENE.factoryElevationDeg).toBeGreaterThanOrEqual(-SCENE.tiltLimitDeg);
  });

  it('shares a row\u2019s spare unevenly, by id', () => {
    expect(SCENE.rowShareMin).toBe(0.2);
    expect(SCENE.rowShareRange).toBe(1.6);
    // Ids that start with their number, which the hash spreads (ids that differ only at the end hash alike).
    const ps: P[] = Array.from({ length: 40 }, (_, i) => ({ id: `${i}-share`, weight: 5, heatRank: i + 1, moons: 0, belt: false }));
    const places = bySlot(layoutPlanets(ps));
    const inRow = places.filter((p) => p.slot % ROWS === 0);
    const byIdIn = new Map(ps.map((p) => [p.id, p]));
    const gap = ang(SCENE.systemGap);
    const cos = Math.cos((Math.abs(SCENE.rowElevationsDeg[0]!) + SCENE.rowDriftDeg) * RAD);
    const claims = inRow.map((p) => (2 * ang(box(p.id, p, byIdIn.get(p.id)!).halfWidth) + gap) / cos);
    const spare = 360 - claims.reduce((a, b) => a + b, 0);
    expect(spare).toBeGreaterThan(0);
    const weights = inRow.map((p) => (p.radius * SCENE.arcPerRadius + SCENE.arcBase) * (SCENE.rowShareMin + SCENE.rowShareRange * hash01(p.id, 'row-share')));
    const wsum = weights.reduce((a, b) => a + b, 0);
    const shares = weights.map((w) => (spare * w) / wsum);
    expect(Math.max(...shares)).toBeGreaterThan(3 * Math.min(...shares));
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(spare, 9);
  });

  it('no two boxes are closer than the gap, for generated skies', () => {
    let checked = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const n = 1 + (seed * 37) % 80;
      const ps = sky(seed, n, 20);
      const places = layoutPlanets(ps);
      // Where a row's claims exceed the circle they are scaled and may overlap (tested below); every other sky is clear.
      if (claimsByRow(ps, places).some((t) => t > 360)) continue;
      checked++;
      expect(tooClose(ps, places), `seed ${seed}`).toEqual([]);
    }
    expect(checked).toBeGreaterThan(150);
  });

  it("the recorded sample's four rows each fit the circle", () => {
    const files = sampleFiles();
    const json = (k: string): unknown => JSON.parse(files.get(k)!.toString('utf8'));
    const meta = readMeta(json(keys.meta))!;
    const sys = readSystem(json(keys.system))!;
    const m = buildSky({ companies: companyViews(sys, buildRules(meta.rules)), moons: [], nowSec: meta.generatedAt });
    expect(m.planets.length).toBeGreaterThan(100);
    const totals = claimsByRow(systemsOf(m), new Map(m.planets.map((p) => [p.id, p.place])));
    expect(totals).toHaveLength(ROWS);
    for (const t of totals) expect(t).toBeLessThanOrEqual(360);
  });

  // Measured after plan 11's uneven gaps (8 Dec 2026): a tilted view was never guaranteed clear (plan 10), and at full tilt
  // this sky then had a few camera positions where one pair met. Re-measured with the drift into empty sky (plan 11,
  // task 2): 2 camera positions, 1 pair. Re-measured with the label counted under a drifted planet (plan 11, task 3):
  // none, so the test now asserts none.
  it('is clear on screen wherever the camera looks, level or at full tilt', () => {
    const ps = sky(4242, 40, 12);
    const places = layoutPlanets(ps);
    expect(claimsByRow(ps, places).every((t) => t <= 360)).toBe(true);
    const vp = viewportOf(1600, 900)!;
    const bad: string[] = [];
    const tilted: string[] = [];
    let pairs = 0;
    for (let az = -180; az < 180; az += 15) {
      for (const tilt of [-30, 0, 30]) {
        const cam = { az, tilt, zoom: 1 };
        const seen = ps.flatMap((p) => {
          const place = places.get(p.id)!;
          const at = planetOnScreen(place.dir, cam, vp);
          if (at === null) return [];
          const b = box(p.id, place, p);
          return [{ id: p.id, x: at.x, y: at.y, hw: b.halfWidth * at.px, hh: b.halfHeight * at.px }];
        });
        for (let i = 0; i < seen.length; i++) {
          for (let j = i + 1; j < seen.length; j++) {
            const a = seen[i]!;
            const b = seen[j]!;
            pairs++;
            if (Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.y - b.y) < a.hh + b.hh) {
              (tilt === 0 ? bad : tilted).push(`${a.id} / ${b.id} at az ${az}, tilt ${tilt}`);
            }
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
    expect(tilted).toEqual([]);
  });

  // The known limit, as measured (plan 10, final review): at tilts of 20 to 30 degrees a tilted view turns each row 12
  // to 15 degrees on screen towards the sides while systems stay square to the screen, so the boxes of two big systems
  // in neighbouring rows can meet there. In the crowded development scene (9 or 14 moons a planet) only the boxes met,
  // and only tilted up; their true edges never did. In the fullest all-largest sky (64 planets of SCENE.radiusMax with
  // six moons and belts), looking down, the orbit-and-belt edges of 3 pairs meet at the tilt limit (30 degrees down),
  // and counting the moons on them (the system as drawn) pairs meet at 20 and 30 degrees down (4 and 24 pairs). The cut
  // covers it. So this test asserts only what holds:
  // neighbours in the same row are clear at every tilt, and planets of different rows at a level or gently tilted view,
  // among the boxes that reach into the window (off it, at a gentle tilt, boxes of the fullest sky can meet unseen).
  // Plan 11 (8 Dec 2026): with uneven gaps, planets of different rows were clear at a level view and met in one place at
  // a tilt of 10 degrees. Re-measured with the drift into empty sky (plan 11, task 2): none meet at 10 degrees; with the
  // label counted (plan 11, task 3): none, so the test now asserts none.
  it('the largest systems, packed: same-row neighbours clear at every tilt tried, different rows clear when level and at 10 degrees', () => {
    /** `n` planets of SCENE.radiusMax with six moons and a belt, and one small one so the rest are at the largest radius. */
    const largest = (n: number): P[] => [
      ...Array.from({ length: n }, (_, i) => ({ id: `w${i}`, weight: 10, heatRank: i + 1, moons: 6, belt: true })),
      { id: 'small', weight: 0, heatRank: null, moons: 0, belt: false },
    ];
    // The fullest such sky in which every row still fits.
    let fullest = 4;
    while (claimsByRow(largest(fullest + 4), layoutPlanets(largest(fullest + 4))).every((t) => t <= 360)) fullest += 4;
    expect(fullest).toBeGreaterThanOrEqual(60);
    const vp = viewportOf(1600, 900)!;
    const bad: string[] = [];
    const tiltedAcross: string[] = [];
    let same = 0;
    let across = 0;
    for (const n of [16, fullest]) {
      const ps = largest(n);
      const places = layoutPlanets(ps);
      expect(places.get('w0')!.radius).toBe(SCENE.radiusMax);
      expect(claimsByRow(ps, places).every((t) => t <= 360)).toBe(true);
      for (let az = -180; az < 180; az += 15) {
        for (const tilt of [-30, -10, 0, 10, 30]) {
          const cam = { az, tilt, zoom: 1 };
          const seen = ps.flatMap((p) => {
            const place = places.get(p.id)!;
            const at = planetOnScreen(place.dir, cam, vp);
            if (at === null) return [];
            const b = box(p.id, place, p);
            const hw = b.halfWidth * at.px;
            const hh = b.halfHeight * at.px;
            // Only boxes that reach into the window: two boxes off it cannot be seen to meet.
            if (at.x + hw < 0 || at.x - hw > vp.w || at.y + hh < 0 || at.y - hh > vp.h) return [];
            return [{ id: p.id, row: place.slot % ROWS, x: at.x, y: at.y, hw, hh }];
          });
          for (let i = 0; i < seen.length; i++) {
            for (let j = i + 1; j < seen.length; j++) {
              const a = seen[i]!;
              const b = seen[j]!;
              const sameRow = a.row === b.row;
              if (!sameRow && Math.abs(tilt) > 10) continue;
              if (sameRow) same++;
              else across++;
              if (Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.y - b.y) < a.hh + b.hh) {
                (!sameRow && tilt !== 0 ? tiltedAcross : bad).push(`n ${n}: ${a.id} / ${b.id} at az ${az}, tilt ${tilt}`);
              }
            }
          }
        }
      }
    }
    expect(same).toBeGreaterThan(1000);
    expect(across).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
    expect(tiltedAcross).toEqual([]);
  });

  it('deals slots to four rows in turn and keeps the hottest at azimuth 0', () => {
    const ps = sky(7, 60, 9);
    const all = bySlot(layoutPlanets(ps));
    expect(all.map((p) => p.slot)).toEqual(Array.from({ length: 60 }, (_, i) => i));
    for (const p of all) {
      const row = p.slot % ROWS;
      expect(Math.abs(p.dir.el - SCENE.rowElevationsDeg[row]!), p.id).toBeLessThanOrEqual(SCENE.rowDriftDeg);
    }
    const [mid, up, low, lowest] = SCENE.rowElevationsDeg;
    expect(up).toBeGreaterThan(mid!);
    expect(low).toBeLessThan(mid!);
    expect(lowest).toBeLessThan(low!);
    expect(Object.is(all[0]!.dir.az, 0)).toBe(true);
    for (let i = 0; i < 50; i++) {
      const q = equal(7, `h${i}-`, i % 9, i % 2 === 0);
      expect(Object.is(layoutPlanets(q).get(q[0]!.id)!.dir.az, 0)).toBe(true);
    }
  });

  it('gives each planet its claim and a share of the spare, walking right then left from the row’s start, nudged within its share', () => {
    const ps = sky(99, 48, 12);
    const places = layoutPlanets(ps);
    const byIdIn = new Map(ps.map((p) => [p.id, p]));
    const all = bySlot(places);
    const gap = ang(SCENE.systemGap);
    for (let row = 0; row < ROWS; row++) {
      const inRow = all.filter((p) => p.slot % ROWS === row);
      const cos = Math.cos((Math.abs(SCENE.rowElevationsDeg[row]!) + SCENE.rowDriftDeg) * RAD);
      const claims = inRow.map((p) => (2 * ang(box(p.id, p, byIdIn.get(p.id)!).halfWidth) + gap) / cos);
      const spare = 360 - claims.reduce((a, b) => a + b, 0);
      expect(spare).toBeGreaterThan(0);
      const weights = inRow.map((p) => (p.radius * SCENE.arcPerRadius + SCENE.arcBase) * (SCENE.rowShareMin + SCENE.rowShareRange * hash01(p.id, 'row-share')));
      const wsum = weights.reduce((a, b) => a + b, 0);
      const shares = weights.map((w) => (spare * w) / wsum);
      const arcs = claims.map((c, j) => c + shares[j]!);
      const start = rowStart(row, inRow.length);
      let right = arcs[0]! / 2;
      let left = -arcs[0]! / 2;
      inRow.forEach((p, j) => {
        let base = 0;
        if (j > 0 && j % 2 === 1) {
          base = right + arcs[j]! / 2;
          right += arcs[j]!;
        } else if (j > 0) {
          base = left - arcs[j]! / 2;
          left -= arcs[j]!;
        }
        const want = p.slot === 0 ? 0 : (2 * hash01(p.id, 'row-az') - 1) * Math.min(SCENE.rowAzJitter * arcs[j]!, shares[j]! / 2);
        expect(delta(start + base, p.dir.az), p.id).toBeCloseTo(want, 9);
      });
      expect(right - left).toBeCloseTo(360, 9);
    }
    // The second of the middle row is to the right of the first, the third to the left.
    expect(all[ROWS]!.dir.az).toBeGreaterThan(0);
    expect(all[2 * ROWS]!.dir.az).toBeLessThan(0);
  });

  it("each planet sits on its wish's side of its row, no further than its wish, inside the bounds", () => {
    expect(SCENE.rowDriftDeg).toBe(5.5);
    expect(SCENE.rowDriftTurnDeg).toBe(15);
    expect('rowElJitterDeg' in SCENE).toBe(false);
    const ps: P[] = Array.from({ length: 400 }, (_, i) => ({ id: `planet-${i}`, weight: i % 40, heatRank: i + 1, moons: i % 7, belt: i % 3 > 0 }));
    const byIdIn = new Map(ps.map((p) => [p.id, p]));
    const all = bySlot(layoutPlanets(ps));
    const offs = new Set<string>();
    for (const p of all) {
      const wish = wishOf(p.id);
      const off = p.dir.el - SCENE.rowElevationsDeg[p.slot % ROWS]!;
      expect(off * wish, p.id).toBeGreaterThanOrEqual(0);
      expect(Math.abs(off), p.id).toBeLessThanOrEqual(Math.abs(wish) + 1e-9);
      if (wish !== 0) expect(off / wish, p.id).toBeCloseTo(Math.round((off / wish) * 10) / 10, 9);
      if (off !== 0) {
        const hh = ang(box(p.id, p, byIdIn.get(p.id)!).halfHeight);
        expect(p.dir.el + hh, p.id).toBeLessThanOrEqual(SCENE.rowDriftTopDeg);
        // Below, its label counts too, where that reaches lower than its box.
        expect(p.dir.el - Math.max(hh, ang(labelDrop(p.id, p.radius))), p.id).toBeGreaterThanOrEqual(SCENE.factoryElevationDeg + 2);
      }
      offs.add(off.toFixed(6));
    }
    expect(offs.size).toBeGreaterThan(300);
  });

  it('the planets in front are off their row lines', () => {
    const front: number[] = [];
    const every: number[] = [];
    for (const seed of [11, 22, 33, 44, 55, 66]) {
      for (const p of bySlot(layoutPlanets(sky(seed, 107, 6)))) {
        const off = Math.abs(p.dir.el - SCENE.rowElevationsDeg[p.slot % ROWS]!);
        every.push(off);
        if (p.slot < 16) front.push(off);
      }
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(front).toHaveLength(96);
    expect(mean(front)).toBeGreaterThan(2);
    expect(mean(every)).toBeGreaterThan(2);
  });

  it("a drifted planet's label stays out of the system below, and nothing drifts up into a label", () => {
    const gap = ang(SCENE.systemGap);
    const bad: string[] = [];
    let tested = 0;
    for (const seed of [11, 22, 33, 44, 55, 66]) {
      const ps = sky(seed, 107, 6);
      const places = layoutPlanets(ps);
      const all = ps.map((p) => {
        const place = places.get(p.id)!;
        const b = box(p.id, place, p);
        const row = place.slot % ROWS;
        return {
          id: p.id,
          row,
          az: place.dir.az,
          el: place.dir.el,
          hw: ang(b.halfWidth),
          hh: ang(b.halfHeight),
          label: ang(labelDrop(p.id, place.radius)),
          home: place.dir.el === SCENE.rowElevationsDeg[row]!,
        };
      });
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const a = all[i]!;
          const b = all[j]!;
          if (a.row === b.row || (a.home && b.home)) continue;
          const dx = Math.abs(wrapAz(a.az - b.az)) * Math.cos(Math.max(Math.abs(a.el), Math.abs(b.el)) * RAD);
          if (dx >= a.hw + b.hw + gap) continue;
          tested++;
          const [upper, lower] = a.el >= b.el ? [a, b] : [b, a];
          // The label's bottom, or the box's own bottom where that is lower.
          if (upper.el - lower.el < Math.max(upper.label, upper.hh) + lower.hh + gap - 1e-9) bad.push(`${upper.id} over ${lower.id} (seed ${seed})`);
        }
      }
    }
    expect(tested).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });

  it("a drifted planet's label stays above the launchpads", () => {
    const bottom = SCENE.factoryElevationDeg + 2;
    const low: string[] = [];
    let drifted = 0;
    for (const seed of [11, 22, 33, 44, 55, 66]) {
      for (const p of bySlot(layoutPlanets(sky(seed, 107, 6)))) {
        if (p.dir.el === SCENE.rowElevationsDeg[p.slot % ROWS]!) continue;
        drifted++;
        const labelBottom = p.dir.el - ang(labelDrop(p.id, p.radius));
        if (labelBottom < bottom) low.push(`${p.id} label bottom ${labelBottom.toFixed(2)} (seed ${seed})`);
      }
    }
    expect(drifted).toBeGreaterThan(300);
    expect(low).toEqual([]);
  });

  it('clear on screen at tilts up to 20 degrees for six skies of 107, and no worse than measured at 30', () => {
    const vp = viewportOf(1600, 900)!;
    const gentle: string[] = [];
    const full: string[] = [];
    let pairs = 0;
    for (const seed of [11, 22, 33, 44, 55, 66]) {
      const ps = sky(seed, 107, 6);
      const places = layoutPlanets(ps);
      for (let az = -180; az < 180; az += 15) {
        for (const tilt of [-30, -20, -10, 0, 10, 20, 30]) {
          const cam = { az, tilt, zoom: 1 };
          const seen = ps.flatMap((p) => {
            const place = places.get(p.id)!;
            const at = planetOnScreen(place.dir, cam, vp);
            if (at === null) return [];
            const b = box(p.id, place, p);
            return [{ id: p.id, x: at.x, y: at.y, hw: b.halfWidth * at.px, hh: b.halfHeight * at.px }];
          });
          for (let i = 0; i < seen.length; i++) {
            for (let j = i + 1; j < seen.length; j++) {
              const a = seen[i]!;
              const b = seen[j]!;
              pairs++;
              if (Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.y - b.y) < a.hh + b.hh) {
                (Math.abs(tilt) <= 20 ? gentle : full).push(`${a.id} / ${b.id} at az ${az}, tilt ${tilt}`);
              }
            }
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(10000);
    expect(gentle).toEqual([]);
    // Measured with the label counted under a drifted planet (plan 11, task 3): 1 (19 before it, plan 11, task 2); still 1
    // with the label kept above the launchpads (plan 11, whole-plan review). The pair lies wholly off the window.
    expect(full.length).toBeLessThanOrEqual(1);
  });

  it("a planet hemmed in above and below stays at its row's height", () => {
    let fullest = 4;
    while (claimsByRow(allLargest(fullest + 4), layoutPlanets(allLargest(fullest + 4))).every((t) => t <= 360)) fullest += 4;
    expect(fullest).toBeGreaterThanOrEqual(60);
    let hemmed = 0;
    for (const p of bySlot(layoutPlanets(allLargest(fullest)))) {
      const row = p.slot % ROWS;
      const off = p.dir.el - SCENE.rowElevationsDeg[row]!;
      expect(Number.isFinite(off), p.id).toBe(true);
      expect(Math.abs(off), p.id).toBeLessThanOrEqual(SCENE.rowDriftDeg + 1e-9);
      // The upper and lowest rows have free sky outside them (up to the constellations, down to the launchpads) and may drift.
      if (p.id.startsWith('w') && (row === 0 || row === 2)) {
        hemmed++;
        expect(Math.abs(off), p.id).toBeLessThan(0.2);
      }
    }
    expect(hemmed).toBe(fullest / 2);
  });

  it('scales a row that cannot fit and throws nothing', () => {
    const many: P[] = Array.from({ length: 2000 }, (_, i) => ({ id: `m${i}`, weight: i % 7 === 0 ? null : (i * 13) % 101, heatRank: i % 11 === 0 ? null : i, moons: 20, belt: true }));
    const places = layoutPlanets(many);
    expect(places.size).toBe(2000);
    for (const p of places.values()) for (const v of [p.dir.az, p.dir.el, p.radius, p.slot]) expect(Number.isFinite(v)).toBe(true);
    expect(new Set([...places.values()].map((p) => p.slot)).size).toBe(2000);
    // One row too full: it is scaled, and the other rows are still clear.
    const ps: P[] = Array.from({ length: 120 }, (_, i) =>
      i % ROWS === 0 ? { id: `big${i}`, weight: 100, heatRank: i + 1, moons: 20, belt: true } : { id: `small${i}`, weight: 0, heatRank: i + 1, moons: 0, belt: false },
    );
    const full = layoutPlanets(ps);
    const totals = claimsByRow(ps, full);
    expect(totals[0]).toBeGreaterThan(360);
    expect(totals.slice(1).every((t) => t <= 360)).toBe(true);
    for (const p of full.values()) for (const v of [p.dir.az, p.dir.el]) expect(Number.isFinite(v)).toBe(true);
    expect(tooClose(ps, full, (a, b) => a.slot % ROWS === 0 && b.slot % ROWS === 0)).toEqual([]);
    // The full row's planets are spread evenly round its circle, in arcs that sum to 360.
    const row0 = bySlot(full).filter((p) => p.slot % ROWS === 0);
    expect(new Set(row0.map((p) => p.dir.az.toFixed(6))).size).toBe(row0.length);
  });

  it('survives none, 1, 2 and 3 planets: empty rows divide nothing by zero, the hottest at 0', () => {
    expect(layoutPlanets([]).size).toBe(0);
    for (const n of [1, 2, 3]) {
      for (const [moons, belt] of [[0, false], [6, true], [20, true]] as const) {
        const ps = equal(n, `few${n}-`, moons, belt);
        const m = layoutPlanets(ps);
        expect(m.size).toBe(n);
        for (const p of m.values()) for (const v of [p.dir.az, p.dir.el, p.radius, p.slot]) expect(Number.isFinite(v)).toBe(true);
        expect(Object.is(m.get(ps[0]!.id)!.dir.az, 0)).toBe(true);
        expect(tooClose(ps, m)).toEqual([]);
      }
    }
    const mid = (SCENE.radiusMin + SCENE.radiusMax) / 2;
    expect(layoutPlanets([{ id: 'a', weight: null, heatRank: null, moons: 0, belt: false }]).get('a')).toEqual({ dir: { az: 0, el: expect.any(Number) }, radius: mid, slot: 0 });
  });

  it('a system growing keeps slots, sizes and sides, and nothing overlaps', () => {
    let rowMoved = false;
    for (let seed = 300; seed < 340; seed++) {
      const ps = sky(seed, 37, 0);
      const before = layoutPlanets(ps);
      const k = seed % ps.length;
      const grown = ps.map((p, i) => (i === k ? { ...p, moons: 6 } : p));
      const after = layoutPlanets(grown);
      const row = before.get(ps[k]!.id)!.slot % ROWS;
      for (const p of ps) {
        const a = before.get(p.id)!;
        const b = after.get(p.id)!;
        expect(b.slot).toBe(a.slot);
        expect(b.radius).toBe(a.radius);
        const home = SCENE.rowElevationsDeg[a.slot % ROWS]!;
        const offA = a.dir.el - home;
        const offB = b.dir.el - home;
        expect(offA * offB, p.id).toBeGreaterThanOrEqual(0);
        expect(Math.abs(offA), p.id).toBeLessThanOrEqual(SCENE.rowDriftDeg);
        expect(Math.abs(offB), p.id).toBeLessThanOrEqual(SCENE.rowDriftDeg);
        if (a.slot % ROWS === row && b.dir.az !== a.dir.az) rowMoved = true;
      }
      if (claimsByRow(grown, after).every((t) => t <= 360)) expect(tooClose(grown, after), `seed ${seed}`).toEqual([]);
    }
    expect(rowMoved).toBe(true);
  });

  it('puts unranked planets after ranked ones, by id', () => {
    const m = layoutPlanets([
      { id: 'zz', weight: 1, heatRank: null, moons: 0, belt: false },
      { id: 'a', weight: 1, heatRank: 2, moons: 0, belt: false },
      { id: 'yy', weight: 1, heatRank: null, moons: 0, belt: false },
      { id: 'b', weight: 1, heatRank: 1, moons: 0, belt: false },
    ]);
    expect(m.get('b')!.slot).toBe(0);
    expect(m.get('a')!.slot).toBe(1);
    expect(m.get('yy')!.slot).toBe(2);
    expect(m.get('zz')!.slot).toBe(3);
  });

  it('draws radii from the smallest to the largest, linear in weight', () => {
    const m = layoutPlanets(Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, weight: i + 1, heatRank: i + 1, moons: i % 5, belt: true })));
    const radii = [...m.values()].map((p) => p.radius);
    expect(SCENE.radiusMin).toBe(6);
    expect(SCENE.radiusMax).toBe(30);
    expect(Math.min(...radii)).toBeCloseTo(SCENE.radiusMin, 9);
    expect(Math.max(...radii)).toBeCloseTo(SCENE.radiusMax, 9);
    expect(m.get('p19')!.radius).toBeCloseTo(SCENE.radiusMin + (19 / 39) * (SCENE.radiusMax - SCENE.radiusMin), 9);
  });

  it('counts a null weight as the smallest, and all equal or all null as the middle size', () => {
    const m = layoutPlanets([
      { id: 'a', weight: 5, heatRank: 1, moons: 0, belt: false },
      { id: 'b', weight: 9, heatRank: 2, moons: 0, belt: false },
      { id: 'c', weight: null, heatRank: 3, moons: 0, belt: false },
    ]);
    expect(m.get('c')!.radius).toBe(SCENE.radiusMin);
    expect(m.get('b')!.radius).toBe(SCENE.radiusMax);
    const mid = (SCENE.radiusMin + SCENE.radiusMax) / 2;
    for (const p of layoutPlanets(equal(5, 'e')).values()) expect(p.radius).toBe(mid);
    const nulls = layoutPlanets(Array.from({ length: 4 }, (_, i) => ({ id: `n${i}`, weight: null, heatRank: null, moons: 1, belt: false })));
    for (const p of nulls.values()) expect(p.radius).toBe(mid);
  });

  it('is the same picture for the same data, whatever the order it comes in', () => {
    const ps = sky(31, 31, 8);
    const want = layoutPlanets(ps);
    expect(layoutPlanets([...ps].reverse())).toEqual(want);
    expect(layoutPlanets([...ps].sort((a, b) => ((a.id + 'x').length - (b.id + 'x').length) || (a.id < b.id ? 1 : -1)))).toEqual(want);
    expect(layoutPlanets(ps)).toEqual(want);
  });
});

describe('relayout', () => {
  it("relayout keeps slots and radii and gives layoutPlanets' places when nothing else changed", () => {
    const ps = sky(55, 30, 10);
    const onScreen = layoutPlanets(ps);
    expect(relayout(ps, onScreen)).toEqual(onScreen);
    // The systems now, in another order and with one planet's moons changed: slots and radii stay as on screen.
    const systems: SystemIn[] = ps.map((p, i) => ({ id: p.id, moons: i === 4 ? p.moons + 5 : p.moons, belt: p.belt })).reverse();
    const next = relayout(systems, onScreen)!;
    expect(next.size).toBe(onScreen.size);
    for (const [id, place] of onScreen) {
      expect(next.get(id)!.slot).toBe(place.slot);
      expect(next.get(id)!.radius).toBe(place.radius);
    }
    // And it is what layoutPlanets gives for those systems in that order and at those sizes.
    expect(next).toEqual(layoutPlanets(ps.map((p, i) => ({ ...p, moons: i === 4 ? p.moons + 5 : p.moons }))));
    // Laid out at sizes and an order that are not the newest, it keeps the ones on screen.
    const reranked = ps.map((p, i) => ({ ...p, weight: i, heatRank: ps.length - i }));
    const kept = relayout(reranked, onScreen)!;
    for (const [id, place] of onScreen) {
      expect(kept.get(id)!.slot).toBe(place.slot);
      expect(kept.get(id)!.radius).toBe(place.radius);
    }
    expect(tooClose(systems, next)).toEqual([]);
  });

  it('relayout is null when the planets are not the ones on screen', () => {
    const ps = sky(56, 12, 4);
    const onScreen = layoutPlanets(ps);
    expect(relayout([...ps, { id: 'new', moons: 0, belt: false }], onScreen)).toBeNull();
    expect(relayout(ps.slice(1), onScreen)).toBeNull();
    expect(relayout(ps.map((p, i) => (i === 3 ? { ...p, id: 'renamed' } : p)), onScreen)).toBeNull();
    expect(relayout([...ps.slice(1), ps[1]!], onScreen)).toBeNull();
    expect(relayout([], new Map())).toEqual(new Map());
  });
});

describe('stars and factories', () => {
  it('keeps every star and factory inside the reachable sky', () => {
    for (let i = 0; i < 500; i++) {
      const d = starDir(`star-${i}`);
      expect(Math.abs(d.el)).toBeLessThanOrEqual(55);
      expect(d.az).toBeGreaterThan(-180);
      expect(d.az).toBeLessThanOrEqual(180);
    }
    expect(starDir('x')).toEqual(starDir('x'));
    const f = factoryDirs();
    expect(f).toHaveLength(FACTORIES.length);
    expect(f.map((x) => x.dir.az)).toEqual([6, 78, 150, -138, -66]);
    expect(f.every((x) => x.dir.el === SCENE.factoryElevationDeg)).toBe(true);
    expect(f.map((x) => x.dex)).toEqual(FACTORIES.map((x) => x.dex));
  });
});
