import type { SkyPlanet } from '../types.js';

/** Radius (inner edge) and width of each issuer's ring, innermost first (visual direction 5.2). */
export function issuerRings(radius: number, n: number): Array<{ radius: number; width: number }> {
  if (!(n >= 1)) return [];
  const first = radius + 5;
  if (n <= 2) {
    const width = Math.max(1.6, radius * 0.045);
    const rings = [{ radius: first, width }];
    if (n === 2) rings.push({ radius: radius + 8 + radius * 0.07, width });
    return rings;
  }
  const band = radius + 8 + radius * 0.115 - first;
  const width = Math.max(1, band / (2 * n - 1));
  return Array.from({ length: n }, (_, i) => ({ radius: first + 2 * i * width, width }));
}

/** From a planet's centre to the outer edge of its outermost issuer ring (its body's edge when it has none), in reference px. */
export function outerRingRadius(p: Pick<SkyPlanet, 'place' | 'rings'>): number {
  let outer = p.place.radius;
  for (const ring of p.rings) outer = Math.max(outer, ring.radius + ring.width);
  return outer;
}
