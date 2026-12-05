import { describe, expect, it } from 'vitest';
import { issuerRings } from '../../src/scene/sky/rings.js';

describe('issuerRings', () => {
  it('follows the approved radii for one and two issuers', () => {
    expect(issuerRings(40, 1)).toEqual([{ radius: 45, width: expect.closeTo(1.8, 9) }]);
    expect(issuerRings(40, 2)[1]!.radius).toBeCloseTo(40 + 8 + 2.8, 9);
  });
  it('gives no rings for no issuers', () => {
    expect(issuerRings(40, 0)).toEqual([]);
  });
  it('fits any number of issuers into the band, never thinner than 1', () => {
    for (const r of [40, 7]) {
      for (const n of [3, 4, 8]) {
        const rings = issuerRings(r, n);
        expect(rings).toHaveLength(n);
        expect(rings[0]!.radius).toBeCloseTo(r + 5, 9);
        const w = rings[0]!.width;
        for (let i = 0; i < n; i++) {
          expect(rings[i]!.width).toBeGreaterThanOrEqual(1);
          expect(rings[i]!.width).toBeCloseTo(w, 9);
          if (i > 0) {
            expect(rings[i]!.radius).toBeGreaterThan(rings[i - 1]!.radius);
            const gap = rings[i]!.radius - (rings[i - 1]!.radius + rings[i - 1]!.width);
            expect(gap).toBeCloseTo(w, 9);
          }
        }
        if (r === 40 && n === 3) {
          expect(rings[n - 1]!.radius + w).toBeCloseTo(40 + 8 + 40 * 0.115, 9);
        }
      }
    }
  });
});
