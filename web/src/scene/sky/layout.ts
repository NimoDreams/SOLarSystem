import { FACTORIES } from '@solarsystem/shared';
import { SCENE } from '../legend.js';
import type { Dir } from '../types.js';
import { beltShape } from './belt.js';
import { hash01 } from './hash.js';
import { outermostMoonOrbit } from './moons.js';
import { wrapAz } from './project.js';
import { issuerRing } from './rings.js';

export interface PlanetPlace {
  dir: Dir;
  radius: number;
  slot: number;
}

/** What the layout must know of a planet's system: how many moons it has and whether its belt has pieces. */
export interface SystemIn {
  id: string;
  moons: number;
  belt: boolean;
}

export interface PlanetIn extends SystemIn {
  weight: number | null;
  heatRank: number | null;
}

/** Half the width and half the height the layout keeps clear round a planet, in scene units. */
export interface SystemBox {
  halfWidth: number;
  halfHeight: number;
}

const RAD = Math.PI / 180;

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The angle on the sky, in degrees, that `units` scene units take up at the landing zoom. */
const angle = (units: number): number => Math.atan(units / SCENE.focalRef) / RAD;

/**
 * The box a planet's system needs clear round it: its reach (its outermost moon orbit, or its belt's outer edge when
 * that is further out) plus, with moons, the largest moon it could carry; sideways that is the full extent, up and down
 * the height of its tilted, squashed ellipse. Never less than the widest issuer ring a planet of its size can wear.
 */
export function systemBox(id: string, radius: number, moons: number, belt: boolean): SystemBox {
  const shape = beltShape(id, radius);
  const reach = radius * Math.max(belt ? shape.outer : 0, outermostMoonOrbit(moons));
  const moon = moons > 0 ? Math.max(SCENE.moonRadiusMin, radius * SCENE.moonRadiusShare) : 0;
  const widest = issuerRing(radius, SCENE.issuerRingWidest)!;
  // The ring is stroked from its radius outward by its width (render/globe.ts), so this is its outer edge.
  const ring = widest.radius + widest.width;
  const k = Math.hypot(Math.sin(shape.tilt), shape.squash * Math.cos(shape.tilt));
  return { halfWidth: Math.max(reach + moon, ring), halfHeight: Math.max(reach * k + moon, ring) };
}

interface Seat {
  id: string;
  slot: number;
  radius: number;
  moons: number;
  belt: boolean;
}

/** The four rows' starts, as shares of 360 / the count in the row: middle, upper (right), lower (left), lowest (right). */
const rowStartShare = (row: number): number =>
  [0, SCENE.rowStartShift, -SCENE.rowStartShift, SCENE.rowStartShiftLowest][row] ?? 0;

/** Half the distance from a row to the nearest other row, in degrees. */
function halfToNearestRow(row: number): number {
  const els = SCENE.rowElevationsDeg;
  let nearest = Infinity;
  els.forEach((e, i) => {
    if (i !== row) nearest = Math.min(nearest, Math.abs(e - els[row]!));
  });
  return nearest / 2;
}

