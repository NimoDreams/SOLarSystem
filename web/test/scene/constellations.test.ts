import { describe, expect, it } from 'vitest';
import type { ConstellationDef } from '../../src/constellations/defs.js';
import { memberIds, seatConstellations } from '../../src/scene/sky/constellations.js';

const def: ConstellationDef = {
  id: 't',
  name: 'T',
  tribute: 'T',
  approved: true,
  centre: { az: 10, el: 23 },
  vertices: [{ az: -4.6, el: 3.6 }, { az: 6, el: 0 }],
  lines: [[0, 1]],
  stars: ['a', 'b'],
  reserves: ['r1', 'r2'],
};
const stars = (...ids: string[]): Array<{ id: string; symbol: string | null }> => ids.map((id) => ({ id, symbol: id.toUpperCase() }));

describe('seatConstellations', () => {
  it('seats each stock at its vertex, at the centre plus the offset', () => {
    const [c] = seatConstellations([def], stars('a', 'b', 'r1'));
    expect(c!.vertices.map((v) => v.star)).toEqual(['a', 'b']);
    expect(c!.vertices.map((v) => v.ticker)).toEqual(['A', 'B']);
    expect(c!.vertices[0]!.dir).toEqual({ az: def.centre.az + def.vertices[0]!.az, el: def.centre.el + def.vertices[0]!.el });
    expect(c!.centre).toEqual(def.centre);
    expect(c!.lines).toEqual([[0, 1]]);
  });

  it('gives a vertex whose stock is not a star the next unused reserve, and keeps the others', () => {
    expect(seatConstellations([def], stars('b', 'r1', 'r2'))[0]!.vertices.map((v) => v.star)).toEqual(['r1', 'b']);
  });

  it('skips a reserve that is not a star either', () => {
    expect(seatConstellations([def], stars('b', 'r2'))[0]!.vertices.map((v) => v.star)).toEqual(['r2', 'b']);
  });

  it('leaves a vertex empty when no reserve is left', () => {
    const [c] = seatConstellations([def], stars('b'));
    expect(c!.vertices.map((v) => [v.star, v.ticker])).toEqual([[null, null], ['b', 'B']]);
    expect(memberIds(c!)).toEqual(['b']);
  });

  it('never seats one star twice, across constellations either', () => {
    const two = seatConstellations([def, { ...def, id: 'u' }], stars('a', 'b', 'r1', 'r2'));
    const seated = two.flatMap(memberIds);
    expect(new Set(seated).size).toBe(seated.length);
    expect(memberIds(two[0]!)).toEqual(['a', 'b']);
    expect(memberIds(two[1]!)).toEqual(['r1', 'r2']);
  });

  it('seats every constellation\'s own stocks before any reserve: an earlier reserve never takes a later own star', () => {
    // The first's reserve r1 is the second's own star; the first's vertex for 'a' has no star.
    const first = { ...def, id: 'f', stars: ['a', 'b'], reserves: ['r1', 'r2'] };
    const second = { ...def, id: 's', stars: ['r1', 'c'], reserves: [] };
    const [f, s] = seatConstellations([first, second], stars('b', 'c', 'r1', 'r2'));
    expect(s!.vertices.map((v) => v.star)).toEqual(['r1', 'c']);
    expect(f!.vertices.map((v) => v.star)).toEqual(['r2', 'b']);
    // With no other reserve the first's vertex stays empty.
    const [f2, s2] = seatConstellations([{ ...first, reserves: ['r1'] }, second], stars('b', 'c', 'r1'));
    expect(s2!.vertices.map((v) => v.star)).toEqual(['r1', 'c']);
    expect(f2!.vertices.map((v) => v.star)).toEqual([null, 'b']);
  });

  it('never seats a star twice inside one constellation, whatever the file names', () => {
    const [c] = seatConstellations([{ ...def, stars: ['a', 'a'] }], stars('a', 'r1'));
    expect(c!.vertices.map((v) => v.star)).toEqual(['a', 'r1']);
  });

  it('does not let a reserve take the vertex of a stock that is still a star', () => {
    const three = { ...def, vertices: [...def.vertices, { az: 0, el: 0 }], stars: ['a', 'b', 'c'] };
    expect(seatConstellations([three], stars('b', 'c', 'r1', 'r2'))[0]!.vertices.map((v) => v.star)).toEqual(['r1', 'b', 'c']);
  });

  it('wraps an azimuth past 180', () => {
    const [c] = seatConstellations([{ ...def, centre: { az: 178, el: 20 }, vertices: [{ az: 5, el: 0 }, { az: 0, el: 0 }] }], stars('a', 'b'));
    expect(c!.vertices[0]!.dir.az).toBeCloseTo(-177);
  });

  it('seats nothing from no stars and nothing for no definitions', () => {
    expect(seatConstellations([], stars('a'))).toEqual([]);
    expect(memberIds(seatConstellations([def], [])[0]!)).toEqual([]);
  });
});
