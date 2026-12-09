// A planet's asteroid belt (visual direction 5.4): its shape, and each asteroid's and dust's place, size,
// brightness and drift. One piece per memecoin; moons are not pieces. Every number is in SCENE.
import type { Body } from '@solarsystem/shared';
import { SCENE } from '../legend.js';
import type { BeltPieces, BeltShape } from '../types.js';
import { hash01 } from './hash.js';

const HOUR = 3600;
const DAY = 86400;
const TAU = 2 * Math.PI;
const TIER_MOON = 0;
const TIER_ASTEROID = 1;
/** A belt piece of this kind is dust; the overlay reads it to give dust no opening in a moon. */
export const KIND_DUST = 0;
const KIND_ASTEROID = 1;
const KIND_FRESH = 2;

const clamp01 = (v: number): number => (v > 1 ? 1 : v > 0 ? v : 0);

/** A belt's extent, squash and tilt, fixed per planet. */
export function beltShape(id: string, radius: number): BeltShape {
  return {
    inner: SCENE.beltInner,
    outer: radius > SCENE.beltBigRadius ? SCENE.beltOuterBig : SCENE.beltOuter,
    squash: SCENE.beltSquashMin + SCENE.beltSquashRange * hash01(id, 'squash'),
    tilt: SCENE.beltTiltMax * (2 * hash01(id, 'tilt') - 1),
  };
}

/** Seconds since a body was created, never negative; a missing time counts as the oldest. */
const ageOf = (createdAt: number | null, nowSec: number): number =>
  createdAt === null || !Number.isFinite(createdAt) ? Infinity : Math.max(0, nowSec - createdAt);

const isFresh = (age: number): boolean => age < SCENE.freshHours * HOUR;

/**
 * Where a piece sits across the belt, 0 at the inner edge to 1 at the outer edge. A fresh launch sits in the outer
 * band, moving inward over its first hours. An older one moves inward by the logarithm of its age in days, reaching
 * the inner edge at `ageInnerDays`; most older ones then gather on the nearest ringlet.
 */
export function pieceT(createdAt: number | null, mint: string, nowSec: number): number {
  const age = ageOf(createdAt, nowSec);
  if (isFresh(age)) return 1 - (SCENE.freshBand * age) / (SCENE.freshHours * HOUR);
  const oldest = 1 - SCENE.freshBand;
  const u = clamp01(Math.log(age / DAY) / Math.log(SCENE.ageInnerDays));
  const t = oldest * (1 - u);
  if (hash01(mint, 'ring') >= SCENE.ringletShare) return t;
  const nearest = SCENE.ringlets.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
  const placed = nearest + SCENE.ringletSpread * (2 * hash01(mint, 'spread') - 1);
  return Math.min(oldest, Math.max(0, placed));
}

const rhoOf = (shape: BeltShape, t: number): number => shape.inner + t * (shape.outer - shape.inner);

/** Drift speed in rad/s: fastest at the inner edge, falling off with radius. */
export function pieceSpeed(shape: BeltShape, t: number): number {
  return SCENE.driftInner * (rhoOf(shape, t) / shape.inner) ** -SCENE.driftPower;
}

/** A point in planet radii from a planet's centre, and whether it is on the half in front of the planet. */
export interface BeltPoint {
  x: number;
  y: number;
  near: boolean;
}

/** A piece's point on the tilted ellipse, in planet radii. `near` is the half in front of the planet. */
export function piecePoint(shape: BeltShape, t: number, angle: number): BeltPoint {
  return piecePointInto(shape, t, angle, { x: 0, y: 0, near: false });
}

/** `piecePoint`, written into `out` (and returned), so a caller that keeps `out` makes nothing per call. */
export function piecePointInto(shape: BeltShape, t: number, angle: number, out: BeltPoint): BeltPoint {
  const rho = rhoOf(shape, t);
  const sin = Math.sin(angle);
  const x0 = rho * Math.cos(angle);
  const y0 = rho * sin * shape.squash;
  const ct = Math.cos(shape.tilt);
  const st = Math.sin(shape.tilt);
  out.x = x0 * ct - y0 * st;
  out.y = x0 * st + y0 * ct;
  out.near = sin > 0;
  return out;
}

