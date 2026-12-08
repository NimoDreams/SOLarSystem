import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { calmStep, turnedDeg } from '../../src/scene/sky/calm.js';

describe('calmStep', () => {
  it('rises toward 1 at the rise rate while the sky turns faster than the bar', () => {
    expect(calmStep(0, 1, 1 / 60)).toBeCloseTo(1 - Math.exp(-14 / 60), 12);
    expect(SCENE.calm.riseRate).toBe(14);
  });

  it('falls toward 0 at the fall rate when the sky stops', () => {
    expect(calmStep(1, 0, 1 / 60)).toBeCloseTo(Math.exp(-3 / 60), 12);
    expect(SCENE.calm.fallRate).toBe(3);
  });

  it('stays clear for a turn under the bar: 0.6 degrees a second is under 2', () => {
    expect(calmStep(0, 0.01, 1 / 60)).toBe(0);
    expect(SCENE.calm.fromDegPerSec).toBe(2);
  });

  it('is nearly full after twenty turning steps', () => {
    let calm = 0;
    for (let i = 0; i < 20; i++) calm = calmStep(calm, 1, 1 / 60);
    expect(calm).toBeGreaterThan(0.99);
    expect(calm).toBeLessThanOrEqual(1);
  });

  it('returns the level unchanged for an input that is not a finite number', () => {
    expect(calmStep(0.4, NaN, 1 / 60)).toBe(0.4);
    expect(calmStep(0.4, Infinity, 1 / 60)).toBe(0.4);
    expect(calmStep(0.4, 1, NaN)).toBe(0.4);
    expect(calmStep(0.4, 1, -Infinity)).toBe(0.4);
    expect(calmStep(NaN, 1, 1 / 60)).toBeNaN();
  });

  it('clamps the step to between a thousandth and a tenth of a second', () => {
    // A long gap moves it by a tenth of a second's worth, not by the gap.
    expect(calmStep(1, 0, 5)).toBeCloseTo(Math.exp(-3 * 0.1), 12);
    // A zero gap is a thousandth: a turn in it is fast, and moves it by a thousandth's worth.
    expect(calmStep(0, 1, 0)).toBeCloseTo(1 - Math.exp(-14 * 0.001), 12);
  });

  it('keeps the level within 0..1', () => {
    expect(calmStep(1, 10, 0.1)).toBe(1);
    expect(calmStep(0, 0, 0.1)).toBe(0);
  });
});

describe('turnedDeg', () => {
  it('measures the turn as the shorter way round in azimuth, with the tilt', () => {
    expect(turnedDeg(10, 0, 13, 4)).toBeCloseTo(5, 12);
    expect(turnedDeg(179, 0, -179, 0)).toBeCloseTo(2, 12);
    expect(turnedDeg(-179, 0, 179, 0)).toBeCloseTo(2, 12);
    expect(turnedDeg(30, 5, 30, 5)).toBe(0);
  });
});
