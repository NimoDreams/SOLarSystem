import { buildRules, keys, type CompanyEntry, type SystemFile } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { coinKey, coinViews, companyViews, type CoinView, type CompanyView } from '../../src/data/merge.js';
import { readMeta, readMoons, readSystem } from '../../src/data/validate.js';
import { CONSTELLATIONS, type ConstellationDef } from '../../src/constellations/defs.js';
import { SCENE } from '../../src/scene/legend.js';
import { PALETTE } from '../../src/scene/palette.js';
import { shines } from '../../src/scene/render/stars.js';
import { planetColours } from '../../src/scene/sky/colour.js';
import { factoryDirs, layoutPlanets, starDir, type SystemIn } from '../../src/scene/sky/layout.js';
import { beltShape } from '../../src/scene/sky/belt.js';
import { buildSky, seatModel, seatPlanet, systemsOf } from '../../src/scene/sky/model.js';
import { moonRadius } from '../../src/scene/sky/moons.js';
import { issuerRing } from '../../src/scene/sky/rings.js';
import { company, planetEntry, system } from '../data-fixtures.js';
import { sampleFiles } from '../data-fixtures.js';

const NOW = 1_800_000_000;

/** Views of hand-made companies, as the store makes them. */
function views(companies: CompanyEntry[]): CompanyView[] {
  return companyViews(system(companies) as SystemFile, buildRules());
}

const star = (id: string, o: Partial<CompanyEntry> = {}): CompanyEntry => {
  const c = company({ id, ...o });
  delete c.planet;
  return { ...c, kind: 'star' };
};

