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
 * Gnomonic projection. The azimuth is taken relative to the camera first, so a direction equal to the
 * camera's lands exactly on the centre. Null when the point is behind the viewer or edge-on (z <= 0.05).
 */
export function project(d: Dir, cam: Camera, vp: Viewport): { x: number; y: number; z: number } | null {
  const da = wrapAz(d.az - cam.az) * RAD;
  const cosEl = Math.cos(d.el * RAD);
  const x = cosEl * Math.sin(da);
  const y = Math.sin(d.el * RAD);
  const z = cosEl * Math.cos(da);
  const sinT = Math.sin(cam.tilt * RAD);
  const cosT = Math.cos(cam.tilt * RAD);
  const zc = z * cosT + y * sinT;
  if (!(zc > NEAR)) return null;
  const yc = y * cosT - z * sinT;
  const f = focal(cam, vp);
  return { x: vp.w / 2 + (f * x) / zc, y: vp.h / 2 - (f * yc) / zc, z: zc };
}

/** The direction under a screen point; the inverse of `project`. */
export function unproject(x: number, y: number, cam: Camera, vp: Viewport): Dir {
  const f = focal(cam, vp);
  const xc = (x - vp.w / 2) / f;
  const yc = (vp.h / 2 - y) / f;
  const sinT = Math.sin(cam.tilt * RAD);
  const cosT = Math.cos(cam.tilt * RAD);
  const yw = yc * cosT + sinT;
  const zw = cosT - yc * sinT;
  const el = Math.atan2(yw, Math.hypot(xc, zw)) / RAD;
  const da = Math.atan2(xc, zw) / RAD;
  return { az: wrapAz(cam.az + da), el };
}

/** How much larger or smaller a planet is drawn: damps the stretch toward the edges. */
export function planetScale(zoom: number, z: number): number {
  return zoom * (0.55 + 0.45 / z);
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
