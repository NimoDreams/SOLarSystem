// What is under the pointer (visual direction 6 and 6.2). Places come from the same functions the renderer draws
// with (`planetOnScreen`, `moonPosition`, `piecePosition`), at the same scene time, so a pick lands on what is drawn.
import { SCENE } from './legend.js';
import { piecePosition } from './sky/belt.js';
import { launchpadSize } from './sky/launchpadIcon.js';
import { moonPosition } from './sky/moons.js';
import { planetOnScreen, project } from './sky/project.js';
import { outerRingRadius } from './sky/rings.js';
import type { Camera, Hit, SkyModel, SkyPlanet, Viewport } from './types.js';

/** A moon or belt piece of the selected planet under (x, y), nearest first; null when there is none. */
function onSelected(p: SkyPlanet, cam: Camera, vp: Viewport, x: number, y: number, timeSec: number): Hit | null {
  const at = planetOnScreen(p.place.dir, cam, vp);
  if (at === null) return null;
  const unit = p.place.radius * at.px;

  let moon: string | null = null;
  let best = Infinity;
  for (const m of p.moons) {
    const o = moonPosition(p.belt, m, timeSec);
    const d = Math.hypot(at.x + o.x * unit - x, at.y + o.y * unit - y);
    if (d <= (m.radius + SCENE.pickMoonPx) * at.px && d < best) {
      best = d;
      moon = m.mint;
    }
  }
  if (moon !== null) return { kind: 'moon', companyId: p.id, mint: moon };

  // A piece of the far half is hidden where the globe covers it.
  const onGlobe = Math.hypot(at.x - x, at.y - y) < p.place.radius * at.px;
  const reach = SCENE.pickPiecePx * vp.scale;
  let piece = -1;
  best = Infinity;
  for (let i = 0; i < p.pieces.mints.length; i++) {
    const o = piecePosition(p.belt, p.pieces, i, timeSec);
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
 * What is under the screen point (x, y), in this order: a moon of the selected planet, an asteroid or dust piece of
 * the selected planet (the nearest within `pickPiecePx`), a planet (inside its outermost ring; the one drawn on top
 * when they overlap), a launchpad (inside its drawn box, sized as the overlay sizes it, and `pickStarPx` round it), a star (the nearest within `pickStarPx`), a constellation (the nearest line within
 * `pickLinePx`). Belts of other planets are not pickable. `timeSec` is
 * the time the renderer's last frame was drawn at.
 */
export function pick(m: SkyModel, cam: Camera, vp: Viewport, x: number, y: number, selectedPlanet: string | null, timeSec: number): Hit | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const time = Number.isFinite(timeSec) ? timeSec : 0;
  const selected = selectedPlanet === null ? undefined : m.planets.find((p) => p.id === selectedPlanet);
  if (selected !== undefined) {
    const hit = onSelected(selected, cam, vp, x, y, time);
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

  // The nearest line of a constellation within `pickLinePx`; a line with an end behind the viewer is not drawn and
  // not picked. The name label is not a target.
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
  return shape === null ? null : { kind: 'constellation', id: shape };
}

/** The distance from (x, y) to the segment from (ax, ay) to (bx, by). */
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
}
