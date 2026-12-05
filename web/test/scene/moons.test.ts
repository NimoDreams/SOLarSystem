import type { Body } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import type { CoinView } from '../../src/data/merge.js';
import { hash01 } from '../../src/scene/sky/hash.js';
import { buildMoons } from '../../src/scene/sky/moons.js';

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
