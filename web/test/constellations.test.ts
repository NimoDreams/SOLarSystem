import { describe, expect, it } from 'vitest';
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
    const [s] = CONSTELLATIONS;
    expect(CONSTELLATIONS).toHaveLength(1);
    expect([s!.id, s!.vertices.length, s!.lines.length, s!.stars.length, s!.reserves.length]).toEqual(['solana', 12, 12, 12, 6]);
    expect(s!.vertices[0]).toEqual({ az: -4.6, el: 3.6 });
    expect(s!.centre).toEqual({ az: 10, el: 23 });
  });

  it('keeps unapproved entries out of CONSTELLATIONS and isConstellationId', () => {
    const defs = readConstellations({ constellations: [{ ...raw('coingecko'), approved: false }] });
    expect(defs[0]!.approved).toBe(false);
    expect(isConstellationId('coingecko')).toBe(false);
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

  it('keeps a stock at its first place only: a reserve that is already a star or an earlier reserve goes', () => {
    const [d] = readConstellations({ constellations: [{ ...raw('x'), reserves: ['a', 'r', 'r', 'b', 's'] }] });
    expect(d!.reserves).toEqual(['r', 's']);
  });
});
