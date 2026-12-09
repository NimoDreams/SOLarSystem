// The whole sky from one snapshot of the data: planets with their rings, belts and moons, the stars and the
// factories. Pure: no drawing, no clock but the one passed in.
import type { CoinView, CompanyView } from '../../data/merge.js';
import type { ConstellationDef } from '../../constellations/defs.js';
import { issuerColour, orderIssuers, otherIssuerOrder } from '../../table/issuers.js';
import { SCENE } from '../legend.js';
import { PALETTE, paletteColour } from '../palette.js';
import type { Dir, SkyModel, SkyPlanet, SkyStar } from '../types.js';
import { buildPieces, beltShape } from './belt.js';
import { seatConstellations } from './constellations.js';
import { GREY, planetColours } from './colour.js';
import { factoryDirs, layoutPlanets, starDir, type PlanetPlace, type SystemIn } from './layout.js';
import { sceneLabel } from './labels.js';
import { buildMoons, moonRadius } from './moons.js';
import { issuerNote, issuerRing, reseatIssuerRing } from './rings.js';

/** A star without market data (visual direction 5.6). */
export const UNLIT_STAR = PALETTE['--star-unlit'];

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A body's tier code for a moon. */
const TIER_MOON = 0;

/** How big a lit star is, 0..1: market cap on a log scale; a missing cap gives the smallest. */
function starScale(cap: number | null): number {
  if (cap === null || !Number.isFinite(cap) || cap <= 0) return 0;
  const lo = Math.log10(SCENE.starCapMinUsd);
  const k = (Math.log10(cap) - lo) / (Math.log10(SCENE.starCapMaxUsd) - lo);
  return Math.min(1, Math.max(0, k));
}

/** Planets smallest first, as the globes are drawn; equal sizes by id. */
const bySize = (a: SkyPlanet, b: SkyPlanet): number => a.place.radius - b.place.radius || byId(a.id, b.id);

const samePlace = (a: PlanetPlace, b: PlanetPlace): boolean => a.radius === b.radius && a.slot === b.slot && a.dir.az === b.dir.az && a.dir.el === b.dir.el;

/**
 * A planet at another place and size: what its size shapes (its issuer ring, its belt's extent, its moons' sizes)
 * is worked out again for the new radius, exactly as `buildSky` works it out; everything else is the planet's own.
 * The place it has gives the planet itself.
 */
export function seatPlanet(p: SkyPlanet, place: PlanetPlace): SkyPlanet {
  if (samePlace(place, p.place)) return p;
  return {
    ...p,
    place,
    rings: p.rings.map((r) => ({ colour: r.colour, issuer: r.issuer, ...reseatIssuerRing(r, p.place.radius, place.radius) })),
    belt: beltShape(p.id, place.radius),
    moons: p.moons.map((m) => ({ ...m, radius: moonRadius(m.share, place.radius) })),
  };
}

/**
 * The model's planets at the places given for them (a planet with none keeps its own), smallest first. Its stars,
 * factories and everything else are the model's. The same places give the model itself.
 */
export function seatModel(m: SkyModel, places: ReadonlyMap<string, PlanetPlace>): SkyModel {
  let moved = false;
  const planets = m.planets.map((p) => {
    const place = places.get(p.id);
    const seated = place === undefined ? p : seatPlanet(p, place);
    if (seated !== p) moved = true;
    return seated;
  });
  if (!moved) return m;
  planets.sort(bySize);
  return { ...m, planets };
}

/** What the layout needs of each of the model's planets' systems: its count of moons and whether its belt has pieces. */
export function systemsOf(m: SkyModel): SystemIn[] {
  return m.planets.map((p) => ({ id: p.id, moons: p.moons.length, belt: p.pieces.mints.length > 0 }));
}

