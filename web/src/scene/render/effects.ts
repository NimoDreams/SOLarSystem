// Launches (visual direction 5.8 and 8): a gold point with a soft glow flies from its factory to the outer edge of its
// planet's belt, easing out, a dashed gold trace drawing behind it; on landing a thin gold ring grows from the landing
// point while the trace fades. A launch that may not fly only rings. Everything is worked out again every frame from
// where the factory and the planet are now, so a flight stays attached while the sky turns or the planet glides; a
// trace is drawn piece by piece, and a piece with an end behind the viewer is left out, so no line crosses the viewer.
// Promotions and demotions (visual direction 5.5, cut down): over promoteSec a gold point travels from where the coin's
// belt piece was to where its moon is now while its ruled orbit draws itself behind it and the moon's disc grows from
// nothing, and a thin gold ring closes on the moon at the end, fading; a demotion is the reverse in ink, without the
// ring, the old orbit fading. They never change the model, and are drawn only
// where the coin is drawn: no position is ever invented.
// Drawn on the over layer's 2D canvas. A frame allocates nothing.
import { SCENE } from '../legend.js';
import { PALETTE, withAlpha } from '../palette.js';
import { pieceSpeed } from '../sky/belt.js';
import { hash01 } from '../sky/hash.js';
import { planetScale, projectTo, type Projected } from '../sky/project.js';
import type { BeltShape, Camera, Dir, SceneEvent, SkyModel, SkyPlanet, Viewport } from '../types.js';
import { CLEAR_STYLE, MOON_DARK_TURN, MOON_HALO, ORBIT_STYLE, ORBIT_WIDTH } from './overlay.js';

const TAU = 2 * Math.PI;
const RAD = Math.PI / 180;
/** Straight pieces a whole trace is drawn with. */
const STEPS = 48;
/** The trace's dash, 3 on and 4 off, and its width, in reference px; the flying point's radius and its glow's. */
const DASH_ON = 3;
const DASH_OFF = 4;
const TRACE_WIDTH = 1;
const POINT_RADIUS = 2;
const GLOW_RADIUS = 9;
const RING_WIDTH = 1;
/** Where the landing ring starts, in reference px. */
const RING_START = 2;
/**
 * The most launches kept waiting to be drawn. Frames can stop while the page is visible (a sky of no size); launches
 * played meanwhile would otherwise pile up and ring all at once when frames come back. Past this, the oldest go.
 */
export const MAX_SHOTS = 4 * SCENE.maxFlights;
/** The most promotions and demotions shown at once, across steps; past this one only redraws. */
export const MAX_MOVES = 6;
/** Where, as a share of the move, the ring starts closing; where it starts, in reference px outside the moon's disc, and where it ends. */
const CLOSE_FROM = 0.6;
const CLOSE_START = 14;
const CLOSE_END = 2;

/**
 * Where a planet is drawn now, as the renderer fills it in: its direction, its radius in reference px, its belt, and
 * its stance (sky/stance.ts): its belt and moons are at the scene time less `lag`, turned by `turn`.
 */
export interface PlanetNow {
  az: number;
  el: number;
  radius: number;
  belt: BeltShape;
  lag: number;
  turn: number;
}

/**
 * A coin as its planet has it now: as a belt piece, its angle at scene time 0 and its place across the belt (`phase`,
 * `t`); as a moon, its angle at scene time 0, speed, orbit in planet radii and radius in css px.
 */
export interface CoinNow {
  phase: number;
  t: number;
  orbit: number;
  speed: number;
  radius: number;
  /** Where it was found: its index among the planet's pieces, or among its moons. */
  index: number;
}

/** A CoinNow to fill. */
export const emptyCoin = (): CoinNow => ({ phase: 0, t: 0, orbit: 0, speed: 0, radius: 0, index: -1 });

/**
 * Fills `out` with `mint` as `p` has it: a belt piece, a moon, or neither (null). `hint` is where it was found last
 * (`out.index`): checked first, so a coin followed frame after frame is not searched for in the whole belt.
 */
