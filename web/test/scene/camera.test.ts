import { describe, expect, it } from 'vitest';
import { clampCamera, focusTarget, stepCamera, turnDelta } from '../../src/scene/sky/camera.js';
import { SCENE } from '../../src/scene/legend.js';
import { project, viewportOf } from '../../src/scene/sky/project.js';

const vp = viewportOf(1600, 900)!;

describe('camera', () => {
  it('turns the shorter way', () => {
    expect(turnDelta(170, -170)).toBe(20);
    expect(turnDelta(-170, 170)).toBe(-20);
  });
  it('limits tilt to 30 degrees and zoom to 1 or more', () => {
    expect(clampCamera({ az: 190, tilt: 45, zoom: 0.2 })).toEqual({ az: -170, tilt: 30, zoom: 1 });
  });
  it('is mostly there in half a second, and there at once under reduced motion', () => {
    const s = stepCamera({ az: 0, tilt: 0, zoom: 1 }, { az: 40, tilt: 0, zoom: 1 }, 0.5, false);
    expect(s.az).toBeCloseTo(40 * (1 - Math.exp(-4.2 * 0.5)), 6);
    expect(stepCamera({ az: 0, tilt: 0, zoom: 1 }, { az: 40, tilt: 10, zoom: 2 }, 0.016, true)).toEqual({ az: 40, tilt: 10, zoom: 2 });
  });
  it('turns across the back seam the short way', () => {
    const s = stepCamera({ az: 170, tilt: 0, zoom: 1 }, { az: -170, tilt: 0, zoom: 1 }, 0.5, false);
    expect(s.az).toBeCloseTo(170 + 20 * (1 - Math.exp(-4.2 * 0.5)) - 360, 6);
  });
  it('focuses a planet 13% of the width left of centre, zoomed by min(3.4, 150 / radius)', () => {
    const cam = focusTarget({ az: 30, el: 4 }, 20, vp);
    expect(cam.zoom).toBe(3.4);
    expect(project({ az: 30, el: 4 }, cam, vp)!.x).toBeCloseTo(800 - 0.13 * 1600, 3);
    expect(focusTarget({ az: 30, el: 4 }, 100, vp).zoom).toBe(1.5);
  });
  it('puts a focused planet where it sat beside the panel, wherever it is in the sky', () => {
    for (const planet of [{ az: 50, el: 13 }, { az: -120, el: -7 }, { az: 0, el: 3 }]) {
      expect(project(planet, focusTarget(planet, 20, vp), vp)!.x).toBeCloseTo(vp.w / 2 - SCENE.focusOffsetX * vp.w, 6);
    }
  });
  it('zooms a focus in by `extra`, with the planet at the same place beside the panel', () => {
    for (const planet of [{ az: 30, el: 4 }, { az: 50, el: 13 }, { az: -120, el: -7 }]) {
      const one = focusTarget(planet, 20, vp);
      const two = focusTarget(planet, 20, vp, 2);
      expect(two.zoom).toBeCloseTo(one.zoom * 2, 9);
      expect(project(planet, two, vp)!.x).toBeCloseTo(project(planet, one, vp)!.x, 6);
      expect(two.tilt).toBe(one.tilt);
    }
    expect(focusTarget({ az: 30, el: 4 }, 100, vp, 1.5).zoom).toBeCloseTo(2.25, 9);
    expect(focusTarget({ az: 30, el: 4 }, 20, vp, 1)).toEqual(focusTarget({ az: 30, el: 4 }, 20, vp));
  });
  it('treats an `extra` that is not a finite positive number as 1', () => {
    const one = focusTarget({ az: 30, el: 4 }, 20, vp);
    for (const extra of [NaN, Infinity, 0, -2]) expect(focusTarget({ az: 30, el: 4 }, 20, vp, extra)).toEqual(one);
  });
  it('follows the planet elevation for tilt, within the limit', () => {
    expect(focusTarget({ az: 30, el: 4 }, 20, vp).tilt).toBe(4);
    expect(focusTarget({ az: 30, el: 50 }, 20, vp).tilt).toBe(30);
  });
});
