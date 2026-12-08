// Small hand-made sky models for the picking and controller tests.
import { PALETTE } from '../../src/scene/palette.js';
import { beltShape } from '../../src/scene/sky/belt.js';
import type { BeltPieces, Dir, SkyConstellation, SkyModel, SkyMoon, SkyPlanet, SkyStar } from '../../src/scene/types.js';

/** Belt pieces at the given places across the belt (t) and phases, each 2 px, asteroids. */
export function pieces(list: Array<{ mint: string; t: number; phase: number }>): BeltPieces {
  return {
    mints: list.map((p) => p.mint),
    t: Float32Array.from(list.map((p) => p.t)),
    phase: Float32Array.from(list.map((p) => p.phase)),
    size: Float32Array.from(list.map(() => 2)),
    alpha: Float32Array.from(list.map(() => 1)),
    kind: Uint8Array.from(list.map(() => 1)),
    glow: Uint8Array.from(list.map(() => 0)),
  };
}

export function moon(mint: string, orbit: number, phase: number, o: Partial<SkyMoon> = {}): SkyMoon {
  return { mint, name: null, orbit, radius: 4, share: 0, speed: 0.1, phase, ...o };
}

export function planet(id: string, dir: Dir, radius: number, o: Partial<SkyPlanet> = {}): SkyPlanet {
  return {
    id,
    ticker: id.toUpperCase(),
    name: null,
    unlisted: false,
    heatRank: 1,
    surging: false,
    place: { dir, radius, slot: 0 },
    body: '#888888',
    dark: '#444444',
    rings: [{ colour: PALETTE['--ink'], issuer: 'Issued by xStocks', radius: radius + 5, width: 2 }],
    bodies: 0,
    belt: { ...beltShape(id, radius), tilt: 0, squash: 0.4 },
    pieces: pieces([]),
    moons: [],
    ...o,
  };
}

export function star(id: string, dir: Dir): SkyStar {
  return { id, ticker: id.toUpperCase(), dir, colour: '#ffffff', lit: true, core: 1, glow: 4, vertex: false };
}

export function model(planets: SkyPlanet[], stars: SkyStar[] = [], constellations: SkyConstellation[] = []): SkyModel {
  // Smallest first, as buildSky orders them.
  return { planets: [...planets].sort((a, b) => a.place.radius - b.place.radius), stars, constellations, factories: [] };
}

/** A seated constellation: vertices at the centre plus each offset, the stars given seated in order (null: empty). */
export function constellation(
  id: string,
  centre: Dir,
  offsets: Dir[],
  lines: Array<[number, number]>,
  stars: Array<string | null>,
): SkyConstellation {
  return {
    id,
    name: id.charAt(0).toUpperCase() + id.slice(1),
    tribute: `${id} tribute`,
    centre,
    vertices: offsets.map((o, k) => ({ dir: { az: centre.az + o.az, el: centre.el + o.el }, star: stars[k] ?? null, ticker: stars[k]?.toUpperCase() ?? null })),
    lines,
  };
}