export function coinOf(p: Pick<SkyPlanet, 'pieces' | 'moons'>, mint: string, out: CoinNow, hint = -1): 'piece' | 'moon' | null {
  let i = hint >= 0 && p.pieces.mints[hint] === mint ? hint : -1;
  let j = i < 0 && hint >= 0 && p.moons[hint]?.mint === mint ? hint : -1;
  if (i < 0 && j < 0) {
    i = p.pieces.mints.indexOf(mint);
    if (i < 0) for (let n = 0; n < p.moons.length && j < 0; n++) if (p.moons[n]!.mint === mint) j = n;
  }
  if (i >= 0) {
    out.phase = p.pieces.phase[i]!;
    out.t = p.pieces.t[i]!;
    out.index = i;
    return 'piece';
  }
  if (j < 0) return null;
  const m = p.moons[j]!;
  out.phase = m.phase;
  out.speed = m.speed;
  out.orbit = m.orbit;
  out.radius = m.radius;
  out.index = j;
  return 'moon';
}

/**
 * Where a coin was before a promotion (`was` 'piece') or a demotion ('moon'), filled into `out`: from the first of
 * `models` (the model drawn now, then the one before) whose planet `companyId` has the coin in that form. False when
 * none has: then the change is not shown, for no position is ever invented.
 */
export function wasOf(
  models: ReadonlyArray<Pick<SkyModel, 'planets'> | null>,
  companyId: string,
  mint: string,
  was: 'piece' | 'moon',
  out: CoinNow,
): boolean {
  for (const m of models) {
    const p = m?.planets.find((q) => q.id === companyId);
    if (p !== undefined && coinOf(p, mint, out) === was) return true;
  }
  return false;
}

/**
 * Starts the move a promotion or demotion shows, as the renderer does: only for a planet in view (`shown`; one out of
 * view would take a slot and show nothing), and only from where the coin was in `models` (see wasOf). Says whether
 * it was handed to `fx` (which may still refuse it: reduced motion, the cap).
 */
export function startMove(
  fx: Pick<Effects, 'move'>,
  e: { kind: 'promoted' | 'demoted'; companyId: string; mint: string },
  models: ReadonlyArray<Pick<SkyModel, 'planets'> | null>,
  o: { shown: boolean; priority: boolean },
  clockSec: number,
): boolean {
  if (!o.shown) return false;
  const from = emptyCoin();
  if (!wasOf(models, e.companyId, e.mint, e.kind === 'promoted' ? 'piece' : 'moon', from)) return false;
  fx.move({ kind: e.kind, companyId: e.companyId, mint: e.mint, from, priority: o.priority }, clockSec);
  return true;
}

/** One promotion or demotion being shown: `from` is the coin where it was (a piece when promoted, a moon when demoted). */
interface Move {
  kind: 'promoted' | 'demoted';
  companyId: string;
  mint: string;
  from: CoinNow;
  startSec: number;
  /** Drawn at least once: one whose planet is behind the viewer at its first frame is not shown at all. */
  seen: boolean;
  /** Where the coin was last found where it goes (CoinNow.index), -1 before. */
  index: number;
  /** Its planet is the selected one: it may take the slot of a move not yet drawn that is not. */
  priority: boolean;
}

/** One launch being shown. */
interface Shot {
  companyId: string;
  /** The factory's direction, or null when it does not fly. */
  from: Dir | null;
  /** The landing point's angle round the belt at scene time 0, and how fast it turns (the belt drifts). */
  phase: number;
  speed: number;
  startSec: number;
}

export interface EffectsScene {
  ctx: CanvasRenderingContext2D;
  cam: Camera;
  vp: Viewport;
  /** Scene time (the belt's drift) and the event clock. */
  timeSec: number;
  clockSec: number;
  /** Fills `out` with where the planet is now and says whether it is in the model. */
  planet: (id: string, out: PlanetNow) => boolean;
  /** Fills `out` with the coin as the model has it now (see coinOf, and its `hint`); null when the model does not draw it. */
  coin: (companyId: string, mint: string, out: CoinNow, hint: number) => 'piece' | 'moon' | null;
}

