// The intro's own drawing (design 7.2): the colourful "commercial" of the first four shots, on a 2D canvas laid
// out at 1600 x 900 units. Development only; nothing here is part of the site.
//
// Every picture is a function of the frame number alone: no chance, no clock, no state between calls. Smoke, steam,
// stars and flicker come from a hash of fixed integers (an emission slot, a star's index, the frame), so a frame
// drawn twice is drawn the same, in any order.
//
// Shots: 'pads' (one slow pull-back across four launchpads), 'columns' (four pads side by side, each firing),
// 'climb' (the Raydium rocket followed upward, the followed coin's image above it at first, while the colour drains
// to the site's ink and paper), 'belt' (in the site's look: the rocket's gold trace arcs into Nvidia's belt and runs
// round it). In 'reveal' the site's real drawing takes over (main.ts): this file carries the belt on for the short
// hand-over the page cross-fades from, and paints plain paper after it.

import { PALETTE, rgb01, TYPE } from '../src/scene/palette.js';
import { planetColours } from '../src/scene/sky/colour.js';
import { CAPTION_A, CAPTION_B, FOLLOWED, PADS, TOKEN_LOGO, type Pad } from './pads.js';
import { at, FPS, padOnScreen, shotOf, type Shot, type Timeline } from './timeline.js';

// ---------------------------------------------------------------------------------------------------------------
// Tunables. Every size, ease, in-shot duration and colour of the commercial is here, so a follow-up can tune the
// picture without rewriting it. Distances are in world units: a rocket is about 260 tall, the ground is y = 0 and
// up is negative y. Times are in seconds from the start of the shot named.
// ---------------------------------------------------------------------------------------------------------------
export const LOOK = {
  /** The layout the intro is drawn at. */
  w: 1600,
  h: 900,

  /** Second colour of each pad, for the rocket's thin band and the top of its sky. Proposal, as the pad colours. */
  accent: { 'pump-fun': '#c8ffd9', stonkfun: '#ffc46b', 'meteora-dbc': '#ffd27a', raydium: '#3ad0e0' } as Readonly<Record<string, string>>,

  /** The dusk sky, before each pad's tint. Stops run from SKY_SPAN above the ground down to the horizon. */
  sky: {
    zenith: '#140c34',
    mid: '#47206e',
    horizon: '#ff8a5c',
    glow: '#ffd7a8',
    /** How much of the pad's colour is mixed into the mid, horizon and glow stops. */
    tint: [0.3, 0.6, 0.45],
    /** World height over which the dusk gradient runs; above it the sky is the zenith colour. */
    span: 950,
    /** The colours high up, reached at `spaceAlt` of camera climb. */
    spaceTop: '#060a18',
    spaceLow: '#121c3a',
    spaceAlt: 2200,
  },
  ground: { top: '#1a1328', bottom: '#07050c', haze: 0.22 },
  hills: { far: '#2b1d46', near: '#150f24', rim: 0.35, parallax: 0.55 },
  steel: '#211c33',
  concrete: '#3a3448',
  rocketBody: '#eef0f6',
  rocketShade: '#8e93a8',
  flame: { core: '#ffffff', hot: '#ffe8a8', warm: '#ff9b3d' },
  smoke: { colour: '#cfc6da', hot: '#ffb36b' },
  trail: '#fff1d6',
  lamp: '#fff4dc',
  beamAlpha: 0.17,

  /** The launch site, in world units. */
  rocket: { h: 260, w: 44, mount: 40 },
  gantry: { x: 96, w: 46, h: 360, armYs: [-130, -238] },
  sign: { w: 196, h: 88, lift: 58 },
  masts: { x: [-340, 380], h: 270 },
  letteringPx: 40,

  /** Flight: altitude is accel t^2 / 2 after ignition; past turnFrom the rocket leans right. */
  accel: 70,
  turnFrom: 700,
  turnK: 1.1e-4,
  flameLen: 120,
  flameRampSec: 0.35,

  /** Smoke puffs a second after ignition, how long one lasts, and steam before it. */
  smokeRate: 14,
  smokeLife: 4.2,
  steamRate: 7,
  steamLife: 2.6,
  trailLife: 6,

  /** Stars: how many, from what climb they appear, and how far they drift as the camera rises. */
  stars: { count: 240, from: 250, to: 2100, drift: 0.035 },
  clouds: [
    { alt: 950, n: 7, seed: 11 },
    { alt: 1550, n: 6, seed: 23 },
    { alt: 2150, n: 5, seed: 37 },
  ],

  /** 'pads': one log-scale pull-back over the whole shot, mixed half linear and half eased. */
  pads: {
    anchor: [800, 470] as const,
    from: { s: 2.6, fx: 60, fy: -300 },
    to: { s: 1.05, fx: 20, fy: -175 },
    fadeInSec: 0.7,
    flashSec: 0.28,
    flashAlpha: 0.35,
  },
  /** 'columns': four columns of 400, dropping in one after another; rockets fire a quarter second apart. */
  columns: { s: 0.62, anchorY: 560, fy: -170, follow: 0.85, followFrom: 150, enterSec: 0.45, enterStagger: 0.07, firstFireSec: 0.5, fireGapSec: 0.25, gutter: 4 },
  /** 'climb': the other columns fall away while Raydium's widens; then the camera rides with the rocket. */
  climb: { splitSec: 1.4, anchor: [780, 470] as const, sFrom: 0.8, sTo: 0.42, shrinkFromSec: 1.4, fall: 1000 },
  /** Colour drain: inkOf rises with a smoothstep between these fractions of 'climb'; it finishes as the climb ends. */
  drain: { from: 0.1, to: 1 },
  /**
   * The followed coin's image above its rocket, early in the climb: a circle `diameter` rocket widths across, `gap`
   * above the nose, at `alpha`; it fades out over `fadeSec`, ending at `fadeEndK` of the climb, before the colour has
   * drained. A thin ring of the pad's colour, `ringPx` on screen, sits round it.
   */
  token: { diameter: 1.8, gap: 16, alpha: 0.75, fadeEndK: 0.6, fadeSec: 1, ringPx: 1.6, ringAlpha: 0.85 },
  /** Caption A in the display face, italic (an oblique the browser makes: the site bundles no italic of it). */
  captionA: { x: 80, y: 800, px: 31, italic: true, barGap: 11, inSec: 0.6, fadeSec: 0.6 },
  captionB: { y: 870, px: 15, alpha: 0.78, fadeSec: 0.4 },
  /** 'belt', in the site's look: planet radius, the belt's ellipse, the trace's path and timing. No words. */
  belt: {
    anchor: [930, 430] as const,
    zoomFrom: 1.14,
    zoomTo: 1,
    planetR: 78,
    a: 215,
    b: 58,
    tiltDeg: -12,
    spread: 20,
    pieces: 280,
    /**
     * The gold trace, drawn whole by `sec`. It starts `leadSec` along its path, so its head is on screen from the
     * belt's first frame (at the height the climb left the rocket) and the rocket never drops out at the cut.
     */
    trace: { from: [-1020, 560], c1: [-760, -300], c2: [-420, -170], enterDeg: 185, wrapDeg: 150, sec: 2.4, leadSec: 0.2, dash: [10, 7], width: 2.2 },
  },
  /**
   * 'reveal' (drawn by main.ts): the belt carries on under the real sky for `handoverSec` while it cross-fades out;
   * the title comes in `titleFromSec` into the shot (half of its 4 s), fading in over `titleFadeSec`.
   */
  reveal: { handoverSec: 0.5, titleFromSec: 2, titleFadeSec: 0.8 },

  vignette: 0.38,
} as const;

