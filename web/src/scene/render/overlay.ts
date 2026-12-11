// The over layer, drawn with the 2D canvas above the WebGL scene: moon orbits and moons (visual direction 5.3),
// constellation lines, names and vertex tickers (5.7), planet labels (5.2), launchpads (5.8), hover and selection rings, the focused planet's moon names and leader-line
// notes (6.1), the open launchpad's highlight (round-two design, 4), a selected planet's turn hint (round-two design,
// 5) and its words (close-up round, 1), the selected planet's far moons under its globe and openings for its asteroids over its moons (close-up round, 4
// and 5), and the double frame (5.1). Moons and belt rings are placed on their planet's own clock and turn (sky/stance.ts).
// Every text from the published files passes through `sceneLabel` and is drawn with `fillText`.
// The names it draws are handed to `pick` as targets (`names()`, close-up round, 6).
import { count } from '../../format.js';
import { HINT_TEXT, SCENE, SURGING_WORD } from '../legend.js';
import { ink, PALETTE, TYPE } from '../palette.js';
import { KIND_DUST, piecePoint, piecePosition, piecePositionInto, type BeltPoint } from '../sky/belt.js';
import { LABEL_GAP, LABEL_LINE, labelTypePx } from '../sky/labelMetrics.js';
import { coinName, overlaps, placeMoonNames, placeTickers, planetLabel, sceneLabel, visibleLabels, type Box } from '../sky/labels.js';
import { launchpadSize, strokeLaunchpad } from '../sky/launchpadIcon.js';
import { moonBehindGlobe, moonPosition } from '../sky/moons.js';
import { planetOnScreen, project } from '../sky/project.js';
import { cutOrder, insideEdge, systemEdge, type SystemEdge } from '../sky/reach.js';
import { AT_REST, outermostOrbit, type Stance } from '../sky/stance.js';
import type { Camera, Highlight, NameTarget, Selection, SkyConstellation, SkyModel, SkyMoon, SkyPlanet, SkyStar, Viewport } from '../types.js';
import { globeExtent } from './globe.js';

const TAU = 2 * Math.PI;
export const ORBIT_STYLE = ink(0.28);
export const ORBIT_WIDTH = 0.8;
const ORBIT_TICKS = 36;
const ORBIT_TICK = 2.4;
/** Orbits of planets smaller than this carry no ticks unless the planet is selected. */
const TICKS_FROM_RADIUS = 20;
export const MOON_DARK_TURN = (-35 * Math.PI) / 180;
export const MOON_HALO = 2;
/** Letter-spacing of a planet label as a share of its size: 4 px at 16 px, 3 px at 12 px. */
const TRACKING = 0.25;
const SUB_STYLE = ink(0.62);
const LAUNCHPAD_NAME_STYLE = ink(0.78);
/** A launchpad's square box, its line width at the reference size, and the gap from the box to its name, in reference px. */
const LAUNCHPAD_LINE = 1.1;
/** The hover and focus ring round a launchpad, in halves of its box: clear of the drawing's corners. */
const LAUNCHPAD_RING = 1.3;
const LAUNCHPAD_NAME_GAP = 4;
const STAR_RING = 9;
/** The double frame (visual direction 5.1): inset in reference px, and line width in css px. */
const FRAME = [
  [14, 1.2],
  [20, 0.6],
] as const;
/** The size labels are measured at; a width at any other size is in proportion. */
const MEASURE_PX = 100;
/** With a planet selected, every other planet is under a paper-coloured veil this strong (visual direction 6.1). */
export const VEIL = 0.72;
/** Leader-line notes, in reference px: how far out the elbow is, how far up or down, the tail, the gap to the text. */
const NOTE_REACH = 22;
const NOTE_RISE = 24;
const NOTE_TAIL = 10;
const NOTE_GAP = 4;
/** Clear space between the focused planet's top and its issuer note, in reference px. */
const NOTE_CLEAR = 18;
const NOTE_LINE_STYLE = ink(0.6);
const NOTE_LINE_WIDTH = 0.7;
const OLDEST_STYLE = ink(0.78);
/** The paper-coloured edge round focused-view text, so it reads over orbit lines. */
const TEXT_HALO = 3;
/** A constellation's lines: width in css px at the reference size, and the gold glow of a lit one, in css px. */
const LINE_WIDTH = 1;
const LINE_GLOW = 6;
/** Its name: size in reference px, and the gap between the shape's right edge and the name. */
const NAME_SIZE = 15;
const NAME_GAP = 12;
/** Where the issuer note leaves its ring: up and to the right. */
const ISSUER_NOTE_ANGLE = (-60 * Math.PI) / 180;
/** The turn hint's arrowheads: length along the orbit and half-width across it, and line width, in hairlines. */
const HINT_LENGTH = 6;
const HINT_HALF = 4;
const HINT_WIDTH = 1.3;
/** The gap between an arrowhead's lowest point and the top of the hint's words, in reference px. */
const HINT_WORDS_GAP = 4;
/** The selected planet's moons as `drawSelectedMoons` keeps them: on the near half, and with the centre behind the globe. */
const MOON_NEAR = 1;
const MOON_BEHIND = 2;

/** Where each planet of the model is on screen this frame, in the model's order. */
export interface Placed {
  x: Float32Array;
  y: Float32Array;
  /** css px per reference px at the planet: the viewport's scale times the planet's own. */
  px: Float32Array;
  /** How much bigger the planet is drawn than its model says: mid-glide, its size now over its size before; else 1. */
  k: Float32Array;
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
  /** True when the model, camera, size, selection or highlight changed since the last draw: the label layout is worked out again. */
  changed: boolean;
  /** The open launchpad's highlight; none (or absent) draws the sky as usual. */
  highlight?: Highlight | null;
  /** The selected planet shows its turn hint (round-two design, 5): the wide sky only, until it is first turned. */
  turnHint: boolean;
  /**
   * The memecoin card's left edge in css px while it stands beside the planet card over the sky (close-up round, 7):
   * the hint's words are not placed where they would pass under it. Null or absent: no card there.
   */
  cardLeft?: number | null;
  /** Each planet's stance (sky/stance.ts); absent, every planet is at rest. */
  stance?: (planetId: string) => Readonly<Stance>;
}

/** A planet's stance in a scene. */
const stanceIn = (s: OverlayScene, id: string): Readonly<Stance> => s.stance?.(id) ?? AT_REST;

/**
 * The line an open launchpad's planet carries under its label: how many of the launchpad's coins it has in the sky
 * now, the number the launchpad card's planet rows show. Worded so it does not read as a lifetime total.
 */
export const highlightCountText = (n: number): string => `${count(n)} from this launchpad now`;

/** A planet's brightness under the highlight: SCENE.highlightDim when one is open and the planet has none of its coins, else 1. */
const planetLight = (h: Highlight | null | undefined, id: string): number => (h != null && !h.counts.has(id) ? SCENE.highlightDim : 1);
/** A moon's or belt body's brightness under the highlight: SCENE.highlightDim when one is open and the coin is not one of its. */
const coinLight = (h: Highlight | null | undefined, mint: string): number => (h != null && !h.mints.has(mint) ? SCENE.highlightDim : 1);

interface LabelText {
  ticker: string;
  sub: string;
  /** "surging" and the space after it, in gold before `sub`; empty when the planet is not surging. */
  surge: string;
  /** Widths at MEASURE_PX; `subWidth` is the whole line's, `surge` included. */
  tickerWidth: number;
  subWidth: number;
  surgeWidth: number;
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
  /** The open launchpad's count line (`highlightCountText`), '' when the planet carries none. */
  count: string;
}

