// What is under the pointer (visual direction 6 and 6.2). Places come from the same functions the renderer draws
// with (`planetOnScreen`, `moonPosition`, `piecePosition`), at the same scene time, so a pick lands on what is drawn.
import { SCENE } from './legend.js';
import { piecePosition } from './sky/belt.js';
import { launchpadSize } from './sky/launchpadIcon.js';
import { moonBehindGlobe, moonPosition } from './sky/moons.js';
import { planetOnScreen, project } from './sky/project.js';
import { outerRingRadius } from './sky/rings.js';
import { AT_REST, outermostOrbit, type Stance } from './sky/stance.js';
import type { Camera, Hit, NameTarget, SkyModel, SkyPlanet, Viewport } from './types.js';

/**
 * The long radius in css px of the outermost orbit of `p` as drawn now: null when the planet has no pieces and no
 * moons, or is behind the viewer. A drag that turns the system turns it by its sideways movement over this radius.
 */
export function systemRadius(p: SkyPlanet, cam: Camera, vp: Viewport): number | null {
  const rho = outermostOrbit(p);
  if (!(rho > 0)) return null;
  const at = planetOnScreen(p.place.dir, cam, vp);
  if (at === null) return null;
  const a = rho * p.place.radius * at.px;
  return a > 0 ? a : null;
}

/**
 * Whether the screen point (x, y) is inside the system of `p` (round-two design, 5; close-up round, 2): inside the
 * tilted ellipse of its outermost orbit grown outward along both axes by a margin, in the units `pick` reaches with:
 * the largest moon on that orbit plus `pickMoonPx` when it is a moon's, `pickPiecePx` when it is the belt's outer edge.
 * Null when the planet has no pieces and no moons, is behind the viewer, or the point is outside; else that orbit's
 * own long radius in css px (not grown).
 */