export interface Effects {
  /**
   * Starts a launch at `clockSec`. `from` is its factory's direction when it may fly (the renderer has checked the
   * factory and that there is a free slot); the landing angle is the piece's own when the planet's belt has it.
   */
  launch(o: { companyId: string; from: Dir | null; landing: { phase: number; t: number } | null; mint: string; belt: BeltShape }, clockSec: number): void;
  /** How many flights are in the air at `clockSec`. */
  flying(clockSec: number): number;
  /**
   * Starts a promotion or demotion at `clockSec`, from where the coin was (its piece when promoted, its moon when
   * demoted). Under reduced motion it is not shown, nor with MAX_MOVES already running, unless it has `priority`
   * (its planet is the selected one) and one of them has none and has not been drawn yet: that one gives way.
   */
  move(m: { kind: 'promoted' | 'demoted'; companyId: string; mint: string; from: CoinNow; priority?: boolean }, clockSec: number): void;
  /** How many promotions and demotions are running at `clockSec`. */
  moving(clockSec: number): number;
  /** True while anything is to be drawn, and for the one frame after, which clears the last of it. */
  busy(): boolean;
  draw(s: EffectsScene): void;
  clear(): void;
}

/** Fast out, slow in: a flight easing out. */
const easeOut = (t: number): number => 1 - (1 - t) ** 3;

