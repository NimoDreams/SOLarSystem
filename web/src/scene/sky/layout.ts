import { FACTORIES } from '@solarsystem/shared';
import { SCENE } from '../legend.js';
import type { Dir } from '../types.js';
import { beltShape } from './belt.js';
import { hash01 } from './hash.js';
import { labelDrop } from './labelMetrics.js';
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

/**
 * A planet's box on the sky, in degrees: its centre, half width, half height, and how far it reaches below its centre
 * when it is the upper of two planets tested (its box's bottom or its label's, whichever is lower).
 */
interface Placed {
  az: number;
  el: number;
  hw: number;
  hh: number;
  drop: number;
}

/** The clear space kept between two systems' boxes, in degrees at the landing zoom. */
const GAP = angle(SCENE.systemGap);

/** The turns a drift is tested at, as shares of SCENE.rowDriftTurnDeg, with their cosines and sines. */
const TURNS = [-1, -0.5, 0, 0.5, 1].map((k) => {
  const t = k * SCENE.rowDriftTurnDeg * RAD;
  return { cos: Math.cos(t), sin: Math.sin(t) };
});

/**
 * Whether two boxes are clear of each other by the gap: the offset between their centres (sideways the shortest way
 * round, times the cosine at whichever is further from eye level), turned by each of TURNS, is in every case at least
 * the two half widths plus the gap sideways or, up and down, the upper planet's drop (the higher in elevation; at equal
 * heights its half height) plus the lower's half height plus the gap. The same whichever is given first.
 */
function clearOf(a: Placed, b: Placed): boolean {
  const dy = a.el - b.el;
  const w = a.hw + b.hw + GAP;
  const h = (dy > 0 ? a.drop + b.hh : dy < 0 ? a.hh + b.drop : a.hh + b.hh) + GAP;
  const dx = wrapAz(a.az - b.az) * Math.cos(Math.max(Math.abs(a.el), Math.abs(b.el)) * RAD);
  // Turning keeps the length: an offset longer than the corner of the clear box is clear at every turn.
  if (dx * dx + dy * dy > (w * w + h * h) * (1 + 1e-9)) return true;
  for (const t of TURNS) {
    const x = dx * t.cos - dy * t.sin;
    const y = dx * t.sin + dy * t.cos;
    if (Math.abs(x) < w && Math.abs(y) < h) return false;
  }
  return true;
}