export function insideSystem(p: SkyPlanet, cam: Camera, vp: Viewport, x: number, y: number): { r: number } | null {
  const rho = outermostOrbit(p);
  if (!(rho > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const at = planetOnScreen(p.place.dir, cam, vp);
  if (at === null) return null;
  const a = rho * p.place.radius * at.px;
  const b = a * p.belt.squash;
  if (!(a > 0) || !(b > 0)) return null;
  // The margin: the largest moon on the outermost orbit, or the belt's edge, whichever that orbit is (both when equal).
  let moonR = -1;
  for (const m of p.moons) if (m.orbit === rho && m.radius > moonR) moonR = m.radius;
  const moonMargin = moonR >= 0 ? (moonR + SCENE.pickMoonPx) * at.px : 0;
  const pieceMargin = p.pieces.mints.length > 0 && p.belt.outer === rho ? SCENE.pickPiecePx * vp.scale : 0;
  const margin = Math.max(moonMargin, pieceMargin);
  const ga = a + (Number.isFinite(margin) ? margin : 0);
  const gb = b + (Number.isFinite(margin) ? margin : 0);
  const dx = x - at.x;
  const dy = y - at.y;
  const ct = Math.cos(p.belt.tilt);
  const st = Math.sin(p.belt.tilt);
  // Into the ellipse's own axes: along its long axis, and across it.
  const u = dx * ct + dy * st;
  const v = -dx * st + dy * ct;
  return (u / ga) ** 2 + (v / gb) ** 2 <= 1 ? { r: a } : null;
}

/**
 * A moon or belt piece of the selected planet under (x, y), nearest first, where its stance puts it; null when there is
 * none. The globe covers the far half: what the overlay draws under it is not found there (close-up round, 5).
 */
function onSelected(p: SkyPlanet, cam: Camera, vp: Viewport, x: number, y: number, timeSec: number, stance: Readonly<Stance>): Hit | null {
  const at = planetOnScreen(p.place.dir, cam, vp);
  if (at === null) return null;
  const unit = p.place.radius * at.px;
  const own = Number.isFinite(timeSec - stance.lag) ? timeSec - stance.lag : timeSec;
  const turn = Number.isFinite(stance.turn) ? stance.turn : 0;

  // The globe covers what is behind it: a moon whose centre is behind it is not found at all (close-up round, 5), and a
  // moon or piece of the far half is not found where the globe covers it.
  const onGlobe = Math.hypot(at.x - x, at.y - y) < p.place.radius * at.px;
  let moon: string | null = null;
  let best = Infinity;
  for (const m of p.moons) {
    const o = moonPosition(p.belt, m, own, turn);
    if (moonBehindGlobe(p, o) || (!o.near && onGlobe)) continue;
    const d = Math.hypot(at.x + o.x * unit - x, at.y + o.y * unit - y);
    if (d <= (m.radius + SCENE.pickMoonPx) * at.px && d < best) {
      best = d;
      moon = m.mint;
    }
  }
  if (moon !== null) return { kind: 'moon', companyId: p.id, mint: moon };

  const reach = SCENE.pickPiecePx * vp.scale;
  let piece = -1;
  best = Infinity;
  for (let i = 0; i < p.pieces.mints.length; i++) {
    const o = piecePosition(p.belt, p.pieces, i, own, turn);
    if (!o.near && onGlobe) continue;
    const d = Math.hypot(at.x + o.x * unit - x, at.y + o.y * unit - y);
    if (d <= reach && d < best) {
      best = d;
      piece = i;
    }
  }
  return piece < 0 ? null : { kind: 'body', companyId: p.id, mint: p.pieces.mints[piece]! };
}

/**
 * What is under the screen point (x, y), in this order: a moon of the selected planet (not one whose centre is behind
 * its globe, `moonBehindGlobe`, and not a far-half moon at a point the globe covers), an asteroid or dust piece of
 * the selected planet (the nearest within `pickPiecePx`), a planet (inside its outermost ring; the one drawn on top
 * when they overlap), a launchpad (inside its drawn box, sized as the overlay sizes it, and `pickStarPx` round it), a star (the nearest within `pickStarPx`), a name the
 * overlay drew (close-up round, 6: one of `names`, the boxes of the last frame, the first that holds the point: a
 * constellation's name gives the constellation, a ticker its star), a constellation (the nearest line within
 * `pickLinePx`; for a crowd, which has no lines, anywhere in the box round its vertices in view). Belts of other planets are not pickable. `timeSec` is
 * the time the renderer's last frame was drawn at, and `stance` the selected planet's (sky/stance.ts): its moons and
 * pieces are looked for at `timeSec - stance.lag`, turned by `stance.turn`, where the renderer drew them.
 */
export function pick(
  m: SkyModel,
  cam: Camera,
  vp: Viewport,
  x: number,
  y: number,
  selectedPlanet: string | null,
  timeSec: number,
  stance: Readonly<Stance> = AT_REST,
  names?: ReadonlyArray<NameTarget>,
): Hit | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const time = Number.isFinite(timeSec) ? timeSec : 0;
  const selected = selectedPlanet === null ? undefined : m.planets.find((p) => p.id === selectedPlanet);
  if (selected !== undefined) {
    const hit = onSelected(selected, cam, vp, x, y, time, stance);
    if (hit !== null) return hit;
  }

  // Planets are drawn smallest first, so the last one that holds the point is the one on top.
  for (let i = m.planets.length - 1; i >= 0; i--) {
    const p = m.planets[i]!;
    const at = planetOnScreen(p.place.dir, cam, vp);
    if (at !== null && Math.hypot(at.x - x, at.y - y) <= outerRingRadius(p) * at.px) return { kind: 'planet', id: p.id };
  }

  for (const f of m.factories) {
    const at = planetOnScreen(f.dir, cam, vp);
    if (at === null) continue;
    const reach = launchpadSize(at.px) / 2 + SCENE.pickStarPx * vp.scale;
    if (Math.abs(at.x - x) <= reach && Math.abs(at.y - y) <= reach) return { kind: 'launchpad', dex: f.dex };
  }

  let star: string | null = null;
  let best = SCENE.pickStarPx * vp.scale;
  for (const s of m.stars) {
    const at = project(s.dir, cam, vp);
    if (at === null) continue;
    const d = Math.hypot(at.x - x, at.y - y);
    if (d <= best) {
      best = d;
      star = s.id;
    }
  }
  if (star !== null) return { kind: 'star', id: star };

  // A name drawn last frame: in its box, edges included.
  if (names !== undefined) {
    for (const n of names) {
      if (x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) return n.kind === 'star' ? { kind: 'star', id: n.id } : { kind: 'constellation', id: n.id };
    }
  }

  // The nearest line of a constellation within `pickLinePx`; a line with an end behind the viewer is not drawn and
  // not picked.
  let shape: string | null = null;
  best = SCENE.pickLinePx * vp.scale;
  for (const c of m.constellations) {
    for (const [i, j] of c.lines) {
      const a = project(c.vertices[i]!.dir, cam, vp);
      const b = project(c.vertices[j]!.dir, cam, vp);
      if (a === null || b === null) continue;
      const d = toSegment(x, y, a.x, a.y, b.x, b.y);
      if (d <= best) {
        best = d;
        shape = c.id;
      }
    }
  }
  if (shape !== null) return { kind: 'constellation', id: shape };

  // A crowd (more than `tickerCrowd` vertices) has no lines to pick it by: the box round its vertices in view is it.
  for (const c of m.constellations) {
    if (c.vertices.length <= SCENE.tickerCrowd) continue;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const v of c.vertices) {
      const at = project(v.dir, cam, vp);
      if (at === null) continue;
      x0 = Math.min(x0, at.x);
      x1 = Math.max(x1, at.x);
      y0 = Math.min(y0, at.y);
      y1 = Math.max(y1, at.y);
    }
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return { kind: 'constellation', id: c.id };
  }
  return null;
}

/** The distance from (x, y) to the segment from (ax, ay) to (bx, by). */
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
}
