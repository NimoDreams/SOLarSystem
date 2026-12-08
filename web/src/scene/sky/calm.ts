// How dim the edges of the wide sky are while it turns (round-two design, 1): a level from 0 (clear) to 1 (the full
// veil), stepped once a drawn frame. It rises while the camera turns faster than SCENE.calm.fromDegPerSec and falls
// away when it stops. Pure: the renderer gives it the turn and the time.
import { SCENE } from '../legend.js';
import { wrapAz } from './project.js';

/** How far the camera turned between two frames, in degrees: the shorter way round in azimuth, with the tilt. */
export function turnedDeg(fromAz: number, fromTilt: number, toAz: number, toTilt: number): number {
  return Math.hypot(wrapAz(toAz - fromAz), toTilt - fromTilt);
}

/**
 * The calm level after a frame of `dtSec` (clamped to 0.001..0.1) in which the camera turned `turnedDeg` degrees:
 * toward 1 at riseRate while that is faster than fromDegPerSec, else toward 0 at fallRate. An input that is not a
 * finite number leaves `calm` as it is.
 */
export function calmStep(calm: number, turnedDeg: number, dtSec: number): number {
  if (!Number.isFinite(turnedDeg) || !Number.isFinite(dtSec)) return calm;
  const c = SCENE.calm;
  const dt = Math.min(0.1, Math.max(0.001, dtSec));
  const want = turnedDeg / dt > c.fromDegPerSec ? 1 : 0;
  const rate = want > calm ? c.riseRate : c.fallRate;
  return calm + (want - calm) * (1 - Math.exp(-rate * dt));
}
