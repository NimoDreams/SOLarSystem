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
 * Places planets in the band's loose rows. Ranked planets by heat rank, then the rest by id: that order is the slot.
 * Slots are dealt to the rows in turn (middle, upper, lower), so the hottest planets sit together in front of the
 * viewer and every row runs round the whole circle. Within a row the first planet sits at the row's start, the next to
 * its right, the next to its left, and so on outward. Each claims an arc of radius * arcPerRadius + arcBase, scaled so
 * the row's arcs fill 360 degrees, and sits in the middle of it. The outer rows start a share of their average arc to
 * the right and to the left of the middle row's, so nothing stacks in columns. Each planet is then nudged within its
 * arc and up or down by fixed amounts from its id; the hottest keeps azimuth 0 exactly.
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

  const rows = SCENE.rowElevationsDeg.length;
  const radii = ordered.map((p) => radiusOf(p.weight));
  const claims = radii.map((r) => r * SCENE.arcPerRadius + SCENE.arcBase);
  // Each row's claims and how many planets it holds.
  const totals = new Array<number>(rows).fill(0);
  const counts = new Array<number>(rows).fill(0);
  claims.forEach((c, slot) => {
    totals[slot % rows]! += c;
    counts[slot % rows]! += 1;
  });
  // How far each row has been filled to the right and to the left of its start, in degrees.
  const right = new Array<number>(rows).fill(0);
  const left = new Array<number>(rows).fill(0);

  ordered.forEach((p, slot) => {
    const row = slot % rows;
    const arc = (claims[slot]! * 360) / totals[row]!;
    // The middle row starts facing the viewer; the upper row starts to the right of that, the lower to the left.
    const side = row === 0 ? 0 : row % 2 === 1 ? 1 : -1;
    const start = (side * SCENE.rowStartShift * 360) / counts[row]!;
    const nth = Math.floor(slot / rows);
    let base: number;
    if (nth === 0) {
      base = 0;
      right[row] = arc / 2;
      left[row] = -arc / 2;
    } else if (nth % 2 === 1) {
      base = right[row]! + arc / 2;
      right[row]! += arc;
    } else {
      base = left[row]! - arc / 2;
      left[row]! -= arc;
    }
    const nudge = slot === 0 ? 0 : (2 * hash01(p.id, 'row-az') - 1) * SCENE.rowAzJitter * arc;
    const el = SCENE.rowElevationsDeg[row]! + (2 * hash01(p.id, 'row-el') - 1) * SCENE.rowElJitterDeg;
    out.set(p.id, { dir: { az: wrapAz(start + base + nudge), el }, radius: radii[slot]!, slot });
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
