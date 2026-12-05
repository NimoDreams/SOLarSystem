import { FACTORIES } from '@solarsystem/shared';
import { SCENE } from '../legend.js';
import type { Dir } from '../types.js';
import { hash01 } from './hash.js';
import { wrapAz } from './project.js';

export interface PlanetPlace {
  dir: Dir;
  radius: number;
  slot: number;
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Places planets on the band. Ranked planets by heat rank, then the rest by id. Slot 0 faces the viewer,
 * slot 1 sits to its right, slot 2 to its left, and so on outward. Each planet claims an arc of
 * radius * 3.4 + 34, scaled so all arcs fill 360 degrees, and sits in the middle of it.
 */
export function layoutPlanets(
  ps: ReadonlyArray<{ id: string; weight: number | null; heatRank: number | null }>,
): Map<string, PlanetPlace> {
  const out = new Map<string, PlanetPlace>();
  if (ps.length === 0) return out;

  const finite = ps.flatMap((p) => (p.weight !== null && Number.isFinite(p.weight) ? [p.weight] : []));
  const lo = finite.length > 0 ? Math.min(...finite) : 0;
  const hi = finite.length > 0 ? Math.max(...finite) : 0;
  const radiusOf = (w: number | null): number => {
    if (hi === lo) return (SCENE.radiusMin + SCENE.radiusMax) / 2;
    const v = w !== null && Number.isFinite(w) ? w : lo;
    return SCENE.radiusMin + ((v - lo) / (hi - lo)) * (SCENE.radiusMax - SCENE.radiusMin);
  };

  const ordered = [...ps].sort((a, b) => {
    const ra = a.heatRank;
    const rb = b.heatRank;
    if (ra !== null && rb !== null) return ra - rb || byId(a.id, b.id);
    if (ra !== null) return -1;
    if (rb !== null) return 1;
    return byId(a.id, b.id);
  });

  const radii = ordered.map((p) => radiusOf(p.weight));
  const claims = radii.map((r) => r * SCENE.arcPerRadius + SCENE.arcBase);
  const total = claims.reduce((a, b) => a + b, 0);
  const arcs = claims.map((c) => (c * 360) / total);

  let right = arcs[0]! / 2;
  let left = -arcs[0]! / 2;
  ordered.forEach((p, slot) => {
    const arc = arcs[slot]!;
    let az: number;
    if (slot === 0) az = 0;
    else if (slot % 2 === 1) {
      az = right + arc / 2;
      right += arc;
    } else {
      az = left - arc / 2;
      left -= arc;
    }
    const radius = radii[slot]!;
    const up = Math.floor(slot / 2) % 2 === 0;
    const mag =
      radius > SCENE.bigPlanetRadius
        ? SCENE.bigElevationDeg
        : SCENE.smallElevationMinDeg + (SCENE.smallElevationMaxDeg - SCENE.smallElevationMinDeg) * hash01(p.id, 'el');
    out.set(p.id, { dir: { az: wrapAz(az), el: up ? mag : -mag }, radius, slot });
  });
  return out;
}

/** A stock's fixed place in the sky, from its id alone. */
export function starDir(id: string): Dir {
  return {
    az: wrapAz(360 * hash01(id, 'az') - 180),
    el: 2 * SCENE.starElevationDeg * hash01(id, 'el') - SCENE.starElevationDeg,
  };
}

/** The launchpads, evenly spaced below the band. */
export function factoryDirs(): Array<{ dex: string; name: string; dir: Dir }> {
  return FACTORIES.map((f, k) => ({
    dex: f.dex,
    name: f.name,
    dir: { az: wrapAz(SCENE.factoryFirstAzDeg + SCENE.factoryStepDeg * k), el: SCENE.factoryElevationDeg },
  }));
}