/** Places seats in their rows by slot: see `layoutPlanets`. */
function place(seats: ReadonlyArray<Seat>): Map<string, PlanetPlace> {
  const out = new Map<string, PlanetPlace>();
  const rows = SCENE.rowElevationsDeg.length;
  const gap = angle(SCENE.systemGap);
  const byRow: Seat[][] = Array.from({ length: rows }, () => []);
  for (const s of [...seats].sort((a, b) => a.slot - b.slot)) byRow[s.slot % rows]!.push(s);

  byRow.forEach((inRow, row) => {
    if (inRow.length === 0) return;
    const rowEl = SCENE.rowElevationsDeg[row]!;
    // A claim is the box's width plus the gap, as an azimuth at the furthest from eye level a planet of this row can
    // be nudged, where an azimuth is narrowest on the sky: so the claim is never too small.
    const cos = Math.cos((Math.abs(rowEl) + SCENE.rowElJitterDeg) * RAD);
    let claims = inRow.map((s) => (2 * angle(systemBox(s.id, s.radius, s.moons, s.belt).halfWidth) + gap) / cos);
    const total = claims.reduce((a, b) => a + b, 0);
    let shares: number[];
    if (total > 360) {
      // The row cannot fit: its claims are scaled to the circle and its systems may overlap (the cut covers them).
      claims = claims.map((c) => (c * 360) / total);
      shares = claims.map(() => 0);
    } else {
      const weights = inRow.map(
        (s) => (s.radius * SCENE.arcPerRadius + SCENE.arcBase) * (SCENE.rowShareMin + SCENE.rowShareRange * hash01(s.id, 'row-share')),
      );
      const sum = weights.reduce((a, b) => a + b, 0);
      shares = weights.map((w) => ((360 - total) * w) / sum);
    }
    // Up and down, a planet's box stays within its row's band: half the way to the nearest row, less half the gap.
    // The slack is worked out from the tallest box this planet could ever have (six moons and a belt), not its box
    // now, so that a system growing or shrinking never moves a planet up or down: it moves only its own row, sideways.
    // Its box now is never taller than that one, so the band still holds.
    const band = halfToNearestRow(row) - gap / 2;
    const start = (rowStartShare(row) * 360) / inRow.length;
    let right = 0;
    let left = 0;
    inRow.forEach((s, nth) => {
      const arc = claims[nth]! + shares[nth]!;
      let base: number;
      if (nth === 0) {
        base = 0;
        right = arc / 2;
        left = -arc / 2;
      } else if (nth % 2 === 1) {
        base = right + arc / 2;
        right += arc;
      } else {
        base = left - arc / 2;
        left -= arc;
      }
      const azNudge = s.slot === 0 ? 0 : (2 * hash01(s.id, 'row-az') - 1) * Math.min(SCENE.rowAzJitter * arc, shares[nth]! / 2);
      const tallest = systemBox(s.id, s.radius, SCENE.moonOrbitFull, true).halfHeight;
      const slack = Math.max(0, band - angle(tallest));
      const el = rowEl + (2 * hash01(s.id, 'row-el') - 1) * Math.min(SCENE.rowElJitterDeg, slack);
      out.set(s.id, { dir: { az: wrapAz(start + base + azNudge), el }, radius: s.radius, slot: s.slot });
    });
  });
  return out;
}

/**
 * Places planets in the band's four loose rows. Ranked planets by heat rank, then the rest by id: that order is the
 * slot. Slots are dealt to the rows in turn (middle, upper, lower, lowest), so the hottest planets sit together in
 * front of the viewer and every row runs round the whole circle. Within a row the first planet sits at the row's
 * start, the next to its right, the next to its left, and so on outward. Each claims the azimuth its system's box
 * (`systemBox`) and SCENE.systemGap take up at the furthest its row's planets can be nudged from eye level; what is
 * left of the circle is shared out in proportion to (radius * arcPerRadius + arcBase) times a multiple from its id (rowShareMin to rowShareMin +
 * rowShareRange, so the gaps along a row are uneven), and each sits in the middle of
 * its claim and share (a row whose claims exceed the circle is scaled to fit, sharing nothing). The upper and lowest
 * rows start a share of their average arc to the right of the middle row's, the lower to the left, so nothing stacks
 * in columns. Each planet is then nudged sideways by a fixed amount from its id, never more than half its share, and
 * up or down, never so far that the tallest box it could have leaves its row's band; so no two systems come closer
 * than the gap unless a row is scaled. The rows are far enough apart for that (SCENE.rowElevationsDeg). The hottest
 * keeps azimuth 0 exactly.
 */
export function layoutPlanets(ps: ReadonlyArray<PlanetIn>): Map<string, PlanetPlace> {
  if (ps.length === 0) return new Map();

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

  return place(ordered.map((p, slot) => ({ id: p.id, slot, radius: radiusOf(p.weight), moons: p.moons, belt: p.belt })));
}

/** The same planets in the slots and at the radii of `onScreen`, with these systems; null unless `ps` has exactly onScreen's ids. */
export function relayout(ps: ReadonlyArray<SystemIn>, onScreen: ReadonlyMap<string, PlanetPlace>): Map<string, PlanetPlace> | null {
  if (ps.length !== onScreen.size) return null;
  const seats: Seat[] = [];
  const seen = new Set<string>();
  for (const p of ps) {
    const at = onScreen.get(p.id);
    if (at === undefined || seen.has(p.id)) return null;
    seen.add(p.id);
    seats.push({ id: p.id, slot: at.slot, radius: at.radius, moons: p.moons, belt: p.belt });
  }
  return place(seats);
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
