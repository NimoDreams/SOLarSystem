import { activity, buildRules, heat, rankByHeat, solanaFigures, weight } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { coinViews, companyViews } from '../src/data/merge.js';
import { addr, arrival, arrivals, body, chunk, company, moons, planetEntry, row, system, T0 } from './data-fixtures.js';

const rules = buildRules();
const coin = addr('coin');

describe('coin views', () => {
  it('overlays the live tier, liquidity and volume on a chunk row', () => {
    const same = row({ mint: addr('same'), tier: 'asteroid', lowSince: T0 - 100 });
    const s = system([company({ planet: planetEntry({ bodies: [body(coin, 0, 60000, 900), body(addr('same'), 1, 4000, 700)] }) })]);
    const views = coinViews({ system: s, chunks: [chunk([row(), same])], moons: null, arrivals: null });
    const v = views.find((x) => x.mint === coin)!;
    expect(v).toMatchObject({ tier: 'moon', liquidityUsd: 60000, volume24hUsd: 900, live: true, nameFrom: 'tables', name: 'Coin' });
    expect(v.fromSystem).toEqual(['tier', 'liquidityUsd', 'volume24hUsd']);
    // The chunk's tierSince and lowSince belong to the tier it had then; with a new tier they are not known.
    expect(v.tierSince).toBeNull();
    expect(v.lowSince).toBeNull();
    expect(views.find((x) => x.mint === addr('same'))).toMatchObject({ tier: 'asteroid', tierSince: same.tierSince, lowSince: T0 - 100, liquidityUsd: 4000 });
  });

  it('a null in a body does not overwrite a known value', () => {
    const s = system([company({ planet: planetEntry({ bodies: [body(coin, 1, null, null)] }) })]);
    const v = coinViews({ system: s, chunks: [chunk([row()])], moons: null, arrivals: null })[0]!;
    expect(v).toMatchObject({ liquidityUsd: 3000, volume24hUsd: 500, live: true });
    // Only the tier came from system.json; the figures are still the table's.
    expect(v.fromSystem).toEqual(['tier']);
    // ...and a zero in a body is a reading, kept as zero.
    const z = system([company({ planet: planetEntry({ bodies: [body(coin, 1, 0, 0)] }) })]);
    expect(coinViews({ system: z, chunks: [chunk([row()])], moons: null, arrivals: null })[0]).toMatchObject({ liquidityUsd: 0, volume24hUsd: 0 });
  });

  it('a coin launched since the chunk appears with its name from arrivals', () => {
    const fresh = addr('new');
    const s = system([company({ planet: planetEntry({ bodies: [body(coin, 1, 3000, 500), body(fresh, 2, 2500, null, T0 - 100)] }) })]);
    const events = arrivals([
      arrival({ at: T0 - 50, kind: 'promoted', name: 'Not a launch' }),
      arrival({ at: T0 - 60, name: 'Newest', symbol: 'NWST', originDex: 'raydium' }),
      arrival({ at: T0 - 90, name: 'Older' }),
      arrival({ at: T0 - 40, companyId: 'other', name: 'Other company' }),
    ]);
    const v = coinViews({ system: s, chunks: [chunk([row()])], moons: null, arrivals: events }).find((x) => x.mint === fresh)!;
    expect(v).toMatchObject({
      companyId: 'nvidia',
      name: 'Newest',
      symbol: 'NWST',
      originDex: 'raydium',
      nameFrom: 'arrivals',
      live: true,
      tier: 'dust',
      firstPoolCreatedAt: T0 - 100,
      liquidityUsd: 2500,
      volume24hUsd: null,
      tierSince: null,
      poolCount: null,
      priceUsd: null,
      details: null,
      dexes: [],
    });
  });

  it('a coin launched since the chunk and not in arrivals appears with a null name', () => {
    const fresh = addr('new');
    const s = system([company({ planet: planetEntry({ bodies: [body(fresh, 1, 2500, 10)] }) })]);
    const v = coinViews({ system: s, chunks: [], moons: null, arrivals: arrivals([]) })[0]!;
    expect(v).toMatchObject({ mint: fresh, name: null, symbol: null, originDex: null, nameFrom: null, live: true, fromSystem: 'all' });
  });

  it('a row known only from a system.json body has no market cap or FDV', () => {
    const fresh = addr('new');
    const s = system([company({ planet: planetEntry({ bodies: [body(fresh, 1, 2500, 10)] }) })]);
    const v = coinViews({ system: s, chunks: [], moons: null, arrivals: arrivals([]) })[0]!;
    expect(v).toMatchObject({ marketCapUsd: null, fdvUsd: null });
  });

  it('moons.json replaces the chunk row of a moon', () => {
    const moon = row({ tier: 'moon', name: 'Moon now', liquidityUsd: 80000, details: null });
    const s = system([company({ planet: planetEntry({ bodies: [body(coin, 0, null, null)] }) })]);
    const views = coinViews({ system: s, chunks: [chunk([row({ tier: 'moon', name: 'Moon then', liquidityUsd: 70000 })])], moons: moons([moon]), arrivals: null });
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ name: 'Moon now', liquidityUsd: 80000, nameFrom: 'moons', live: true, tierSince: moon.tierSince });
  });

  it('a row in the chunks but in no body keeps its chunk values and is not live', () => {
    const faded = row({ mint: addr('gone'), tier: 'faded' });
    const v = coinViews({ system: system([company()]), chunks: [chunk([faded])], moons: null, arrivals: null })[0]!;
    expect(v).toEqual({ ...faded, live: false, nameFrom: 'tables', fromSystem: [] });
  });

  it('only a body makes a row live: a moons.json row in no body is not live', () => {
    const inBody = row({ tier: 'moon' });
    const noBody = row({ mint: addr('ghost'), tier: 'moon' });
    const s = system([company({ planet: planetEntry({ bodies: [body(coin, 0, null, null)] }) })]);
    const views = coinViews({ system: s, chunks: [], moons: moons([inBody, noBody]), arrivals: null });
    expect(views.find((v) => v.mint === coin)).toMatchObject({ live: true, nameFrom: 'moons' });
    expect(views.find((v) => v.mint === addr('ghost'))).toMatchObject({ live: false, nameFrom: 'moons' });
  });
});