describe('buildSky', () => {
  it('builds a model from the sample snapshot', () => {
    const files = sampleFiles();
    const json = (k: string): unknown => JSON.parse(files.get(k)!.toString('utf8'));
    const meta = readMeta(json(keys.meta))!;
    const sys = readSystem(json(keys.system))!;
    const moonsFile = readMoons(json(keys.moons))!;
    const companies = companyViews(sys, buildRules(meta.rules));
    const inFile = new Set(moonsFile.moons.map(coinKey));
    const moons = coinViews({ system: sys, chunks: [], moons: moonsFile, arrivals: null }).filter((c) => inFile.has(coinKey(c)));

    const sky = buildSky({ companies, moons, nowSec: meta.generatedAt });
    expect(sky.planets.length).toBe(companies.filter((c) => c.kind === 'planet').length);
    expect(sky.stars.length).toBe(companies.filter((c) => c.kind === 'star').length);
    const bodies = companies.reduce((n, c) => n + (c.planet?.bodies.length ?? 0), 0);
    expect(bodies).toBeGreaterThan(0);
    expect(sky.planets.reduce((n, p) => n + p.pieces.mints.length + p.moons.length, 0)).toBe(bodies);
    expect(sky.planets.reduce((n, p) => n + p.moons.length, 0)).toBe(moonsFile.moons.length);
    for (const p of sky.planets) {
      for (const v of [p.place.dir.az, p.place.dir.el, p.place.radius, ...p.pieces.t, ...p.pieces.size, ...p.pieces.alpha]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      for (const m of p.moons) for (const v of [m.orbit, m.radius, m.speed, m.phase]) expect(Number.isFinite(v)).toBe(true);
      const c = companies.find((x) => x.id === p.id)!;
      expect(p.pieces.mints.length + p.moons.length, p.id).toBe(c.planet!.bodies.length);
      expect(p.moons.map((m) => m.mint).sort(), p.id).toEqual(c.planet!.bodies.filter((b) => b[1] === 0).map((b) => b[0]).sort());
      expect(p.bodies).toBe(c.planet!.bodies.length);
    }
    // Without the moons file the same moons are drawn, nameless: the bodies decide what is drawn.
    const bare = buildSky({ companies, moons: [], nowSec: meta.generatedAt });
    expect(bare.planets.map((p) => p.moons.map((m) => m.mint).sort())).toEqual(sky.planets.map((p) => p.moons.map((m) => m.mint).sort()));
    expect(bare.planets.every((p) => p.moons.every((m) => m.name === null))).toBe(true);
    expect(sky.factories).toEqual(factoryDirs());
  });

  it('places each planet as layoutPlanets does given its count of moons and whether its belt has pieces, and systemsOf reports them', () => {
    const files = sampleFiles();
    const json = (k: string): unknown => JSON.parse(files.get(k)!.toString('utf8'));
    const meta = readMeta(json(keys.meta))!;
    const sys = readSystem(json(keys.system))!;
    const companies = companyViews(sys, buildRules(meta.rules));
    const sky = buildSky({ companies, moons: [], nowSec: meta.generatedAt });
    const planets = companies.filter((c) => c.kind === 'planet');
    const systems = planets.map((c) => {
      const bodies = c.planet?.bodies ?? [];
      return { id: c.id, moons: bodies.filter((b) => b[1] === 0).length, belt: bodies.some((b) => b[1] !== 0) };
    });
    // The sample has planets with moons and without, with belts and without.
    expect(systems.some((s) => s.moons > 0) && systems.some((s) => s.moons === 0)).toBe(true);
    expect(systems.some((s) => s.belt) && systems.some((s) => !s.belt)).toBe(true);
    const want = layoutPlanets(planets.map((c, k) => ({ weight: c.weight, heatRank: c.heatRank, ...systems[k]! })));
    for (const p of sky.planets) expect(p.place, p.id).toEqual(want.get(p.id));
    const byIdOf = (a: SystemIn, b: SystemIn): number => (a.id < b.id ? -1 : 1);
    expect(systemsOf(sky).sort(byIdOf)).toEqual([...systems].sort(byIdOf));
    // Without moons or belts the same planets sit elsewhere: the layout is fed their systems.
    const bare = layoutPlanets(planets.map((c) => ({ id: c.id, weight: c.weight, heatRank: c.heatRank, moons: 0, belt: false })));
    expect(sky.planets.some((p) => p.place.dir.az !== bare.get(p.id)!.dir.az)).toBe(true);
    expect(systemsOf(buildSky({ companies: [], moons: [], nowSec: NOW }))).toEqual([]);
  });

  it('sorts planets smallest radius first, then id, stand-ins included', () => {
    const cs = views([
      company({ id: 'big', planet: planetEntry({ liquidityUsd: 1e7, avgDailyVolume7dUsd: 1e6 }) }),
      company({ id: 'b-small', planet: planetEntry({ liquidityUsd: 10, avgDailyVolume7dUsd: 1 }) }),
      company({ id: 'a-small', planet: planetEntry({ liquidityUsd: 10, avgDailyVolume7dUsd: 1 }) }),
      company({ id: 'unlisted:x', unlisted: true, planet: planetEntry({ liquidityUsd: 1e5, avgDailyVolume7dUsd: 1e4 }) }),
      star('s'),
    ]);
    const sky = buildSky({ companies: cs, moons: [], nowSec: NOW });
    expect(sky.planets.map((p) => p.id)).toEqual(['a-small', 'b-small', 'unlisted:x', 'big']);
    const radii = sky.planets.map((p) => p.place.radius);
    expect([...radii].sort((a, b) => a - b)).toEqual(radii);
    const standIn = sky.planets.find((p) => p.id === 'unlisted:x')!;
    expect(standIn.unlisted).toBe(true);
    expect(standIn.heatRank).toBeNull();
    expect([standIn.body, standIn.dark]).toEqual(['#9aa0a8', '#4a4f58']);
  });

  it("gives a planet with issuers one ring in ink, as wide as its count of issuers says, its note naming them in issuer order", () => {
    const issuer = (id: string, name: string) => ({ id, name, tokens: [] });
    const cs = views([
      company({
        id: 'p',
        issuers: [issuer('zeta-co', 'Zeta'), issuer('ondo-tokenized-assets', 'Ondo'), issuer('xstocks-ecosystem', 'xStocks')],
        planet: planetEntry(),
      }),
    ]);
    const [p] = buildSky({ companies: cs, moons: [], nowSec: NOW }).planets;
    expect(p!.rings).toHaveLength(1);
    expect(p!.rings[0]!.colour).toBe(PALETTE['--ink']);
    expect(p!.rings[0]).toEqual({ colour: PALETTE['--ink'], issuer: 'Issued by xStocks, Ondo and Zeta', ...issuerRing(p!.place.radius, 3) });
    expect(p!.body).toBe(planetColours('p').body);
  });

  it('gives a planet with no issuer no ring', () => {
    const [p] = buildSky({ companies: views([company({ id: 'p', issuers: [], planet: planetEntry() })]), moons: [], nowSec: NOW }).planets;
    expect(p!.rings).toEqual([]);
  });

  it('an issuer with an empty name still widens the ring, but is not named; with only such issuers there is a ring and no note', () => {
    const issuer = (id: string, name: string) => ({ id, name, tokens: [] });
    const one = views([company({ id: 'p', issuers: [issuer('ondo-tokenized-assets', 'Ondo'), issuer('blank-co', '\u200b')], planet: planetEntry() })]);
    const [p] = buildSky({ companies: one, moons: [], nowSec: NOW }).planets;
    expect(p!.rings).toEqual([{ colour: PALETTE['--ink'], issuer: 'Issued by Ondo', ...issuerRing(p!.place.radius, 2) }]);
    const none = views([company({ id: 'q', issuers: [issuer('blank-co', '')], planet: planetEntry() })]);
    const [q] = buildSky({ companies: none, moons: [], nowSec: NOW }).planets;
    expect(q!.rings).toEqual([{ colour: PALETTE['--ink'], issuer: '', ...issuerRing(q!.place.radius, 1) }]);
  });

  it('six issuers: a ring no wider than four issuers\u2019, a note that ends "and 3 more", and no issuer colour', () => {
    const names = ['xStocks', 'Ondo', 'Backpack', 'Delta', 'Echo', 'Foxtrot'];
    const cs = views([company({ id: 'p', issuers: names.map((n, i) => ({ id: `issuer-${i}`, name: n, tokens: [] })), planet: planetEntry() })]);
    const [p] = buildSky({ companies: cs, moons: [], nowSec: NOW }).planets;
    expect(p!.rings).toHaveLength(1);
    expect(p!.rings[0]!.width).toBe(issuerRing(p!.place.radius, 4)!.width);
    expect(p!.rings[0]!.issuer).toMatch(/^Issued by .+, .+, .+ and 3 more$/);
    const issuerColours = Object.entries(PALETTE).filter(([k]) => k.startsWith('--issuer-')).map(([, v]) => v);
    expect(issuerColours).not.toContain(p!.rings[0]!.colour);
  });

  it("gives each planet its own moons, the belt the rest, and carries its ticker, rank and surge", () => {
    const cs = views([
      company({
        id: 'p',
        symbol: 'PPP',
        planet: planetEntry({
          bodies: [
            ['m1', 0, NOW - 86400 * 9, 90000, 9000],
            ['m-unnamed', 0, NOW - 86400 * 9, 90000, 9000],
            ['a1', 1, NOW - 86400 * 9, 900, 90],
            ['d1', 2, NOW - 86400 * 9, 9, 0],
          ],
        }),
      }),
      company({ id: 'q', planet: planetEntry({ bodies: [] }) }),
    ]);
    const moons = [
      { mint: 'm1', companyId: 'p', tier: 'moon', tierSince: 5, volume24hUsd: 9000, name: 'M' },
      { mint: 'a1', companyId: 'p', tier: 'moon', tierSince: 5, volume24hUsd: 9000, name: 'an asteroid this minute' },
      { mint: 'gone', companyId: 'p', tier: 'moon', tierSince: 1, volume24hUsd: 9000, name: 'no body this minute' },
      { mint: 'm1', companyId: 'q', tier: 'moon', tierSince: 1, volume24hUsd: 9000, name: 'another planet' },
    ] as CoinView[];
    const sky = buildSky({ companies: cs, moons, nowSec: NOW });
    const p = sky.planets.find((x) => x.id === 'p')!;
    expect(p.ticker).toBe('PPP');
    expect(p.moons.map((m) => [m.mint, m.name])).toEqual([
      ['m1', 'M'],
      ['m-unnamed', null],
    ]);
    expect(p.pieces.mints).toEqual(['a1', 'd1']);
    expect(p.bodies).toBe(4);
    expect(p.pieces.mints.length + p.moons.length).toBe(p.bodies);
    expect(p.heatRank).toBe(cs.find((c) => c.id === 'p')!.heatRank);
    expect(p.surging).toBe(cs.find((c) => c.id === 'p')!.surging);
    const q = sky.planets.find((x) => x.id === 'q')!;
    expect(q.moons).toEqual([]);
    expect(q.pieces.mints).toEqual([]);
  });

  it('lights a star with market data, sized by market cap, and leaves one without as a grey point', () => {
    const issuer = (id: string, name: string) => ({ id, name, tokens: [] });
    const cs = views([
      star('small', { marketCapUsd: 1e7, priceUsd: 1, issuers: [issuer('backpack-securities-ecosystem', 'Backpack'), issuer('xstocks-ecosystem', 'xStocks')] }),
      star('large', { marketCapUsd: 1e13, priceUsd: 1, issuers: [issuer('ondo-tokenized-assets', 'Ondo')] }),
      star('mid', { marketCapUsd: Math.sqrt(1e7 * 1e12), priceUsd: null, issuers: [] }),
      star('price-only', { marketCapUsd: null, priceUsd: 2, issuers: [issuer('ondo-tokenized-assets', 'Ondo')] }),
      star('dark', { marketCapUsd: null, priceUsd: null, issuers: [issuer('ondo-tokenized-assets', 'Ondo')] }),
      company({ id: 'planet', planet: planetEntry() }),
    ]);
    const stars = new Map(buildSky({ companies: cs, moons: [], nowSec: NOW }).stars.map((s) => [s.id, s]));
    expect([...stars.keys()].sort()).toEqual(['dark', 'large', 'mid', 'price-only', 'small']);
    expect(stars.get('small')).toMatchObject({ lit: true, core: 0.75, glow: 3, colour: PALETTE['--issuer-xstocks'] });
    expect(stars.get('large')).toMatchObject({ lit: true, core: 2, glow: 12, colour: PALETTE['--issuer-ondo'] });
    expect(stars.get('mid')!.core).toBeCloseTo(0.75 + 1.25 * 0.5, 9);
    expect(stars.get('mid')!.glow).toBeCloseTo(3 + 9 * 0.5, 9);
    expect(stars.get('mid')!.colour).toBe(PALETTE['--issuer-unknown']);
    expect(stars.get('price-only')).toMatchObject({ lit: true, core: 0.75, glow: 3 });
    expect(stars.get('dark')).toMatchObject({ lit: false, colour: '#7d8798', core: 0.75, glow: 0 });
    expect(stars.get('dark')!.dir).toEqual(starDir('dark'));
  });

  it('builds an empty sky from no companies', () => {
    const sky = buildSky({ companies: [], moons: [], nowSec: NOW });
    expect(sky.planets).toEqual([]);
    expect(sky.stars).toEqual([]);
    expect(sky.factories).toHaveLength(5);
  });
});

describe('buildSky with constellations', () => {
  const def: ConstellationDef = {
    id: 't',
    name: 'T',
    tribute: 'T',
    approved: true,
    centre: { az: 10, el: 23 },
    vertices: [{ az: -4.6, el: 3.6 }, { az: 6, el: 0 }],
    lines: [[0, 1]],
    stars: ['a', 'b'],
    reserves: [],
  };
  const withStars = (...ids: string[]): CompanyView[] => views(ids.map((id) => star(id)));

  it('draws a vertex star at its vertex, emphasised, and nowhere else', () => {
    const m = buildSky({ companies: withStars('a', 'b', 'z'), moons: [], nowSec: NOW, constellations: [def] });
    const a = m.stars.find((s) => s.id === 'a')!;
    expect(a.vertex).toBe(true);
    expect(a.dir).toEqual(m.constellations[0]!.vertices[0]!.dir);
    expect([a.core, a.glow, a.colour]).toEqual([SCENE.vertexCore, SCENE.vertexGlow, PALETTE['--gold']]);
    expect(m.stars.filter((s) => s.id === 'a')).toHaveLength(1);
    expect(m.stars.find((s) => s.id === 'z')!.vertex).toBe(false);
    expect(m.stars.find((s) => s.id === 'z')!.dir).toEqual(starDir('z'));
  });

  it('draws an unlit star at a vertex with the vertex core and gold glow', () => {
    const [c] = views([star('a', { priceUsd: null, marketCapUsd: null })]);
    expect(c!.priceUsd === null && c!.marketCapUsd === null).toBe(true);
    const m = buildSky({ companies: [c!], moons: [], nowSec: NOW, constellations: [def] });
    expect(m.stars[0]).toMatchObject({ vertex: true, lit: false, core: SCENE.vertexCore, glow: SCENE.vertexGlow });
    // The renderer draws it as a lit star (a white core and its glow), not as a grey point without one.
    expect(shines(m.stars[0]!)).toBe(true);
    expect(shines({ lit: false, vertex: false })).toBe(false);
    expect(shines({ lit: true, vertex: false })).toBe(true);
  });

  it('has no constellations when none are given, and every star keeps its own place', () => {
    const m = buildSky({ companies: withStars('a'), moons: [], nowSec: NOW });
    expect(m.constellations).toEqual([]);
    expect(m.stars[0]!.dir).toEqual(starDir('a'));
    expect(m.stars[0]!.vertex).toBe(false);
  });

  it('does not seat a stock that is a planet; an empty vertex draws no star', () => {
    const m = buildSky({ companies: views([company({ id: 'a' }), star('b')]), moons: [], nowSec: NOW, constellations: [def] });
    expect(m.constellations[0]!.vertices.map((v) => v.star)).toEqual([null, 'b']);
    expect(m.stars.map((s) => s.id)).toEqual(['b']);
  });

  it('every stock named in the shipped file is a star in the sample', () => {
    const files = sampleFiles();
    const meta = readMeta(JSON.parse(files.get(keys.meta)!.toString('utf8')))!;
    const sys = readSystem(JSON.parse(files.get(keys.system)!.toString('utf8')))!;
    const companies = companyViews(sys, buildRules(meta.rules));
    const isStar = new Set(companies.filter((c) => c.kind === 'star').map((c) => c.id));
    for (const d of CONSTELLATIONS) for (const id of [...d.stars, ...d.reserves]) expect(isStar.has(id), id).toBe(true);
    const sky = buildSky({ companies, moons: [], nowSec: meta.generatedAt, constellations: CONSTELLATIONS });
    for (const c of sky.constellations) expect(c.vertices.every((v) => v.star !== null), c.id).toBe(true);
    // Every vertex keeps its own stock: no reserve is needed in the sample.
    expect(sky.constellations.map((c) => c.vertices.map((v) => v.star))).toEqual(CONSTELLATIONS.map((d) => d.stars));
    expect(sky.stars.filter((s) => s.vertex)).toHaveLength(744);
  });
});

describe('seatPlanet and seatModel: the newest content at the places on screen', () => {
  function sampleSky() {
    const files = sampleFiles();
    const json = (k: string): unknown => JSON.parse(files.get(k)!.toString('utf8'));
    const meta = readMeta(json(keys.meta))!;
    const sys = readSystem(json(keys.system))!;
    const moonsFile = readMoons(json(keys.moons))!;
    const companies = companyViews(sys, buildRules(meta.rules));
    const inFile = new Set(moonsFile.moons.map(coinKey));
    const moons = coinViews({ system: sys, chunks: [], moons: moonsFile, arrivals: null }).filter((c) => inFile.has(coinKey(c)));
    return buildSky({ companies, moons, nowSec: meta.generatedAt });
  }
  const sky = sampleSky();
  const big = [...sky.planets].reverse().find((p) => p.moons.length > 0 && p.rings.length > 0 && p.rings[0]!.width > issuerRing(p.place.radius, 1)!.width)!;
  const small = sky.planets[0]!;

  it('works out again, for the new size, all that the size shapes, exactly as buildSky does', () => {
    const seated = seatPlanet(big, small.place);
    expect(seated.place).toBe(small.place);
    const factor = big.rings[0]!.width / issuerRing(big.place.radius, 1)!.width;
    expect(seated.rings.map((r) => ({ radius: r.radius, width: r.width }))).toEqual([issuerRing(small.place.radius, Math.round((factor - 1) / 0.6 + 1))]);
    expect(seated.rings.map((r) => [r.colour, r.issuer])).toEqual(big.rings.map((r) => [r.colour, r.issuer]));
    expect(seated.belt).toEqual(beltShape(big.id, small.place.radius));
    expect(seated.moons.map((m) => m.radius)).toEqual(big.moons.map((m) => moonRadius(m.share, small.place.radius)));
    // Content is the planet's own.
    expect(seated.pieces).toBe(big.pieces);
    expect(seated.bodies).toBe(big.bodies);
    // Back at its own place it is the planet buildSky made.
    expect(seatPlanet(seated, big.place)).toEqual(big);
    expect(seatPlanet(big, big.place)).toBe(big);
    // A moon's size from its share is the size buildSky gave it.
    for (const p of sky.planets) for (const m of p.moons) expect(moonRadius(m.share, p.place.radius)).toBeCloseTo(m.radius, 12);
  });

  it('seats every planet with a place given, keeps the rest, and orders them smallest first again', () => {
    expect(seatModel(sky, new Map(sky.planets.map((p) => [p.id, p.place])))).toBe(sky);
    const swapped = seatModel(sky, new Map([
      [big.id, small.place],
      [small.id, big.place],
    ]));
    expect(swapped.stars).toBe(sky.stars);
    expect(swapped.planets.map((p) => p.id).sort()).toEqual(sky.planets.map((p) => p.id).sort());
    expect(swapped.planets.find((p) => p.id === big.id)!.place).toBe(small.place);
    expect(swapped.planets.find((p) => p.id === small.id)!.place).toBe(big.place);
    const radii = swapped.planets.map((p) => p.place.radius);
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
  });
});
