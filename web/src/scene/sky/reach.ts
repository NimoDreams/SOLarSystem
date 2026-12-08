// Where two planets' systems overlap, the one that reaches less far is kept whole and the wider one's orbit lines stop
// at its edge (orbit cut and cap design, "Cut"). This is the geometry of it: which system gives way to which, and a
// kept system's edge on screen as an ellipse. Pure, camera-independent in its order, and free of allocation per call
// (beyond growing `out` when it is short), so the overlay can use it every frame.
import type { SkyPlanet } from '../types.js';
import { outermostOrbit } from './stance.js';

/** A planet's reach in scene units: outermostOrbit(p) * p.place.radius. Camera-independent. 0: no system. */
export function systemReach(p: Pick<SkyPlanet, 'belt' | 'pieces' | 'moons' | 'place'>): number {
  const reach = outermostOrbit(p) * p.place.radius;
  return Number.isFinite(reach) && reach > 0 ? reach : 0;
}

/**
 * Negative when planet `p` gives way before `q`: by reach, widest first; equal reaches by heat rank, unranked first,
 * then the larger rank number first; then by id, descending. Ids are unique, so this is a strict total order.
 */
function givesWayFirst(p: SkyPlanet, q: SkyPlanet): number {
  const rp = systemReach(p);
  const rq = systemReach(q);
  if (rp !== rq) return rp > rq ? -1 : 1;
  const hp = p.heatRank;
  const hq = q.heatRank;
  if (hp !== hq) {
    if (hp === null) return -1;
    if (hq === null) return 1;
    return hp > hq ? -1 : 1;
  }
  return p.id > q.id ? -1 : p.id < q.id ? 1 : 0;
}

/**
 * Indices of `planets`, the system that gives way most first and the one kept whole last: by reach, widest first;
 * equal reaches by heat rank, unranked first, then the larger rank number first; then by id, descending.
 * Planet i gives way to planet j exactly when j comes after i here and systemReach(j) > 0.
 * Written into `out` (grown if short) and returned; no other allocation.
 */
export function cutOrder(planets: ReadonlyArray<SkyPlanet>, out?: Int32Array): Int32Array {
  const n = planets.length;
  const order = out !== undefined && out.length >= n ? out : new Int32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  // Insertion sort: the sky has tens of planets.
  for (let i = 1; i < n; i++) {
    const k = order[i]!;
    const pk = planets[k]!;
    let j = i - 1;
    while (j >= 0 && givesWayFirst(pk, planets[order[j]!]!) < 0) {
      order[j + 1] = order[j]!;
      j--;
    }
    order[j + 1] = k;
  }
  return order;
}

/** A kept system's edge on screen: its outermost orbit, tilted and squashed, grown by `margin` css px all round. */
export interface SystemEdge {
  x: number;
  y: number;
  a: number;
  b: number;
  tilt: number;
}

/**
 * The edge of `p`'s system drawn at (`x`, `y`) with `px` css px per scene unit, written into `into`; null when its reach
 * is 0 (it has no system to keep whole).
 */
export function systemEdge(p: SkyPlanet, x: number, y: number, px: number, margin: number, into: SystemEdge): SystemEdge | null {
  const reach = systemReach(p);
  if (reach === 0) return null;
  const r = reach * px;
  into.x = x;
  into.y = y;
  into.a = r + margin;
  into.b = r * p.belt.squash + margin;
  into.tilt = p.belt.tilt;
  return into;
}

/** Whether (`x`, `y`) lies inside the edge `e` (on it counts as inside). An edge with no width holds nothing. */
export function insideEdge(e: Readonly<SystemEdge>, x: number, y: number): boolean {
  if (!(e.a > 0 && e.b > 0)) return false;
  const dx = x - e.x;
  const dy = y - e.y;
  const c = Math.cos(e.tilt);
  const s = Math.sin(e.tilt);
  // Into the ellipse's own axes: turned back by its tilt.
  const u = (dx * c + dy * s) / e.a;
  const v = (dy * c - dx * s) / e.b;
  return u * u + v * v <= 1;
}
