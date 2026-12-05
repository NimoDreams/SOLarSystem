import { FACTORIES } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { factoryDirs, layoutPlanets, starDir } from '../../src/scene/sky/layout.js';
import { SCENE } from '../../src/scene/legend.js';

const arcOf = (radius: number) => radius * SCENE.arcPerRadius + SCENE.arcBase;

describe('layoutPlanets', () => {
  it('faces the hottest planet and alternates right, left', () => {
    const m = layoutPlanets([{ id: 'a', weight: 2, heatRank: 1 }, { id: 'b', weight: 2, heatRank: 2 }, { id: 'c', weight: 2, heatRank: 3 }]);
    expect(m.get('a')!.dir.az).toBe(0);
    expect(m.get('b')!.dir.az).toBeGreaterThan(0);
    expect(m.get('c')!.dir.az).toBeLessThan(0);
  });
  it('fills the circle exactly and gives big planets more room', () => {
    const ps = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, weight: i + 1, heatRank: i + 1 }));
    const m = layoutPlanets(ps);
    const radii = [...m.values()].map((p) => p.radius);
    expect(Math.min(...radii)).toBeCloseTo(7, 9);
    expect(Math.max(...radii)).toBeCloseTo(46, 9);
    const arcs = [...m.values()].map((p) => arcOf(p.radius));
    const total = arcs.reduce((a, b) => a + b, 0);
    const scaled = arcs.map((a) => (a * 360) / total);
    expect(scaled.reduce((a, b) => a + b, 0)).toBeCloseTo(360, 9);
    expect(scaled[39]!).toBeGreaterThan(scaled[0]!);
    // Adjacent slots (0 and 1) sit half an arc of each apart: the centre of slot 1 is arc0/2 + arc1/2 right of slot 0.
    const s0 = [...m.values()].find((p) => p.slot === 0)!;
    const s1 = [...m.values()].find((p) => p.slot === 1)!;
    const a0 = (arcOf(s0.radius) * 360) / total;
    const a1 = (arcOf(s1.radius) * 360) / total;
    expect(s1.dir.az).toBeCloseTo(a0 / 2 + a1 / 2, 9);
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
  it('survives none, one, and all equal', () => {
    expect(layoutPlanets([]).size).toBe(0);
    expect(layoutPlanets([{ id: 'a', weight: null, heatRank: null }]).get('a')).toEqual({ dir: { az: 0, el: expect.any(Number) }, radius: 26.5, slot: 0 });
    const m = layoutPlanets(Array.from({ length: 5 }, (_, i) => ({ id: `e${i}`, weight: 3, heatRank: i + 1 })));
    expect(m.size).toBe(5);
    for (const p of m.values()) {
      expect(p.radius).toBe(26.5);
      expect(Number.isFinite(p.dir.az)).toBe(true);
      expect(Number.isFinite(p.dir.el)).toBe(true);
    }
  });
  it('counts a null weight as the smallest', () => {
    const m = layoutPlanets([{ id: 'a', weight: 5, heatRank: 1 }, { id: 'b', weight: 9, heatRank: 2 }, { id: 'c', weight: null, heatRank: 3 }]);
    expect(m.get('c')!.radius).toBe(7);
    expect(m.get('b')!.radius).toBe(46);
  });
  it('lifts slots 0, 1 and sinks 2, 3, by 1.5 degrees for big planets and 3 to 9 for small ones', () => {
    const equal = layoutPlanets(Array.from({ length: 6 }, (_, i) => ({ id: `g${i}`, weight: 10, heatRank: i + 1 })));
    const signs = [1, 1, -1, -1, 1, 1];
    for (const p of equal.values()) {
      expect(Math.sign(p.dir.el)).toBe(signs[p.slot]);
      expect(Math.abs(p.dir.el)).toBeGreaterThanOrEqual(3);
      expect(Math.abs(p.dir.el)).toBeLessThanOrEqual(9);
    }
    const mixed = layoutPlanets([{ id: 'big', weight: 100, heatRank: 1 }, { id: 'small', weight: 1, heatRank: 2 }]);
    expect(mixed.get('big')!.dir.el).toBe(1.5);
  });
  it('is the same picture for the same data', () => {
    const ps = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, weight: (i * 7) % 11, heatRank: i % 3 === 0 ? null : i }));
    const shuffled = [...ps].reverse();
    expect(layoutPlanets(shuffled)).toEqual(layoutPlanets(ps));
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
    expect(f.every((x) => x.dir.el === -15)).toBe(true);
    expect(f.map((x) => x.dex)).toEqual(FACTORIES.map((x) => x.dex));
  });
});
