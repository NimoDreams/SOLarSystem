// What is under the pointer (visual direction 6 and 6.2). Places come from the same functions the renderer draws
// with (`planetOnScreen`, `moonPosition`, `piecePosition`), at the same scene time, so a pick lands on what is drawn.
import { SCENE } from './legend.js';
import { piecePosition } from './sky/belt.js';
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
 * when they overlap), a star (the nearest within `pickStarPx`). Belts of other planets are not pickable. `timeSec` is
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
  return star === null ? null : { kind: 'star', id: star };
}