/** A soft gold glow, drawn once and stamped under every flying point. */
function glowSprite(): HTMLCanvasElement {
  const side = 64;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return canvas;
  const g = ctx.createRadialGradient(side / 2, side / 2, 0, side / 2, side / 2, side / 2);
  g.addColorStop(0, withAlpha(PALETTE['--gold-glow'], 0.75));
  g.addColorStop(0.35, withAlpha(PALETTE['--gold-glow'], 0.25));
  g.addColorStop(1, withAlpha(PALETTE['--gold-glow'], 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, side, side);
  return canvas;
}

/** Whether a launch from `factory` shows a flight now: a known factory, motion allowed and a free slot. */
export function mayFly(factory: string | null, known: boolean, reducedMotion: boolean, inAir: number): boolean {
  return factory !== null && known && !reducedMotion && inAir < SCENE.maxFlights;
}

/** The landing angle of a launch: its piece's own when the belt has it, otherwise one fixed by its mint. */
export function landingOf(pieces: { mints: string[]; phase: Float32Array; t: Float32Array }, mint: string): { phase: number; t: number } | null {
  const i = pieces.mints.indexOf(mint);
  return i < 0 ? null : { phase: pieces.phase[i]!, t: pieces.t[i]! };
}

/** How long a shot lasts from its start: its flight, if any, then its ring. */
const lifeOf = (s: Shot): number => (s.from === null ? 0 : SCENE.flightSec) + SCENE.traceFadeSec;

/** `glow` makes the flying point's glow (a canvas by default; a test passes its own). */
export function createEffects(o: { reducedMotion: boolean; glow?: () => CanvasImageSource }): Effects {
  const shots: Shot[] = [];
  const moves: Move[] = [];
  let drewLast = false;
  let glow: CanvasImageSource | null = null;
  const dash = [DASH_ON, DASH_OFF];
  const solid: number[] = [];
  // Scratch, so a frame allocates nothing.
  const at: Projected = { x: 0, y: 0, z: 0 };
  const end: Projected = { x: 0, y: 0, z: 0 };
  const now: PlanetNow = { az: 0, el: 0, radius: 0, belt: { inner: 1, outer: 1, squash: 1, tilt: 0 }, lag: 0, turn: 0 };
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  const dir = { az: 0, el: 0 };
  const to: CoinNow = emptyCoin();
  const xy = { x: 0, y: 0, angle: 0 };

  const unit = (out: number[], az: number, el: number): void => {
    const c = Math.cos(el * RAD);
    out[0] = c * Math.sin(az * RAD);
    out[1] = Math.sin(el * RAD);
    out[2] = c * Math.cos(az * RAD);
  };

  /**
   * The direction `u` of the way along the great circle from `a` to `b` (unit vectors `omega` apart), lifted into an
   * arc that rises with the angle crossed. Written into `dir`.
   */
  function along(u: number, omega: number): void {
    let x: number;
    let y: number;
    let z: number;
    const s = Math.sin(omega);
    if (s < 1e-6) {
      x = a[0]! + (b[0]! - a[0]!) * u;
      y = a[1]! + (b[1]! - a[1]!) * u;
      z = a[2]! + (b[2]! - a[2]!) * u;
    } else {
      const p = Math.sin((1 - u) * omega) / s;
      const q = Math.sin(u * omega) / s;
      x = a[0]! * p + b[0]! * q;
      y = a[1]! * p + b[1]! * q;
      z = a[2]! * p + b[2]! * q;
    }
    dir.az = Math.atan2(x, z) / RAD;
    dir.el = Math.atan2(y, Math.hypot(x, z)) / RAD + (SCENE.flightArc * omega * Math.sin(Math.PI * u)) / RAD;
  }

  /** Forgets the moves over by `clockSec`, drawn or not. */
  function forgetMoves(clockSec: number): void {
    let kept = 0;
    for (const m of moves) if (clockSec - m.startSec < SCENE.promoteSec) moves[kept++] = m;
    moves.length = kept;
  }

  /**
   * The point `v` of the way from a piece (`piece`, on belt `belt`) to a moon (`moon`), both where they are at
   * `timeSec` on the planet's own clock and turned by `turned` (its stance), in planet radii from the planet's centre:
   * across the belt's plane, the radius and the angle (the shorter way round) each part of the way, so the path is a
   * short spiral. Written into `xy`, with the angle.
   */
  function between(belt: BeltShape, piece: CoinNow, moon: CoinNow, timeSec: number, turned: number, v: number): void {
    const rho0 = belt.inner + piece.t * (belt.outer - belt.inner);
    const speed = pieceSpeed(belt, piece.t);
    const a0 = piece.phase + (Number.isFinite(speed) ? speed : 0) * timeSec + turned;
    const a1 = moon.phase + moon.speed * timeSec + turned;
    let turn = (a1 - a0) % TAU;
    if (turn > Math.PI) turn -= TAU;
    else if (turn < -Math.PI) turn += TAU;
    const rho = rho0 + (moon.orbit - rho0) * v;
    // At the end, the moon's own angle, so the path ends exactly where the moon is drawn.
    const angle = v >= 1 ? a1 : a0 + turn * v;
    const x0 = rho * Math.cos(angle);
    const y0 = rho * Math.sin(angle) * belt.squash;
    const ct = Math.cos(belt.tilt);
    const st = Math.sin(belt.tilt);
    xy.x = x0 * ct - y0 * st;
    xy.y = x0 * st + y0 * ct;
    xy.angle = angle;
  }

  /** A moon's disc of radius `r` at (x, y), as the overlay draws it: on its paper halo, ink with its dark half, outlined. */
  function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, hair: number): void {
    if (!(r > 0)) return;
    ctx.fillStyle = PALETTE['--paper'];
    ctx.beginPath();
    ctx.arc(x, y, r + MOON_HALO * hair, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PALETTE['--ink'];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PALETTE['--moon-dark'];
    ctx.beginPath();
    ctx.arc(x, y, r, MOON_DARK_TURN, MOON_DARK_TURN + Math.PI);
    ctx.fill();
    ctx.strokeStyle = PALETTE['--ink'];
    ctx.lineWidth = ORBIT_WIDTH * hair;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
  }

  /** Draws the moves running now and forgets those over, or whose planet left the model or started behind the viewer. */
  function drawMoves(sc: EffectsScene): void {
    const { ctx, cam, vp } = sc;
    const k = vp.scale;
    let kept = 0;
    for (const m of moves) {
      const age = sc.clockSec - m.startSec;
      if (age >= SCENE.promoteSec || age < 0 || !sc.planet(m.companyId, now)) continue;
      const front = projectTo(end, now.az, now.el, cam, vp);
      // A planet behind the viewer when its move starts: the redraw alone.
      if (!front && !m.seen) continue;
      moves[kept++] = m;
      if (!front) continue;
      m.seen = true;
      // Where the coin goes must be drawn now; otherwise nothing is drawn this frame.
      if (sc.coin(m.companyId, m.mint, to, m.index) !== (m.kind === 'promoted' ? 'moon' : 'piece')) continue;
      m.index = to.index;
      const piece = m.kind === 'promoted' ? m.from : to;
      const moon = m.kind === 'promoted' ? to : m.from;
      const px = k * planetScale(cam.zoom, end.z);
      // The overlay's hairline at this zoom.
      const hair = px * cam.zoom ** -0.6;
      const unit = now.radius * px;
      const share = age / SCENE.promoteSec;
      const u = easeOut(share);
      // How far along the point is, from the piece (0) to the moon (1).
      const v = m.kind === 'promoted' ? u : 1 - u;
      const r = moon.radius * px;
      const a = moon.orbit * unit;
      const b = a * now.belt.squash;
      // On the planet's own clock and turn, where the overlay draws its moons.
      const own = sc.timeSec - now.lag;
      between(now.belt, piece, moon, own, now.turn, 1);
      const mx = end.x + xy.x * unit;
      const my = end.y + xy.y * unit;
      between(now.belt, piece, moon, own, now.turn, v);
      const x = end.x + xy.x * unit;
      const y = end.y + xy.y * unit;
      ctx.globalAlpha = 1;
      if (m.kind === 'promoted') {
        // The overlay has drawn the orbit and the moon whole: what it drew of them is cleared first.
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = CLEAR_STYLE;
        ctx.fillStyle = CLEAR_STYLE;
        ctx.lineWidth = ORBIT_WIDTH * hair + 2;
        ctx.beginPath();
        ctx.ellipse(end.x, end.y, a, b, now.belt.tilt, 0, TAU);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(mx, my, r + MOON_HALO * px, 0, TAU);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        // The orbit draws itself behind the point, whole when it arrives.
        ctx.strokeStyle = ORBIT_STYLE;
        ctx.lineWidth = ORBIT_WIDTH * hair;
        ctx.beginPath();
        ctx.ellipse(end.x, end.y, a, b, now.belt.tilt, xy.angle - TAU * u, xy.angle);
        ctx.stroke();
      } else {
        // The old orbit fades.
        ctx.globalAlpha = 1 - u;
        ctx.strokeStyle = ORBIT_STYLE;
        ctx.lineWidth = ORBIT_WIDTH * hair;
        ctx.beginPath();
        ctx.ellipse(end.x, end.y, a, b, now.belt.tilt, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // The moon's disc grows from nothing, or shrinks to it.
      disc(ctx, mx, my, r * v, hair);
      // The point: gold with its glow on the way out, ink on the way back.
      if (m.kind === 'promoted') {
        const g = GLOW_RADIUS * k;
        ctx.drawImage(glow!, x - g, y - g, 2 * g, 2 * g);
        ctx.fillStyle = PALETTE['--gold-glow'];
      } else ctx.fillStyle = PALETTE['--ink'];
      ctx.beginPath();
      ctx.arc(x, y, POINT_RADIUS * k, 0, TAU);
      ctx.fill();
      // The ring closes on the moon at the end, fading as a landing ring fades.
      if (m.kind === 'promoted' && share >= CLOSE_FROM) {
        const q = (share - CLOSE_FROM) / (1 - CLOSE_FROM);
        ctx.globalAlpha = 1 - q;
        ctx.strokeStyle = PALETTE['--gold'];
        ctx.lineWidth = RING_WIDTH * k;
        ctx.beginPath();
        ctx.arc(mx, my, r + (CLOSE_START + (CLOSE_END - CLOSE_START) * easeOut(q)) * px, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    moves.length = kept;
  }

  return {
    launch(l, clockSec) {
      const phase = l.landing?.phase ?? TAU * hash01(l.mint, 'landing');
      const drift = pieceSpeed(l.belt, l.landing?.t ?? 1);
      const speed = Number.isFinite(drift) ? drift : 0;
      // Whatever is over by now goes, even if no frame drew it; then, past the cap, the oldest (one in the air last).
      let kept = 0;
      for (const s of shots) if (clockSec - s.startSec < lifeOf(s)) shots[kept++] = s;
      shots.length = kept;
      while (shots.length >= MAX_SHOTS) {
        const ringOnly = shots.findIndex((s) => s.from === null || clockSec - s.startSec >= SCENE.flightSec);
        shots.splice(ringOnly < 0 ? 0 : ringOnly, 1);
      }
      shots.push({ companyId: l.companyId, from: o.reducedMotion ? null : l.from, phase, speed, startSec: clockSec });
    },

    flying(clockSec) {
      let n = 0;
      for (const s of shots) if (s.from !== null && clockSec - s.startSec < SCENE.flightSec) n += 1;
      return n;
    },

    move(m, clockSec) {
      if (o.reducedMotion) return;
      forgetMoves(clockSec);
      const priority = m.priority === true;
      if (moves.length >= MAX_MOVES) {
        const gives = priority ? moves.findIndex((x) => !x.priority && !x.seen) : -1;
        if (gives < 0) return;
        moves.splice(gives, 1);
      }
      moves.push({ kind: m.kind, companyId: m.companyId, mint: m.mint, from: { ...m.from }, startSec: clockSec, seen: false, index: -1, priority });
    },

    moving(clockSec) {
      let n = 0;
      for (const m of moves) if (clockSec - m.startSec < SCENE.promoteSec) n += 1;
      return n;
    },

    busy() {
      return shots.length > 0 || moves.length > 0 || drewLast;
    },

    clear() {
      shots.length = 0;
      moves.length = 0;
    },

    draw(sc) {
      const { ctx, cam, vp } = sc;
      drewLast = shots.length > 0 || moves.length > 0;
      if (!drewLast) return;
      const k = vp.scale;
      glow ??= (o.glow ?? glowSprite)();
      if (moves.length > 0) drawMoves(sc);
      let kept = 0;
      for (const s of shots) {
        const age = sc.clockSec - s.startSec;
        const flightSec = s.from === null ? 0 : SCENE.flightSec;
        // Rings and fades last traceFadeSec from the landing.
        if (age >= lifeOf(s) || age < 0 || !sc.planet(s.companyId, now)) continue;
        shots[kept++] = s;

        // The landing point: the outer edge of the belt, at the piece's angle now.
        const front = projectTo(end, now.az, now.el, cam, vp);
        let ox = 0;
        let oy = 0;
        let px = k;
        if (front) {
          px = k * planetScale(cam.zoom, end.z);
          const r = now.radius * px * now.belt.outer;
          // On the planet's own clock and turn, as its belt is drawn.
          const angle = s.phase + s.speed * (sc.timeSec - now.lag) + now.turn;
          const x0 = r * Math.cos(angle);
          const y0 = r * Math.sin(angle) * now.belt.squash;
          const ct = Math.cos(now.belt.tilt);
          const st = Math.sin(now.belt.tilt);
          ox = x0 * ct - y0 * st;
          oy = x0 * st + y0 * ct;
        }

        if (s.from !== null) {
          const t = Math.min(1, age / flightSec);
          const u = easeOut(t);
          const fade = age <= flightSec ? 1 : 1 - (age - flightSec) / SCENE.traceFadeSec;
          unit(a, s.from.az, s.from.el);
          unit(b, now.az, now.el);
          const omega = Math.acos(Math.max(-1, Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)));
          // The trace: from the factory to the point, in pieces; a piece with an end behind the viewer is skipped.
          ctx.globalAlpha = fade;
          ctx.strokeStyle = PALETTE['--gold'];
          ctx.lineWidth = TRACE_WIDTH * k;
          dash[0] = DASH_ON * k;
          dash[1] = DASH_OFF * k;
          ctx.setLineDash(dash);
          ctx.beginPath();
          let open = false;
          const steps = Math.max(1, Math.ceil(STEPS * u));
          for (let j = 0; j <= steps; j++) {
            const v = (u * j) / steps;
            along(v, omega);
            if (!projectTo(at, dir.az, dir.el, cam, vp)) {
              open = false;
              continue;
            }
            // Toward the landing point, not the planet's centre, as the flight closes in.
            const x = at.x + ox * v * v;
            const y = at.y + oy * v * v;
            if (open) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
            open = true;
          }
          ctx.stroke();
          ctx.setLineDash(solid);
          // The point, while it flies.
          if (t < 1) {
            along(u, omega);
            if (projectTo(at, dir.az, dir.el, cam, vp)) {
              const x = at.x + ox * u * u;
              const y = at.y + oy * u * u;
              const g = GLOW_RADIUS * k;
              ctx.globalAlpha = 1;
              ctx.drawImage(glow, x - g, y - g, 2 * g, 2 * g);
              ctx.fillStyle = PALETTE['--gold-glow'];
              ctx.beginPath();
              ctx.arc(x, y, POINT_RADIUS * k, 0, TAU);
              ctx.fill();
            }
          }
        }

        // The ring, from the landing: growing and fading, or under reduced motion shown at its size until it goes.
        const since = age - flightSec;
        if (since >= 0 && front) {
          const p = since / SCENE.traceFadeSec;
          const grown = o.reducedMotion ? 1 : easeOut(p);
          ctx.globalAlpha = o.reducedMotion ? 0.9 : 1 - p;
          ctx.strokeStyle = PALETTE['--gold'];
          ctx.lineWidth = RING_WIDTH * k;
          ctx.beginPath();
          ctx.arc(end.x + ox, end.y + oy, (RING_START + (SCENE.landingRingPx - RING_START) * grown) * px, 0, TAU);
          ctx.stroke();
        }
      }
      shots.length = kept;
      ctx.globalAlpha = 1;
    },
  };
}