/** A text size floored at `minPx` (0: no floor): the strip's names stay readable on a phone (call 10). */
export function textPx(size: number, minPx: number): number {
  return Math.max(size, minPx);
}

const display = (px: number): string => `${px}px ${TYPE['--font-display']}`;
const italic = (px: number): string => `italic ${px}px ${TYPE['--font-text']}`;
const italicDisplay = (px: number): string => `italic ${px}px ${TYPE['--font-display']}`;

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
  /**
   * The names drawn in the last frame, as targets for `pick` (close-up round, 6): each constellation name drawn, and
   * with a constellation selected on the wide sky each ticker drawn beside one of its stars. One array and its boxes,
   * reused by the next frame.
   */
  names(): ReadonlyArray<NameTarget>;
}

/**
 * `reducedMotion`: constellation lines do not breathe, and a hovered one lights at once instead of easing.
 * `compact`: the strip under 900 px (call 10). No text is drawn smaller than SCENE.stripTextMinPx, and a planet's
 * label is its name alone: the "N bodies" line is dropped rather than crowd the names at that size. At that size the
 * callouts would overlap one another too, so a selected planet draws no moon names or leader-line notes and a selected
 * constellation no vertex tickers: the panel under the strip lists them all. It draws no frame of its own: the strip's
 * border is its frame.
 */
