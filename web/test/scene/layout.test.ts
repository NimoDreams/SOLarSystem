import { FACTORIES } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { factoryDirs, layoutPlanets, starDir } from '../../src/scene/sky/layout.js';
import { SCENE } from '../../src/scene/legend.js';

type P = { id: string; weight: number | null; heatRank: number | null };

const ROWS = SCENE.rowElevationsDeg.length;
/** `n` planets of one weight, ranked in order: every arc in a row is the same, so the rule can be worked out by hand. */
const equal = (n: number, prefix = 'p'): P[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, weight: 5, heatRank: i + 1 }));
const bySlot = (m: ReturnType<typeof layoutPlanets>) => [...m.entries()].map(([id, p]) => ({ id, ...p })).sort((a, b) => a.slot - b.slot);
/** The shortest signed way from one azimuth to another. */
const delta = (from: number, to: number): number => {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
};

describe('layoutPlanets', () => {
  it('deals the heat order into three rows: middle, upper, lower', () => {
    expect(ROWS).toBe(3);
    const [mid, up, low] = SCENE.rowElevationsDeg;
    expect(up).toBeGreaterThan(mid);
    expect(low).toBeLessThan(mid);
    for (const p of bySlot(layoutPlanets(equal(30)))) {
      expect(Math.abs(p.dir.el - SCENE.rowElevationsDeg[p.slot % ROWS]!), p.id).toBeLessThanOrEqual(SCENE.rowElJitterDeg);
    }
  });

  it('faces the hottest planet exactly, never -0, whatever its id', () => {
    for (let i = 0; i < 50; i++) {
      const ps = equal(7, `h${i}-`);
      const az = layoutPlanets(ps).get(ps[0]!.id)!.dir.az;
      expect(Object.is(az, 0)).toBe(true);
    }
  });

  it('alternates right and left outward within a row, from a start shifted a third of an arc in the outer rows', () => {
    const perRow = 10;
    const arc = 360 / perRow;
    const all = bySlot(layoutPlanets(equal(perRow * ROWS)));
    const starts = [0, arc * SCENE.rowStartShift, -arc * SCENE.rowStartShift];
    for (const p of all) {
      const row = p.slot % ROWS;
      const j = Math.floor(p.slot / ROWS);
      // First at the start, second one arc to its right, third one arc to its left, and so on outward.
      const steps = j === 0 ? 0 : j % 2 === 1 ? (j + 1) / 2 : -j / 2;
      const base = starts[row]! + steps * arc;
      const off = delta(base, p.dir.az);
      expect(Math.abs(off), p.id).toBeLessThanOrEqual(SCENE.rowAzJitter * arc + 1e-9);
      if (p.slot === 0) expect(off).toBe(0);
    }
    // The second of the middle row is to the right of the first, the third to the left.
    expect(all[ROWS]!.dir.az).toBeGreaterThan(0);
    expect(all[2 * ROWS]!.dir.az).toBeLessThan(0);
  });

  it('fills each row\'s own circle exactly and gives big planets more room', () => {
    const ps: P[] = Array.from({ length: 42 }, (_, i) => ({ id: `p${i}`, weight: (i * 17) % 42, heatRank: i + 1 }));
    const all = bySlot(layoutPlanets(ps));
    for (let row = 0; row < ROWS; row++) {
      const inRow = all.filter((p) => p.slot % ROWS === row);
      const claims = inRow.map((p) => p.radius * SCENE.arcPerRadius + SCENE.arcBase);
      const total = claims.reduce((a, b) => a + b, 0);
      const arcs = claims.map((c) => (c * 360) / total);
      expect(arcs.reduce((a, b) => a + b, 0)).toBeCloseTo(360, 9);
      // Walk outward on both sides: every planet is inside its own arc, within its nudge of the middle.
      const start = row === 0 ? 0 : ((row === 1 ? 1 : -1) * SCENE.rowStartShift * 360) / inRow.length;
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
        expect(Math.abs(delta(start + base, p.dir.az)), p.id).toBeLessThanOrEqual(SCENE.rowAzJitter * arcs[j]! + 1e-9);
      });
      expect(right - left).toBeCloseTo(360, 9);
      const big = inRow.reduce((a, b) => (b.radius > a.radius ? b : a));
      const small = inRow.reduce((a, b) => (b.radius < a.radius ? b : a));
      expect(arcs[inRow.indexOf(big)]!).toBeGreaterThan(arcs[inRow.indexOf(small)]!);
    }
  });

  it('nudges each planet by fixed amounts from its id, within the stated bounds and not all the same', () => {
    expect(SCENE.rowAzJitter).toBeLessThan(0.5); // a planet never leaves its own arc
    const n = 501;
    const perRow = n / ROWS;
    const arc = 360 / perRow;
    const all = bySlot(layoutPlanets(equal(n, 'planet-')));
    const azOff = new Set<string>();
    const elOff = new Set<string>();
    let azMax = 0;
    let elMax = 0;
    for (const p of all) {
      const row = p.slot % ROWS;
      const j = Math.floor(p.slot / ROWS);
      const steps = j === 0 ? 0 : j % 2 === 1 ? (j + 1) / 2 : -j / 2;
      const start = row === 0 ? 0 : (row === 1 ? 1 : -1) * SCENE.rowStartShift * arc;
      const da = delta(start + steps * arc, p.dir.az) / arc;
      const de = p.dir.el - SCENE.rowElevationsDeg[row]!;
      expect(Math.abs(da)).toBeLessThanOrEqual(SCENE.rowAzJitter + 1e-9);
      expect(Math.abs(de)).toBeLessThanOrEqual(SCENE.rowElJitterDeg);
      azOff.add(da.toFixed(6));
      elOff.add(de.toFixed(6));
      azMax = Math.max(azMax, Math.abs(da));
      elMax = Math.max(elMax, Math.abs(de));
    }
    expect(azOff.size).toBeGreaterThan(400);
    expect(elOff.size).toBeGreaterThan(400);
    // The nudges use their whole range: the rows are loose, not ruled.
    expect(azMax).toBeGreaterThan(SCENE.rowAzJitter * 0.9);
    expect(elMax).toBeGreaterThan(SCENE.rowElJitterDeg * 0.9);
  });

  it('keeps the band a band: well inside the tilt limit, never the whole sphere', () => {
    const lo = Math.min(...SCENE.rowElevationsDeg) - SCENE.rowElJitterDeg;
    const hi = Math.max(...SCENE.rowElevationsDeg) + SCENE.rowElJitterDeg;
    expect(hi).toBeLessThanOrEqual(SCENE.tiltLimitDeg - 10);
    expect(lo).toBeGreaterThanOrEqual(-(SCENE.tiltLimitDeg - 10));
    // The lowest planet stays above the factories.
    expect(lo).toBeGreaterThan(SCENE.factoryElevationDeg);
    const ps: P[] = Array.from({ length: 300 }, (_, i) => ({ id: `b${i}`, weight: i % 13 === 0 ? null : (i * 31) % 97, heatRank: i % 5 === 0 ? null : i }));
    for (const p of layoutPlanets(ps).values()) {
      expect(p.dir.el).toBeGreaterThanOrEqual(lo);
      expect(p.dir.el).toBeLessThanOrEqual(hi);
      expect(p.dir.az).toBeGreaterThan(-180);
      expect(p.dir.az).toBeLessThanOrEqual(180);
    }
  });

  it('puts unranked planets after ranked ones, by id', () => {
    const m = layoutPlanets([
      { id: 'zz', weight: 1, heatRank: null },
      { id: 'a', weight: 1, heatRank: 2 },
      { id: 'yy', weight: 1, heatRank: null },
      { id: 'b', weight: 1, heatRank: 1 },
    ]);
    expect(m.get('b')!.slot).toBe(0);
    expect(m.get('a')!.slot).toBe(1);
    expect(m.get('yy')!.slot).toBe(2);
    expect(m.get('zz')!.slot).toBe(3);
  });

  it('draws radii from the smallest to the largest, linear in weight', () => {
    const m = layoutPlanets(Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, weight: i + 1, heatRank: i + 1 })));
    const radii = [...m.values()].map((p) => p.radius);
    expect(SCENE.radiusMin).toBe(6);
    expect(SCENE.radiusMax).toBe(30);
    expect(Math.min(...radii)).toBeCloseTo(SCENE.radiusMin, 9);
    expect(Math.max(...radii)).toBeCloseTo(SCENE.radiusMax, 9);
    expect(m.get('p19')!.radius).toBeCloseTo(SCENE.radiusMin + (19 / 39) * (SCENE.radiusMax - SCENE.radiusMin), 9);
  });

  it('counts a null weight as the smallest', () => {
    const m = layoutPlanets([{ id: 'a', weight: 5, heatRank: 1 }, { id: 'b', weight: 9, heatRank: 2 }, { id: 'c', weight: null, heatRank: 3 }]);
    expect(m.get('c')!.radius).toBe(SCENE.radiusMin);
    expect(m.get('b')!.radius).toBe(SCENE.radiusMax);
  });

  it('survives none, one, two, all equal, all null and 2,000', () => {
    const mid = (SCENE.radiusMin + SCENE.radiusMax) / 2;
    const finite = (m: ReturnType<typeof layoutPlanets>): void => {
      for (const p of m.values()) for (const v of [p.dir.az, p.dir.el, p.radius, p.slot]) expect(Number.isFinite(v)).toBe(true);
    };
    expect(layoutPlanets([]).size).toBe(0);
    expect(layoutPlanets([{ id: 'a', weight: null, heatRank: null }]).get('a')).toEqual({ dir: { az: 0, el: expect.any(Number) }, radius: mid, slot: 0 });
    const two = layoutPlanets([{ id: 'a', weight: 1, heatRank: 1 }, { id: 'b', weight: 2, heatRank: 2 }]);
    expect(two.size).toBe(2);
    expect(two.get('a')!.dir.az).toBe(0);
    finite(two);
    const same = layoutPlanets(equal(5, 'e'));
    expect(same.size).toBe(5);
    for (const p of same.values()) expect(p.radius).toBe(mid);
    finite(same);
    const nulls = layoutPlanets(Array.from({ length: 4 }, (_, i) => ({ id: `n${i}`, weight: null, heatRank: null })));
    for (const p of nulls.values()) expect(p.radius).toBe(mid);
    finite(nulls);
    const many = layoutPlanets(Array.from({ length: 2000 }, (_, i) => ({ id: `m${i}`, weight: i % 7 === 0 ? null : (i * 13) % 101, heatRank: i % 11 === 0 ? null : i })));
    expect(many.size).toBe(2000);
    finite(many);
    expect(new Set([...many.values()].map((p) => p.slot)).size).toBe(2000);
  });

  it('is the same picture for the same data, whatever the order it comes in', () => {
    const ps: P[] = Array.from({ length: 31 }, (_, i) => ({ id: `p${i}`, weight: (i * 7) % 11, heatRank: i % 3 === 0 ? null : i }));
    const want = layoutPlanets(ps);
    expect(layoutPlanets([...ps].reverse())).toEqual(want);
    expect(layoutPlanets([...ps].sort((a, b) => ((a.id + 'x').length - (b.id + 'x').length) || (a.id < b.id ? 1 : -1)))).toEqual(want);
    expect(layoutPlanets(ps)).toEqual(want);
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
