import { describe, expect, it } from 'vitest';
import type { CoinView } from '../../src/data/merge.js';
import { hash01 } from '../../src/scene/sky/hash.js';
import { buildMoons } from '../../src/scene/sky/moons.js';

const moon = (mint: string, tierSince: number | null, volume24hUsd: number | null, name: string | null = null): CoinView =>
  ({ mint, name, tierSince, volume24hUsd, companyId: 'p', tier: 'moon' }) as CoinView;

describe('buildMoons', () => {
  it('orders moons by seniority (longest a moon innermost, unknown last), then mint', () => {
    const ms = buildMoons([moon('c', null, 1), moon('b', 200, 1), moon('a', 100, 1), moon('z', 200, 1), moon('d', null, 1)], 40);
    expect(ms.map((m) => m.mint)).toEqual(['a', 'b', 'z', 'c', 'd']);
  });
  it('starts orbits at 2.95 r and steps out 0.48 r per moon', () => {
    const ms = buildMoons([moon('a', 1, 1), moon('b', 2, 1), moon('c', 3, 1)], 40);
    expect(ms.map((m) => m.orbit)).toEqual([2.95, 2.95 + 0.48, 2.95 + 0.96].map((v) => expect.closeTo(v, 12)));
  });
  it('sizes a moon from 3 px at $1,000 to a quarter of the planet radius at $1,000,000, by logarithm', () => {
    const [a, b, c, d, e, f] = buildMoons(
      [moon('a', 1, null), moon('b', 2, 1000), moon('c', 3, 1e6), moon('d', 4, 1e9), moon('e', 5, Math.sqrt(1e3 * 1e6)), moon('f', 6, 0)],
      40,
    );
    expect(a!.radius).toBe(3);
    expect(b!.radius).toBeCloseTo(3, 12);
    expect(c!.radius).toBeCloseTo(10, 12);
    expect(d!.radius).toBeCloseTo(10, 12);
    expect(e!.radius).toBeCloseTo(6.5, 9);
    expect(f!.radius).toBe(3);
  });
  it('never draws a moon under 3 px, even beside a small planet', () => {
    const [m] = buildMoons([moon('a', 1, 1e9)], 7);
    expect(m!.radius).toBe(3);
  });
  it('slows from 0.12 rad/s for the first moon to 0.05 for the eighth and beyond', () => {
    const ms = buildMoons(Array.from({ length: 10 }, (_, k) => moon(`m${k}`, k, 1)), 40);
    expect(ms[0]!.speed).toBeCloseTo(0.12, 12);
    expect(ms[7]!.speed).toBeCloseTo(0.05, 12);
    expect(ms[9]!.speed).toBeCloseTo(0.05, 12);
    expect(ms[3]!.speed).toBeCloseTo(0.12 - (0.07 * 3) / 7, 12);
  });
  it('keeps the name and takes the phase from the mint', () => {
    const [m] = buildMoons([moon('abc', 1, 1, 'Moon Coin')], 20);
    expect(m!.name).toBe('Moon Coin');
    expect(m!.phase).toBeCloseTo(2 * Math.PI * hash01('abc', 'phase'), 12);
    expect(buildMoons([], 20)).toEqual([]);
  });
});