export function createOverlay(o: { reducedMotion: boolean; compact?: boolean } = { reducedMotion: false }): Overlay {
  const compact = o.compact === true;
  const minPx = compact ? SCENE.stripTextMinPx : 0;
  /** A text size as drawn: floored in the strip. */
  const tx = (size: number): number => textPx(size, minPx);
  let texts = new WeakMap<SkyPlanet, LabelText>();
  /** How lit each constellation is, 0 at rest to 1 hovered or selected, and the scene time it was last worked out at. */
  const lit = new Map<string, { k: number; at: number }>();
  /** Where each constellation's vertices are on screen this frame (null: behind the viewer), by id. */
  const corners = new Map<string, Array<{ x: number; y: number } | null>>();
  const boxes: LabelBox[] = [];
  let shown = new Set<string>();
  const always = new Set<string>();
  /**
   * This frame's scene, the planet whose moons are being drawn, the selected planet's index (-1: none), and the radius
   * in css px of each planet's cleared disc (0: not seen), by the model's index: what `hidden` reads, so it is one
   * function and nothing is made per planet.
   */
  let frame: OverlayScene | null = null;
  let owner = -1;
  let chosenNow = -1;
  let cleared = new Float32Array(0);
  /**
   * The selected planet's moons this frame, as `drawSelectedMoons` works them out: each one's centre and radius in css px
   * and its state (MOON_NEAR, MOON_BEHIND); and one point each asteroid's place is written into. Kept and grown, never
   * made per frame.
   */
  let moonX = new Float64Array(0);
  let moonY = new Float64Array(0);
  let moonR = new Float64Array(0);
  let moonState = new Uint8Array(0);
  const spot: BeltPoint = { x: 0, y: 0, near: false };
  /** The selected planet's leader lines this frame, a box per straight piece (the first `leaderCount`), and the box the hint's words try. Kept. */
  const leaders: Box[] = [];
  let leaderCount = 0;
  const hintBox: Box = { x: 0, y: 0, w: 0, h: 0 };
  /** The hint's words' width, and the font it was measured in ('' : not yet). */
  let hintWidth = 0;
  let hintFont = '';
  /** The names drawn this frame (`names()`), from a pool of boxes that only grows; and each constellation name's text and width at the size last drawn. */
  const drawnNames: NameTarget[] = [];
  const namePool: NameTarget[] = [];
  let nameText = new WeakMap<SkyConstellation, { text: string; font: string; w: number }>();
  /** Each constellation's vertex tickers as drawn and their widths in `font`, by vertex; filled as they are first needed. */
  let tickerText = new WeakMap<SkyConstellation, { font: string; text: Array<string | undefined>; w: Array<number | undefined> }>();

  /** Adds a drawn name's box to this frame's names; one that is not a number, or has no width, is no target. */
  function addName(kind: NameTarget['kind'], id: string, x: number, y: number, w: number, h: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h) || !(w > 0) || !(h > 0)) return;
    if (namePool.length === drawnNames.length) namePool.push({ kind, id, x, y, w, h });
    const n = namePool[drawnNames.length]!;
    n.kind = kind;
    n.id = id;
    n.x = x;
    n.y = y;
    n.w = w;
    n.h = h;
    drawnNames.push(n);
  }
  /**
   * The cut (orbit cut and cap design, "Cut"): the model's planets in the order they give way (`cutOrder`), worked out
   * again only for a new list of planets; each planet's place in that order; and each seen planet's system edge on
   * screen (`hasEdge` 1 when it has one), worked out again when the scene changed. All kept and reused: a frame makes
   * nothing.
   */
  let order: Int32Array = new Int32Array(0);
  let rank = new Int32Array(0);
  let orderOf: ReadonlyArray<SkyPlanet> | null = null;
  const edges: SystemEdge[] = [];
  let hasEdge = new Uint8Array(0);
  let edgesOf: ReadonlyArray<SkyPlanet> | null = null;
  /**
   * True when a moon of planet `owner`, centred here, is not drawn: its planet is not selected, and the point is behind
   * another seen planet's cleared disc, inside the edge of a seen planet that comes after `owner` in the cut order (a
   * system kept whole), or inside the selected planet's edge (its neighbours' lines are cleared there).
   */
  const hidden = (mx: number, my: number): boolean => {
    if (frame === null) return false;
    const { model, placed } = frame;
    if (chosenNow === owner) return false;
    for (let j = 0; j < model.planets.length; j++) {
      if (j === owner) continue;
      const r = cleared[j]!;
      if (r > 0) {
        const dx = mx - placed.x[j]!;
        const dy = my - placed.y[j]!;
        if (dx * dx + dy * dy < r * r) return true;
      }
      if (hasEdge[j] === 1 && (rank[j]! > rank[owner]! || j === chosenNow) && insideEdge(edges[j]!, mx, my)) return true;
    }
    return false;
  };

  /**
   * The cut order for the model's planets (when they are a new list) and each seen planet's system edge (when the scene
   * changed or the planets are new): its outermost orbit as drawn, at its size mid-glide, with the SCENE.orbitClear
   * margin of its globe clearing.
   */
  function prepareCut(s: OverlayScene): void {
    const { model, placed } = s;
    const n = model.planets.length;
    if (orderOf !== model.planets) {
      order = cutOrder(model.planets, order);
      if (rank.length < n) rank = new Int32Array(n);
      for (let k = 0; k < n; k++) rank[order[k]!] = k;
      orderOf = model.planets;
    }
    if (!s.changed && edgesOf === model.planets) return;
    if (hasEdge.length < n) hasEdge = new Uint8Array(n);
    while (edges.length < n) edges.push({ x: 0, y: 0, a: 0, b: 0, tilt: 0 });
    for (let i = 0; i < n; i++) {
      hasEdge[i] = 0;
      if (placed.seen[i] !== 1) continue;
      const px = placed.px[i]! * placed.k[i]!;
      if (systemEdge(model.planets[i]!, placed.x[i]!, placed.y[i]!, px, SCENE.orbitClear * px, edges[i]!) !== null) hasEdge[i] = 1;
    }
    edgesOf = model.planets;
  }

  function textOf(ctx: CanvasRenderingContext2D, p: SkyPlanet): LabelText {
    const known = texts.get(p);
    if (known !== undefined) return known;
    const ticker = planetLabel(p.ticker, p.name);
    const sub = `${count(p.bodies)} ${p.bodies === 1 ? 'body' : 'bodies'}`;
    const surge = p.surging ? `${SURGING_WORD} ` : '';
    ctx.font = display(MEASURE_PX);
    setTracking(ctx, TRACKING * MEASURE_PX);
    const tickerWidth = ctx.measureText(ticker).width;
    setTracking(ctx, 0);
    ctx.font = italic(MEASURE_PX);
    const surgeWidth = surge === '' ? 0 : ctx.measureText(surge).width;
    const made = { ticker, sub, surge, tickerWidth, subWidth: surgeWidth + ctx.measureText(sub).width, surgeWidth };
    texts.set(p, made);
    return made;
  }

  /** The planet's ruled moon orbits: the lines and their ticks. */
  function drawOrbits(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number, hair: number): void {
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
  }

  /**
   * The planet's moons on their orbits, at `alpha` (and dimmed under a highlight when not the launchpad's), with the
   * selected planet's rings round its hovered or chosen moon. A moon for which `hidden` is true is not drawn: its
   * planet is not selected and its centre is behind another planet's globe, inside a smaller neighbour's system edge
   * (a system kept whole), or inside the selected planet's system edge. The names are `drawMoonNames`'. The selected
   * planet's moons on the wide sky are `drawSelectedMoons`'.
   */
  function drawMoonBodies(
    ctx: CanvasRenderingContext2D,
    s: OverlayScene,
    p: SkyPlanet,
    x: number,
    y: number,
    px: number,
    hair: number,
    hidden: (mx: number, my: number) => boolean,
    alpha: number,
  ): void {
    const unit = p.place.radius * px;
    const focused = s.selection.planet === p.id;
    const st = stanceIn(s, p.id);
    for (const m of p.moons) {
      const at = moonPosition(p.belt, m, s.timeSec - st.lag, st.turn);
      const mx = x + at.x * unit;
      const my = y + at.y * unit;
      if (hidden(mx, my)) continue;
      // A moon that is not one of the open launchpad's coins is dimmed, by brightness alone.
      ctx.globalAlpha = alpha * coinLight(s.highlight, m.mint);
      moonBody(ctx, mx, my, m.radius * px, hair);
      if (focused) moonRings(ctx, s, p, m, mx, my, m.radius * px, hair);
    }
  }

  /**
   * The selected planet's moons on the wide sky (close-up round, 4 and 5), in this order: the moons on the far half of
   * their orbits; then the globe's own disc (the planet's radius, not its rings) is cleared, so the globe covers the
   * part of a far moon over it; then the moons on the near half, over the globe; then an opening at each of its
   * asteroids that lies inside a moon (`drawOpenings`); last the hover and selection rings, of every moon but one whose
   * centre is behind the globe (`moonBehindGlobe`, the rule `pick` uses). Each moon's place is worked out once, into
   * the kept arrays. `sizePx` is the css px per reference px the belt sizes its pieces by (the planet's, without the
   * glide's growth); `px` includes it, as every place does.
   */
  function drawSelectedMoons(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number, sizePx: number, hair: number): void {
    const unit = p.place.radius * px;
    const st = stanceIn(s, p.id);
    const n = p.moons.length;
    if (moonX.length < n) {
      moonX = new Float64Array(n);
      moonY = new Float64Array(n);
      moonR = new Float64Array(n);
      moonState = new Uint8Array(n);
    }
    for (let k = 0; k < n; k++) {
      const at = moonPosition(p.belt, p.moons[k]!, s.timeSec - st.lag, st.turn);
      moonX[k] = x + at.x * unit;
      moonY[k] = y + at.y * unit;
      moonR[k] = p.moons[k]!.radius * px;
      moonState[k] = (at.near ? MOON_NEAR : 0) | (moonBehindGlobe(p, at) ? MOON_BEHIND : 0);
    }
    for (let k = 0; k < n; k++) {
      if ((moonState[k]! & MOON_NEAR) !== 0) continue;
      ctx.globalAlpha = coinLight(s.highlight, p.moons[k]!.mint);
      moonBody(ctx, moonX[k]!, moonY[k]!, moonR[k]!, hair);
    }
    ctx.globalAlpha = 1;
    clearDisc(ctx, x, y, p.place.radius * px);
    for (let k = 0; k < n; k++) {
      if ((moonState[k]! & MOON_NEAR) === 0) continue;
      ctx.globalAlpha = coinLight(s.highlight, p.moons[k]!.mint);
      moonBody(ctx, moonX[k]!, moonY[k]!, moonR[k]!, hair);
    }
    drawOpenings(ctx, s, p, x, y, unit, sizePx, n);
    for (let k = 0; k < n; k++) {
      if ((moonState[k]! & MOON_BEHIND) !== 0) continue;
      ctx.globalAlpha = coinLight(s.highlight, p.moons[k]!.mint);
      moonRings(ctx, s, p, p.moons[k]!, moonX[k]!, moonY[k]!, moonR[k]!, hair);
    }
  }

  /**
   * Asteroids on top of a moon (close-up round, 4): for each asteroid of the selected planet (kinds 1 and 2; dust gets
   * none) whose centre is inside the disc of one of its first `n` moons (as `drawSelectedMoons` kept them), a round
   * opening the size of the square the belt draws the piece as (its size times `sizePx`, the belt shader's
   * `aSize * uPx`), out to its corners, plus SCENE.pieceOpeningEdge css px scaled the same way, is cleared in the overlay
   * at the place the belt draws the piece (`piecePosition`, on the planet's own time and turn), so the belt's own piece
   * shows through from the scene below. A piece of the far half that the globe covers is not drawn by the belt and
   * gets none. Each piece's place is written into one kept point: nothing is made.
   */
  function drawOpenings(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, unit: number, sizePx: number, n: number): void {
    if (n === 0) return;
    const st = stanceIn(s, p.id);
    const own = s.timeSec - st.lag;
    const edge = SCENE.pieceOpeningEdge * sizePx;
    const { kind, size } = p.pieces;
    // The clearing is at full strength, whatever the moon was drawn at.
    ctx.globalAlpha = 1;
    for (let i = 0; i < kind.length; i++) {
      if (kind[i] === KIND_DUST) continue;
      const at = piecePositionInto(p.belt, p.pieces, i, own, st.turn, spot);
      if (!at.near && Math.hypot(at.x, at.y) < 1) continue;
      const px = x + at.x * unit;
      const py = y + at.y * unit;
      for (let k = 0; k < n; k++) {
        const dx = px - moonX[k]!;
        const dy = py - moonY[k]!;
        const mr = moonR[k]!;
        if (dx * dx + dy * dy < mr * mr) {
          // The half-diagonal of the piece's square: the opening follows the square, not a glow round it.
          clearDisc(ctx, px, py, size[i]! * sizePx * Math.SQRT1_2 + edge);
          break;
        }
      }
    }
  }

  /** A moon's body: a paper halo, the ink disc, its dark half, and its outline. */
  function moonBody(ctx: CanvasRenderingContext2D, mx: number, my: number, r: number, hair: number): void {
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
  }

  /** The selected planet's ring round moon `m` when it is the chosen coin (the focus colour) or hovered (ink). */
  function moonRings(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, m: SkyMoon, mx: number, my: number, r: number, hair: number): void {
    const hovered = s.selection.hover?.kind === 'moon' && s.selection.hover.mint === m.mint && s.selection.hover.companyId === p.id;
    if (s.selection.coin === m.mint) ring(ctx, mx, my, r + 3.5 * hair, PALETTE['--focus'], 1.2 * hair);
    else if (hovered) ring(ctx, mx, my, r + 3.5 * hair, PALETTE['--ink'], ORBIT_WIDTH * hair);
  }

  /**
   * The selected planet's moon names in the wide sky (never the strip, where the panel lists them): each its name, or
   * its shortened address when the data has none, right of its moon, else left (`placeMoonNames`). A name that would
   * cover a box of `fixed` (the planet's notes and its own label) or a name already placed is not drawn this frame.
   * Every moon of the selected planet is drawn, so each is a candidate, but one whose centre is behind the globe
   * (`moonBehindGlobe`) has no name until a turn brings it out (close-up round, 5).
   */
  function drawMoonNames(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number, hair: number, fixed: Box[]): void {
    if (p.moons.length === 0) return;
    const size = tx(TYPE['--size-sub-label'] * s.vp.scale);
    ctx.font = italic(size);
    const unit = p.place.radius * px;
    const names: string[] = [];
    const moons: Array<{ x: number; y: number; r: number; w: number }> = [];
    const st = stanceIn(s, p.id);
    for (const m of p.moons) {
      const at = moonPosition(p.belt, m, s.timeSec - st.lag, st.turn);
      if (moonBehindGlobe(p, at)) continue;
      const name = coinName(m.name, m.mint);
      names.push(name);
      moons.push({ x: x + at.x * unit, y: y + at.y * unit, r: m.radius * px, w: ctx.measureText(name).width });
    }
    const places = placeMoonNames(moons, fixed, { gap: SCENE.moonNameGap * hair, h: size * SCENE.tickerLine });
    ctx.textBaseline = 'middle';
    places.forEach((t, i) => {
      if (t === null) return;
      ctx.textAlign = t.align;
      haloText(ctx, names[i]!, t.x, moons[i]!.y, PALETTE['--ink'], s.vp.scale);
    });
    // Placed, each name's box joins `fixed`, for the hint's words to keep off.
    for (const t of places) if (t !== null) fixed.push(t.box);
  }

  /**
   * The focused planet's leader-line notes (visual direction 6.1): "new arrivals" at the belt's outer edge in gold
   * (the zone where launches land), "oldest" at its inner edge, and one note in ink naming its issuers, led from its ring.
   * Returns the box of every note's text it wrote; the box of each straight piece of their leader lines is kept in
   * `leaders` (the first `leaderCount`).
   */
  function drawNotes(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number): Box[] {
    const k = s.vp.scale;
    const unit = p.place.radius * px;
    const size = tx(TYPE['--size-sub-label'] * k);
    const h = size * SCENE.tickerLine;
    const out: Box[] = [];
    leaderCount = 0;
    ctx.font = italic(size);
    ctx.textBaseline = 'middle';
    ctx.lineWidth = NOTE_LINE_WIDTH;

    if (p.pieces.mints.length > 0) {
      // Both point at the belt's left end, the notes stacked to its left.
      const outer = piecePoint(p.belt, 1, Math.PI);
      const inner = piecePoint(p.belt, 0, Math.PI);
      const ox = x + outer.x * unit;
      const oy = y + outer.y * unit;
      const ix = x + inner.x * unit;
      const iy = y + inner.y * unit;
      const elbow = Math.min(ox, ix) - NOTE_REACH * k;
      out.push(note(ctx, k, h, { x: ox, y: oy }, { x: elbow, y: oy - NOTE_RISE * k }, -1, 'new arrivals', PALETTE['--gold'], PALETTE['--gold']));
      out.push(note(ctx, k, h, { x: ix, y: iy }, { x: elbow, y: iy + NOTE_RISE * k }, -1, 'oldest', OLDEST_STYLE, NOTE_LINE_STYLE));
      // Each leader as `note` draws it: from the anchor to the elbow, then the tail.
      leader(ox, oy, elbow, oy - NOTE_RISE * k);
      leader(elbow, oy - NOTE_RISE * k, elbow - NOTE_TAIL * k, oy - NOTE_RISE * k);
      leader(ix, iy, elbow, iy + NOTE_RISE * k);
      leader(elbow, iy + NOTE_RISE * k, elbow - NOTE_TAIL * k, iy + NOTE_RISE * k);
    }

    // The issuer note above the planet, clear of the globe and the belt, its leader from the ring up and to the right.
    // Its text was made from names through `sceneLabel` (see SkyPlanet.rings).
    const ring = p.rings[0];
    const text = ring?.issuer ?? '';
    if (ring === undefined || text === '') return out;
    const mid = (ring.radius + ring.width / 2) * px;
    const anchor = { x: x + mid * Math.cos(ISSUER_NOTE_ANGLE), y: y + mid * Math.sin(ISSUER_NOTE_ANGLE) };
    const row = y - Math.max(beltDrop(p) * unit, globeExtent(p) * px) - NOTE_CLEAR * k;
    const textX = anchor.x + NOTE_REACH * k;
    ctx.strokeStyle = NOTE_LINE_STYLE;
    // The belt notes' halo text before this leaves the halo's width set; the leader is the notes' thin line.
    ctx.lineWidth = NOTE_LINE_WIDTH;
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(anchor.x, row);
    ctx.lineTo(textX - NOTE_GAP * k, row);
    ctx.stroke();
    leader(anchor.x, anchor.y, anchor.x, row);
    leader(anchor.x, row, textX - NOTE_GAP * k, row);
    ctx.textAlign = 'left';
    haloText(ctx, text, textX, row, PALETTE['--ink'], k);
    out.push({ x: textX, y: row - h / 2, w: ctx.measureText(text).width, h });
    return out;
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
      const st = stanceIn(s, p.id);
      const at = piecePosition(p.belt, p.pieces, i, s.timeSec - st.lag, st.turn);
      const unit = p.place.radius * px;
      ring(ctx, x + at.x * unit, y + at.y * unit, (p.pieces.size[i]! / 2) * px + 4 * hair, colour, width * hair);
    }
  }

  /**
   * The selected planet's turn hint (round-two design, 5): two small gold arrowheads at the left and right ends of its
   * outermost orbit, each pointing along the orbit the way its moons go round, fading between hintAlphaMin and full
   * over hintPulseSec on the scene's own clock (which runs on while the planet is held); steady under reduced motion.
   * Only on the wide sky, while `turnHint` is on, for a planet with moons or pieces.
   */
  function drawTurnHint(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number, hair: number): void {
    if (!s.turnHint || compact) return;
    const rho = outermostOrbit(p);
    if (!(rho > 0)) return;
    const a = rho * p.place.radius * px;
    const ct = Math.cos(p.belt.tilt);
    const st = Math.sin(p.belt.tilt);
    ctx.globalAlpha = hintAlpha(s);
    ctx.strokeStyle = PALETTE['--gold'];
    ctx.lineWidth = HINT_WIDTH * hair;
    const length = HINT_LENGTH * hair;
    const half = HINT_HALF * hair;
    for (const side of [1, -1]) {
      // The end of the long axis, and the way round the orbit there (its tangent, the way the angle grows).
      const ex = x + side * a * ct;
      const ey = y + side * a * st;
      const dx = -side * st;
      const dy = side * ct;
      ctx.beginPath();
      ctx.moveTo(ex - dx * length + dy * half, ey - dy * length - dx * half);
      ctx.lineTo(ex, ey);
      ctx.lineTo(ex - dx * length - dy * half, ey - dy * length + dx * half);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** The turn hint's alpha now: between hintAlphaMin and 1 over hintPulseSec on the scene's clock; 1 under reduced motion. */
  function hintAlpha(s: OverlayScene): number {
    const wave = 0.5 + 0.5 * Math.cos((2 * Math.PI * s.timeSec) / SCENE.hintPulseSec);
    return o.reducedMotion || !Number.isFinite(wave) ? 1 : SCENE.hintAlphaMin + (1 - SCENE.hintAlphaMin) * wave;
  }

  /** Keeps the box of a straight piece of leader line from (ax, ay) to (bx, by), its line's width round it, in `leaders`. */
  function leader(ax: number, ay: number, bx: number, by: number): void {
    if (leaders.length === leaderCount) leaders.push({ x: 0, y: 0, w: 0, h: 0 });
    const b = leaders[leaderCount++]!;
    const pad = NOTE_LINE_WIDTH / 2;
    b.x = Math.min(ax, bx) - pad;
    b.y = Math.min(ay, by) - pad;
    b.w = Math.abs(bx - ax) + 2 * pad;
    b.h = Math.abs(by - ay) + 2 * pad;
  }

  /** Whether the box `b` overlaps any of `taken` or any kept leader line's box. */
  function blocked(b: Box, taken: ReadonlyArray<Box>): boolean {
    for (const t of taken) if (overlaps(b, t)) return true;
    for (let i = 0; i < leaderCount; i++) if (overlaps(b, leaders[i]!)) return true;
    return false;
  }

  /**
   * Whether the box `b` overlaps the disc of one of the selected planet's first `n` moons as `drawSelectedMoons` kept
   * them this frame: its radius plus its paper halo and half its rim. A moon whose centre is behind the globe blocks
   * nothing.
   */
  function onMoon(b: Box, n: number, hair: number): boolean {
    const edge = MOON_HALO * hair + (ORBIT_WIDTH * hair) / 2;
    for (let k = 0; k < n && k < moonX.length; k++) {
      if ((moonState[k]! & MOON_BEHIND) !== 0) continue;
      const cx = moonX[k]!;
      const cy = moonY[k]!;
      const r = moonR[k]! + edge;
      const dx = Math.max(b.x, Math.min(cx, b.x + b.w)) - cx;
      const dy = Math.max(b.y, Math.min(cy, b.y + b.h)) - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  /**
   * The turn hint's words (close-up round, 1): HINT_TEXT in gold, in the italic text face at the sub-label size, at the
   * arrowheads' alpha (`hintAlpha`), centred below the arrowhead at the right-hand end of the outermost orbit, its top
   * HINT_WORDS_GAP below the arrowhead's lowest point. Placed after everything else in the planet's text: when that box
   * overlaps one of `taken` (the planet's label, its notes, its moon names), a leader line's box or a moon drawn this
   * frame (`onMoon`, from the places `drawSelectedMoons` kept), or would pass the memecoin card's left edge
   * (`cardLeft`: the canvas lies under the cards), the words go below
   * the left-hand arrowhead instead; when that is taken too they are left out. Only when the arrowheads are drawn.
   */
  function drawHintWords(ctx: CanvasRenderingContext2D, s: OverlayScene, p: SkyPlanet, x: number, y: number, px: number, hair: number, taken: ReadonlyArray<Box>): void {
    if (!s.turnHint || compact) return;
    const rho = outermostOrbit(p);
    if (!(rho > 0)) return;
    const a = rho * p.place.radius * px;
    const ct = Math.cos(p.belt.tilt);
    const st = Math.sin(p.belt.tilt);
    const size = tx(TYPE['--size-sub-label'] * s.vp.scale);
    const font = italic(size);
    ctx.font = font;
    // Measured again only at a new size (or new faces).
    if (font !== hintFont) {
      hintWidth = ctx.measureText(HINT_TEXT).width;
      hintFont = font;
    }
    const w = hintWidth;
    const card = s.cardLeft != null && Number.isFinite(s.cardLeft) ? s.cardLeft : null;
    const length = HINT_LENGTH * hair;
    const half = HINT_HALF * hair;
    // The end with the larger x is the right-hand one.
    const first = ct >= 0 ? 1 : -1;
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? first : -first;
      // The arrowhead as `drawTurnHint` draws it: its tip, and its two back corners.
      const ex = x + side * a * ct;
      const ey = y + side * a * st;
      const dx = -side * st;
      const dy = side * ct;
      const low = Math.max(ey, ey - dy * length + Math.abs(dx) * half);
      hintBox.x = ex - w / 2;
      hintBox.y = low + HINT_WORDS_GAP * s.vp.scale;
      hintBox.w = w;
      hintBox.h = size * SCENE.tickerLine;
      if (!Number.isFinite(hintBox.x) || !Number.isFinite(hintBox.y) || !Number.isFinite(hintBox.w) || blocked(hintBox, taken) || onMoon(hintBox, p.moons.length, hair)) continue;
      // The overlay lies under the cards: a place whose box would pass the memecoin card's left edge is taken.
      if (card !== null && hintBox.x + hintBox.w > card) continue;
      ctx.globalAlpha = hintAlpha(s);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      haloText(ctx, HINT_TEXT, ex, hintBox.y, PALETTE['--gold'], s.vp.scale);
      ctx.globalAlpha = 1;
      return;
    }
  }

  /** How lit a constellation is now: toward 1 while it is hovered or selected, over `lineEaseSec` (at once when still). */
  function litness(c: SkyConstellation, s: OverlayScene): number {
    const on = s.selection.constellation === c.id || (s.selection.hover?.kind === 'constellation' && s.selection.hover.id === c.id);
    const goal = on ? 1 : 0;
    const was = lit.get(c.id);
    let k = goal;
    if (!o.reducedMotion && was !== undefined) {
      const step = Math.max(0, s.timeSec - was.at) / SCENE.lineEaseSec;
      k = goal > was.k ? Math.min(goal, was.k + step) : Math.max(goal, was.k - step);
    }
    lit.set(c.id, { k, at: s.timeSec });
    return k;
  }

  /**
   * Each constellation's lines in gold, a line only where both its ends are in front of the viewer. At rest they
   * breathe faintly (not under reduced motion); hovered or selected they rise to `lineHover` with a gold glow.
   */
  function drawConstellationLines(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    const breath = o.reducedMotion ? 1 : 0.5 + 0.5 * Math.sin((2 * Math.PI * s.timeSec) / SCENE.lineBreatheSec);
    const rest = SCENE.lineRestMin + (SCENE.lineRestMax - SCENE.lineRestMin) * breath;
    corners.clear();
    for (const c of s.model.constellations) {
      const k = litness(c, s);
      const at = c.vertices.map((v) => {
        const p = project(v.dir, s.cam, s.vp);
        return p === null ? null : { x: p.x, y: p.y };
      });
      corners.set(c.id, at);
      ctx.save();
      ctx.strokeStyle = PALETTE['--gold'];
      ctx.lineWidth = LINE_WIDTH * s.vp.scale;
      ctx.lineCap = 'round';
      ctx.globalAlpha = rest + (SCENE.lineHover - rest) * k;
      if (k > 0) {
        ctx.shadowColor = PALETTE['--gold'];
        ctx.shadowBlur = LINE_GLOW * k;
      }
      for (const [i, j] of c.lines) {
        const a = at[i];
        const b = at[j];
        if (a == null || b == null) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /**
   * Each constellation's name in the italic display face, right of the shape and level with its centre; a selected
   * one's seated vertices in view each labelled with the ticker in upper case, beside its star on the first side that
   * is free of the other tickers, of the shape's stars and of its lines (`placeTickers`), and not drawn when no side is
   * free. The name sits past the shape's rightmost point and, when selected, past the end of every ticker drawn and of
   * the selected star's own label (drawn right of its star, where its ticker would be). A ticker of the selected star
   * is left to that label.
   */
  function drawConstellationNames(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    const k = s.vp.scale;
    const tickerPx = tx(TYPE['--size-sub-label'] * k * 1.1);
    const tickerFont = italic(tickerPx);
    const tickerGap = (STAR_RING + 6) * k;
    for (const c of s.model.constellations) {
      const at = corners.get(c.id);
      if (at === undefined) continue;
      let right = Number.NEGATIVE_INFINITY;
      for (const p of at) if (p != null) right = Math.max(right, p.x);
      const crowd = c.vertices.length > SCENE.tickerCrowd;
      if (s.selection.constellation === c.id && minPx === 0 && (!crowd || s.cam.zoom >= SCENE.constellationZoom * SCENE.crowdTickersFrom)) right = Math.max(right, drawTickers(ctx, s, c, at, tickerFont, tickerPx, tickerGap));
      const centre = project(c.centre, s.cam, s.vp);
      if (centre === null || right === Number.NEGATIVE_INFINITY) continue;
      const size = tx(NAME_SIZE * k);
      const font = italicDisplay(size);
      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = SCENE.nameRest + (1 - SCENE.nameRest) * (lit.get(c.id)?.k ?? 0);
      ctx.fillStyle = PALETTE['--gold'];
      // The text and its width, worked out again only at a new size (or new faces).
      let known = nameText.get(c);
      if (known === undefined || known.font !== font) {
        const text = sceneLabel(c.name);
        known = { text, font, w: ctx.measureText(text).width };
        nameText.set(c, known);
      }
      const nameX = right + NAME_GAP * k;
      ctx.fillText(known.text, nameX, centre.y);
      ctx.globalAlpha = 1;
      // The name is a target for its constellation, in the box it is drawn in (close-up round, 6).
      const h = size * SCENE.tickerLine;
      addName('constellation', c.id, nameX, centre.y - h / 2, known.w, h);
    }
  }

  /**
   * The selected constellation's vertex tickers, placed by `placeTickers` among its vertices and lines in view (a line
   * with an end behind the viewer blocks nothing), clear of the selected star's own label. Returns the right-most x
   * they reach: every ticker drawn, and the selected star's own label when that star is seated here; negative infinity
   * when there is none.
   */
  function drawTickers(
    ctx: CanvasRenderingContext2D,
    s: OverlayScene,
    c: SkyConstellation,
    at: ReadonlyArray<{ x: number; y: number } | null>,
    font: string,
    px: number,
    gap: number,
  ): number {
    ctx.font = font;
    let right = Number.NEGATIVE_INFINITY;
    const points: Array<{ x: number; y: number }> = [];
    const items: Array<{ x: number; y: number; w: number; text: string; star: string }> = [];
    const h = px * SCENE.tickerLine;
    const fixed: Box[] = [];
    const crowd = c.vertices.length > SCENE.tickerCrowd;
    const margin = 80 * s.vp.scale;
    // Each ticker's text and width, worked out again only at a new size (or new faces): a crowd has hundreds.
    let known = tickerText.get(c);
    if (known === undefined || known.font !== font) {
      known = { font, text: [], w: [] };
      tickerText.set(c, known);
    }
    c.vertices.forEach((v, i) => {
      const p = at[i];
      if (p == null) return;
      // A crowd's stars off the screen are left out: they block nothing in view and need no ticker.
      if (crowd && (p.x < -margin || p.x > s.vp.w + margin || p.y < -margin || p.y > s.vp.h + margin)) return;
      points.push(p);
      if (v.star === null) return;
      const text = (known.text[i] ??= sceneLabel(v.ticker).toUpperCase());
      const w = (known.w[i] ??= ctx.measureText(text).width);
      // The selected star's own label sits right of it, where its ticker was before placement: no ticker goes over it.
      if (v.star === s.selection.star) {
        right = Math.max(right, p.x + gap + w);
        fixed.push({ x: p.x + gap, y: p.y - h / 2, w, h });
      } else items.push({ x: p.x, y: p.y, w, text, star: v.star });
    });
    const lines: Array<readonly [{ x: number; y: number }, { x: number; y: number }]> = [];
    for (const [i, j] of c.lines) {
      const a = at[i];
      const b = at[j];
      if (a != null && b != null) lines.push([a, b]);
    }
    const places = placeTickers(items, points, lines, { gap, h }, fixed);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE['--ink'];
    places.forEach((t, i) => {
      if (t === null) return;
      right = Math.max(right, t.box.x + t.box.w);
      ctx.textAlign = t.align;
      ctx.fillText(items[i]!.text, t.x, t.y);
      // Each ticker drawn is a target for its star (close-up round, 6).
      addName('star', items[i]!.star, t.box.x, t.box.y, t.box.w, t.box.h);
    });
    return right;
  }

  /** Whether a planet's label carries its "N bodies" line: not in the strip, unless the planet has no name to show. */
  const hasSub = (text: LabelText): boolean => minPx === 0 || text.ticker === '';

  /** The label boxes of the planets in view, and which of them are shown. */
  function layoutLabels(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    boxes.length = 0;
    const shrink = s.cam.zoom ** -0.75;
    s.model.planets.forEach((p, i) => {
      if (s.placed.seen[i] !== 1) return;
      const px = s.placed.px[i]!;
      // Mid-glide the planet is drawn bigger or smaller than its model; its words keep their size.
      const drawnPx = px * s.placed.k[i]!;
      const text = textOf(ctx, p);
      const type = labelTypePx(p.place.radius);
      const size = tx(type.ticker * px * shrink);
      const subSize = tx(type.sub * px * shrink);
      const sub = hasSub(text);
      // An open launchpad's planet carries its count as one more line of the label, so the label rules place it.
      const n = s.highlight?.counts.get(p.id);
      const countLine = n === undefined ? '' : highlightCountText(n);
      let countWidth = 0;
      if (countLine !== '') {
        ctx.font = italic(subSize);
        countWidth = ctx.measureText(countLine).width;
      }
      const w = Math.max((text.tickerWidth * size) / MEASURE_PX, sub ? (text.subWidth * subSize) / MEASURE_PX : 0, countWidth);
      const h = (text.ticker === '' ? 0 : size * LABEL_LINE) + (sub ? subSize * LABEL_LINE : 0) + (countLine === '' ? 0 : subSize * LABEL_LINE);
      // Below the belt's lowest point, and never on the globe's own rings.
      const top = s.placed.y[i]! + Math.max(beltDrop(p) * p.place.radius, globeExtent(p)) * drawnPx + LABEL_GAP * px * shrink;
      boxes.push({ id: p.id, x: s.placed.x[i]! - w / 2, y: top, w, h, radius: p.place.radius, index: i, size, subSize, count: countLine });
    });
    always.clear();
    if (s.selection.planet !== null) always.add(s.selection.planet);
    if (s.selection.hover?.kind === 'planet') always.add(s.selection.hover.id);
    // The open launchpad's planets are placed before the rest: their counts are what the highlight is for.
    shown = visibleLabels(boxes, always, s.highlight?.counts ?? null);
  }

  function drawLabels(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const b of boxes) {
      if (!shown.has(b.id)) continue;
      const text = textOf(ctx, s.model.planets[b.index]!);
      const cx = b.x + b.w / 2;
      let y = b.y;
      // Veiled when another planet is selected; dimmed when a launchpad is open and the planet has none of its coins.
      ctx.globalAlpha = (s.selection.planet !== null && s.selection.planet !== b.id ? 1 - VEIL : 1) * planetLight(s.highlight, b.id);
      // The selected planet's label has the paper halo, so it reads when one of its moons passes behind it.
      const halo = s.selection.planet === b.id ? s.vp.scale : 0;
      if (text.ticker !== '') {
        const tracking = TRACKING * b.size;
        ctx.font = display(b.size);
        setTracking(ctx, tracking);
        // The spacing after the last letter is not part of the word: the word is centred without it.
        labelText(ctx, text.ticker, cx + ('letterSpacing' in ctx ? tracking / 2 : 0), y, PALETTE['--ink'], halo);
        setTracking(ctx, 0);
        y += b.size * LABEL_LINE;
      }
      if (hasSub(text)) {
        ctx.font = italic(b.subSize);
        if (text.surge === '') labelText(ctx, text.sub, cx, y, SUB_STYLE, halo);
        else {
          // "surging" in gold, then the count: the line is centred as one.
          const left = cx - (text.subWidth * b.subSize) / MEASURE_PX / 2;
          ctx.textAlign = 'left';
          labelText(ctx, text.surge, left, y, PALETTE['--gold'], halo);
          labelText(ctx, text.sub, left + (text.surgeWidth * b.subSize) / MEASURE_PX, y, SUB_STYLE, halo);
          ctx.textAlign = 'center';
        }
        y += b.subSize * LABEL_LINE;
      }
      if (b.count === '') continue;
      // The open launchpad's count, at full ink: a bright planet's label is never dimmed.
      ctx.font = italic(b.subSize);
      labelText(ctx, b.count, cx, y, PALETTE['--ink'], halo);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * The launchpads (round-two design, goal 4): each a rocket on its pad in ink, its square box LAUNCHPAD_SIZE
   * reference px wide centred on its place (where a launch's flight starts), its name below in italic; a ring round
   * the hovered one and the open one, as a star has. The highlighted one is stroked in gold, never alone: it is the
   * open one, which carries the focus ring.
   */
  function drawFactories(ctx: CanvasRenderingContext2D, s: OverlayScene): void {
    const hover = s.selection.hover?.kind === 'launchpad' ? s.selection.hover.dex : null;
    for (const f of s.model.factories) {
      const at = planetOnScreen(f.dir, s.cam, s.vp);
      if (at === null) continue;
      const px = at.px;
      const size = launchpadSize(px);
      const half = size / 2;
      if (at.x < -half - 60 * px || at.x > s.vp.w + half + 60 * px || at.y < -half - 40 * px || at.y > s.vp.h + half + 40 * px) continue;
      const colour = s.highlight?.dex === f.dex ? PALETTE['--gold'] : PALETTE['--ink'];
      strokeLaunchpad(ctx, at.x, at.y + half, size, colour, LAUNCHPAD_LINE * px * s.cam.zoom ** -0.6);
      // As a star's: a thin ink ring while hovered (or in focus from the keyboard), the focus ring while open.
      const chosen = s.selection.launchpad === f.dex;
      if (chosen || hover === f.dex) ring(ctx, at.x, at.y, half * LAUNCHPAD_RING, chosen ? PALETTE['--focus'] : PALETTE['--ink'], (chosen ? 1.2 : ORBIT_WIDTH) * s.vp.scale);
      if (!s.fonts) continue;
      const tsize = tx(TYPE['--size-sub-label'] * px * s.cam.zoom ** -0.75);
      ctx.font = italic(tsize);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = LAUNCHPAD_NAME_STYLE;
      ctx.fillText(sceneLabel(f.name), at.x, at.y + half + LAUNCHPAD_NAME_GAP * px);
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
      // In a crowded constellation the selected star's ticker sits on a paper ground: its neighbours are close.
      const crowded = star.vertex && s.model.constellations.some((c) => c.vertices.length > SCENE.tickerCrowd && c.vertices.some((v) => v.star === id));
      const px = tx(TYPE['--size-sub-label'] * s.vp.scale * 1.1);
      ctx.font = italic(px);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      // In capitals, as the constellation's tickers are: the files carry symbols in lower case.
      const text = sceneLabel(star.ticker).toUpperCase();
      const x = at.x + r + 6 * s.vp.scale;
      if (crowded) {
        const pad = 3 * s.vp.scale;
        const h = px * SCENE.tickerLine;
        ctx.fillStyle = PALETTE['--paper'];
        ctx.globalAlpha = 0.88;
        ctx.fillRect(x - pad, at.y - h / 2 - pad / 2, ctx.measureText(text).width + 2 * pad, h + pad);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = PALETTE['--ink'];
      ctx.fillText(text, x, at.y);
    };
    if (s.selection.hover?.kind === 'star' && s.selection.hover.id !== s.selection.star) mark(s.selection.hover.id, false);
    mark(s.selection.star, true);
  }

  return {
    fontsChanged() {
      texts = new WeakMap();
      nameText = new WeakMap();
      tickerText = new WeakMap();
      hintFont = '';
    },
    names() {
      return drawnNames;
    },
    draw(ctx, s) {
      const { model, placed, vp } = s;
      // The names of this frame only: one not drawn now is no target.
      drawnNames.length = 0;
      const hairOfZoom = s.cam.zoom ** -0.6;

      // Moon orbits pass behind every planet (polish design, goals 1 and 2), and where two systems overlap the one
      // that reaches less far is kept whole (orbit cut and cap design, "Cut"). First every system but the selected
      // planet's, the widest first: each clears its edge, so the lines of every wider system stop there, then draws
      // its orbits, veiled when another planet is selected. Then each seen planet clears its globe and rings with a
      // margin; then the selected planet clears its edge and draws its orbits, whole over its veiled neighbours, and
      // its own globe is cleared again; last the moons, smallest planet first as the globes are drawn. On the wide sky
      // the selected planet's far moons go under its globe and its near ones over it (`drawSelectedMoons`).
      const n = model.planets.length;
      if (cleared.length < n) cleared = new Float32Array(n);
      cleared.fill(0);
      prepareCut(s);
      const chosen = s.selection.planet === null ? -1 : model.planets.findIndex((p) => p.id === s.selection.planet);
      /** Every planet but the selected one is veiled while a planet is selected. */
      const veil = s.selection.planet === null ? 1 : 1 - VEIL;
      // Only the first n entries of the kept order are this model's.
      for (let k = 0; k < n; k++) {
        const i = order[k]!;
        const p = model.planets[i]!;
        if (placed.seen[i] !== 1 || i === chosen) continue;
        // The clearing is at full strength: veil and highlight dim only what is left.
        ctx.globalAlpha = 1;
        if (hasEdge[i] === 1) clearEllipse(ctx, edges[i]!);
        if (p.moons.length === 0) continue;
        // Mid-glide the planet is drawn at the size it has reached.
        const px = placed.px[i]! * placed.k[i]!;
        ctx.globalAlpha = veil * planetLight(s.highlight, p.id);
        drawOrbits(ctx, s, p, placed.x[i]!, placed.y[i]!, px, px * hairOfZoom);
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < n; i++) {
        if (placed.seen[i] !== 1) continue;
        cleared[i] = (globeExtent(model.planets[i]!) + SCENE.orbitClear) * placed.px[i]! * placed.k[i]!;
        clearDisc(ctx, placed.x[i]!, placed.y[i]!, cleared[i]!);
      }
      if (chosen >= 0 && placed.seen[chosen] === 1) {
        const p = model.planets[chosen]!;
        const px = placed.px[chosen]! * placed.k[chosen]!;
        if (hasEdge[chosen] === 1) clearEllipse(ctx, edges[chosen]!);
        if (p.moons.length > 0) {
          ctx.globalAlpha = planetLight(s.highlight, p.id);
          drawOrbits(ctx, s, p, placed.x[chosen]!, placed.y[chosen]!, px, px * hairOfZoom);
          ctx.globalAlpha = 1;
        }
        clearDisc(ctx, placed.x[chosen]!, placed.y[chosen]!, cleared[chosen]!);
      }
      frame = s;
      chosenNow = chosen >= 0 && placed.seen[chosen] === 1 ? chosen : -1;
      for (let i = 0; i < n; i++) {
        if (placed.seen[i] !== 1) continue;
        const p = model.planets[i]!;
        const x = placed.x[i]!;
        const y = placed.y[i]!;
        const px = placed.px[i]! * placed.k[i]!;
        const hair = px * hairOfZoom;
        owner = i;
        // The selected planet on the wide sky covers the moons behind it, and its asteroids show on top of a moon
        // (close-up round, 4 and 5); the strip draws it as before.
        if (p.moons.length > 0 && chosen === i && !compact) drawSelectedMoons(ctx, s, p, x, y, px, placed.px[i]!, hair);
        else if (p.moons.length > 0) drawMoonBodies(ctx, s, p, x, y, px, hair, hidden, chosen === i ? 1 : veil);
        ctx.globalAlpha = 1;
        if (chosen === i) drawPieceRings(ctx, s, p, x, y, px, hair);
        if (s.selection.hover?.kind === 'planet' && s.selection.hover.id === p.id && chosen !== i) {
          ring(ctx, x, y, (globeExtent(p) + 1.5) * px, PALETTE['--ink'], ORBIT_WIDTH * hair);
        }
      }
      frame = null;
      chosenNow = -1;
      if (chosen >= 0 && placed.seen[chosen] === 1) {
        const px = placed.px[chosen]! * placed.k[chosen]!;
        drawTurnHint(ctx, s, model.planets[chosen]!, placed.x[chosen]!, placed.y[chosen]!, px, px * hairOfZoom);
      }

      drawConstellationLines(ctx, s);
      drawFactories(ctx, s);
      drawStarMarks(ctx, s);
      if (s.fonts) {
        drawConstellationNames(ctx, s);
        if (s.changed) layoutLabels(ctx, s);
        drawLabels(ctx, s);
        if (minPx === 0 && chosen >= 0 && placed.seen[chosen] === 1) {
          // The notes and the planet's own label stay where they are; its moon names keep off them (polish design, goal 5).
          const p = model.planets[chosen]!;
          const px = placed.px[chosen]! * placed.k[chosen]!;
          const fixed = drawNotes(ctx, s, p, placed.x[chosen]!, placed.y[chosen]!, px);
          const label = boxes.find((b) => b.index === chosen && shown.has(b.id));
          if (label !== undefined) fixed.push(label);
          drawMoonNames(ctx, s, p, placed.x[chosen]!, placed.y[chosen]!, px, px * hairOfZoom, fixed);
          // The hint's words come last and give way to all of it (close-up round, 1).
          drawHintWords(ctx, s, p, placed.x[chosen]!, placed.y[chosen]!, px, px * hairOfZoom, fixed);
        }
      }

      // The double ruled frame, fixed to the screen. Its insets scale with the window as every scene size does;
      // its line widths do not. Each line lies inside its inset, as a border would. The strip draws none: its own
      // border is its frame (polish design, goal 6).
      if (compact) return;
      ctx.strokeStyle = PALETTE['--ink-35'];
      for (const [inset, width] of FRAME) {
        const at = inset * vp.scale + width / 2;
        ctx.lineWidth = width;
        ctx.strokeRect(at, at, vp.w - 2 * at, vp.h - 2 * at);
      }
    },
  };
}


/**
 * The colour a clearing fills (or strokes) with: any opaque one, as destination-out erases by the source's alpha alone.
 * The context keeps the last colour drawn (a label's translucent sub-line, say) from one frame to the next, so each
 * clearing sets this one rather than erase only part of what is under it.
 */
export const CLEAR_STYLE = PALETTE['--paper'];

/** Clears a disc of the overlay, so the WebGL scene under it shows through. */
function clearDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = CLEAR_STYLE;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

/** Clears a kept system's edge from the overlay: the lines drawn so far stop there. */
function clearEllipse(ctx: CanvasRenderingContext2D, e: Readonly<SystemEdge>): void {
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = CLEAR_STYLE;
  ctx.beginPath();
  ctx.ellipse(e.x, e.y, e.a, e.b, e.tilt, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, width: number): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
}

/** Text with a paper-coloured edge, so it reads over the lines it crosses. */
function haloText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, colour: string, scale: number): void {
  if (text === '') return;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PALETTE['--paper'];
  ctx.lineWidth = TEXT_HALO * scale;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

/** A planet label's text: with the paper halo at `halo` (the viewport's scale) when it is above 0, else plain. */
function labelText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, colour: string, halo: number): void {
  if (halo > 0) {
    haloText(ctx, text, x, y, colour, halo);
    return;
  }
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

/**
 * A leader-line note: from the anchor to the elbow, a short tail along the line, then the text. `side` is -1 when the
 * note goes left of its elbow, 1 when it goes right. Returns the text's box, `h` tall and level with the elbow.
 */
function note(
  ctx: CanvasRenderingContext2D,
  scale: number,
  h: number,
  anchor: { x: number; y: number },
  elbow: { x: number; y: number },
  side: -1 | 1,
  text: string,
  colour: string,
  lineColour: string,
): Box {
  const tail = elbow.x + side * NOTE_TAIL * scale;
  ctx.strokeStyle = lineColour;
  ctx.lineWidth = NOTE_LINE_WIDTH;
  ctx.beginPath();
  ctx.moveTo(anchor.x, anchor.y);
  ctx.lineTo(elbow.x, elbow.y);
  ctx.lineTo(tail, elbow.y);
  ctx.stroke();
  const at = tail + side * NOTE_GAP * scale;
  ctx.textAlign = side < 0 ? 'right' : 'left';
  haloText(ctx, text, at, elbow.y, colour, scale);
  const w = ctx.measureText(text).width;
  return { x: side < 0 ? at - w : at, y: elbow.y - h / 2, w, h };
}