/** Logos by dex; a pad without a usable entry shows its name in lettering. */
export type Logos = ReadonlyMap<string, CanvasImageSource>;

// ---------------------------------------------------------------------------------------------------------------
// Small pure helpers.
// ---------------------------------------------------------------------------------------------------------------
type RGB = readonly [number, number, number];
const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t: number): number => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t));
const easeOut3 = (t: number): number => 1 - (1 - clamp(t)) ** 3;
const easeIn3 = (t: number): number => clamp(t) ** 3;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgb = (c: string): RGB => rgb01(c);

/** A fixed pseudo-random number in [0, 1) for an integer: the same integer always gives the same number. */
function hash(n: number): number {
  let x = Math.imul((n | 0) ^ 0x2c1b3c6d, 0x297a2d39);
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
const hash2 = (a: number, b: number): number => hash(Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663));

const PAPER = rgb(PALETTE['--paper']);
const INK = rgb(PALETTE['--ink']);
const GOLD = rgb(PALETTE['--gold']);

/**
 * A colour drained toward the site's look by `ink`, 0..1: each colour moves to the ink-on-paper duotone at its own
 * lightness (dark to paper, light to ink), so the picture keeps its shapes while its hues leave.
 */
function drained(c: RGB, ink: number): RGB {
  if (ink <= 0) return c;
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return mixRGB(c, mixRGB(PAPER, INK, smooth(0.04, 0.85, l)), ink);
}
function css(c: RGB, a = 1): string {
  const r = Math.round(clamp(c[0]) * 255);
  const g = Math.round(clamp(c[1]) * 255);
  const b = Math.round(clamp(c[2]) * 255);
  return a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(clamp(a) * 1000) / 1000})`;
}

/** What one frame's drawing carries: the context, the time, how drained the colour is, and the logos. */
interface Frame {
  ctx: CanvasRenderingContext2D;
  sec: number;
  ink: number;
  logos: Logos;
  /** A colour, drained by this frame's ink, at an alpha. */
  col: (c: string | RGB, a?: number) => string;
}

/** A camera on a pad's world: world point (fx, fy) lands on screen point (ax, ay), at scale s. */
interface View {
  ax: number;
  ay: number;
  fx: number;
  fy: number;
  s: number;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const sy = (v: View, wy: number): number => v.ay + (wy - v.fy) * v.s;
const sx = (v: View, wx: number): number => v.ax + (wx - v.fx) * v.s;
function enter(ctx: CanvasRenderingContext2D, v: View): void {
  ctx.translate(v.ax, v.ay);
  ctx.scale(v.s, v.s);
  ctx.translate(-v.fx, -v.fy);
}
function clipRect(ctx: CanvasRenderingContext2D, r: Rect): void {
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
}

// ---------------------------------------------------------------------------------------------------------------
// Flight: where a rocket is, from the seconds since it fired.
// ---------------------------------------------------------------------------------------------------------------
const altitude = (tt: number): number => (tt <= 0 ? 0 : 0.5 * LOOK.accel * tt * tt);
const driftX = (alt: number): number => LOOK.turnK * Math.max(0, alt - LOOK.turnFrom) ** 2;
const leanOf = (alt: number): number => Math.atan(2 * LOOK.turnK * Math.max(0, alt - LOOK.turnFrom));
/** The world point of a rocket's tail (the engine) at an altitude. */
const tailAt = (alt: number): { x: number; y: number } => ({ x: driftX(alt), y: -LOOK.rocket.mount - alt });

/** The second a pad's rocket fires, by its column. */
function fireSec(t: Timeline, column: number): number {
  return shotOf(t, 'columns').start + LOOK.columns.firstFireSec + column * LOOK.columns.fireGapSec;
}

// ---------------------------------------------------------------------------------------------------------------
// Public.
// ---------------------------------------------------------------------------------------------------------------

/** How far the colour has drained, 0 (full colour) .. 1 (the site's ink and paper): rises through 'climb', 1 after. */
export function inkOf(frame: number, t: Timeline): number {
  const climb = shotOf(t, 'climb');
  const sec = Math.min(Math.max(frame, 0), t.frames - 1) / FPS;
  if (sec < climb.start) return 0;
  if (sec >= climb.end) return 1;
  return smooth(LOOK.drain.from, LOOK.drain.to, (sec - climb.start) / (climb.end - climb.start));
}

/**
 * How opaque the followed coin's image is, `c` seconds into a climb `climbSec` long: LOOK.token.alpha from the climb's
 * start, fading out over LOOK.token.fadeSec to nothing at LOOK.token.fadeEndK of it; 0 outside.
 */
export function tokenAlpha(c: number, climbSec: number): number {
  const T = LOOK.token;
  const end = T.fadeEndK * climbSec;
  if (!(c >= 0) || c >= end) return 0;
  return T.alpha * (1 - smooth(end - T.fadeSec, end, c));
}

/**
 * Draws frame `frame` of the commercial on a context laid out at 1600 x 900 units. In 'reveal' it draws the belt
 * carried on for LOOK.reveal.handoverSec, and plain paper after.
 */
export function drawCommercial(ctx: CanvasRenderingContext2D, t: Timeline, frame: number, logos: Logos): void {
  const { shot, k } = at(t, frame);
  const f = Math.min(Math.max(frame, 0), t.frames - 1);
  const ink = inkOf(f, t);
  const F: Frame = { ctx, sec: f / FPS, ink, logos, col: (c, a = 1) => css(drained(typeof c === 'string' ? rgb(c) : c, ink), a) };
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.setLineDash([]);
  if (shot.id === 'pads') drawPadsShot(F, k, shot);
  else if (shot.id === 'columns') drawColumnsShot(F, t, shot);
  else if (shot.id === 'climb') drawClimbShot(F, t, shot);
  else if (shot.id === 'belt') drawBeltShot(F, shot);
  else if (F.sec - shot.start < LOOK.reveal.handoverSec) drawBeltShot(F, shotOf(t, 'belt'));
  else {
    ctx.fillStyle = PALETTE['--paper'];
    ctx.fillRect(0, 0, LOOK.w, LOOK.h);
  }
  if (shot.id !== 'reveal' || F.sec - shot.start < LOOK.reveal.handoverSec) {
    drawCaptions(F, t);
    vignette(F);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// Shots.
// ---------------------------------------------------------------------------------------------------------------
const FULL: Rect = { x: 0, y: 0, w: LOOK.w, h: LOOK.h };

function drawPadsShot(F: Frame, k: number, shot: Shot): void {
  const { ctx } = F;
  const P = LOOK.pads;
  const i = padOnScreen(k);
  const pad = PADS[i] as Pad;
  // One continuous pull-back across the cuts: scale moves evenly in log space, half linear and half eased.
  const e = 0.5 * k + 0.5 * easeInOut(k);
  const v: View = {
    ax: P.anchor[0],
    ay: P.anchor[1],
    s: Math.exp(lerp(Math.log(P.from.s), Math.log(P.to.s), e)),
    fx: lerp(P.from.fx, P.to.fx, e),
    fy: lerp(P.from.fy, P.to.fy, e),
  };
  drawPadScene(F, pad, i, v, FULL, null);
  const local = F.sec - shot.start;
  // A flash of the pad's colour on each cut, and a fade up from black at the very start.
  const sinceCut = local - (i * (shot.end - shot.start)) / 4;
  if (i > 0 && sinceCut < P.flashSec) {
    ctx.fillStyle = F.col(pad.colour, P.flashAlpha * (1 - sinceCut / P.flashSec));
    ctx.fillRect(0, 0, LOOK.w, LOOK.h);
  }
  if (local < P.fadeInSec) {
    ctx.fillStyle = css([0, 0, 0], 1 - easeOut3(local / P.fadeInSec));
    ctx.fillRect(0, 0, LOOK.w, LOOK.h);
  }
}

/** The camera on column i, following its rocket up once it is clear of the tower. */
function columnView(i: number, alt: number): View {
  const C = LOOK.columns;
  const tail = tailAt(alt);
  return { ax: i * 400 + 200, ay: C.anchorY, s: C.s, fx: 10 + tail.x * C.follow, fy: C.fy - Math.max(0, alt - C.followFrom) * C.follow };
}

function drawColumnsShot(F: Frame, t: Timeline, shot: Shot): void {
  const { ctx } = F;
  const C = LOOK.columns;
  const local = F.sec - shot.start;
  ctx.fillStyle = css(rgb('#07060d'));
  ctx.fillRect(0, 0, LOOK.w, LOOK.h);
  PADS.forEach((pad, i) => {
    const drop = -LOOK.h * (1 - easeOut3((local - i * C.enterStagger) / C.enterSec));
    const ignite = fireSec(t, i);
    const v = columnView(i, altitude(F.sec - ignite));
    ctx.save();
    ctx.translate(0, drop);
    drawPadScene(F, pad, i, v, { x: i * 400, y: 0, w: 400, h: LOOK.h }, ignite);
    ctx.restore();
  });
  gutters(F, 1);
}

function gutters(F: Frame, alpha: number): void {
  const { ctx } = F;
  for (let i = 1; i < 4; i++) {
    ctx.fillStyle = F.col('#07060d', alpha);
    ctx.fillRect(i * 400 - LOOK.columns.gutter / 2, 0, LOOK.columns.gutter, LOOK.h);
    ctx.fillStyle = F.col('#ffffff', 0.12 * alpha);
    ctx.fillRect(i * 400 - 0.5, 0, 1, LOOK.h);
  }
}

function drawClimbShot(F: Frame, t: Timeline, shot: Shot): void {
  const { ctx } = F;
  const L = LOOK.climb;
  const c = F.sec - shot.start;
  const p = easeInOut(c / L.splitSec);
  const ray = PADS.length - 1;
  const ignite = fireSec(t, ray);
  const alt = altitude(F.sec - ignite);
  const tail = tailAt(alt);
  const col = columnView(ray, alt);
  const follow: View = {
    ax: L.anchor[0],
    ay: L.anchor[1],
    s: lerp(L.sFrom, L.sTo, smooth(L.shrinkFromSec, shot.end - shot.start, c)),
    fx: tail.x,
    fy: tail.y - 60,
  };
  const v: View = { ax: lerp(col.ax, follow.ax, p), ay: lerp(col.ay, follow.ay, p), s: lerp(col.s, follow.s, p), fx: lerp(col.fx, follow.fx, p), fy: lerp(col.fy, follow.fy, p) };
  ctx.fillStyle = css(drained(rgb('#07060d'), F.ink));
  ctx.fillRect(0, 0, LOOK.w, LOOK.h);
  const left = lerp(ray * 400, 0, p);
  const token = F.logos.get(TOKEN_LOGO);
  const a = tokenAlpha(c, shot.end - shot.start);
  drawPadScene(F, PADS[ray] as Pad, ray, v, { x: left, y: 0, w: LOOK.w - left, h: LOOK.h }, ignite, token !== undefined && a > 0 ? { image: token, alpha: a } : null);
  // The other three columns fall away, faster as they go, and fade.
  if (p < 1) {
    const fall = easeIn3(c / L.splitSec) * L.fall;
    PADS.slice(0, ray).forEach((pad, i) => {
      const ig = fireSec(t, i);
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.translate(0, fall * (1 + 0.15 * i));
      drawPadScene(F, pad, i, columnView(i, altitude(F.sec - ig)), { x: i * 400, y: 0, w: 400, h: LOOK.h }, ig);
      ctx.restore();
    });
    gutters(F, 1 - p);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// A launch site, in a clip rectangle, seen by a view. `ignite` is the second its rocket fires, or null.
// ---------------------------------------------------------------------------------------------------------------
function drawPadScene(F: Frame, pad: Pad, index: number, v: View, r: Rect, ignite: number | null, token: { image: CanvasImageSource; alpha: number } | null = null): void {
  const { ctx } = F;
  const tt = ignite === null ? -1 : F.sec - ignite;
  const alt = altitude(tt);
  const climb = Math.max(0, -v.fy + LOOK.columns.fy); // how far the camera has risen from its rest
  const side = index % 2 === 0 ? 1 : -1; // which side of the rocket the gantry stands
  const rh = LOOK.rocket.h + 18 * (index % 3) - 9;
  ctx.save();
  clipRect(ctx, r);
  sky(F, pad, v, r, climb);
  stars(F, r, climb);
  ctx.save();
  enter(ctx, v);
  clouds(F, pad, v);
  ctx.restore();
  hills(F, pad, index, v, r);
  ground(F, pad, v, r);
  ctx.save();
  enter(ctx, v);
  masts(F, pad, side);
  if (tt > 0) launchGlow(F, pad, tt);
  gantry(F, pad, side, tt);
  mount(F, pad);
  trail(F, ignite, alt);
  if (tt <= 0) steam(F, index, rh, side);
  smoke(F, pad, index, ignite);
  const tail = tailAt(alt);
  ctx.save();
  ctx.translate(tail.x, tail.y);
  ctx.rotate(leanOf(alt));
  if (tt > 0) flame(F, pad, tt);
  rocket(F, pad, rh, side);
  ctx.restore();
  if (token !== null) tokenBadge(F, pad, v, tail, leanOf(alt), rh, token.image, token.alpha);
  ctx.restore();
  ctx.restore();
}

/**
 * The followed coin's image, upright, in a circle centred on the rocket's axis a little above its nose, at `alpha`; in
 * world units, so it moves with the rocket. Unaltered, as a logo is; nothing at all for an image with no usable size.
 */
function tokenBadge(F: Frame, pad: Pad, v: View, tail: { x: number; y: number }, lean: number, rh: number, image: CanvasImageSource, alpha: number): void {
  const size = imageSize(image);
  if (size === null) return;
  const { ctx } = F;
  const T = LOOK.token;
  const d = T.diameter * LOOK.rocket.w;
  const up = rh + T.gap + d / 2;
  const cx = tail.x + Math.sin(lean) * up;
  const cy = tail.y - Math.cos(lean) * up;
  // Cover: the circle is filled, the image keeps its shape.
  const k = d / Math.min(size.w, size.h);
  const w = size.w * k;
  const h = size.h * k;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();
  ctx.drawImage(image, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
  ctx.globalAlpha = alpha * T.ringAlpha;
  ctx.strokeStyle = F.col(pad.colour);
  ctx.lineWidth = T.ringPx / v.s;
  ctx.stroke();
  ctx.restore();
}

function sky(F: Frame, pad: Pad, v: View, r: Rect, climb: number): void {
  const { ctx } = F;
  const S = LOOK.sky;
  const pc = rgb(pad.colour);
  const accent = rgb(LOOK.accent[pad.dex] ?? pad.colour);
  const high = smooth(0, S.spaceAlt, climb);
  const g = ctx.createLinearGradient(0, sy(v, -S.span), 0, sy(v, 0));
  const zenith = mixRGB(mixRGB(rgb(S.zenith), accent, 0.08), rgb(S.spaceTop), high);
  g.addColorStop(0, F.col(zenith));
  g.addColorStop(0.6, F.col(mixRGB(mixRGB(rgb(S.mid), pc, S.tint[0]), rgb(S.spaceLow), high)));
  g.addColorStop(0.92, F.col(mixRGB(mixRGB(rgb(S.horizon), pc, S.tint[1]), rgb(S.spaceLow), high * 0.7)));
  g.addColorStop(1, F.col(mixRGB(mixRGB(rgb(S.glow), pc, S.tint[2]), rgb(S.spaceLow), high * 0.6)));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // Above the gradient's top the sky is plain zenith; the gradient pads to it, so nothing more is needed there.
  // The afterglow on the horizon, behind the hills.
  const hx = r.x + r.w / 2;
  const hy = sy(v, 0);
  const rad = Math.max(r.w, 700) * 0.9;
  const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, rad);
  glow.addColorStop(0, F.col(pc, 0.4 * (1 - high)));
  glow.addColorStop(1, F.col(pc, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

function stars(F: Frame, r: Rect, climb: number): void {
  const { ctx } = F;
  const S = LOOK.stars;
  const core = rgb(PALETTE['--star-core']);
  for (let i = 0; i < S.count; i++) {
    const depth = 0.4 + 0.6 * hash2(i, 3);
    const x = r.x + hash2(i, 1) * r.w;
    const y0 = hash2(i, 2) * LOOK.h * 1.15 - LOOK.h * 0.15;
    const y = r.y + y0 + climb * S.drift * depth;
    // Stars high in the frame come out first; all are out by the top of the climb.
    const from = lerp(S.from, S.to, hash2(i, 4) * 0.6 + (y0 / LOOK.h) * 0.4) - 260;
    const a = smooth(from, from + 420, climb) * (0.72 + 0.28 * Math.sin(F.sec * (1.3 + 2.4 * hash2(i, 5)) + 6.28 * hash2(i, 6)));
    if (a <= 0.01 || y < r.y - 4 || y > r.y + r.h + 4) continue;
    const size = 0.6 + 1.5 * hash2(i, 7) ** 3;
    if (size > 1.5) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, size * 4);
      g.addColorStop(0, F.col(core, 0.55 * a));
      g.addColorStop(1, F.col(core, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - size * 4, y - size * 4, size * 8, size * 8);
    }
    ctx.fillStyle = F.col(core, a);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Soft cloud banks at fixed altitudes, lit from below by the pad's colour; the camera rises through them. */
function clouds(F: Frame, pad: Pad, v: View): void {
  const { ctx } = F;
  const top = v.fy - v.ay / v.s;
  const bottom = v.fy + (LOOK.h - v.ay) / v.s;
  for (const bank of LOOK.clouds) {
    const y = -LOOK.rocket.mount - bank.alt;
    if (y < top - 200 || y > bottom + 200) continue;
    for (let j = 0; j < bank.n; j++) {
      const cx = v.fx + (hash2(bank.seed, j) - 0.5) * 1400;
      const cy = y + (hash2(bank.seed, j + 50) - 0.5) * 90;
      const rx = 160 + 180 * hash2(bank.seed, j + 100);
      const ry = rx * 0.22;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, rx * 0.25, 0, 0, 0, rx);
      g.addColorStop(0, F.col(mixRGB(rgb(LOOK.smoke.colour), rgb(pad.colour), 0.35), 0.42));
      g.addColorStop(0.6, F.col(mixRGB(rgb(LOOK.sky.mid), rgb(pad.colour), 0.2), 0.22));
      g.addColorStop(1, F.col(LOOK.sky.mid, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/** Two ranges of hills on the horizon, nearer than the sky and farther than the pad: they move less as it pulls back. */
function hills(F: Frame, pad: Pad, index: number, v: View, r: Rect): void {
  const { ctx } = F;
  const H = LOOK.hills;
  const gy = sy(v, 0);
  if (gy < r.y - 10 || gy - 120 * v.s > r.y + r.h) return;
  const layers = [
    { colour: H.far, k: H.parallax * 0.7, amp: 1, phase: index * 1.7 },
    { colour: H.near, k: H.parallax, amp: 0.6, phase: index * 2.9 + 1 },
  ];
  for (const layer of layers) {
    const s = v.s ** layer.k;
    const cx = r.x + r.w / 2;
    ctx.beginPath();
    ctx.moveTo(r.x - 10, gy + 2);
    for (let x = r.x - 10; x <= r.x + r.w + 10; x += 8) {
      const wx = (x - cx) / s;
      const h = layer.amp * (46 + 28 * Math.sin(wx / 170 + layer.phase) + 15 * Math.sin(wx / 61 + 2 * layer.phase) + 6 * Math.sin(wx / 23 + 3 * layer.phase));
      ctx.lineTo(x, gy - h * s);
    }
    ctx.lineTo(r.x + r.w + 10, gy + 2);
    ctx.closePath();
    ctx.fillStyle = F.col(layer.colour);
    ctx.fill();
    ctx.strokeStyle = F.col(pad.colour, H.rim * layer.amp);
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

function ground(F: Frame, pad: Pad, v: View, r: Rect): void {
  const { ctx } = F;
  const G = LOOK.ground;
  const gy = sy(v, 0);
  if (gy > r.y + r.h) return;
  const g = ctx.createLinearGradient(0, gy, 0, r.y + r.h);
  g.addColorStop(0, F.col(G.top));
  g.addColorStop(1, F.col(G.bottom));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, gy, r.w, r.y + r.h - gy + 1);
  const haze = ctx.createLinearGradient(0, gy - 30 * v.s, 0, gy + 40 * v.s);
  haze.addColorStop(0, F.col(pad.colour, 0));
  haze.addColorStop(0.5, F.col(pad.colour, G.haze));
  haze.addColorStop(1, F.col(pad.colour, 0));
  ctx.fillStyle = haze;
  ctx.fillRect(r.x, gy - 30 * v.s, r.w, 70 * v.s);
  // Field lights along the apron, blinking in a slow chase.
  for (let j = -14; j <= 14; j++) {
    const x = sx(v, j * 70 + 35);
    if (x < r.x || x > r.x + r.w) continue;
    const on = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(F.sec * 3 - j * 0.6));
    ctx.fillStyle = F.col(mixRGB(rgb(pad.colour), [1, 1, 1], 0.4), on);
    ctx.beginPath();
    ctx.arc(x, gy + 6 * v.s, Math.max(1, 2.2 * v.s), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Floodlight masts either side, their beams laid on the rocket with an additive light. */
function masts(F: Frame, pad: Pad, side: number): void {
  const { ctx } = F;
  const M = LOOK.masts;
  const lamp = mixRGB(rgb(LOOK.lamp), rgb(pad.colour), 0.3);
  for (const x0 of M.x) {
    const x = x0 * side;
    const top = -M.h;
    ctx.strokeStyle = F.col(LOOK.steel);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, top);
    ctx.stroke();
    // The beam, toward the rocket's middle.
    const dir = x < 0 ? 1 : -1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beam = ctx.createLinearGradient(x, top, 0, -150);
    beam.addColorStop(0, F.col(lamp, LOOK.beamAlpha));
    beam.addColorStop(1, F.col(lamp, 0));
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(dir * 40, -330);
    ctx.lineTo(dir * 40, 10);
    ctx.closePath();
    ctx.fill();
    const glow = ctx.createRadialGradient(x, top, 0, x, top, 46);
    glow.addColorStop(0, F.col(lamp, 0.9));
    glow.addColorStop(1, F.col(lamp, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(x - 46, top - 46, 92, 92);
    ctx.restore();
    ctx.fillStyle = F.col(LOOK.steel);
    ctx.fillRect(x - 16, top - 8, 32, 12);
    ctx.fillStyle = F.col(lamp);
    ctx.fillRect(x - 14 + (dir > 0 ? 4 : 0), top - 6, 24, 4);
  }
}

/** The lattice tower beside the rocket, rim-lit in the pad's colour, with its sign on top. */
function gantry(F: Frame, pad: Pad, side: number, tt: number): void {
  const { ctx } = F;
  const G = LOOK.gantry;
  const x0 = side * G.x - G.w / 2;
  const x1 = x0 + G.w;
  const top = -G.h;
  ctx.fillStyle = F.col(LOOK.steel, 0.55);
  ctx.fillRect(x0, top, G.w, G.h);
  ctx.lineCap = 'round';
  ctx.strokeStyle = F.col(LOOK.steel);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x0, 0);
  ctx.lineTo(x0, top);
  ctx.moveTo(x1, 0);
  ctx.lineTo(x1, top);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let y = 0; y > top; y -= 30) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y - 30);
    ctx.moveTo(x1, y);
    ctx.lineTo(x0, y - 30);
  }
  ctx.stroke();
  // Rim light on the edge facing away from the rocket, where the far floodlight catches it.
  const rim = side > 0 ? x1 + 1.5 : x0 - 1.5;
  const lit = ctx.createLinearGradient(0, top, 0, 0);
  lit.addColorStop(0, F.col(pad.colour, 0.95));
  lit.addColorStop(1, F.col(pad.colour, 0.25));
  ctx.strokeStyle = lit;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rim, 0);
  ctx.lineTo(rim, top);
  ctx.stroke();
  // Arms to the rocket; they swing back at ignition.
  const swing = smooth(-0.6, 0.2, tt);
  ctx.strokeStyle = F.col(LOOK.steel);
  ctx.lineWidth = 6;
  for (const ay of G.armYs) {
    const reach = side > 0 ? x0 : x1;
    const end = lerp(side * (LOOK.rocket.w / 2 + 2), reach - side * 6, swing);
    ctx.beginPath();
    ctx.moveTo(reach, ay);
    ctx.lineTo(end, ay);
    ctx.stroke();
  }
  // The aviation light, a slow red pulse.
  const pulse = 0.5 + 0.5 * Math.sin(F.sec * 2.6);
  const ly = top - 6;
  const g = ctx.createRadialGradient(side * G.x, ly, 0, side * G.x, ly, 18);
  g.addColorStop(0, F.col('#ff4040', 0.9 * pulse));
  g.addColorStop(1, F.col('#ff4040', 0));
  ctx.fillStyle = g;
  ctx.fillRect(side * G.x - 18, ly - 18, 36, 36);
  sign(F, pad, side * G.x, top - LOOK.sign.lift);
}

/** The pad's sign, centred at (cx, cy): its logo unaltered and fitted whole, or its name in lettering. */
function sign(F: Frame, pad: Pad, cx: number, cy: number): void {
  const { ctx } = F;
  const S = LOOK.sign;
  const x = cx - S.w / 2;
  const y = cy - S.h / 2;
  ctx.fillStyle = F.col(LOOK.steel);
  ctx.fillRect(cx - S.w * 0.3, y + S.h, 4, LOOK.sign.lift - S.h / 2);
  ctx.fillRect(cx + S.w * 0.3 - 4, y + S.h, 4, LOOK.sign.lift - S.h / 2);
  ctx.save();
  ctx.shadowColor = F.col(pad.colour, 0.85);
  ctx.shadowBlur = 26;
  ctx.fillStyle = F.col('#0d0a16');
  ctx.fillRect(x, y, S.w, S.h);
  ctx.restore();
  ctx.strokeStyle = F.col(pad.colour);
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, S.w, S.h);
  ctx.strokeStyle = F.col('#ffffff', 0.25);
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 5, y + 5, S.w - 10, S.h - 10);
  const logo = F.logos.get(pad.logo);
  const size = logo === undefined ? null : imageSize(logo);
  if (logo !== undefined && size !== null) {
    // Contain: the whole logo, its own shape, as large as fits inside the board's margin.
    const iw = S.w - 24;
    const ih = S.h - 20;
    const k = Math.min(iw / size.w, ih / size.h);
    const w = size.w * k;
    const h = size.h * k;
    ctx.drawImage(logo, cx - w / 2, cy - h / 2, w, h);
    return;
  }
  let px: number = LOOK.letteringPx;
  ctx.font = `700 ${px}px ${TYPE['--font-display']}`;
  const width = ctx.measureText(pad.name).width;
  if (width > S.w - 28) {
    px = Math.floor((px * (S.w - 28)) / width);
    ctx.font = `700 ${px}px ${TYPE['--font-display']}`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.shadowColor = F.col(pad.colour, 0.9);
  ctx.shadowBlur = 14;
  ctx.fillStyle = F.col(mixRGB(rgb(pad.colour), [1, 1, 1], 0.35));
  ctx.fillText(pad.name, cx, cy + 2);
  ctx.restore();
}

/** An image's own width and height, or null for one with no usable size (not loaded, empty, not an image). */
function imageSize(img: CanvasImageSource): { w: number; h: number } | null {
  const o = img as unknown as Record<string, unknown>;
  const dim = (d: unknown): number => {
    if (typeof d === 'number') return d;
    const base = (d as { baseVal?: { value?: unknown } } | null)?.baseVal?.value;
    return typeof base === 'number' ? base : 0;
  };
  const pick = (...c: unknown[]): number => c.map(dim).find((n) => Number.isFinite(n) && n > 0) ?? 0;
  const w = pick(o.naturalWidth, o.videoWidth, o.displayWidth, o.width);
  const h = pick(o.naturalHeight, o.videoHeight, o.displayHeight, o.height);
  return w > 0 && h > 0 ? { w, h } : null;
}

function mount(F: Frame, pad: Pad): void {
  const { ctx } = F;
  const m = LOOK.rocket.mount;
  ctx.beginPath();
  ctx.moveTo(-110, 0);
  ctx.lineTo(-74, -m);
  ctx.lineTo(74, -m);
  ctx.lineTo(110, 0);
  ctx.closePath();
  const g = ctx.createLinearGradient(-110, 0, 110, 0);
  g.addColorStop(0, F.col(LOOK.concrete));
  g.addColorStop(0.5, F.col(mixRGB(rgb(LOOK.concrete), rgb(pad.colour), 0.25)));
  g.addColorStop(1, F.col(LOOK.ground.top));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.fillStyle = F.col('#06040a');
  ctx.fillRect(-26, -m, 52, m);
  ctx.strokeStyle = F.col(pad.colour, 0.6);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-74, -m);
  ctx.lineTo(74, -m);
  ctx.stroke();
}

/** The light of the engine on the pad and the ground around it. */
function launchGlow(F: Frame, pad: Pad, tt: number): void {
  const { ctx } = F;
  const a = smooth(0, 0.3, tt) * (1 - smooth(2.5, 5, tt));
  if (a <= 0) return;
  const g = ctx.createRadialGradient(0, -20, 0, 0, -20, 420);
  g.addColorStop(0, F.col(LOOK.flame.hot, 0.55 * a));
  g.addColorStop(0.4, F.col(pad.colour, 0.25 * a));
  g.addColorStop(1, F.col(pad.colour, 0));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.fillRect(-420, -440, 840, 840);
  ctx.restore();
}

/** Steam venting from the rocket's side before it fires: slow puffs, drifting with the wind. */
function steam(F: Frame, index: number, rh: number, side: number): void {
  const { ctx } = F;
  const rate = LOOK.steamRate;
  const life = LOOK.steamLife;
  const now = Math.floor(F.sec * rate);
  for (let j = now - Math.ceil(life * rate); j <= now; j++) {
    const age = F.sec - j / rate;
    if (age < 0 || age > life) continue;
    const h = hash2(j, 900 + index);
    const out = -side;
    const x = out * (LOOK.rocket.w / 2 + 6 + age * (22 + 20 * h)) + age * 10;
    const y = -LOOK.rocket.mount - rh * 0.33 - age * (14 + 10 * h) + 12 * h;
    const r = 8 + 26 * Math.sqrt(age);
    const a = 0.32 * (1 - age / life) * smooth(0, 0.25, age);
    puff(F, x, y, r, LOOK.smoke.colour, a);
  }
}

/** One soft puff: a disc that fades to nothing at its edge. */
function puff(F: Frame, x: number, y: number, r: number, colour: string | RGB, a: number): void {
  if (a <= 0.003) return;
  const { ctx } = F;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, F.col(colour, a));
  g.addColorStop(0.55, F.col(colour, a * 0.6));
  g.addColorStop(1, F.col(colour, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Smoke after ignition. Each puff leaves the engine at its slot's second and is placed by its age alone: near the
 * ground it billows sideways out of the trench, higher up it hangs in the trail and spreads.
 */
function smoke(F: Frame, pad: Pad, index: number, ignite: number | null): void {
  if (ignite === null || F.sec <= ignite) return;
  const rate = LOOK.smokeRate;
  const life = LOOK.smokeLife;
  const last = Math.floor((F.sec - ignite) * rate);
  const first = Math.max(0, Math.ceil((F.sec - ignite - life) * rate));
  const warm = mixRGB(rgb(LOOK.smoke.hot), rgb(pad.colour), 0.3);
  for (let j = first; j <= last; j++) {
    const born = ignite + j / rate;
    const age = F.sec - born;
    if (age < 0) continue;
    const alt = altitude(born - ignite);
    const from = tailAt(alt);
    const h1 = hash2(j, 70 + index);
    const h2 = hash2(j, 170 + index);
    let x: number;
    let y: number;
    let r: number;
    if (alt < 80) {
      const dir = h1 < 0.5 ? -1 : 1;
      x = from.x + dir * (90 + 220 * h2) * (1 - Math.exp(-1.3 * age));
      y = -6 - age * (10 + 16 * h1) - 10 * h2;
      r = 22 + 46 * Math.sqrt(age) * (0.7 + 0.6 * h2);
    } else {
      x = from.x + (h1 - 0.5) * 16 + age * 9;
      y = from.y + 18 + age * 6;
      r = 8 + 22 * Math.sqrt(age) * (0.7 + 0.6 * h2);
    }
    const hot = Math.exp(-age * 2.2);
    const colour = mixRGB(rgb(LOOK.smoke.colour), warm, hot);
    puff(F, x, y, r, colour, 0.5 * (1 - age / life) ** 1.4 * smooth(0, 0.08, age));
  }
}

/** The vapour trail from the pad up to the rocket, thinning with age; it turns gold as the colour drains. */
function trail(F: Frame, ignite: number | null, alt: number): void {
  if (ignite === null || alt < 60) return;
  const { ctx } = F;
  const colour = mixRGB(drained(rgb(LOOK.trail), F.ink), GOLD, F.ink);
  const tt = F.sec - ignite;
  const n = 48;
  const from = Math.max(0, tt - LOOK.trailLife);
  ctx.lineCap = 'round';
  let prev = tailAt(altitude(from));
  for (let i = 1; i <= n; i++) {
    const when = from + ((tt - from) * i) / n;
    const p = tailAt(altitude(when));
    const age = tt - when;
    const a = 0.75 * (1 - age / LOOK.trailLife);
    ctx.strokeStyle = css(colour, a);
    ctx.lineWidth = 3 + age * 5;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y + 12);
    ctx.lineTo(p.x, p.y + 12);
    ctx.stroke();
    prev = p;
  }
}

/** The engine's flame, in the rocket's own frame (tail at the origin, up is negative y). */
function flame(F: Frame, pad: Pad, tt: number): void {
  const { ctx } = F;
  const frame = Math.round(F.sec * FPS);
  const flicker = 0.9 + 0.2 * hash2(frame, 7);
  const len = LOOK.flameLen * smooth(0, LOOK.flameRampSec, tt) * flicker;
  const w = LOOK.rocket.w * 0.34;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(0, 14, 0, 0, 14, len * 1.1);
  glow.addColorStop(0, F.col(LOOK.flame.hot, 0.6));
  glow.addColorStop(0.5, F.col(pad.colour, 0.25));
  glow.addColorStop(1, F.col(pad.colour, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(-len * 1.1, 14 - len * 1.1, len * 2.2, len * 2.2);
  const body = ctx.createLinearGradient(0, 10, 0, 10 + len);
  body.addColorStop(0, F.col(LOOK.flame.core));
  body.addColorStop(0.25, F.col(LOOK.flame.hot));
  body.addColorStop(0.6, F.col(LOOK.flame.warm, 0.8));
  body.addColorStop(1, F.col(pad.colour, 0));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-w, 10);
  ctx.bezierCurveTo(-w * 1.4, 10 + len * 0.35, -w * 0.3, 10 + len * 0.8, 0, 10 + len);
  ctx.bezierCurveTo(w * 0.3, 10 + len * 0.8, w * 1.4, 10 + len * 0.35, w, 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = F.col(LOOK.flame.core, 0.9);
  ctx.beginPath();
  ctx.ellipse(0, 10 + len * 0.16, w * 0.55, len * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The rocket in its own frame: tail at the origin, nose at -h; shaded, banded in the pad's colours, rim-lit. */
function rocket(F: Frame, pad: Pad, h: number, side: number): void {
  const { ctx } = F;
  const w = LOOK.rocket.w;
  const hw = w / 2;
  const shoulder = -h * 0.76;
  const accent = LOOK.accent[pad.dex] ?? pad.colour;
  // Engine bell.
  ctx.fillStyle = F.col('#3b3a48');
  ctx.beginPath();
  ctx.moveTo(-hw * 0.45, 0);
  ctx.lineTo(-hw * 0.65, 12);
  ctx.lineTo(hw * 0.65, 12);
  ctx.lineTo(hw * 0.45, 0);
  ctx.closePath();
  ctx.fill();
  // Fins, in the pad's colour.
  ctx.fillStyle = F.col(mixRGB(rgb(pad.colour), [0, 0, 0], 0.15));
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * hw, -56);
    ctx.lineTo(s * (hw + 22), -4);
    ctx.lineTo(s * (hw + 22), 6);
    ctx.lineTo(s * hw, -6);
    ctx.closePath();
    ctx.fill();
  }
  // Body and nose, shaded across.
  const shade = ctx.createLinearGradient(-hw, 0, hw, 0);
  shade.addColorStop(0, F.col(LOOK.rocketShade));
  shade.addColorStop(0.35, F.col(LOOK.rocketBody));
  shade.addColorStop(0.7, F.col(LOOK.rocketBody));
  shade.addColorStop(1, F.col(mixRGB(rgb(LOOK.rocketShade), rgb(pad.colour), 0.3)));
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(-hw, 0);
  ctx.lineTo(-hw, shoulder);
  ctx.bezierCurveTo(-hw, shoulder - h * 0.12, -hw * 0.35, -h + 6, 0, -h);
  ctx.bezierCurveTo(hw * 0.35, -h + 6, hw, shoulder - h * 0.12, hw, shoulder);
  ctx.lineTo(hw, 0);
  ctx.closePath();
  ctx.fill();
  // Bands: the pad's colour, then its accent.
  ctx.save();
  ctx.clip();
  ctx.fillStyle = F.col(pad.colour);
  ctx.fillRect(-hw, -h * 0.5, w, 26);
  ctx.fillStyle = F.col(accent);
  ctx.fillRect(-hw, -h * 0.5 + 30, w, 5);
  ctx.fillStyle = F.col(pad.colour);
  ctx.fillRect(-hw, shoulder - h * 0.1, w, 8);
  ctx.restore();
  // A porthole.
  ctx.fillStyle = F.col('#1b2240');
  ctx.beginPath();
  ctx.arc(0, shoulder + 26, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = F.col(accent);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Rim light down the side away from the gantry, in the pad's colour.
  const e = -side * (hw - 0.8);
  ctx.strokeStyle = F.col(mixRGB(rgb(pad.colour), [1, 1, 1], 0.3), 0.9);
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(e, -2);
  ctx.lineTo(e, shoulder);
  ctx.stroke();
}

// ---------------------------------------------------------------------------------------------------------------
// 'belt', in the site's look: night-blue paper, cream ink, one gold for the trace. No words.
// ---------------------------------------------------------------------------------------------------------------
function drawBeltShot(F: Frame, shot: Shot): void {
  const { ctx } = F;
  const B = LOOK.belt;
  const T = B.trace;
  const b = F.sec - shot.start;
  const len = shot.end - shot.start;
  paper(F);
  ctx.save();
  const zoom = lerp(B.zoomFrom, B.zoomTo, easeOut3(b / len));
  ctx.translate(B.anchor[0], B.anchor[1]);
  ctx.scale(zoom, zoom);
  rules(F);
  const tilt = (B.tiltDeg * Math.PI) / 180;
  const settle = smooth(T.sec - 0.2, T.sec + 0.8, b);
  beltHalf(F, tilt, false, settle);
  planet(F);
  beltHalf(F, tilt, true, settle);
  goldTrace(F, tilt, easeOut3((b + T.leadSec) / (T.sec + T.leadSec)), b);
  ctx.restore();
}

const withA = (c: string, a: number): string => css(rgb(c), a);

/** The site's paper: night blue, mottled, with a few small glowing stars. */
function paper(F: Frame): void {
  const { ctx } = F;
  ctx.fillStyle = PALETTE['--paper'];
  ctx.fillRect(0, 0, LOOK.w, LOOK.h);
  for (let i = 0; i < 9; i++) {
    const x = hash2(i, 300) * LOOK.w;
    const y = hash2(i, 301) * LOOK.h;
    const r = 220 + 260 * hash2(i, 302);
    const c = i % 2 === 0 ? PALETTE['--paper-mottle-light'] : PALETTE['--paper-mottle-dark'];
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, withA(c, 0.5));
    g.addColorStop(1, withA(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 110; i++) {
    const x = hash2(i, 400) * LOOK.w;
    const y = hash2(i, 401) * LOOK.h;
    const a = (0.35 + 0.5 * hash2(i, 402)) * (0.8 + 0.2 * Math.sin(F.sec * 1.7 + 6.28 * hash2(i, 403)));
    const r = 0.6 + 1.1 * hash2(i, 404) ** 2;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
    g.addColorStop(0, withA(PALETTE['--star-core'], a));
    g.addColorStop(0.3, withA(PALETTE['--star-core'], a * 0.4));
    g.addColorStop(1, withA(PALETTE['--star-core'], 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  }
}

/** Ruled orbit lines around the planet, as an engraved chart has them. */
function rules(F: Frame): void {
  const { ctx } = F;
  const B = LOOK.belt;
  const tilt = (B.tiltDeg * Math.PI) / 180;
  ctx.lineWidth = 0.8;
  for (const [k, colour] of [[1.75, PALETTE['--ink-18']], [2.5, PALETTE['--ink-07']], [3.3, PALETTE['--ink-07']]] as const) {
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.ellipse(0, 0, B.a * k, B.b * k, tilt, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Nvidia, engraved: its own colour, a cream outline, and hatched shadow on the side away from the light. */
function planet(F: Frame): void {
  const { ctx } = F;
  const r = LOOK.belt.planetR;
  const { body, dark } = planetColours(FOLLOWED.planet);
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
  g.addColorStop(0, body);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  // Bands, in the dark companion colour.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = withA(dark, 0.55);
  ctx.lineWidth = 3;
  for (const y of [-0.45, -0.1, 0.3]) {
    ctx.beginPath();
    ctx.ellipse(0, y * r, r * 1.1, r * 0.14, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Hatching: the planet less a circle shifted toward the light leaves the shadowed crescent.
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.moveTo(-r * 0.32 + r * 0.98, -r * 0.3);
  ctx.arc(-r * 0.32, -r * 0.3, r * 0.98, 0, Math.PI * 2, true);
  ctx.clip('evenodd');
  ctx.strokeStyle = PALETTE['--shadow-hatching'];
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let d = -2 * r; d <= 2 * r; d += 4.5) {
    ctx.moveTo(d - r, -r);
    ctx.lineTo(d + r, r);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = PALETTE['--ink'];
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
}

/** One half of the glowing belt: the far half (behind the planet) or the near one. */
function beltHalf(F: Frame, tilt: number, near: boolean, settle: number): void {
  const { ctx } = F;
  const B = LOOK.belt;
  const from = near ? 0 : Math.PI;
  ctx.save();
  ctx.rotate(tilt);
  ctx.strokeStyle = PALETTE['--dust'];
  ctx.lineWidth = B.spread * 1.6;
  ctx.shadowColor = PALETTE['--asteroid-glow'];
  ctx.shadowBlur = 14 + 10 * settle;
  ctx.beginPath();
  ctx.ellipse(0, 0, B.a, B.b, 0, from, from + Math.PI);
  ctx.stroke();
  ctx.shadowBlur = 0;
  for (let i = 0; i < B.pieces; i++) {
    const th = hash2(i, 500) * Math.PI * 2 + F.sec * 0.05;
    const front = Math.sin(th) > 0;
    if (front !== near) continue;
    const dr = (hash2(i, 501) - 0.5) * B.spread * 2;
    const x = (B.a + dr) * Math.cos(th);
    const y = (B.b + dr * 0.3) * Math.sin(th);
    const a = (0.45 + 0.5 * hash2(i, 502)) * (0.85 + 0.15 * settle);
    ctx.fillStyle = withA(PALETTE['--asteroid'], a);
    ctx.beginPath();
    ctx.arc(x, y, 0.7 + 1.1 * hash2(i, 503), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The gold trace: up from lower left, over in an arc, down into the belt and round it; marching dashes, a bright head. */
function goldTrace(F: Frame, tilt: number, p: number, b: number): void {
  const { ctx } = F;
  const B = LOOK.belt;
  const T = B.trace;
  const pts: Array<[number, number]> = [];
  const e0 = (T.enterDeg * Math.PI) / 180;
  const onBelt = (th: number): [number, number] => {
    const x = B.a * Math.cos(th);
    const y = B.b * Math.sin(th);
    return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)];
  };
  const end = onBelt(e0);
  const n = 70;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const m = 1 - u;
    pts.push([
      m * m * m * T.from[0] + 3 * m * m * u * T.c1[0] + 3 * m * u * u * T.c2[0] + u * u * u * end[0],
      m * m * m * T.from[1] + 3 * m * m * u * T.c1[1] + 3 * m * u * u * T.c2[1] + u * u * u * end[1],
    ]);
  }
  // Round the belt the near way: decreasing angle from the left through the front.
  const wrap = (T.wrapDeg * Math.PI) / 180;
  for (let i = 1; i <= 40; i++) pts.push(onBelt(e0 - (wrap * i) / 40));
  const count = Math.max(2, Math.round(p * (pts.length - 1)) + 1);
  const shown = pts.slice(0, count);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([...T.dash]);
  ctx.lineDashOffset = -b * 30;
  ctx.strokeStyle = PALETTE['--gold'];
  ctx.shadowColor = PALETTE['--gold-glow'];
  ctx.shadowBlur = 8;
  ctx.lineWidth = T.width;
  ctx.beginPath();
  shown.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
  ctx.restore();
  const head = shown[shown.length - 1] as [number, number];
  const glow = ctx.createRadialGradient(head[0], head[1], 0, head[0], head[1], 16);
  glow.addColorStop(0, withA(PALETTE['--fresh-arrival'], 0.95));
  glow.addColorStop(0.35, withA(PALETTE['--gold-glow'], 0.5));
  glow.addColorStop(1, withA(PALETTE['--gold-glow'], 0));
  ctx.fillStyle = glow;
  ctx.fillRect(head[0] - 16, head[1] - 16, 32, 32);
}

// ---------------------------------------------------------------------------------------------------------------
// Words and finish.
// ---------------------------------------------------------------------------------------------------------------
function drawCaptions(F: Frame, t: Timeline): void {
  const { ctx } = F;
  const climb = shotOf(t, 'climb');
  const A = LOOK.captionA;
  const Bc = LOOK.captionB;
  // Caption A: lower left, through the climb only.
  if (F.sec >= climb.start && F.sec < climb.end) {
    const c = F.sec - climb.start;
    const a = smooth(A.inSec, A.inSec + A.fadeSec, c) * (1 - smooth(climb.end - climb.start - A.fadeSec, climb.end - climb.start, c));
    if (a > 0.001) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `${A.italic ? 'italic ' : ''}400 ${A.px}px ${TYPE['--font-display']}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = F.col('#000000', 0.6);
      ctx.shadowBlur = 12;
      ctx.fillStyle = F.col('#fff6e6');
      ctx.fillText(CAPTION_A, A.x, A.y);
      ctx.shadowBlur = 0;
      ctx.fillStyle = F.col(PADS[PADS.length - 1]?.colour ?? '#ffffff');
      ctx.fillRect(A.x, A.y + A.barGap, Math.round(1.6 * A.px), 2);
      ctx.restore();
    }
  }
  // Caption B: small along the bottom, through the climb.
  if (F.sec >= climb.start && F.sec < climb.end) {
    const c = F.sec - climb.start;
    const len = climb.end - climb.start;
    const a = Bc.alpha * smooth(0, Bc.fadeSec, c) * (1 - smooth(len - Bc.fadeSec, len, c));
    if (a > 0.001) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `400 ${Bc.px}px ${TYPE['--font-text']}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = F.col('#f4ecdc');
      ctx.fillText(CAPTION_B, LOOK.w / 2, Bc.y);
      ctx.restore();
    }
  }
}

function vignette(F: Frame): void {
  const { ctx } = F;
  const g = ctx.createRadialGradient(LOOK.w / 2, LOOK.h / 2, LOOK.h * 0.45, LOOK.w / 2, LOOK.h / 2, LOOK.w * 0.62);
  g.addColorStop(0, css([0, 0, 0], 0));
  g.addColorStop(1, css([0, 0, 0], LOOK.vignette));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, LOOK.w, LOOK.h);
}