describe('company views', () => {
  const hot = company({ id: 'hot', planet: planetEntry({ volume24hUsd: 500000, launches24h: 9, usualActivityUsd: 20000 }) });
  const calm = company({ id: 'calm', planet: planetEntry({ volume24hUsd: 1000, launches24h: 0, usualActivityUsd: 20000 }) });
  const standIn = company({ id: 'standin', unlisted: true, planet: planetEntry({ volume24hUsd: 9e9 }) });
  const { planet: _p, ...starBase } = company({ id: 'star', kind: 'star' });

  it('heat ranks leave out stand-ins and stars and match rankByHeat', () => {
    const views = companyViews(system([calm, hot, standIn, starBase]), rules);
    const expected = rankByHeat(
      [hot, calm].map((c) => ({ id: c.id, heat: heat(activity(c.planet!.volume24hUsd, c.planet!.launches24h, rules), c.planet!.usualActivityUsd, rules).heat })),
    );
    const byId = new Map(views.map((v) => [v.id, v]));
    expect(byId.get('hot')!.heatRank).toBe(expected.get('hot'));
    expect(byId.get('calm')!.heatRank).toBe(expected.get('calm'));
    expect(byId.get('hot')!.heatRank).toBe(1);
    expect(byId.get('standin')!.heatRank).toBeNull();
    expect(byId.get('star')!.heatRank).toBeNull();
    const h = heat(activity(500000, 9, rules), 20000, rules);
    expect(byId.get('hot')).toMatchObject({ ratio: h.ratio, surging: h.surging });
    expect(byId.get('star')).toMatchObject({ ratio: null, surging: false, weight: null, newPlanet: false });
    const p = hot.planet!;
    expect(byId.get('hot')!.weight).toBe(
      weight({ liquidityUsd: p.liquidityUsd, avgDailyVolume7dUsd: p.avgDailyVolume7dUsd, count: p.counts.moon + p.counts.asteroid + p.counts.dust }),
    );
    expect(byId.get('hot')!.solana).toEqual(solanaFigures(hot.issuers.flatMap((i) => i.tokens)));
  });

  it('uses the rules it is given', () => {
    const strict = buildRules({ surgeRatio: 0.1, surgeActivityUsd: 1 });
    expect(companyViews(system([hot]), rules)[0]!.surging).toBe(heat(activity(500000, 9, rules), 20000, rules).surging);
    expect(companyViews(system([calm]), strict)[0]!.surging).toBe(true);
  });

  it('a planet with no days recorded is marked new', () => {
    const fresh = company({ id: 'fresh', planet: planetEntry({ daysRecorded: 0 }) });
    const views = companyViews(system([fresh, calm]), rules);
    expect(views.map((v) => [v.id, v.newPlanet])).toEqual([
      ['fresh', true],
      ['calm', false],
    ]);
  });
});
