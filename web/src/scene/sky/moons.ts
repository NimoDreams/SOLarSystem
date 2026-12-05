// A planet's moons (visual direction 5.3): each on its own orbit outside the belt, longest a moon innermost, so
// orbits do not swap when volumes change. Every number is in SCENE.
import type { CoinView } from '../../data/merge.js';
import { SCENE } from '../legend.js';
import type { SkyMoon } from '../types.js';
import { hash01 } from './hash.js';

const bySeniority = (a: CoinView, b: CoinView): number => {
  const sa = a.tierSince;
  const sb = b.tierSince;
  if (sa !== sb) {
    if (sa === null) return 1;
    if (sb === null) return -1;
    return sa - sb;
  }
  return a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0;
};

/** A moon's radius in css px: 24h volume on a log scale, from the smallest up to a share of the planet's radius. */
function moonRadius(volume: number | null, planetRadius: number): number {
  const min = SCENE.moonRadiusMin;
  if (volume === null || !Number.isFinite(volume) || volume <= 0) return min;
  const lo = Math.log10(SCENE.moonVolumeMinUsd);
  const k = (Math.log10(volume) - lo) / (Math.log10(SCENE.moonVolumeMaxUsd) - lo);
  const r = min + (planetRadius * SCENE.moonRadiusShare - min) * Math.min(1, Math.max(0, k));
  return Math.max(min, r);
}

/** The moons of one planet, innermost first. */
export function buildMoons(moons: ReadonlyArray<CoinView>, planetRadius: number): SkyMoon[] {
  return [...moons].sort(bySeniority).map((m, k) => ({
    mint: m.mint,
    name: m.name,
    orbit: SCENE.moonOrbitStart + SCENE.moonOrbitStep * k,
    radius: moonRadius(m.volume24hUsd, planetRadius),
    speed: SCENE.moonSpeedInner - ((SCENE.moonSpeedInner - SCENE.moonSpeedOuter) * Math.min(k, SCENE.moonSpeedSteps)) / SCENE.moonSpeedSteps,
    phase: 2 * Math.PI * hash01(m.mint, 'phase'),
  }));
}
