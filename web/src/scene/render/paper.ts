// The under layer: the paper (visual direction 3.1), drawn once per size into an image, and the graticule (5.1),
// drawn over a copy of it whenever the camera moves.
import { ink, PALETTE, withAlpha } from '../palette.js';
import { halfViewDeg, project } from '../sky/project.js';
import type { Camera, Viewport } from '../types.js';

const BLOTCHES = 70;
const BLOTCH_ALPHA_MAX = 0.35;
const GRAIN_ALPHA = 0.22;
const GRAIN_TILE = 512;
/** Where the vignette starts, as a share of the distance from the centre to a corner. */
const VIGNETTE_FROM = 0.55;

/** A repeatable generator of numbers in [0, 1) (mulberry32): the paper is the same at every visit. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('no 2D canvas');
  return ctx;
}

/** A square of fine grey noise, to be laid over the paper as a pattern. */
function grainTile(random: () => number): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = GRAIN_TILE;
  tile.height = GRAIN_TILE;
  const ctx = context(tile);
  const image = ctx.createImageData(GRAIN_TILE, GRAIN_TILE);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = Math.floor(random() * 256);
    image.data[i] = v;
    image.data[i + 1] = v;
    image.data[i + 2] = v;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return tile;
}

/**
 * The paper as an image of `vp` at `dpr` device pixels per css pixel: the flat colour, large soft blotches of the
 * lighter and the darker mottle, a fine grain, and a vignette that darkens the corners. Fixed to the screen.
 */
export function drawPaper(vp: Viewport, dpr: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.w * dpr));
  canvas.height = Math.max(1, Math.round(vp.h * dpr));
  const ctx = context(canvas);
  const random = seeded(0x501a5);
  const { w, h } = vp;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = PALETTE['--paper'];
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < BLOTCHES; i++) {
    const x = (random() * 1.2 - 0.1) * w;
    const y = (random() * 1.2 - 0.1) * h;
    const radius = (110 + 310 * random()) * vp.scale;
    const colour = i % 2 === 0 ? PALETTE['--paper-mottle-light'] : PALETTE['--paper-mottle-dark'];
    const alpha = BLOTCH_ALPHA_MAX * (0.3 + 0.7 * random());
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, withAlpha(colour, alpha));
    g.addColorStop(0.5, withAlpha(colour, alpha * 0.45));
    g.addColorStop(1, withAlpha(colour, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }

  // The grain is one device pixel fine whatever the size, so it is laid in device pixels.
  const grain = ctx.createPattern(grainTile(random), 'repeat');
  if (grain !== null) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = GRAIN_ALPHA;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  const corner = Math.hypot(w, h) / 2;
  const v = ctx.createRadialGradient(w / 2, h / 2, corner * VIGNETTE_FROM, w / 2, h / 2, corner);
  v.addColorStop(0, 'rgba(0, 0, 0, 0)');
  v.addColorStop(1, PALETTE['--vignette']);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
  return canvas;
}

const ELEVATION_STEP = 15;
const ELEVATION_MAX = 60;
const MERIDIAN_STEP = 15;
/**
 * How far to either side of the view the lines are followed, in degrees: all the way round, since on a tall narrow
 * screen tilted to the limit the stereographic view reaches lines of elevation almost behind the viewer.
 */
const REACH = 180;
const SAMPLE_STEP = 3;
const LINE = 0.7;
const TICK = 3;
const TICK_LONG = 6.5;

/**
 * The graticule: elevation lines and meridians every 15 degrees, the 0 degree line stronger, with a tick at every
 * degree along it and a longer one every 5. Lines are followed point by point and broken where they leave the view.
 */
export function drawGraticule(ctx: CanvasRenderingContext2D, cam: Camera, vp: Viewport): void {
  // Hairlines grow more slowly than the scene does (visual direction 4): the width is divided by zoom^0.6.
  const width = LINE * vp.scale * cam.zoom ** 0.4;
  const dir = { az: 0, el: 0 };
  const firstAz = Math.ceil((cam.az - REACH) / MERIDIAN_STEP) * MERIDIAN_STEP;
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';

  for (let el = -ELEVATION_MAX; el <= ELEVATION_MAX; el += ELEVATION_STEP) {
    ctx.strokeStyle = ink(el === 0 ? 0.2 : 0.07);
    ctx.beginPath();
    let open = false;
    for (let az = cam.az - REACH; az <= cam.az + REACH; az += SAMPLE_STEP) {
      dir.az = az;
      dir.el = el;
      const p = project(dir, cam, vp);
      if (p === null) {
        open = false;
        continue;
      }
      if (open) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
      open = true;
    }
    ctx.stroke();
  }

  // A meridian is a great circle, which the stereographic projection draws as an arc (a straight line only through
  // the centre), so it too is followed point by point. Once round the circle: the last step stops short of where the
  // first meridian comes round again.
  ctx.strokeStyle = ink(0.055);
  ctx.beginPath();
  for (let az = firstAz; az < firstAz + 360; az += MERIDIAN_STEP) {
    let open = false;
    for (let el = -ELEVATION_MAX; el <= ELEVATION_MAX; el += SAMPLE_STEP) {
      dir.az = az;
      dir.el = el;
      const p = project(dir, cam, vp);
      if (p === null) {
        open = false;
        continue;
      }
      if (open) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
      open = true;
    }
  }
  ctx.stroke();

  // Ticks stand on the 0 degree line, along their meridian. Only those near the view are worth drawing.
  const half = Math.min(REACH, halfViewDeg(cam, vp) + 12);
  ctx.strokeStyle = ink(0.22);
  ctx.beginPath();
  for (let az = Math.ceil(cam.az - half); az <= cam.az + half; az += 1) {
    dir.az = az;
    dir.el = 0;
    const a = project(dir, cam, vp);
    dir.el = 1;
    const b = project(dir, cam, vp);
    if (a === null || b === null) continue;
    const length = (az % 5 === 0 ? TICK_LONG : TICK) * vp.scale * cam.zoom ** 0.4;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(d > 0)) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + ((b.x - a.x) / d) * length, a.y + ((b.y - a.y) / d) * length);
  }
  ctx.stroke();
}
