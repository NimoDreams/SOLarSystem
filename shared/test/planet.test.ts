import { describe, expect, it } from 'vitest';
import { activity, heat, rankByHeat, weight } from '../src/planet.js';

describe('planet', () => {
  it('weight blends liquidity, volume and count on a log scale', () => {
    expect(weight({ liquidityUsd: 999, avgDailyVolume7dUsd: 99, count: 9 })).toBeCloseTo(2.2, 6);
    expect(weight({ liquidityUsd: 0, avgDailyVolume7dUsd: 0, count: 0 })).toBe(0);
  });
  it('treats bad inputs as zero', () => {
    expect(weight({ liquidityUsd: NaN, avgDailyVolume7dUsd: -5, count: Infinity })).toBe(0);
    expect(activity(-1, NaN)).toBe(0);
    expect(heat(NaN, -3)).toMatchObject({ heat: 0, ratio: 1, surging: false });
  });
  it('activity is volume plus launches at 1000 each', () => {
    expect(activity(5000, 3)).toBe(8000);
  });
  it('heat compares activity with its norm', () => {
    expect(heat(90000, 0)).toMatchObject({ ratio: 10, surging: true });
    expect(heat(90000, 0).heat).toBeCloseTo(49.54, 1);
    expect(heat(500, 0).surging).toBe(false);
    expect(heat(1_000_000, 0).ratio).toBe(20);
    expect(heat(20000, 0).surging).toBe(false);
  });
  it('ranks hottest first, ties by id', () => {
    expect([...rankByHeat([{ id: 'b', heat: 1 }, { id: 'a', heat: 1 }, { id: 'c', heat: 9 }])]).toEqual([['c', 1], ['a', 2], ['b', 3]]);
    expect(rankByHeat([]).size).toBe(0);
  });
  it('ranks NaN, negative and infinite heat as 0', () => {
    expect([...rankByHeat([{ id: 'a', heat: NaN }, { id: 'b', heat: 5 }, { id: 'c', heat: -3 }, { id: 'd', heat: Infinity }])]).toEqual([['b', 1], ['a', 2], ['c', 3], ['d', 4]]);
  });
});

describe('planet boundaries', () => {
  it('surging holds exactly at the boundary', () => {
    expect(heat(50000, 10000)).toMatchObject({ ratio: 3, surging: true });
    expect(heat(49999, 10000).surging).toBe(false);
    expect(heat(25000, 0).surging).toBe(true);
    expect(heat(24999, 0).surging).toBe(false);
  });
  it('rankByHeat keeps the hottest of duplicate ids and leaves no gap', () => {
    expect([...rankByHeat([{ id: 'a', heat: 1 }, { id: 'b', heat: 2 }, { id: 'a', heat: 3 }])]).toEqual([['a', 1], ['b', 2]]);
  });
});
