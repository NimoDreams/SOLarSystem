// Launches (visual direction 5.8 and 8): a gold point with a soft glow flies from its factory to the outer edge of its
// planet's belt, easing out, a dashed gold trace drawing behind it; on landing a thin gold ring grows from the landing
// point while the trace fades. A launch that may not fly only rings. Everything is worked out again every frame from
// where the factory and the planet are now, so a flight stays attached while the sky turns or the planet glides; a
// trace is drawn piece by piece, and a piece with an end behind the viewer is left out, so no line crosses the viewer.
// Drawn on the over layer's 2D canvas. A frame allocates nothing.
import { SCENE } from '../legend.js';
import { PALETTE, withAlpha } from '../palette.js';
import { pieceSpeed } from '../sky/belt.js';
import { hash01 } from '../sky/hash.js';
import { planetScale, projectTo, type Projected } from '../sky/project.js';
import type { BeltShape, Camera, Dir, SceneEvent, Viewport } from '../types.js';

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

/** Where a planet is drawn now, as the renderer fills it in: its direction, its radius in reference px, its belt. */
export interface PlanetNow {
  az: number;
  el: number;
  radius: number;
  belt: BeltShape;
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
}

export interface Effects {
  /**
   * Starts a launch at `clockSec`. `from` is its factory's direction when it may fly (the renderer has checked the
   * factory and that there is a free slot); the landing angle is the piece's own when the planet's belt has it.
   */
  launch(o: { companyId: string; from: Dir | null; landing: { phase: number; t: number } | null; mint: string; belt: BeltShape }, clockSec: number): void;
  /** How many flights are in the air at `clockSec`. */
  flying(clockSec: number): number;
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
  let drewLast = false;
  let glow: CanvasImageSource | null = null;
  const dash = [DASH_ON, DASH_OFF];
  const solid: number[] = [];
  // Scratch, so a frame allocates nothing.
  const at: Projected = { x: 0, y: 0, z: 0 };
  const end: Projected = { x: 0, y: 0, z: 0 };
  const now: PlanetNow = { az: 0, el: 0, radius: 0, belt: { inner: 1, outer: 1, squash: 1, tilt: 0 } };
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  const dir = { az: 0, el: 0 };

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

    busy() {
      return shots.length > 0 || drewLast;
    },

    clear() {
      shots.length = 0;
    },

    draw(sc) {
      const { ctx, cam, vp } = sc;
      drewLast = shots.length > 0;
      if (shots.length === 0) return;
      const k = vp.scale;
      glow ??= (o.glow ?? glowSprite)();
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
          const angle = s.phase + s.speed * sc.timeSec;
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
