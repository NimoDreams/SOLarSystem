import type { Body } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { buildMoons } from '../../src/scene/sky/moons.js';
import { cutOrder, insideEdge, systemEdge, systemReach, type SystemEdge } from '../../src/scene/sky/reach.js';
import type { SkyPlanet } from '../../src/scene/types.js';
import { planet as skyPlanet, pieces as beltPieces } from './sky-fixtures.js';

const at = { az: 0, el: 0 };

/** A planet of `radius` with `moons` moons as buildMoons makes them and `pieces` belt pieces. */
function planet(id: string, radius: number, moons: number, pieces: number, heatRank: number | null): SkyPlanet {
  const bodies: Body[] = Array.from({ length: moons }, (_, k) => [`${id}-m${k}`, 0, 1000, 50_000, 1]);
  return skyPlanet(id, at, radius, {
    heatRank,
    moons: buildMoons(bodies, [], radius),
    pieces: beltPieces(Array.from({ length: pieces }, (_, k) => ({ mint: `${id}-p${k}`, t: 0.5, phase: k }))),
  });
}

/** A planet with three moons whose reach is `reach` scene units, its radius derived from the built moons. */
function reaching(id: string, reach: number, heatRank: number | null = null): SkyPlanet {
  const lastOrbit = planet(id, 1, 3, 0, heatRank).moons[2]!.orbit;
  return planet(id, reach / lastOrbit, 3, 0, heatRank);
}

const edge = (): SystemEdge => ({ x: 0, y: 0, a: 0, b: 0, tilt: 0 });
const ids = (planets: SkyPlanet[], order: Int32Array): string[] => Array.from(order, (i) => planets[i]!.id);

describe('systemReach', () => {
  it('is 0 with no pieces and no moons', () => {
    expect(systemReach(planet('a', 40, 0, 0, 1))).toBe(0);
  });
  it('is the belt’s outer edge times the radius with pieces and no moons', () => {
    const p = planet('a', 40, 0, 5, 1);
    expect(systemReach(p)).toBeCloseTo(p.belt.outer * 40, 9);
  });
  it('is the last moon’s orbit times the radius with moons', () => {
    const p = planet('a', 40, 12, 0, 1);
    expect(systemReach(p)).toBeCloseTo(p.moons[11]!.orbit * 40, 9);
  });
});

describe('cutOrder', () => {
  it('a chain of reaches 300, 200, 100: widest first, smallest last, whatever the input order', () => {
    const wide = reaching('wide', 300);
    const mid = reaching('mid', 200);
    const small = reaching('small', 100);
    expect(systemReach(wide)).toBeCloseTo(300, 9);
    expect(systemReach(mid)).toBeCloseTo(200, 9);
    expect(systemReach(small)).toBeCloseTo(100, 9);
    const orders = [
      [wide, mid, small],
      [small, mid, wide],
      [mid, small, wide],
      [small, wide, mid],
    ];
    for (const ps of orders) expect(ids(ps, cutOrder(ps))).toEqual(['wide', 'mid', 'small']);
  });

  it('equal reaches: the larger rank number gives way first', () => {
    const ps = [planet('a', 40, 4, 0, 2), planet('b', 40, 4, 0, 5)];
    expect(ids(ps, cutOrder(ps))).toEqual(['b', 'a']);
    ps.reverse();
    expect(ids(ps, cutOrder(ps))).toEqual(['b', 'a']);
  });

  it('equal reaches: an unranked planet gives way before a ranked one', () => {
    const ps = [planet('a', 40, 4, 0, 9), planet('b', 40, 4, 0, null)];
    expect(ids(ps, cutOrder(ps))).toEqual(['b', 'a']);
    ps.reverse();
    expect(ids(ps, cutOrder(ps))).toEqual(['b', 'a']);
  });

  it('equal reaches and ranks: the greater id gives way first', () => {
    const ps = [planet('a', 40, 4, 0, 3), planet('c', 40, 4, 0, 3), planet('b', 40, 4, 0, 3)];
    expect(ids(ps, cutOrder(ps))).toEqual(['c', 'b', 'a']);
    const nulls = [planet('a', 40, 4, 0, null), planet('b', 40, 4, 0, null)];
    expect(ids(nulls, cutOrder(nulls))).toEqual(['b', 'a']);
  });

  it('a planet with reach 0 has a place in the order, and no edge', () => {
    const none = planet('none', 40, 0, 0, 1);
    const ps = [reaching('wide', 300), none, reaching('small', 100)];
    const order = ids(ps, cutOrder(ps));
    expect(order).toHaveLength(3);
    expect(order.filter((id) => id !== 'none')).toEqual(['wide', 'small']);
    expect(systemEdge(none, 10, 20, 1, 3, edge())).toBeNull();
  });

  it('is the same called twice, and reuses `out` when it is long enough', () => {
    const ps = [reaching('a', 120, 4), reaching('b', 120, null), reaching('c', 90, 1), planet('d', 40, 0, 0, 2)];
    const first = Array.from(cutOrder(ps));
    expect(Array.from(cutOrder(ps))).toEqual(first);
    const out = new Int32Array(8);
    expect(cutOrder(ps, out)).toBe(out);
    expect(Array.from(out.subarray(0, ps.length))).toEqual(first);
    const short = new Int32Array(1);
    const grown = cutOrder(ps, short);
    expect(grown.length).toBeGreaterThanOrEqual(ps.length);
    expect(Array.from(grown.subarray(0, ps.length))).toEqual(first);
  });
});

