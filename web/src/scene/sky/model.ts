// The whole sky from one snapshot of the data: planets with their rings, belts and moons, the stars and the
// factories. Pure: no drawing, no clock but the one passed in.
import type { CoinView, CompanyView } from '../../data/merge.js';
import { issuerColour, orderIssuers, otherIssuerOrder } from '../../table/issuers.js';
import { SCENE } from '../legend.js';
import { PALETTE, paletteColour } from '../palette.js';
import type { SkyModel, SkyPlanet, SkyStar } from '../types.js';
import { buildPieces, beltShape } from './belt.js';
import { GREY, planetColours } from './colour.js';
import { factoryDirs, layoutPlanets, starDir } from './layout.js';
import { buildMoons } from './moons.js';
import { issuerRings } from './rings.js';

/** A star without market data (visual direction 5.6). */
export const UNLIT_STAR = PALETTE['--star-unlit'];

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** How big a lit star is, 0..1: market cap on a log scale; a missing cap gives the smallest. */
function starScale(cap: number | null): number {
  if (cap === null || !Number.isFinite(cap) || cap <= 0) return 0;
  const lo = Math.log10(SCENE.starCapMinUsd);
  const k = (Math.log10(cap) - lo) / (Math.log10(SCENE.starCapMaxUsd) - lo);
  return Math.min(1, Math.max(0, k));
}

export function buildSky(i: { companies: ReadonlyArray<CompanyView>; moons: ReadonlyArray<CoinView>; nowSec: number }): SkyModel {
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
  const places = layoutPlanets(planetViews.map((c) => ({ id: c.id, weight: c.weight, heatRank: c.heatRank })));
  const planets = planetViews.map((c): SkyPlanet => {
    const place = places.get(c.id)!;
    const issuers = orderIssuers(c.issuers, others);
    const geometry = issuerRings(place.radius, issuers.length);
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
      rings: issuers.map((iss, k) => ({ colour: colourOf(iss), issuer: iss.name, ...geometry[k]! })),
      bodies: bodies.length,
      belt: beltShape(c.id, place.radius),
      pieces: buildPieces(bodies, i.nowSec),
      moons: buildMoons(bodies, moonsOf.get(c.id) ?? [], place.radius),
    };
  });
  planets.sort((a, b) => a.place.radius - b.place.radius || byId(a.id, b.id));

  const stars = i.companies
    .filter((c) => c.kind === 'star')
    .map((c): SkyStar => {
      const dir = starDir(c.id);
      const lit = c.marketCapUsd !== null || c.priceUsd !== null;
      if (!lit) return { id: c.id, ticker: c.symbol, dir, colour: UNLIT_STAR, lit, core: SCENE.starCoreMin, glow: 0 };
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
      };
    });

  return { planets, stars, factories: factoryDirs() };
}
