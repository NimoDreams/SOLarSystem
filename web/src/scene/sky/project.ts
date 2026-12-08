import { SCENE } from '../legend.js';
import type { Camera, Dir, Viewport } from '../types.js';

const RAD = Math.PI / 180;
const NEAR = 0.05;

/** An azimuth wrapped into (-180, 180]. */
export function wrapAz(az: number): number {
  const w = az - 360 * Math.ceil((az - 180) / 360);
  return w === 0 ? 0 : w; // never -0
}

/** The drawing area, or null when it is too small or not a number (nothing is drawn then). */
export function viewportOf(w: number, h: number): Viewport | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 2 || h < 2) return null;
  return { w, h, scale: Math.min(w / 1600, h / 900) };
}

function focal(cam: Camera, vp: Viewport): number {
  return SCENE.focalRef * vp.scale * cam.zoom;
}

/**
 * Half the field of view across, in degrees: how far the left or right edge of the screen is from the centre along
 * the middle row. 180 when the focal length is not positive.
 */
export function halfViewDeg(cam: Camera, vp: Viewport): number {
  const f = focal(cam, vp);
  return f > 0 ? (2 * Math.atan(vp.w / (4 * f))) / RAD : 180;
}

/** A point on screen and its depth, as `project` gives it; written into by `projectTo`. */
export interface Projected {
  x: number;
  y: number;
  z: number;
}

/**
 * `project` without allocating: writes the point for azimuth `az` and elevation `el` (degrees) into `out` and says
 * whether there is one. For what is drawn every frame.
 */
export function projectTo(out: Projected, az: number, el: number, cam: Camera, vp: Viewport): boolean {
  const da = wrapAz(az - cam.az) * RAD;
  const cosEl = Math.cos(el * RAD);
  const x = cosEl * Math.sin(da);
  const y = Math.sin(el * RAD);
  const z = cosEl * Math.cos(da);
  const sinT = Math.sin(cam.tilt * RAD);
  const cosT = Math.cos(cam.tilt * RAD);
  const zc = z * cosT + y * sinT;
  if (!(zc > NEAR)) return false;
  const yc = y * cosT - z * sinT;
  const k = (2 * focal(cam, vp)) / (1 + zc);
  out.x = vp.w / 2 + k * x;
  out.y = vp.h / 2 - k * yc;
  out.z = zc;
  return true;
}

/**
 * Stereographic projection: a direction `theta` from the centre is drawn `2 f tan(theta / 2)` from it, so the edges of
 * the view are stretched less, and move less quickly when the sky turns, than under the gnomonic projection (whose
 * `f tan(theta)` races toward the edge); near the centre the two agree. The azimuth is taken relative to the camera
 * first, so a direction equal to the camera's lands exactly on the centre. Null when the point is behind the viewer or
 * edge-on (z <= 0.05).
 */
export function project(d: Dir, cam: Camera, vp: Viewport): Projected | null {
  const out = { x: 0, y: 0, z: 0 };
  return projectTo(out, d.az, d.el, cam, vp) ? out : null;
}

/** The direction under a screen point; the inverse of `project`. */
export function unproject(x: number, y: number, cam: Camera, vp: Viewport): Dir {
  const f = focal(cam, vp);
  // Back from the screen plane to the unit sphere: r^2 below is (tan(theta / 2))^2 for the angle theta off centre.
  const sx = (x - vp.w / 2) / f / 2;
  const sy = (vp.h / 2 - y) / f / 2;
  const r2 = sx * sx + sy * sy;
  const zc = (1 - r2) / (1 + r2);
  const xc = sx * (1 + zc);
  const yc = sy * (1 + zc);
  const sinT = Math.sin(cam.tilt * RAD);
  const cosT = Math.cos(cam.tilt * RAD);
  const yw = yc * cosT + zc * sinT;
  const zw = zc * cosT - yc * sinT;
  const el = Math.atan2(yw, Math.hypot(xc, zw)) / RAD;
  const da = Math.atan2(xc, zw) / RAD;
  return { az: wrapAz(cam.az + da), el };
}

/** How much larger or smaller a planet is drawn: damps the projection's stretch toward the edges. */
export function planetScale(zoom: number, z: number): number {
  return zoom * (0.55 + (0.45 * 2) / (1 + z));
}

/**
 * Where a planet at `d` is drawn and how big: its centre in css px, and `px`, css px per reference px at the planet
 * (the viewport's scale times the planet's own). Null when it is behind the viewer. The renderer and the picking
 * both place planets with this.
 */
export function planetOnScreen(d: Dir, cam: Camera, vp: Viewport): { x: number; y: number; px: number } | null {
  const at = project(d, cam, vp);
  return at === null ? null : { x: at.x, y: at.y, px: vp.scale * planetScale(cam.zoom, at.z) };
}