describe('systemEdge and insideEdge', () => {
  /** Reach 100 scene units, squash 0.5, the given tilt. */
  const hundred = (tilt: number): SkyPlanet => {
    const p = reaching('p', 100);
    return { ...p, belt: { ...p.belt, squash: 0.5, tilt } };
  };

  it('is the outermost orbit squashed and grown by the margin', () => {
    const into = edge();
    const e = systemEdge(hundred(0), 10, 20, 1, 3, into)!;
    expect(e).toBe(into);
    expect(e.x).toBe(10);
    expect(e.y).toBe(20);
    expect(e.a).toBeCloseTo(103, 9);
    expect(e.b).toBeCloseTo(53, 9);
    expect(e.tilt).toBe(0);
    expect(insideEdge(e, 10, 20)).toBe(true);
    expect(insideEdge(e, 10 + 102, 20)).toBe(true);
    expect(insideEdge(e, 10 + 104, 20)).toBe(false);
    expect(insideEdge(e, 10, 20 + 54)).toBe(false);
  });

  it('tilted a quarter turn, its long axis is vertical', () => {
    const e = systemEdge(hundred(Math.PI / 2), 10, 20, 1, 3, edge())!;
    expect(insideEdge(e, 10, 20 + 102)).toBe(true);
    expect(insideEdge(e, 10 + 54, 20)).toBe(false);
  });

  it('nothing is NaN when px is 0 or the radius is 0', () => {
    const flat = systemEdge(hundred(0.3), 10, 20, 0, 3, edge())!;
    for (const v of [flat.x, flat.y, flat.a, flat.b, flat.tilt]) expect(Number.isNaN(v)).toBe(false);
    expect(insideEdge(flat, 10, 20)).toBe(true);
    const bare = systemEdge(hundred(0.3), 10, 20, 0, 0, edge())!;
    expect(insideEdge(bare, 10, 20)).toBe(false);
    expect(insideEdge(bare, 11, 20)).toBe(false);

    const zero = planet('z', 0, 4, 3, 1);
    expect(systemReach(zero)).toBe(0);
    expect(systemEdge(zero, 0, 0, 1, 3, edge())).toBeNull();
    const ps = [zero, planet('y', 0, 0, 0, null), reaching('w', 50)];
    const order = cutOrder(ps);
    expect(Array.from(order).sort()).toEqual([0, 1, 2]);
    expect(ps[order[0]!]!.id).toBe('w');
  });
});
