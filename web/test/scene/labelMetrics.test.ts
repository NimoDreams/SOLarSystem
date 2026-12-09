import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { TYPE } from '../../src/scene/palette.js';
import { beltShape } from '../../src/scene/sky/belt.js';
import { LABEL_GAP, LABEL_LINE, labelDrop, labelTypePx } from '../../src/scene/sky/labelMetrics.js';
import { issuerRing } from '../../src/scene/sky/rings.js';

/** The part of a label's drop above the label: the lower of the belt's lowest point and the widest ring's outer edge. */
const above = (id: string, radius: number): number => {
  const shape = beltShape(id, radius);
  const k = Math.hypot(Math.sin(shape.tilt), shape.squash * Math.cos(shape.tilt));
  const widest = issuerRing(radius, SCENE.issuerRingWidest)!;
  return Math.max(shape.outer * k * radius, widest.radius + widest.width);
};

describe('labelMetrics', () => {
  it('keeps the overlay’s gap and line height', () => {
    expect(LABEL_GAP).toBe(7);
    expect(LABEL_LINE).toBe(1.3);
  });

  it('chooses the overlay’s type sizes: the big ticker only above bigPlanetRadius', () => {
    const big = SCENE.bigPlanetRadius;
    expect(labelTypePx(big + 0.5)).toEqual({ ticker: TYPE['--size-planet-label'], sub: TYPE['--size-sub-label'] });
    expect(labelTypePx(big)).toEqual({ ticker: TYPE['--size-planet-label-small'], sub: TYPE['--size-sub-label'] });
    expect(labelTypePx(SCENE.radiusMin).ticker).toBe(TYPE['--size-planet-label-small']);
  });

  it('is finite and positive, and the same for the same id and radius', () => {
    for (const id of ['a', 'bonk-1', 'So11111111111111111111111111111111111111112']) {
      for (const r of [6, 13, 22, 23, 30]) {
        const d = labelDrop(id, r);
        expect(Number.isFinite(d), `${id} ${r}`).toBe(true);
        expect(d, `${id} ${r}`).toBeGreaterThan(0);
        expect(labelDrop(id, r)).toBe(d);
        // Below the belt or ring, by the gap, two lines tall.
        const type = labelTypePx(r);
        expect(d - above(id, r)).toBeCloseTo(LABEL_GAP + LABEL_LINE * (type.ticker + type.sub), 9);
      }
    }
  });

  it('grows by one line height times the step in ticker size across bigPlanetRadius, for the same belt drop', () => {
    const big = SCENE.bigPlanetRadius;
    const step = LABEL_LINE * (TYPE['--size-planet-label'] - TYPE['--size-planet-label-small']);
    for (const id of ['a', 'jup-7', 'w13']) {
      const small = labelDrop(id, big) - above(id, big);
      const large = labelDrop(id, big + 1e-9) - above(id, big + 1e-9);
      expect(large - small).toBeCloseTo(step, 9);
    }
  });
});
