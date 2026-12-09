import { describe, expect, it } from 'vitest';
import { clampCamera, focusOffsetPx, focusTarget, stepCamera, turnDelta } from '../../src/scene/sky/camera.js';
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
  it('puts a focused planet `offsetPx` left of centre when given, the default being 13% of the width', () => {
    for (const planet of [{ az: 30, el: 4 }, { az: -120, el: -7 }]) {
      expect(focusTarget(planet, 20, vp, 1, SCENE.focusOffsetX * vp.w)).toEqual(focusTarget(planet, 20, vp));
      for (const off of [300, 0, -50]) {
        for (const extra of [1, 1.7]) {
          const cam = focusTarget(planet, 20, vp, extra, off);
          expect(project(planet, cam, vp)!.x, `${off} ${extra}`).toBeCloseTo(vp.w / 2 - off, 6);
        }
      }
    }
  });
});

describe('focusOffsetPx (close-up round, 8)', () => {
  const w = 1100;
  const cardLeft = w - SCENE.sideEdge - SCENE.sideWidth - SCENE.sideGap - SCENE.coinCardWidth;
  const clear = SCENE.focusClearPx;
  const least = SCENE.focusOffsetX * w;

  it('is 13% of the width with no card beside the planet card, however wide the system', () => {
    expect(focusOffsetPx({ w, right: 40, left: 40, cardLeft: null })).toBe(least);
    expect(focusOffsetPx({ w, right: 900, left: 900, cardLeft: null })).toBe(least);
    expect(focusOffsetPx({ w: 1600, right: 0, left: 0, cardLeft: null })).toBe(SCENE.focusOffsetX * 1600);
  });

  it('is still 13% of the width with a card and a system that ends clear of it', () => {
    expect(cardLeft).toBe(506);
    // The planet at 550 - 143 = 407: a reach of 80 ends at 487, short of 506 - 16.
    expect(focusOffsetPx({ w, right: 80, left: 80, cardLeft })).toBe(least);
    expect(focusOffsetPx({ w, right: 0, left: 0, cardLeft })).toBe(least);
  });

  it('with a system whose right end would pass the card less 16 px, puts that end exactly there', () => {
    for (const reach of [120, 180, 230]) {
      const d = focusOffsetPx({ w, right: reach, left: reach, cardLeft });
      const x = w / 2 - d;
      expect(x + reach, String(reach)).toBeCloseTo(cardLeft - clear, 9);
      expect(x - reach).toBeGreaterThanOrEqual(clear);
    }
    // Different reaches to each side: the right one decides.
    const d = focusOffsetPx({ w, right: 150, left: 60, cardLeft });
    expect(w / 2 - d + 150).toBeCloseTo(cardLeft - clear, 9);
  });

  it('never puts the left end less than 16 px from the window\'s left edge', () => {
    // A system whose right end must move but whose left reach is long: the left end stops at 16.
    const d = focusOffsetPx({ w: 1600, right: 10, left: 900, cardLeft: 1000 });
    expect(1600 / 2 - d - 900).toBeGreaterThanOrEqual(clear - 1e-9);
  });

  it('left-bounded: when 13% already puts the left end under 16 px from the window\'s edge, opening the card puts it at 16 px', () => {
    // At 13% the planet is at 550 - 143 = 407: a left reach of 400 ends at 7, under 16; the right end (417) is clear.
    expect(w / 2 - least - 400).toBeLessThan(clear);
    const d = focusOffsetPx({ w, right: 10, left: 400, cardLeft });
    expect(w / 2 - d - 400).toBeCloseTo(clear, 9);
    expect(w / 2 - d + 10).toBeLessThan(cardLeft - clear);
    // With no card the 13% stands, as ever.
    expect(focusOffsetPx({ w, right: 10, left: 400, cardLeft: null })).toBe(least);
  });

  it('centres the system between 16 px and the card less 16 px when both cannot hold', () => {
    for (const [right, left] of [
      [300, 300],
      [400, 250],
      [600, 600],
    ] as const) {
      const d = focusOffsetPx({ w, right, left, cardLeft });
      const x = w / 2 - d;
      // Equal room either side, inside the free sky.
      expect((x - left - clear) - (cardLeft - clear - (x + right)), `${right} ${left}`).toBeCloseTo(0, 9);
    }
  });

  it('is never NaN: a zero, negative or not finite reach is none, and a zero width gives no offset', () => {
    for (const reach of [0, -5, NaN, Infinity]) {
      const d = focusOffsetPx({ w, right: reach, left: reach, cardLeft });
      expect(Number.isNaN(d), String(reach)).toBe(false);
      expect(d).toBe(least);
    }
    expect(focusOffsetPx({ w: 0, right: 0, left: 0, cardLeft: 0 })).toBe(0);
    expect(Number.isFinite(focusOffsetPx({ w: NaN, right: 0, left: 0, cardLeft: null }))).toBe(true);
    expect(focusOffsetPx({ w, right: 200, left: 200, cardLeft: NaN })).toBe(least);
  });
});
