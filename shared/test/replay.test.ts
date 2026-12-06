import { describe, expect, it } from 'vitest';
import { levelUsd, packState, unpackState, usdLevel } from '../src/replay.js';

describe('replay money levels and packing', () => {
  it('levels: nothing under a dollar, about 19% a step, capped', () => {
    expect(usdLevel(null)).toBe(0);
    expect(usdLevel(0)).toBe(0);
    expect(usdLevel(0.99)).toBe(0);
    expect(usdLevel(Number.NaN)).toBe(0);
    expect(usdLevel(1)).toBe(1);
    expect(usdLevel(25_000)).toBe(30); // 1 + round(2 * 14.61)
    expect(usdLevel(1e30)).toBe(63);
    expect(levelUsd(0)).toBeNull();
    for (const usd of [1, 3, 500, 25_000, 5e6]) {
      const back = levelUsd(usdLevel(usd))!;
      expect(Math.abs(back / usd - 1)).toBeLessThan(0.19);
    }
  });
  it('packs and unpacks every field at its limits', () => {
    for (const tier of [0, 1, 2, 3] as const)
      for (const [l, v] of [[0, 0], [63, 0], [0, 63], [63, 63], [30, 17]] as const)
        expect(unpackState(packState(tier, l, v))).toEqual({ tier, liquidityLevel: l, volumeLevel: v });
  });
  it('clamps and floors levels when packing; refuses a bad code when unpacking', () => {
    expect(unpackState(packState(1, 99.9, -4))).toMatchObject({ liquidityLevel: 63, volumeLevel: 0 });
    expect(unpackState(packState(1, 7.9, 2.2))).toMatchObject({ liquidityLevel: 7, volumeLevel: 2 });
    for (const bad of [-1, 1.5, Number.NaN, 2 ** 14]) expect(() => unpackState(bad)).toThrow(RangeError);
  });
});
