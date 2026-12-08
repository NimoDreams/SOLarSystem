// A planet's engraved globe (visual direction 5.2), drawn once with the 2D canvas into an image that the scene
// shows as one quad: issuer discs and rings, body, latitude lines, band lines, the hatched crescent, the outline.
import { ink, PALETTE, withAlpha } from '../palette.js';
import { outerRingRadius } from '../sky/rings.js';
import type { SkyPlanet } from '../types.js';

const BODY_ALPHA = 0.82;
const DISC_ALPHA = 0.1;
const DISC_ALPHA_LIT = 0.18;
const LATITUDE_STEP = 0.14;
const LATITUDE_STEP_FINE = 0.07;
const LATITUDE_ALPHA = 0.34;
const LATITUDE_WIDTH = 0.7;
/** How open the latitude ellipses are: the globe is seen from a little above, as the belt is. */
const LATITUDE_OPEN = 0.3;
const BANDS = [-0.35, 0.15, 0.5];
const BAND_ALPHA = 0.7;
const TILT_SHARE = 0.7;
const SHADOW_RADIUS = 1.04;
const SHADOW_OFFSET = -0.4;
const SHADOW_WASH = 0.38;
const HATCH_WIDTH = 0.7;
const OUTLINE_WIDTH = 1.3;
/** Clear space around the outermost ring, in reference px, so a filtered edge never touches the quad's border. */
const MARGIN = 2;
const MAX_SIDE = 2048;
const TAU = 2 * Math.PI;

export interface GlobeLook {
  /** Image pixels per reference pixel. */
  resolution: number;
  /** The focused view's globe: latitude lines twice as dense, and every hairline divided by `zoom^0.6`. */
  zoom: number;
  fine: boolean;
  /** Hovered or selected: the issuer discs are stronger. */
  lit: boolean;
}

/** From the planet's centre to the edge of its image, in reference px: the outermost ring's outer edge and a margin. */
export function globeExtent(p: SkyPlanet): number {
  return Math.max(p.place.radius + OUTLINE_WIDTH, outerRingRadius(p)) + MARGIN;
}

/** The lower, nearer half of a latitude circle at height `y` on a globe of radius `r`. */
function latitude(ctx: CanvasRenderingContext2D, r: number, y: number): void {
  const a = Math.sqrt(Math.max(0, r * r - y * y));
  if (!(a > 0)) return;
  ctx.moveTo(a, y);
  ctx.ellipse(0, y, a, a * LATITUDE_OPEN, 0, 0, Math.PI);
}

/** Draws the globe of one planet. Light comes from the upper left; the lines lean with the planet's belt. */
export function drawGlobe(p: SkyPlanet, look: GlobeLook): HTMLCanvasElement {
  const r = p.place.radius;
  const extent = globeExtent(p);
  const resolution = Math.min(look.resolution, MAX_SIDE / (2 * extent));
  const side = Math.max(2, Math.ceil(2 * extent * resolution));
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('no 2D canvas');
  const hair = look.zoom > 0 ? look.zoom ** -0.6 : 1;
  ctx.setTransform(resolution, 0, 0, resolution, side / 2, side / 2);

  // 1. Issuer atmosphere: a faint disc and a solid ring, in ink, when the planet has an issuer. A ring's radius is its
  // inner edge.
  for (const ring of p.rings) {
    ctx.fillStyle = withAlpha(ring.colour, look.lit ? DISC_ALPHA_LIT : DISC_ALPHA);
    ctx.beginPath();
    ctx.arc(0, 0, ring.radius, 0, TAU);
    ctx.fill();
  }
  for (const ring of p.rings) {
    ctx.strokeStyle = ring.colour;
    ctx.lineWidth = ring.width;
    ctx.beginPath();
    ctx.arc(0, 0, ring.radius + ring.width / 2, 0, TAU);
    ctx.stroke();
  }

  // 2. Body.
  ctx.fillStyle = withAlpha(p.body, BODY_ALPHA);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.clip();

  // 3 and 4. Latitude lines, then the three heavier band lines, leaning with the belt.
  ctx.save();
  ctx.rotate(TILT_SHARE * p.belt.tilt);
  const step = (look.fine ? LATITUDE_STEP_FINE : LATITUDE_STEP) * r;
  ctx.strokeStyle = ink(LATITUDE_ALPHA);
  ctx.lineWidth = LATITUDE_WIDTH * hair;
  ctx.beginPath();
  for (let k = -Math.floor(r / step); k * step < r; k++) latitude(ctx, r, k * step);
  ctx.stroke();
  ctx.strokeStyle = withAlpha(p.dark, BAND_ALPHA);
  ctx.lineWidth = Math.max(hair, r * 0.05);
  ctx.beginPath();
  for (const y of BANDS) latitude(ctx, r, y * r);
  ctx.stroke();
  ctx.restore();

  // 5. Shadow: the crescent of the body left outside a circle toward the light, washed dark and hatched at 45 degrees.
  ctx.beginPath();
  ctx.rect(-extent, -extent, 2 * extent, 2 * extent);
  ctx.arc(SHADOW_OFFSET * r, SHADOW_OFFSET * r, SHADOW_RADIUS * r, 0, TAU);
  ctx.clip('evenodd');
  ctx.fillStyle = withAlpha(PALETTE['--shadow-hatching'], SHADOW_WASH);
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  const spacing = Math.max(1.6 * hair, r * 0.07);
  ctx.strokeStyle = PALETTE['--shadow-hatching'];
  ctx.lineWidth = Math.min(HATCH_WIDTH * hair, spacing * 0.5);
  ctx.beginPath();
  // Lines of x + y = c, a `spacing` apart, across the lower right of the disc where the crescent lies.
  for (let c = -0.2 * r; c < 2 * r; c += spacing * Math.SQRT2) {
    ctx.moveTo(c / 2 - r, c / 2 + r);
    ctx.lineTo(c / 2 + r, c / 2 - r);
  }
  ctx.stroke();
  ctx.restore();

  // 6. Outline.
  ctx.strokeStyle = PALETTE['--ink'];
  ctx.lineWidth = OUTLINE_WIDTH * hair;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  return canvas;
}