/** Places seats in their rows by slot: see `layoutPlanets`. */
function place(seats: ReadonlyArray<Seat>): Map<string, PlanetPlace> {
  const out = new Map<string, PlanetPlace>();
  const rows = SCENE.rowElevationsDeg.length;
  const bySlot = [...seats].sort((a, b) => a.slot - b.slot);
  const byRow: Seat[][] = Array.from({ length: rows }, () => []);
  for (const s of bySlot) byRow[s.slot % rows]!.push(s);
  // Each planet's box and how far it reaches down with its label, once, as angles at the landing zoom.
  const boxes = new Map<string, { hw: number; hh: number; drop: number }>();
  for (const s of bySlot) {
    const b = systemBox(s.id, s.radius, s.moons, s.belt);
    const hh = angle(b.halfHeight);
    boxes.set(s.id, { hw: angle(b.halfWidth), hh, drop: Math.max(hh, angle(labelDrop(s.id, s.radius))) });
  }
  // Every planet's home: its place along its row, at the row's height.
  const homes = new Map<string, Placed>();

  byRow.forEach((inRow, row) => {
    if (inRow.length === 0) return;
    const rowEl = SCENE.rowElevationsDeg[row]!;
    // A claim is the box's width plus the gap, as an azimuth at the furthest from eye level a planet of this row can
    // drift, where an azimuth is narrowest on the sky: so the claim is never too small.
    const cos = Math.cos((Math.abs(rowEl) + SCENE.rowDriftDeg) * RAD);
    let claims = inRow.map((s) => (2 * boxes.get(s.id)!.hw + GAP) / cos);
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
      const az = wrapAz(start + base + azNudge);
      const b = boxes.get(s.id)!;
      homes.set(s.id, { az, el: rowEl, hw: b.hw, hh: b.hh, drop: b.drop });
      out.set(s.id, { dir: { az, el: rowEl }, radius: s.radius, slot: s.slot });
    });
  });

  // Up and down: in slot order, each planet drifts towards its wish, trying the whole of it and then nine tenths and so
  // on down to a tenth, and takes the first place clear of every planet of the other rows, both at its home and where
  // it was placed; failing that, its home. Planets of its own row need no test: their claims keep them apart sideways.
  // The tried place is never a home, so the upper planet of every pair tested reaches down to its label's bottom; two
  // homes are never tested. A tried place keeps its box below the constellations' lowest point and its label (or its
  // box, where that reaches lower) above the launchpads.
  const top = SCENE.rowDriftTopDeg;
  const bottom = SCENE.factoryElevationDeg + 2;
  // No place within the bounds is further from eye level than this, so an azimuth is never narrower on the sky.
  const cosLeast = Math.cos(Math.max(Math.abs(top), Math.abs(bottom)) * RAD);
  const clear = (tried: Placed, near: ReadonlyArray<Placed>): boolean => {
    if (tried.el + tried.hh > top || tried.el - tried.drop < bottom) return false;
    return near.every((o) => clearOf(tried, o));
  };
  const rowOf = bySlot.map((s) => s.slot % rows);
  const home = bySlot.map((s) => homes.get(s.id)!);
  const placed: Placed[] = [];
  bySlot.forEach((s, i) => {
    const mine = home[i]!;
    // The other rows' planets near enough in azimuth to matter at any height this planet tries, at home and where
    // placed: one further sideways than the clear box's corner (the taller of its two, whichever planet is the upper),
    // even where an azimuth is narrowest, is clear at every turn.
    const near: Placed[] = [];
    for (let j = 0; j < home.length; j++) {
      if (rowOf[j] === rowOf[i]) continue;
      const theirs = home[j]!;
      const w = mine.hw + theirs.hw + GAP;
      const h = Math.max(mine.drop + theirs.hh, mine.hh + theirs.drop) + GAP;
      if (Math.abs(wrapAz(mine.az - theirs.az)) * cosLeast > 1.01 * Math.sqrt(w * w + h * h)) continue;
      near.push(theirs);
      if (j < i && placed[j] !== theirs) near.push(placed[j]!);
    }
    const wish = (2 * hash01(s.id, 'row-el') - 1) * SCENE.rowDriftDeg;
    let at = mine;
    for (let k = 10; k >= 1; k--) {
      const tried = { ...mine, el: mine.el + wish * (k / 10) };
      if (clear(tried, near)) {
        at = tried;
        break;
      }
    }
    placed.push(at);
    out.set(s.id, { ...out.get(s.id)!, dir: { az: at.az, el: at.el } });
  });
  return out;
}

/**
 * Places planets in the band's four loose rows. Ranked planets by heat rank, then the rest by id: that order is the
 * slot. Slots are dealt to the rows in turn (middle, upper, lower, lowest), so the hottest planets sit together in
 * front of the viewer and every row runs round the whole circle. Within a row the first planet sits at the row's
 * start, the next to its right, the next to its left, and so on outward. Each claims the azimuth its system's box
 * (`systemBox`) and SCENE.systemGap take up at the furthest its row's planets can drift from eye level; what is
 * left of the circle is shared out in proportion to (radius * arcPerRadius + arcBase) times a multiple from its id
 * (rowShareMin to rowShareMin + rowShareRange, so the gaps along a row are uneven), and each sits in the middle of
 * its claim and share (a row whose claims exceed the circle is scaled to fit, sharing nothing). The upper and lowest
 * rows start a share of their average arc to the right of the middle row's, the lower to the left, so nothing stacks
 * in columns. Each planet is then nudged sideways by a fixed amount from its id, never more than half its share: that,
 * at its row's height, is its home. Up and down, in slot order, each drifts from its home towards a wish from its id
 * (up to SCENE.rowDriftDeg above or below), as far as it can in tenths of the wish while its box stays below the
 * constellations, its label and box stay above the launchpads, and its box stays clear, by the gap and with the offset turned up to SCENE.rowDriftTurnDeg
 * either way, of every planet of the other rows at its home and where it was placed (the upper of the two reaching
 * down to the bottom of its label, `labelDrop`, where that is below its box); else it stays home. So no two
 * systems come closer than the gap unless a row is scaled: the rows are far enough apart for two homes
 * (SCENE.rowElevationsDeg), and a drift is only ever into sky left empty. The hottest keeps azimuth 0 exactly.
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
