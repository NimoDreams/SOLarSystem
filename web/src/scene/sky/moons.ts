// A planet's moons (visual direction 5.3): exactly its moon bodies in system.json, each on its own orbit outside
// the belt, longest a moon innermost, so orbits do not swap when volumes change; past moonOrbitFull moons the orbits
// pack closer. Every number is in SCENE.
import type { Body } from '@solarsystem/shared';
import type { CoinView } from '../../data/merge.js';
import { SCENE, type SceneValues } from '../legend.js';
import type { BeltShape, SkyMoon, SkyPlanet } from '../types.js';
import { piecePoint } from './belt.js';
import { hash01 } from './hash.js';

const TIER_MOON = 0;

interface MoonIn {
  mint: string;
  name: string | null;
  tierSince: number | null;
  volume: number | null;
}

const bySeniority = (a: MoonIn, b: MoonIn): number => {
  const sa = a.tierSince;
  const sb = b.tierSince;
  if (sa !== sb) {
    if (sa === null) return 1;
    if (sb === null) return -1;
    return sa - sb;
  }
  return a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0;
};

/** A moon's 24h volume on a log scale, 0..1: 0 at the smallest size's volume or less (or none known), 1 at the largest's. */
function moonShare(volume: number | null): number {
  if (volume === null || !Number.isFinite(volume) || volume <= 0) return 0;
  const lo = Math.log10(SCENE.moonVolumeMinUsd);
  const k = (Math.log10(volume) - lo) / (Math.log10(SCENE.moonVolumeMaxUsd) - lo);
  return Math.min(1, Math.max(0, k));
}

/** A moon's radius in css px around a planet of `planetRadius`: from the smallest up to a share of the planet's radius. */
export function moonRadius(share: number, planetRadius: number): number {
  const min = SCENE.moonRadiusMin;
  return Math.max(min, min + (planetRadius * SCENE.moonRadiusShare - min) * share);
}

/**
 * The step between a planet's moon orbits, in planet radii, when it has `count` moons: the full step up to
 * moonOrbitFull moons; past that, packed so the outermost orbit stays where the last of moonOrbitFull was, however many
 * moons there are (no overlap rows design, the hard cap).
 */
export function moonOrbitStep(count: number, s: SceneValues = SCENE): number {
  if (count <= s.moonOrbitFull) return s.moonOrbitStep;
  return (s.moonOrbitStep * (s.moonOrbitFull - 1)) / (count - 1);
}

/** How far out a planet's outermost moon orbit is, in planet radii: 0 with no moons. */
export function outermostMoonOrbit(count: number, s: SceneValues = SCENE): number {
  if (count <= 0) return 0;
  return s.moonOrbitStart + moonOrbitStep(count, s) * (count - 1);
}

/**
 * The moons of one planet, innermost first: one per moon body (tier 0) of the planet this minute, never anything
 * else. A row of `rows` (the planet's moons as the moons file or the tables give them, matched by mint) supplies
 * only the name and since when it is a moon; the volume is the body's, else the row's. A body with no row has no
 * name and goes after the moons whose start is known. A row with no moon body is not drawn.
 */
export function buildMoons(bodies: ReadonlyArray<Body>, rows: ReadonlyArray<CoinView>, planetRadius: number): SkyMoon[] {
  const byMint = new Map(rows.map((r) => [r.mint, r]));
  const moons = bodies
    .filter((b) => b[1] === TIER_MOON)
    .map(([mint, , , , volume]): MoonIn => {
      const row = byMint.get(mint);
      return { mint, name: row?.name ?? null, tierSince: row?.tierSince ?? null, volume: volume ?? row?.volume24hUsd ?? null };
    });
  const step = moonOrbitStep(moons.length);
  return moons.sort(bySeniority).map((m, k) => ({
    mint: m.mint,
    name: m.name,
    orbit: SCENE.moonOrbitStart + step * k,
    radius: moonRadius(moonShare(m.volume), planetRadius),
    share: moonShare(m.volume),
    speed: SCENE.moonSpeedInner - ((SCENE.moonSpeedInner - SCENE.moonSpeedOuter) * Math.min(k, SCENE.moonSpeedSteps)) / SCENE.moonSpeedSteps,
    phase: 2 * Math.PI * hash01(m.mint, 'phase'),
  }));
}

/**
 * Where a moon is at `timeSec`, turned by `turn` radians, in planet radii from the planet's centre: on its own orbit,
 * which shares the belt's tilt and squash. The overlay draws moons here and the picking looks for them here; for a
 * planet held or turned (sky/stance.ts) they pass its own time and turn.
 */
export function moonPosition(belt: BeltShape, m: SkyMoon, timeSec: number, turn = 0): { x: number; y: number; near: boolean } {
  // The orbit is a belt whose inner and outer edges are both the orbit: its t = 0 is the orbit itself.
  return piecePoint({ inner: m.orbit, outer: m.orbit, squash: belt.squash, tilt: belt.tilt }, 0, m.phase + m.speed * timeSec + turn);
}

/**
 * Whether a moon of `p` at `at` (where `moonPosition` puts it, in planet radii from the planet's centre) has its centre
 * behind the planet's globe (close-up round, 5): on the far half of its orbit, less than one planet radius from the
 * centre. Exactly on the globe's edge is not behind. The globe is the planet's own radius, not its rings. While a planet
 * is selected the overlay draws such a moon covered and without its name or rings, and `pick` does not find it: the two
 * ask this one question of the same place, so what is drawn is what is picked.
 */
export function moonBehindGlobe(p: SkyPlanet, at: { x: number; y: number; near: boolean }): boolean {
  // In planet radii the globe of any planet `p` is 1: its size is already in the units.
  return !at.near && Math.hypot(at.x, at.y) < 1;
}
