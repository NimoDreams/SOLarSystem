import { SCENE } from '../legend.js';
import { TYPE } from '../palette.js';
import { beltShape } from './belt.js';
import { issuerRing } from './rings.js';

/** The gap between a planet's belt or rings and the top of its label, in reference px. */
export const LABEL_GAP = 7;
/** A label line's height, as a multiple of its type size. */
export const LABEL_LINE = 1.3;

/** A planet label's type sizes in reference px: the ticker (larger above SCENE.bigPlanetRadius) and the "N bodies" line. */
export function labelTypePx(radius: number): { ticker: number; sub: number } {
  return {
    ticker: radius > SCENE.bigPlanetRadius ? TYPE['--size-planet-label'] : TYPE['--size-planet-label-small'],
    sub: TYPE['--size-sub-label'],
  };
}

/**
 * How far below a planet's centre the bottom of its tallest label in the wide sky can be, in reference px at scale 1:
 * under the lower of its belt's lowest point (whether or not the belt has pieces) and the widest issuer ring a planet
 * of its size can wear, by the gap, a ticker line and a "N bodies" line. From the id and radius alone, never the text.
 */
export function labelDrop(id: string, radius: number): number {
  const shape = beltShape(id, radius);
  // The height of the belt's tilted, squashed ellipse and the widest ring's outer edge, as `systemBox` has them.
  const k = Math.hypot(Math.sin(shape.tilt), shape.squash * Math.cos(shape.tilt));
  const widest = issuerRing(radius, SCENE.issuerRingWidest)!;
  const ring = widest.radius + widest.width;
  const type = labelTypePx(radius);
  return Math.max(shape.outer * k * radius, ring) + LABEL_GAP + LABEL_LINE * (type.ticker + type.sub);
}
