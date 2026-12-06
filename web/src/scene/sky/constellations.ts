// Which star sits at which vertex of each constellation. Pure; free of renderer code (the panel imports it).
import type { ConstellationDef } from '../../constellations/defs.js';
import type { SkyConstellation } from '../types.js';
import { wrapAz } from './project.js';

/**
 * The constellations placed in the sky. A vertex whose stock is not a star now takes the next reserve that is a
 * star and unused; with none left it has no star and the lines still meet there. A star sits at one vertex only,
 * across constellations too. Every constellation's own stocks are claimed first, in file order, and only then are
 * reserves handed out (in file order), so an earlier constellation's reserve never takes a later one's own star.
 */
export function seatConstellations(
  defs: ReadonlyArray<ConstellationDef>,
  stars: ReadonlyArray<{ id: string; symbol: string | null }>,
): SkyConstellation[] {
  const symbolOf = new Map(stars.map((s) => [s.id, s.symbol]));
  const taken = new Set<string>();
  const free = (id: string): boolean => symbolOf.has(id) && !taken.has(id);
  // Pass one: stocks that are still stars keep their own vertex, across every constellation.
  const own = defs.map((d) =>
    d.stars.map((id) => {
      if (!free(id)) return null;
      taken.add(id);
      return id;
    }),
  );
  // Pass two: vacant vertices take the next unused reserve that is a star.
  return defs.map((d, i): SkyConstellation => {
    let next = 0;
    const vertices = d.vertices.map((o, k) => {
      let star = own[i]![k]!;
      if (star === null) {
        while (next < d.reserves.length && !free(d.reserves[next]!)) next++;
        if (next < d.reserves.length) {
          star = d.reserves[next]!;
          taken.add(star);
          next++;
        }
      }
      return {
        dir: { az: wrapAz(d.centre.az + o.az), el: d.centre.el + o.el },
        star,
        ticker: star === null ? null : (symbolOf.get(star) ?? null),
      };
    });
    return { id: d.id, name: d.name, tribute: d.tribute, centre: { az: d.centre.az, el: d.centre.el }, vertices, lines: d.lines.map(([a, b]) => [a, b]) };
  });
}

/** The seated stars, in vertex order, without the empty vertices. */
export function memberIds(c: SkyConstellation): string[] {
  return c.vertices.flatMap((v) => (v.star === null ? [] : [v.star]));
}
