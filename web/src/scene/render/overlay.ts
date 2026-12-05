// The over layer, drawn with the 2D canvas above the WebGL scene: moon orbits and moons (visual direction 5.3),
// planet labels (5.2), factories (5.8), hover and selection rings, and the double frame (5.1). Every text from the
// published files passes through `sceneLabel` and is drawn with `fillText`.
import { count } from '../../format.js';
import { SCENE } from '../legend.js';
import { ink, PALETTE, TYPE } from '../palette.js';
import { piecePoint, pieceSpeed } from '../sky/belt.js';
import { planetLabel, sceneLabel, visibleLabels } from '../sky/labels.js';
import { planetScale, project } from '../sky/project.js';
import type { Camera, Selection, SkyModel, SkyPlanet, SkyStar, Viewport } from '../types.js';
import { globeExtent } from './globe.js';

const TAU = 2 * Math.PI;
const ORBIT_STYLE = ink(0.28);
const ORBIT_WIDTH = 0.8;
const ORBIT_TICKS = 36;
const ORBIT_TICK = 2.4;
/** Orbits of planets smaller than this carry no ticks unless the planet is selected. */
const TICKS_FROM_RADIUS = 20;
const MOON_DARK_TURN = (-35 * Math.PI) / 180;
const MOON_HALO = 2;
/** Letter-spacing of a planet label as a share of its size: 4 px at 16 px, 3 px at 12 px. */
const TRACKING = 0.25;
const LABEL_GAP = 7;
const SUB_STYLE = ink(0.62);
const FACTORY_HATCH_STYLE = ink(0.5);
const FACTORY_NAME_STYLE = ink(0.78);
const FACTORY_WIDTH = 34;
const STAR_RING = 9;
/** The double frame (visual direction 5.1): inset in reference px, and line width in css px. */
const FRAME = [
  [14, 1.2],
  [20, 0.6],
] as const;
/** The size labels are measured at; a width at any other size is in proportion. */
const MEASURE_PX = 100;

/** Where each planet of the model is on screen this frame, in the model's order. */
export interface Placed {
  x: Float32Array;
  y: Float32Array;
  /** css px per reference px at the planet: the viewport's scale times the planet's own. */
  px: Float32Array;
  /** 1 when the planet is in front of the viewer and on screen. */
  seen: Uint8Array;
}

export interface OverlayScene {
  model: SkyModel;
  placed: Placed;
  cam: Camera;
  vp: Viewport;
  selection: Selection;
  timeSec: number;
  /** False until the page's faces have loaded: no text is drawn in a fallback face. */
  fonts: boolean;
  /** True when the model, camera, size or selection changed since the last draw: the label layout is worked out again. */
  changed: boolean;
}

interface LabelText {
  ticker: string;
  sub: string;
  /** Widths at MEASURE_PX. */
  tickerWidth: number;
  subWidth: number;
}

interface LabelBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  index: number;
  size: number;
  subSize: number;
}

const display = (px: number): string => `${px}px ${TYPE['--font-display']}`;
const italic = (px: number): string => `italic ${px}px ${TYPE['--font-text']}`;

/** How far below its centre a planet's belt reaches, in planet radii: the lowest point of the tilted ellipse. */
const beltDrop = (p: SkyPlanet): number => p.belt.outer * Math.hypot(Math.sin(p.belt.tilt), p.belt.squash * Math.cos(p.belt.tilt));

