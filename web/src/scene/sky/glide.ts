// The re-rank glide (visual direction 2.4): planets move from the places they had to the places a new layout gives
// them, straight in elevation and the shorter way round in azimuth, their sizes in proportion. Pure: no clock.
import type { SkyModel, SkyPlanet } from '../types.js';
import type { PlanetPlace } from './layout.js';
import { wrapAz } from './project.js';

/** Slow out of the start and into the end: 0 at 0, half at a half, 1 at 1. Outside 0..1 it holds the nearer end. */
export function easeInOut(t: number): number {
  const u = t > 1 ? 1 : t > 0 ? t : 0;
  return (1 - Math.cos(Math.PI * u)) / 2;
}

/** Every planet's place in a model, by id. */
export function placesOf(m: SkyModel): Map<string, PlanetPlace> {
  return new Map(m.planets.map((p) => [p.id, p.place]));
}

const samePlace = (a: PlanetPlace, b: PlanetPlace): boolean => a.radius === b.radius && a.slot === b.slot && a.dir.az === b.dir.az && a.dir.el === b.dir.el;

/** True when the model has exactly these planets, each at exactly this place and size: no re-rank to show. */
export function samePlaces(places: ReadonlyMap<string, PlanetPlace>, m: SkyModel): boolean {
  if (places.size !== m.planets.length) return false;
  for (const p of m.planets) {
    const q = places.get(p.id);
    if (q === undefined || !samePlace(q, p.place)) return false;
  }
  return true;
}

/** True when the model has exactly these planets, each in the same slot at the same size (wherever it is placed). */
export function sameSeats(places: ReadonlyMap<string, PlanetPlace>, m: SkyModel): boolean {
  if (places.size !== m.planets.length) return false;
  for (const p of m.planets) {
    const q = places.get(p.id);
    if (q === undefined || q.slot !== p.place.slot || q.radius !== p.place.radius) return false;
  }
  return true;
}

/** True when two layouts have exactly the same planets, each at exactly the same place and size. */
export function sameLayout(a: ReadonlyMap<string, PlanetPlace>, b: ReadonlyMap<string, PlanetPlace>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, p] of a) {
    const q = b.get(id);
    if (q === undefined || !samePlace(p, q)) return false;
  }
  return true;
}

/** Where a gliding planet is, `k` (already eased) of the way: written into `out`, which is returned. */
export function blendInto(out: { az: number; el: number; radius: number }, from: PlanetPlace, to: PlanetPlace, k: number): { az: number; el: number; radius: number } {
  out.az = wrapAz(from.dir.az + wrapAz(to.dir.az - from.dir.az) * k);
  out.el = from.dir.el + (to.dir.el - from.dir.el) * k;
  out.radius = from.radius + (to.radius - from.radius) * k;
  return out;
}

/** The place a gliding planet has, `k` of the way. Its slot is the one it is going to. */
export function blendPlace(from: PlanetPlace, to: PlanetPlace, k: number): PlanetPlace {
  const b = blendInto({ az: 0, el: 0, radius: 0 }, from, to, k);
  return { dir: { az: b.az, el: b.el }, radius: b.radius, slot: to.slot };
}

/**
 * A planet drawn at another place and at another size, as the renderer draws it mid-glide: its picture is the one
 * it has, scaled, so its rings and moons grow in proportion (its belt is measured in planet radii already).
 */
export function scalePlanet(p: SkyPlanet, place: PlanetPlace): SkyPlanet {
  const s = p.place.radius > 0 ? place.radius / p.place.radius : 1;
  return {
    ...p,
    place,
    rings: p.rings.map((r) => ({ ...r, radius: r.radius * s, width: r.width * s })),
    moons: p.moons.map((m) => ({ ...m, radius: m.radius * s })),
  };
}
