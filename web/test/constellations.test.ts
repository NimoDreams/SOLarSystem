import { describe, expect, it } from 'vitest';
import { SCENE } from '../src/scene/legend.js';
import { CONSTELLATIONS, isConstellationId, readConstellations } from '../src/constellations/defs.js';

const raw = (id: string): Record<string, unknown> => ({
  id,
  name: 'Name',
  tribute: 'Tribute',
  approved: true,
  centre: { az: 0, el: 20 },
  vertices: [{ az: 0, el: 0 }, { az: 1, el: 1 }],
  lines: [[0, 1]],
  stars: ['a', 'b'],
  reserves: [],
});
const many = (n: number): Array<{ az: number; el: number }> => Array.from({ length: n }, (_, k) => ({ az: k, el: 0 }));
const ids = (n: number): string[] => Array.from({ length: n }, (_, k) => `s${k}`);

describe('readConstellations', () => {
  it('reads the shipped file: Solana, approved, 12 vertices, 12 lines, 12 stocks, 6 reserves', () => {
    const s = CONSTELLATIONS.find((d) => d.id === 'solana');
    expect([s!.id, s!.vertices.length, s!.lines.length, s!.stars.length, s!.reserves.length]).toEqual(['solana', 12, 12, 12, 6]);
    expect(s!.vertices[0]).toEqual({ az: -4.6, el: 3.6 });
    expect(s!.centre).toEqual({ az: 10, el: 27 });
  });

  it('reads the shipped file: CoinGecko, approved, 11 vertices, 9 lines, 11 stocks, 6 reserves', () => {
    const c = CONSTELLATIONS.find((d) => d.id === 'coingecko');
    expect([c!.id, c!.name, c!.tribute, c!.vertices.length, c!.lines.length, c!.stars.length, c!.reserves.length]).toEqual([
      'coingecko', 'CoinGecko', 'CoinGecko', 11, 9, 11, 6,
    ]);
    expect(c!.centre).toEqual({ az: -72, el: 31 });
    expect(c!.vertices[10]).toEqual({ az: 0.4, el: 2.2 });
    // The eye, vertex 10, has no line.
    expect(c!.lines.flat()).not.toContain(10);
  });

  it('reads the shipped file: Superteam, approved, 21 vertices, 21 lines, 21 stocks, 6 reserves, value for value', () => {
    const t = CONSTELLATIONS.find((d) => d.id === 'superteam');
    expect([t!.id, t!.name, t!.tribute, t!.approved, t!.vertices.length, t!.lines.length, t!.stars.length, t!.reserves.length]).toEqual([
      'superteam', 'Superteam', 'Superteam', true, 21, 21, 21, 6,
    ]);
    expect(t!.centre).toEqual({ az: 104, el: 30 });
    expect(t!.vertices.map((v) => [v.az, v.el])).toEqual([
      [-4.2, 4], [-1.6, 4], [-1.6, 0.25], [-4.2, 0.25], [-5.5, 1.55], [-5.5, 2.7],
      [-5.5, -0.25], [-2.9, -0.25], [-1.6, -1.55], [-1.6, -2.7], [-2.9, -4], [-5.5, -4],
      [-0.3, 4], [2.3, 4], [2.3, 2.8], [5.2, 2.8], [4.6, 0.6], [2.3, 0.6], [2.3, -4], [1, -4], [-0.3, -2.4],
    ]);
    expect(t!.lines).toEqual([
      [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0],
      [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 6],
      [12, 13], [13, 14], [14, 15], [15, 16], [16, 17], [17, 18], [18, 19], [19, 20], [20, 12],
    ]);
  });

  it('ships three approved entries, in file order, that share no stock', () => {
    expect(CONSTELLATIONS.map((d) => [d.id, d.approved])).toEqual([['solana', true], ['coingecko', true], ['superteam', true]]);
    const all = CONSTELLATIONS.flatMap((d) => [...d.stars, ...d.reserves]);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each(CONSTELLATIONS.map((d) => [d.id, d] as const))('keeps %s inside a 12 by 9 degree box around the centre, no two vertices nearer than 0.8 degrees', (_id, d) => {
    const az = d.vertices.map((v) => v.az);
    const el = d.vertices.map((v) => v.el);
    // The box holds the centre and is at most 12 degrees wide and 9 high.
    expect(Math.min(...az)).toBeLessThanOrEqual(0);
    expect(Math.max(...az)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...el)).toBeLessThanOrEqual(0);
    expect(Math.max(...el)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...az) - Math.min(...az)).toBeLessThanOrEqual(12);
    expect(Math.max(...el) - Math.min(...el)).toBeLessThanOrEqual(9);
    for (let i = 0; i < d.vertices.length; i++)
      for (let j = i + 1; j < d.vertices.length; j++)
        expect(Math.hypot(d.vertices[i]!.az - d.vertices[j]!.az, d.vertices[i]!.el - d.vertices[j]!.el), `${i}-${j}`).toBeGreaterThanOrEqual(0.8);
  });

  it('puts the lowest vertex of the three at the top of the planet band, and none below it', () => {
    const lowest = CONSTELLATIONS.flatMap((d) => d.vertices.map((v) => d.centre.el + v.el));
    expect(CONSTELLATIONS.map((d) => d.centre.el)).toEqual([27, 31, 30]);
    expect(Math.min(...lowest)).toBeCloseTo(SCENE.rowDriftTopDeg, 9);
    expect(Math.min(...lowest)).toBeGreaterThanOrEqual(SCENE.rowDriftTopDeg);
  });

  it('keeps unapproved entries out of CONSTELLATIONS and isConstellationId', () => {
    const defs = readConstellations({ constellations: [{ ...raw('orion'), approved: false }] });
    expect(defs[0]!.approved).toBe(false);
    expect(isConstellationId('orion')).toBe(false);
    expect(isConstellationId('coingecko')).toBe(true);
    expect(isConstellationId('superteam')).toBe(true);
    expect(isConstellationId('solana')).toBe(true);
    expect(isConstellationId(null)).toBe(false);
  });

  it.each([
    ['not an object', 7],
    ['an id with a capital', { ...raw('x'), id: 'Sol' }],
    ['a line to a vertex that is not there', { ...raw('x'), lines: [[0, 99]] }],
    ['a line from a vertex to itself', { ...raw('x'), lines: [[1, 1]] }],
    ['fewer stocks than vertices', { ...raw('x'), stars: ['a'] }],
    ['an offset that is not finite', { ...raw('x'), vertices: [{ az: NaN, el: 0 }, { az: 1, el: 1 }] }],
    ['a centre above 60 degrees', { ...raw('x'), centre: { az: 0, el: 61 } }],
    ['25 vertices', { ...raw('x'), vertices: many(25), stars: ids(25) }],
    ['one vertex', { ...raw('x'), vertices: [{ az: 0, el: 0 }], stars: ['a'], lines: [] }],
    ['13 reserves', { ...raw('x'), reserves: ids(13) }],
    ['49 lines', { ...raw('x'), lines: Array.from({ length: 49 }, () => [0, 1]) }],
    ['a name with nothing left after cleaning', { ...raw('x'), name: '\u200b \u202e' }],
  ])('drops an entry with %s and keeps its neighbour', (_n, bad) => {
    expect(readConstellations({ constellations: [bad, raw('ok')] }).map((d) => d.id)).toEqual(['ok']);
  });

  it('drops the second entry of a repeated id and never throws on junk', () => {
    expect(readConstellations({ constellations: [raw('a'), raw('a')] })).toHaveLength(1);
    for (const junk of [null, undefined, 'x', [], { constellations: 'x' }]) expect(readConstellations(junk)).toEqual([]);
  });

  it('cleans and caps the texts at 40 characters', () => {
    const [d] = readConstellations({ constellations: [{ ...raw('x'), name: `a\u200bb${'c'.repeat(100)}`, tribute: ' T\u202e ' }] });
    expect(d!.name).toBe(`ab${'c'.repeat(38)}`);
    expect(d!.tribute).toBe('T');
  });

  it('drops a line that repeats an earlier line of the same entry, in either direction', () => {
    const three = { ...raw('x'), vertices: [{ az: 0, el: 0 }, { az: 1, el: 1 }, { az: 2, el: 0 }], stars: ['a', 'b', 'c'] };
    const [d] = readConstellations({ constellations: [{ ...three, lines: [[0, 1], [1, 2], [0, 1], [1, 0], [2, 1], [2, 0]] }] });
    expect(d!.lines).toEqual([[0, 1], [1, 2], [2, 0]]);
  });

  it('keeps a stock at its first place only: a reserve that is already a star or an earlier reserve goes', () => {
    const [d] = readConstellations({ constellations: [{ ...raw('x'), reserves: ['a', 'r', 'r', 'b', 's'] }] });
    expect(d!.reserves).toEqual(['r', 's']);
  });
});