/**
 * Where belt piece `i` is at `timeSec`, turned by `turn` radians, in planet radii from the planet's centre: its phase
 * plus its drift plus the turn, on the tilted ellipse. The belt shader does the same sums; the picking and the
 * overlay's rings use this. For a planet held or turned (sky/stance.ts) they pass its own time and turn.
 */
export function piecePosition(shape: BeltShape, pieces: BeltPieces, i: number, timeSec: number, turn = 0): BeltPoint {
  return piecePositionInto(shape, pieces, i, timeSec, turn, { x: 0, y: 0, near: false });
}

/**
 * `piecePosition`, written into `out` (and returned): the same sums, for a caller that works every piece's place out
 * each frame and keeps one scratch point, so the frame makes nothing.
 */
export function piecePositionInto(shape: BeltShape, pieces: BeltPieces, i: number, timeSec: number, turn: number, out: BeltPoint): BeltPoint {
  const t = pieces.t[i]!;
  return piecePointInto(shape, t, pieces.phase[i]! + pieceSpeed(shape, t) * timeSec + turn, out);
}

/** Brightness of an asteroid or fresh piece: 24h volume on a log scale. A missing volume counts as none. */
function alphaOf(volume: number | null): number {
  const v = volume !== null && Number.isFinite(volume) && volume > 0 ? volume : 0;
  return SCENE.alphaMin + (1 - SCENE.alphaMin) * clamp01(Math.log10(1 + v) / Math.log10(1 + SCENE.brightVolumeUsd));
}

/** Size of an asteroid or fresh piece: liquidity on a log scale. A missing or zero liquidity gives the smallest. */
function sizeOf(liquidity: number | null): number {
  if (liquidity === null || !Number.isFinite(liquidity) || liquidity <= 0) return SCENE.sizeMin;
  const k = (Math.log(liquidity) - Math.log(SCENE.sizeLiquidityMinUsd)) / (Math.log(SCENE.sizeLiquidityMaxUsd) - Math.log(SCENE.sizeLiquidityMinUsd));
  return SCENE.sizeMin + (SCENE.sizeMax - SCENE.sizeMin) * clamp01(k);
}

/** Every asteroid and dust body of one planet as a belt piece, in body order. */
export function buildPieces(bodies: ReadonlyArray<Body>, nowSec: number): BeltPieces {
  const belt = bodies.filter((b) => b[1] !== TIER_MOON);
  const n = belt.length;
  const out: BeltPieces = {
    mints: belt.map((b) => b[0]),
    t: new Float32Array(n),
    phase: new Float32Array(n),
    size: new Float32Array(n),
    alpha: new Float32Array(n),
    kind: new Uint8Array(n),
    glow: new Uint8Array(n),
  };
  const asteroids: Array<{ i: number; alpha: number; mint: string }> = [];
  belt.forEach(([mint, tier, createdAt, liquidity, volume], i) => {
    const age = ageOf(createdAt, nowSec);
    const kind = isFresh(age) ? KIND_FRESH : tier === TIER_ASTEROID ? KIND_ASTEROID : KIND_DUST;
    out.t[i] = pieceT(createdAt, mint, nowSec);
    out.phase[i] = TAU * hash01(mint, 'phase');
    out.kind[i] = kind;
    if (kind === KIND_DUST) {
      out.alpha[i] = SCENE.dustAlpha;
      out.size[i] = SCENE.dustSize;
    } else {
      const alpha = alphaOf(volume);
      out.alpha[i] = alpha;
      out.size[i] = sizeOf(liquidity);
      if (kind === KIND_FRESH) out.glow[i] = 1;
      else asteroids.push({ i, alpha, mint });
    }
  });
  // The brightest share of this planet's asteroids glow; equal brightness goes by mint.
  asteroids.sort((a, b) => b.alpha - a.alpha || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
  const glowing = Math.ceil(asteroids.length * SCENE.glowShare);
  for (const a of asteroids.slice(0, glowing)) out.glow[a.i] = 1;
  return out;
}
