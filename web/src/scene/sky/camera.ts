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

/** A tilt within the limit. */
export const clampTilt = (t: number): number => Math.max(-SCENE.tiltLimitDeg, Math.min(SCENE.tiltLimitDeg, t));

/** Tilt within the limit, azimuth wrapped, zoom at least 1. A field that is not a finite number takes its landing value. */
export function clampCamera(c: Camera): Camera {
  return {
    az: wrapAz(finiteOr(c.az, LANDING.az)),
    tilt: clampTilt(finiteOr(c.tilt, LANDING.tilt)),
    zoom: Math.max(1, finiteOr(c.zoom, LANDING.zoom)),
  };
}

/** One frame of easing toward the target; cuts straight there under reduced motion. */
export function stepCamera(cur: Camera, target: Camera, dtSec: number, reducedMotion: boolean): Camera {
  if (reducedMotion) return clampCamera(target);
  const dt = Number.isFinite(dtSec) ? Math.max(0, dtSec) : 0;
  const k = 1 - Math.exp(-SCENE.easeRate * dt);
  return clampCamera({
    az: cur.az + turnDelta(cur.az, target.az) * k,
    tilt: cur.tilt + (target.tilt - cur.tilt) * k,
    zoom: cur.zoom + (target.zoom - cur.zoom) * k,
  });
}

/**
 * The camera that shows a planet zoomed in, with the planet left of centre to leave room for its panel. `extra` zooms
 * further in from that view (round-two design, 5), with the planet at the same place; one that is not a finite
 * positive number is 1.
 */
export function focusTarget(planet: Dir, radius: number, vp: Viewport, extra = 1): Camera {
  const tilt = clampTilt(planet.el);
  const base = Math.max(1, radius > 0 ? Math.min(SCENE.focusZoomMax, SCENE.focusZoomRadius / radius) : SCENE.focusZoomMax);
  const zoom = base * (Number.isFinite(extra) && extra > 0 ? extra : 1);
  // Screen offset from centre as a share of the focal length, then the azimuth difference that gives it under the
  // stereographic projection (x 2 / (1 + z) = u):
  // 2 cos(el) sin(da) = u (1 + cos(el) cos(da) cos(t) + sin(el) sin(t)), solved as A sin(da) - B cos(da) = C.
  const u = (-SCENE.focusOffsetX * vp.w) / (SCENE.focalRef * vp.scale * zoom);
  const cosEl = Math.cos(planet.el * RAD);
  const a = 2 * cosEl;
  const b = u * cosEl * Math.cos(tilt * RAD);
  const c = u * (1 + Math.sin(planet.el * RAD) * Math.sin(tilt * RAD));
  const r = Math.hypot(a, b);
  const da = r > 0 ? Math.atan2(b, a) + Math.asin(Math.max(-1, Math.min(1, c / r))) : 0;
  return { az: wrapAz(planet.az - da / RAD), tilt, zoom };
}
