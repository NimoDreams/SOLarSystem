import { SCENE } from '../legend.js';
import type { Camera, Dir, Viewport } from '../types.js';
import { wrapAz } from './project.js';

const RAD = Math.PI / 180;

/** The shortest way round from one azimuth to another, in (-180, 180]. */
export function turnDelta(fromAz: number, toAz: number): number {
  return wrapAz(toAz - fromAz);
}

/** The landing view: facing azimuth 0, level, not zoomed. */
export const LANDING: Readonly<Camera> = { az: 0, tilt: 0, zoom: 1 };

const finiteOr = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

/**
 * A tilt within the limit: down to `tiltLimitDeg` below level, and up to `top`, which is `tiltLimitDeg` unless the
 * controller gives a higher one (a selected crowded constellation's topmost star).
 */
export const clampTilt = (t: number, top: number = SCENE.tiltLimitDeg): number => Math.max(-SCENE.tiltLimitDeg, Math.min(top, t));

/** Tilt within the limit, azimuth wrapped, zoom at least 1. A field that is not a finite number takes its landing value. */
export function clampCamera(c: Camera, tiltLimit: number = SCENE.tiltLimitDeg): Camera {
  return {
    az: wrapAz(finiteOr(c.az, LANDING.az)),
    tilt: clampTilt(finiteOr(c.tilt, LANDING.tilt), tiltLimit),
    zoom: Math.max(1, finiteOr(c.zoom, LANDING.zoom)),
  };
}

/** One frame of easing toward the target; cuts straight there under reduced motion. */
export function stepCamera(cur: Camera, target: Camera, dtSec: number, reducedMotion: boolean, tiltLimit: number = SCENE.tiltLimitDeg): Camera {
  if (reducedMotion) return clampCamera(target, tiltLimit);
  const dt = Number.isFinite(dtSec) ? Math.max(0, dtSec) : 0;
  const k = 1 - Math.exp(-SCENE.easeRate * dt);
  return clampCamera(
    {
      az: cur.az + turnDelta(cur.az, target.az) * k,
      tilt: cur.tilt + (target.tilt - cur.tilt) * k,
      zoom: cur.zoom + (target.zoom - cur.zoom) * k,
    },
    tiltLimit,
  );
}

/** The zoom of a planet's focus: its selection view (bigger planets less), times `extra` (1 when not finite and positive). */
export function focusZoom(radius: number, extra = 1): number {
  const base = Math.max(1, radius > 0 ? Math.min(SCENE.focusZoomMax, SCENE.focusZoomRadius / radius) : SCENE.focusZoomMax);
  return base * (Number.isFinite(extra) && extra > 0 ? extra : 1);
}

const nonNegative = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 0);

/**
 * How far left of the window's centre a focused planet sits, in css px (close-up round, 8). `right` and `left` are how
 * far its outermost orbit reaches to each side of its centre on screen at the zoom in force; `cardLeft` is the memecoin
 * card's left edge, or null with none beside the planet card.
 *
 * With no card: focusOffsetX of the width, as ever. With one: the larger of that and what puts the right-hand end of
 * the orbit focusClearPx short of the card, but never so far that the left-hand end comes nearer than focusClearPx to
 * the window's left edge; when both cannot hold, the system is centred between those two lines. A reach that is not a
 * finite positive number is none; never NaN.
 */
export function focusOffsetPx(o: { w: number; right: number; left: number; cardLeft: number | null }): number {
  const w = nonNegative(o.w);
  const least = SCENE.focusOffsetX * w;
  if (o.cardLeft === null || !Number.isFinite(o.cardLeft)) return least;
  const right = nonNegative(o.right);
  const left = nonNegative(o.left);
  const clear = SCENE.focusClearPx;
  // The planet's centre is at w / 2 - d: its right end at w / 2 - d + right, its left end at w / 2 - d - left.
  const need = w / 2 + right - (o.cardLeft - clear);
  const most = w / 2 - left - clear;
  if (need > most) {
    // Centred in the free sky, from clear to cardLeft - clear.
    const x = o.cardLeft / 2 + (left - right) / 2;
    return w / 2 - x;
  }
  return Math.min(Math.max(least, need), most);
}

/**
 * The camera that shows a planet zoomed in, with the planet `offsetPx` css px left of centre to leave room for its
 * panel (focusOffsetX of the width by default; `focusOffsetPx` works out another when a memecoin card stands beside
 * it). `extra` zooms further in from that view (round-two design, 5), with the planet at the same place; one that is
 * not a finite positive number is 1. An offset that is not finite is the default.
 */
export function focusTarget(planet: Dir, radius: number, vp: Viewport, extra = 1, offsetPx = SCENE.focusOffsetX * vp.w): Camera {
  const tilt = clampTilt(planet.el);
  const zoom = focusZoom(radius, extra);
  const offset = Number.isFinite(offsetPx) ? offsetPx : SCENE.focusOffsetX * vp.w;
  // Screen offset from centre as a share of the focal length, then the azimuth difference that gives it under the
  // stereographic projection (x 2 / (1 + z) = u):
  // 2 cos(el) sin(da) = u (1 + cos(el) cos(da) cos(t) + sin(el) sin(t)), solved as A sin(da) - B cos(da) = C.
  const u = -offset / (SCENE.focalRef * vp.scale * zoom);
  const cosEl = Math.cos(planet.el * RAD);
  const a = 2 * cosEl;
  const b = u * cosEl * Math.cos(tilt * RAD);
  const c = u * (1 + Math.sin(planet.el * RAD) * Math.sin(tilt * RAD));
  const r = Math.hypot(a, b);
  const da = r > 0 ? Math.atan2(b, a) + Math.asin(Math.max(-1, Math.min(1, c / r))) : 0;
  return { az: wrapAz(planet.az - da / RAD), tilt, zoom };
}