export function buildSky(i: {
  companies: ReadonlyArray<CompanyView>;
  moons: ReadonlyArray<CoinView>;
  nowSec: number;
  constellations?: ReadonlyArray<ConstellationDef>;
}): SkyModel {
  const others = otherIssuerOrder(i.companies);
  const colourOf = (issuer: { id: string; name: string | null }): string => paletteColour(issuerColour(issuer, others.get(issuer.id) ?? -1));

  // Rows by company: they name a planet's moon bodies, and are drawn only through a body.
  const moonsOf = new Map<string, CoinView[]>();
  for (const m of i.moons) {
    const list = moonsOf.get(m.companyId);
    if (list === undefined) moonsOf.set(m.companyId, [m]);
    else list.push(m);
  }

  const planetViews = i.companies.filter((c) => c.kind === 'planet');
  // A planet's belt pieces and its count of moons tell the layout how much room its system needs.
  const piecesOf = new Map(planetViews.map((c) => [c.id, buildPieces(c.planet?.bodies ?? [], i.nowSec)]));
  const places = layoutPlanets(
    planetViews.map((c) => ({
      id: c.id,
      weight: c.weight,
      heatRank: c.heatRank,
      moons: (c.planet?.bodies ?? []).filter((b) => b[1] === TIER_MOON).length,
      belt: piecesOf.get(c.id)!.mints.length > 0,
    })),
  );
  const planets = planetViews.map((c): SkyPlanet => {
    const place = places.get(c.id)!;
    const issuers = orderIssuers(c.issuers, others);
    const ring = issuerRing(place.radius, issuers.length);
    const colours = c.unlisted ? { ...GREY } : planetColours(c.id);
    const bodies = c.planet?.bodies ?? [];
    return {
      id: c.id,
      ticker: c.symbol,
      name: c.name,
      unlisted: c.unlisted,
      heatRank: c.heatRank,
      surging: c.surging,
      place,
      body: colours.body,
      dark: colours.dark,
      // One ring in ink however many issuers; the selected planet's note names them (round-two design, 2).
      rings: ring === null ? [] : [{ colour: PALETTE['--ink'], issuer: issuerNote(issuers.map((iss) => sceneLabel(iss.name))), ...ring }],
      bodies: bodies.length,
      belt: beltShape(c.id, place.radius),
      pieces: piecesOf.get(c.id)!,
      moons: buildMoons(bodies, moonsOf.get(c.id) ?? [], place.radius),
    };
  });
  planets.sort(bySize);

  const starViews = i.companies.filter((c) => c.kind === 'star');
  const constellations = seatConstellations(i.constellations ?? [], starViews.map((c) => ({ id: c.id, symbol: c.symbol })));
  // A star seated at a vertex is drawn there and nowhere else.
  const vertexDir = new Map<string, Dir>();
  for (const c of constellations) for (const v of c.vertices) if (v.star !== null) vertexDir.set(v.star, v.dir);

  const stars = starViews.map((c): SkyStar => {
    const at = vertexDir.get(c.id);
    const dir = at ?? starDir(c.id);
    const lit = c.marketCapUsd !== null || c.priceUsd !== null;
    if (at !== undefined) return { id: c.id, ticker: c.symbol, dir, colour: PALETTE['--gold'], lit, core: SCENE.vertexCore, glow: SCENE.vertexGlow, vertex: true };
    if (!lit) return { id: c.id, ticker: c.symbol, dir, colour: UNLIT_STAR, lit, core: SCENE.starCoreMin, glow: 0, vertex: false };
    const s = starScale(c.marketCapUsd);
    const first = orderIssuers(c.issuers, others)[0];
    return {
      id: c.id,
      ticker: c.symbol,
      dir,
      colour: first === undefined ? paletteColour('--issuer-unknown') : colourOf(first),
      lit,
      core: SCENE.starCoreMin + (SCENE.starCoreMax - SCENE.starCoreMin) * s,
      glow: SCENE.starGlowMin + (SCENE.starGlowMax - SCENE.starGlowMin) * s,
      vertex: false,
    };
  });

  return { planets, stars, constellations, factories: factoryDirs() };
}