function setTracking(ctx: CanvasRenderingContext2D, px: number): void {
  // Not every browser spaces canvas text; without it the label is only a little tighter.
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

export interface Overlay {
  draw(ctx: CanvasRenderingContext2D, s: OverlayScene): void;
  /** The page's faces arrived or changed: every measured width is stale. */
  fontsChanged(): void;
}

export function createOverlay(): Overlay {
  let texts = new WeakMap<SkyPlanet, LabelText>();
  const boxes: LabelBox[] = [];
  let shown = new Set<string>();
  const always = new Set<string>();

  function textOf(ctx: CanvasRenderingContext2D, p: SkyPlanet): LabelText {
    const known = texts.get(p);
    if (known !== undefined) return known;
    const ticker = planetLabel(p.ticker, p.name);
    const sub = `${count(p.bodies)} ${p.bodies === 1 ? 'body' : 'bodies'}`;
    ctx.font = display(MEASURE_PX);
    setTracking(ctx, TRACKING * MEASURE_PX);
    const tickerWidth = ctx.measureText(ticker).width;
    setTracking(ctx, 0);
    ctx.font = italic(MEASURE_PX);
    const made = { ticker, sub, tickerWidth, subWidth: ctx.measureText(sub).width };
    texts.set(p, made);
    return made;
  }

  /** The planet's moons on their ruled orbits. */
  function drawMoons(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number, hair: number): void {
    const unit = p.place.radius * px;
    const focused = s.selection.planet === p.id;
    ctx.strokeStyle = ORBIT_STYLE;
    ctx.lineWidth = ORBIT_WIDTH * hair;
    ctx.beginPath();
    const ct = Math.cos(p.belt.tilt);
    const st = Math.sin(p.belt.tilt);
    for (const m of p.moons) {
      const a = m.orbit * unit;
      const b = a * p.belt.squash;
      ctx.moveTo(x + a * ct, y + a * st);
      ctx.ellipse(x, y, a, b, p.belt.tilt, 0, TAU);
      if (p.place.radius < TICKS_FROM_RADIUS && !focused) continue;
      for (let k = 0; k < ORBIT_TICKS; k++) {
        const angle = (k * TAU) / ORBIT_TICKS;
        const ex = a * Math.cos(angle);
        const ey = b * Math.sin(angle);
        const tx = x + ex * ct - ey * st;
        const ty = y + ex * st + ey * ct;
        const d = Math.hypot(tx - x, ty - y);
        if (!(d > 0)) continue;
        const length = (ORBIT_TICK * hair) / d;
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + (tx - x) * length, ty + (ty - y) * length);
      }
    }
    ctx.stroke();

    for (const m of p.moons) {
      const at = piecePointAt(p, m.orbit, m.phase + m.speed * s.timeSec);
      const mx = x + at.x * unit;
      const my = y + at.y * unit;
      const r = m.radius * px;
      ctx.fillStyle = PALETTE['--paper'];
      ctx.beginPath();
      ctx.arc(mx, my, r + MOON_HALO * hair, 0, TAU);
      ctx.fill();
      ctx.fillStyle = PALETTE['--ink'];
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = PALETTE['--moon-dark'];
      ctx.beginPath();
      ctx.arc(mx, my, r, MOON_DARK_TURN, MOON_DARK_TURN + Math.PI);
      ctx.fill();
      ctx.strokeStyle = PALETTE['--ink'];
      ctx.lineWidth = ORBIT_WIDTH * hair;
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, TAU);
      ctx.stroke();
      if (!focused) continue;
      const hovered = s.selection.hover?.kind === 'moon' && s.selection.hover.mint === m.mint && s.selection.hover.companyId === p.id;
      if (s.selection.coin === m.mint) ring(ctx, mx, my, r + 3.5 * hair, PALETTE['--focus'], 1.2 * hair);
      else if (hovered) ring(ctx, mx, my, r + 3.5 * hair, PALETTE['--ink'], ORBIT_WIDTH * hair);
    }
  }

  /** A ring around the selected planet's hovered or chosen belt piece. */
  function drawPieceRings(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number, hair: number): void {
    const hover = s.selection.hover?.kind === 'body' && s.selection.hover.companyId === p.id ? s.selection.hover.mint : null;
    for (const [mint, colour, width] of [
      [hover, PALETTE['--ink'], ORBIT_WIDTH],
      [s.selection.coin, PALETTE['--focus'], 1.2],
    ] as const) {
      if (mint === null) continue;
      const i = p.pieces.mints.indexOf(mint);
      if (i < 0) continue;
      const t = p.pieces.t[i]!;
      const at = piecePoint(p.belt, t, p.pieces.phase[i]! + pieceSpeed(p.belt, t) * s.timeSec);
      const unit = p.place.radius * px;
      ring(ctx, x + at.x * unit, y + at.y * unit, (p.pieces.size[i]! / 2) * px + 4 * hair, colour, width * hair);
    }
  }

  /** The label boxes of the planets in view, and which of them are shown. */
  function layoutLabels(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    boxes.length = 0;
    const shrink = s.cam.zoom ** -0.75;
    s.model.planets.forEach((p, i) => {
      if (s.placed.seen[i] !== 1) return;
      const px = s.placed.px[i]!;
      const text = textOf(ctx, p);
      const size = (p.place.radius > SCENE.bigPlanetRadius ? TYPE['--size-planet-label'] : TYPE['--size-planet-label-small']) * px * shrink;
      const subSize = TYPE['--size-sub-label'] * px * shrink;
      const w = Math.max((text.tickerWidth * size) / MEASURE_PX, (text.subWidth * subSize) / MEASURE_PX);
      const h = (text.ticker === '' ? 0 : size * 1.3) + subSize * 1.3;
      // Below the belt's lowest point, and never on the globe's own rings.
      const top = s.placed.y[i]! + Math.max(beltDrop(p) * p.place.radius, globeExtent(p)) * px + LABEL_GAP * px * shrink;
      boxes.push({ id: p.id, x: s.placed.x[i]! - w / 2, y: top, w, h, radius: p.place.radius, index: i, size, subSize });
    });
    always.clear();
    if (s.selection.planet !== null) always.add(s.selection.planet);
    if (s.selection.hover?.kind === 'planet') always.add(s.selection.hover.id);
    shown = visibleLabels(boxes, always);
  }

  function drawLabels(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const b of boxes) {
      if (!shown.has(b.id)) continue;
      const text = textOf(ctx, s.model.planets[b.index]!);
      const cx = b.x + b.w / 2;
      let y = b.y;
      if (text.ticker !== '') {
        const tracking = TRACKING * b.size;
        ctx.font = display(b.size);
        setTracking(ctx, tracking);
        ctx.fillStyle = PALETTE['--ink'];
        // The spacing after the last letter is not part of the word: the word is centred without it.
        ctx.fillText(text.ticker, cx + ('letterSpacing' in ctx ? tracking / 2 : 0), y);
        setTracking(ctx, 0);
        y += b.size * 1.3;
      }
      ctx.font = italic(b.subSize);
      ctx.fillStyle = SUB_STYLE;
      ctx.fillText(text.sub, cx, y);
    }
  }

  /** A launchpad: a small line-drawn factory with a saw-tooth roof and one chimney, its name below in italic. */
  function drawFactories(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    for (const f of s.model.factories) {
      const at = project(f.dir, s.cam, s.vp);
      if (at === null) continue;
      const px = s.vp.scale * planetScale(s.cam.zoom, at.z);
      const k = (FACTORY_WIDTH * px) / 34;
      if (at.x < -60 * k || at.x > s.vp.w + 60 * k || at.y < -40 * k || at.y > s.vp.h + 40 * k) continue;
      const hair = s.cam.zoom ** -0.6;
      ctx.save();
      ctx.translate(at.x - 17 * k, at.y - 13 * k);
      ctx.scale(k, k);
      ctx.beginPath();
      ctx.moveTo(0, 26);
      ctx.lineTo(0, 7);
      ctx.lineTo(8, 13);
      ctx.lineTo(8, 7);
      ctx.lineTo(16, 13);
      ctx.lineTo(16, 7);
      ctx.lineTo(24, 13);
      ctx.lineTo(26, 13);
      ctx.lineTo(26, 0);
      ctx.lineTo(31, 0);
      ctx.lineTo(31, 13);
      ctx.lineTo(34, 13);
      ctx.lineTo(34, 26);
      ctx.closePath();
      ctx.fillStyle = PALETTE['--paper'];
      ctx.fill();
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = PALETTE['--ink'];
      ctx.lineWidth = 1.1 * hair;
      ctx.stroke();
      ctx.strokeStyle = FACTORY_HATCH_STYLE;
      ctx.lineWidth = 0.6 * hair;
      ctx.beginPath();
      for (let x = 3; x < 34; x += 2.8) {
        ctx.moveTo(x, 16);
        ctx.lineTo(x, 24);
      }
      ctx.stroke();
      ctx.restore();
      if (!s.fonts) continue;
      const size = TYPE['--size-sub-label'] * px * s.cam.zoom ** -0.75;
      ctx.font = italic(size);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = FACTORY_NAME_STYLE;
      ctx.fillText(sceneLabel(f.name), at.x, at.y + 13 * k + 6 * k);
    }
  }

  /** The hovered star's thin ring; the selected star's white ring and its ticker in italic beside it. */
  function drawStarMarks(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    const mark = (id: string | null, chosen: boolean): void => {
      if (id === null) return;
      const star = s.model.stars.find((x: SkyStar) => x.id === id);
      if (star === undefined) return;
      const at = project(star.dir, s.cam, s.vp);
      if (at === null) return;
      const r = STAR_RING * s.vp.scale;
      ring(ctx, at.x, at.y, r, chosen ? PALETTE['--focus'] : PALETTE['--ink'], (chosen ? 1.2 : ORBIT_WIDTH) * s.vp.scale);
      if (!chosen || !s.fonts) return;
      ctx.font = italic(TYPE['--size-sub-label'] * s.vp.scale * 1.1);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = PALETTE['--ink'];
      ctx.fillText(sceneLabel(star.ticker), at.x + r + 6 * s.vp.scale, at.y);
    };
    if (s.selection.hover?.kind === 'star' && s.selection.hover.id !== s.selection.star) mark(s.selection.hover.id, false);
    mark(s.selection.star, true);
  }

  return {
    fontsChanged() {
      texts = new WeakMap();
    },
    draw(ctx, s) {
      const { model, placed, vp } = s;
      const hairOfZoom = s.cam.zoom ** -0.6;

      // Planets smallest first, as the globes are drawn. Each planet first clears what lies under its own globe, so
      // the orbit of a smaller neighbour passes behind a bigger planet instead of across it.
      for (let i = 0; i < model.planets.length; i++) {
        if (placed.seen[i] !== 1) continue;
        const p = model.planets[i]!;
        const x = placed.x[i]!;
        const y = placed.y[i]!;
        const px = placed.px[i]!;
        const hair = px * hairOfZoom;
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.arc(x, y, (globeExtent(p) - 2) * px, 0, TAU);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        if (p.moons.length > 0) drawMoons(ctx, s, p, x, y, px, hair);
        if (s.selection.planet === p.id) drawPieceRings(ctx, s, p, x, y, px, hair);
        if (s.selection.hover?.kind === 'planet' && s.selection.hover.id === p.id && s.selection.planet !== p.id) {
          ring(ctx, x, y, (globeExtent(p) + 1.5) * px, PALETTE['--ink'], ORBIT_WIDTH * hair);
        }
      }

      drawFactories(ctx, s);
      drawStarMarks(ctx, s);
      if (s.fonts) {
        if (s.changed) layoutLabels(ctx, s);
        drawLabels(ctx, s);
      }

      // The double ruled frame, fixed to the screen. Its insets scale with the window as every scene size does;
      // its line widths do not. Each line lies inside its inset, as a border would.
      ctx.strokeStyle = PALETTE['--ink-35'];
      for (const [inset, width] of FRAME) {
        const at = inset * vp.scale + width / 2;
        ctx.lineWidth = width;
        ctx.strokeRect(at, at, vp.w - 2 * at, vp.h - 2 * at);
      }
    },
  };

  /** A point on a planet's belt plane at `rho` planet radii: `piecePoint` for an orbit rather than a belt position. */
  function piecePointAt(p: SkyPlanet, rho: number, angle: number): { x: number; y: number } {
    // t = 0 of a belt whose inner edge is the orbit: the same tilted, squashed ellipse the belt uses.
    orbit.inner = rho;
    orbit.outer = rho;
    orbit.squash = p.belt.squash;
    orbit.tilt = p.belt.tilt;
    return piecePoint(orbit, 0, angle);
  }
}

const orbit = { inner: 1, outer: 1, squash: 1, tilt: 0 };

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, width: number): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
}
