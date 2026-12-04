import { describe, expect, it } from 'vitest';
import { RULES, activity } from '@solarsystem/shared';
import {
  buildArrivals, buildMeta, buildPlanets, buildSystem, buildTables, contentHash, encode, type PlanetNorm,
} from '../src/publish/build.js';
import type { Snapshot } from '../src/publish/snapshot.js';

const T = 1_800_000_000;
type Coin = Snapshot['memecoins'][number];
type Co = Snapshot['companies'][number];

const co = (id: string, o: Partial<Co> = {}): Co => ({
  id, symbol: id.toUpperCase(), name: `Company ${id}`, unlisted: false, hasSolana: true,
  priceUsd: 10, marketCapUsd: 1000, volumeUsd: 100, marketsUpdatedAt: T - 60, ...o,
});
const coin = (mint: string, companyId: string, o: Partial<Coin> = {}): Coin => ({
  mint, companyId, name: `Coin ${mint}`, symbol: mint, originDex: 'pump-fun', tier: 'dust', tierSince: T - 100,
  firstPoolCreatedAt: T - 1000, lastActiveAt: T - 10, liquidityUsd: 10, volume24hUsd: 5, priceUsd: 1,
  lowLiquidityStreak: 0, lowSince: null, poolCount: 1, topPool: `P-${mint}`, ...o,
});
function snap(o: Partial<Snapshot> = {}): Snapshot {
  return {
    takenAt: T, state: 'live', recordingStartedAt: T - 5000, recordingEndedAt: null, lastRecordedAt: T - 30,
    poolCount: 3, apiCallsTotal: 9, companies: [], tokens: [], memecoins: [], becamePlanetAt: new Map(),
    launches24h: new Map(), latestEvents: [], ...o,
  };
}
const noNorms = new Map<string, PlanetNorm>();

describe('buildSystem', () => {
  it('classifies planets and stars and leaves out companies with no Solana token and no memecoin', () => {
    const s = snap({
      companies: [co('c-none', { hasSolana: false }), co('b-star'), co('a-planet', { hasSolana: false })],
      memecoins: [coin('M1', 'a-planet')],
    });
    const sys = buildSystem(s, noNorms);
    expect(sys.companies.map((c) => [c.id, c.kind])).toEqual([['a-planet', 'planet'], ['b-star', 'star']]);
    expect(sys.companies[1]?.planet).toBeUndefined();
  });

  it('an unlisted stand-in with a memecoin is a planet with unlisted true; without one it is left out', () => {
    const s = snap({
      companies: [co('unlisted:Q1', { unlisted: true, hasSolana: true }), co('unlisted:Q2', { unlisted: true })],
      memecoins: [coin('M1', 'unlisted:Q1')],
    });
    const sys = buildSystem(s, noNorms);
    expect(sys.companies.map((c) => [c.id, c.kind, c.unlisted])).toEqual([['unlisted:Q1', 'planet', true]]);
  });

  it('groups issuers, sorted, and puts a missing issuer under "unknown"', () => {
    const s = snap({
      companies: [co('c1')],
      tokens: [
        { mint: 'T3', companyId: 'c1', issuerId: null, issuerName: null },
        { mint: 'T2', companyId: 'c1', issuerId: 'zeta', issuerName: 'Zeta' },
        { mint: 'T1', companyId: 'c1', issuerId: 'zeta', issuerName: 'Zeta' },
        { mint: 'T0', companyId: 'c1', issuerId: 'alpha', issuerName: 'Alpha' },
        { mint: 'X', companyId: 'other', issuerId: 'alpha', issuerName: 'Nope' },
      ],
    });
    expect(buildSystem(s, noNorms).companies[0]?.issuers).toEqual([
      { id: 'alpha', name: 'Alpha', mints: ['T0'] },
      { id: 'unknown', name: null, mints: ['T3'] },
      { id: 'zeta', name: 'Zeta', mints: ['T1', 'T2'] },
    ]);
  });

  it('bodies exclude faded, are ordered by creation time then mint, and round USD', () => {
    const s = snap({
      companies: [co('c1')],
      memecoins: [
        coin('M2', 'c1', { tier: 'dust', firstPoolCreatedAt: 200, liquidityUsd: 200.4, volume24hUsd: 0 }),
        coin('M1', 'c1', { tier: 'moon', firstPoolCreatedAt: 100, liquidityUsd: 60000.6, volume24hUsd: 12.4 }),
        coin('MF', 'c1', { tier: 'faded', firstPoolCreatedAt: 50, liquidityUsd: 999, volume24hUsd: 999 }),
      ],
    });
    const planet = buildSystem(s, noNorms).companies[0]?.planet;
    expect(planet?.bodies).toEqual([['M1', 0, 100, 60001, 12], ['M2', 2, 200, 200, 0]]);
    expect(planet?.counts).toEqual({ moon: 1, asteroid: 0, dust: 1, faded: 1 });
    expect(planet?.liquidityUsd).toBe(60201);
    expect(planet?.volume24hUsd).toBe(12);
  });

  it('ties on creation time break by mint, and a missing time sorts last', () => {
    const s = snap({
      companies: [co('c1')],
      memecoins: [
        coin('B', 'c1', { firstPoolCreatedAt: null }), coin('Z', 'c1', { firstPoolCreatedAt: 5 }),
        coin('A', 'c1', { firstPoolCreatedAt: 5 }),
      ],
    });
    expect(buildSystem(s, noNorms).companies[0]?.planet?.bodies.map((b) => b[0])).toEqual(['A', 'Z', 'B']);
  });

  it('uses the norm when given and the current values when not', () => {
    const s = snap({
      companies: [co('c1'), co('c2')],
      memecoins: [coin('M1', 'c1', { volume24hUsd: 4000 }), coin('M2', 'c2', { volume24hUsd: 700 })],
      launches24h: new Map([['c2', 3]]),
      becamePlanetAt: new Map([['c1', T - 5]]),
    });
    const norms = new Map([['c1', { avgDailyVolume7dUsd: 1234, usualActivityUsd: 2345, daysRecorded: 6 }]]);
    const [c1, c2] = buildSystem(s, norms).companies;
    expect(c1?.planet).toMatchObject({ avgDailyVolume7dUsd: 1234, usualActivityUsd: 2345, daysRecorded: 6, becamePlanetAt: T - 5, launches24h: 0 });
    expect(c2?.planet).toMatchObject({
      avgDailyVolume7dUsd: 700, usualActivityUsd: activity(700, 3), daysRecorded: 0, becamePlanetAt: null, launches24h: 3,
    });
  });
});

describe('determinism', () => {
  const a = snap({
    companies: [co('c2'), co('c1')],
    tokens: [{ mint: 'T1', companyId: 'c1', issuerId: 'i', issuerName: 'I' }],
    memecoins: [coin('M2', 'c2'), coin('M1', 'c1'), coin('M0', 'c1')],
    latestEvents: [{ at: T - 5, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: '{"x":1}' }],
  });
  const norms = new Map<string, PlanetNorm>();
  const later = { ...a, takenAt: a.takenAt + 60 };
  const reversed = { ...a, companies: [...a.companies].reverse(), memecoins: [...a.memecoins].reverse() };

  it('identical snapshots give identical bytes for system, planets and arrivals, whatever takenAt is', () => {
    expect(encode(buildSystem(a, norms)).equals(encode(buildSystem(later, norms)))).toBe(true);
    expect(encode([...buildPlanets(a)]).equals(encode([...buildPlanets(later)]))).toBe(true);
    expect(encode(buildArrivals(a)).equals(encode(buildArrivals(later)))).toBe(true);
  });

  it('row order in the snapshot does not change the bytes', () => {
    expect(encode(buildSystem(a, norms)).equals(encode(buildSystem(reversed, norms)))).toBe(true);
    expect(encode([...buildPlanets(a)]).equals(encode([...buildPlanets(reversed)]))).toBe(true);
    expect(encode(buildTables(a, 1)).equals(encode(buildTables(reversed, 1)))).toBe(true);
  });

  it('planets come in company id order, and each holds its memecoins by mint', () => {
    const planets = buildPlanets(a);
    expect([...planets.keys()]).toEqual(['c1', 'c2']);
    expect(planets.get('c1')?.memecoins.map((m) => m.mint)).toEqual(['M0', 'M1']);
  });

  it('a faded coin is absent from the planet file and present in the tables; an all-faded planet keeps an empty file', () => {
    const s = snap({
      companies: [co('c1'), co('c2')],
      memecoins: [coin('M1', 'c1'), coin('MF', 'c1', { tier: 'faded' }), coin('MX', 'c2', { tier: 'faded' })],
    });
    const planets = buildPlanets(s);
    expect(planets.get('c1')?.memecoins.map((m) => m.mint)).toEqual(['M1']);
    expect(planets.get('c2')).toEqual({ version: 1, companyId: 'c2', memecoins: [] });
    expect(buildSystem(s, noNorms).companies.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(buildTables(s, 1).flatMap((c) => c.rows.map((r) => r.mint))).toEqual(['M1', 'MF', 'MX']);
  });

  it('orders by code unit, not locale', () => {
    const s = snap({ companies: [co('b'), co('B'), co('a')], memecoins: [coin('m', 'a'), coin('M', 'a')] });
    expect(buildSystem(s, noNorms).companies.map((c) => c.id)).toEqual(['B', 'a', 'b']);
    expect(buildPlanets(s).get('a')?.memecoins.map((m) => m.mint)).toEqual(['M', 'm']);
  });
});

describe('sanitising', () => {
  it('cleans every text field and turns empty text into null', () => {
    const bad = 'Ev\u202Eil';
    const s = snap({
      companies: [co('c1', { name: bad, symbol: '' })],
      tokens: [{ mint: 'T1', companyId: 'c1', issuerId: 'i', issuerName: bad }],
      memecoins: [coin('M1', 'c1', { name: bad, symbol: '', originDex: '\u202E' })],
      latestEvents: [{ at: T, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: null }],
    });
    const sys = buildSystem(s, noNorms).companies[0];
    expect(sys?.name).toBe('Evil');
    expect(sys?.symbol).toBeNull();
    expect(sys?.issuers[0]?.name).toBe('Evil');
    const m = buildPlanets(s).get('c1')?.memecoins[0];
    expect(m).toMatchObject({ name: 'Evil', symbol: null, originDex: null });
    const row = buildTables(s, 1)[0]?.rows[0];
    expect(row).toMatchObject({ name: 'Evil', symbol: null, originDex: null });
    expect(buildArrivals(s).events[0]).toMatchObject({ name: 'Evil', symbol: null, originDex: null });
    for (const bytes of [encode(buildSystem(s, noNorms)), encode(buildTables(s, 1)), encode(buildArrivals(s))]) {
      expect(bytes.toString('utf8')).not.toContain('\u202E');
    }
  });
});

describe('buildArrivals', () => {
  it('keeps the snapshot order, attaches symbol, name and origin from the memecoin, and survives bad detail JSON', () => {
    const s = snap({
      companies: [co('c1')],
      memecoins: [coin('M1', 'c1', { name: 'One', symbol: 'ONE', originDex: 'raydium' })],
      latestEvents: [
        { at: T - 1, kind: 'tier_change', mint: 'M1', companyId: 'c1', ruleId: 'moonLiquidityUsd', detailJson: '{"liquidityUsd":60000,"s":"x","n":null,"o":{"a":1}}' },
        { at: T - 2, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: '{not json' },
        { at: T - 3, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: '[1,2]' },
        { at: T - 4, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: null },
      ],
    });
    const ev = buildArrivals(s).events;
    expect(ev.map((e) => e.at)).toEqual([T - 1, T - 2, T - 3, T - 4]);
    expect(ev[0]).toEqual({
      at: T - 1, kind: 'tier_change', mint: 'M1', companyId: 'c1', symbol: 'ONE', name: 'One', originDex: 'raydium',
      ruleId: 'moonLiquidityUsd', detail: { liquidityUsd: 60000 },
    });
    expect(ev.slice(1).map((e) => e.detail)).toEqual([{}, {}, {}]);
  });

  it('an arrival whose memecoin is gone still appears, with null name and symbol', () => {
    const s = snap({ latestEvents: [{ at: T, kind: 'launch', mint: 'GONE', companyId: 'c1', ruleId: null, detailJson: '{}' }] });
    expect(buildArrivals(s).events).toEqual([
      { at: T, kind: 'launch', mint: 'GONE', companyId: 'c1', symbol: null, name: null, originDex: null, ruleId: null, detail: {} },
    ]);
  });

  it('a memecoin relinked to another company is matched by its current company', () => {
    const s = snap({
      memecoins: [coin('M1', 'c2', { name: 'Now' })],
      latestEvents: [{ at: T, kind: 'launch', mint: 'M1', companyId: 'c2', ruleId: null, detailJson: null }],
    });
    expect(buildArrivals(s).events).toHaveLength(1);
    expect(buildArrivals(s).events[0]?.name).toBe('Now');
  });
});

describe('buildTables', () => {
  const many = (n: number): Snapshot =>
    snap({ memecoins: Array.from({ length: n }, (_, i) => coin(`M${String(i).padStart(5, '0')}`, 'c1', { tier: i % 2 ? 'faded' : 'dust' })) });

  it('tables include faded, chunk at 2,000 rows, and number chunks from 0', () => {
    const chunks = buildTables(many(4500), 7);
    expect(chunks.map((c) => [c.chunk, c.chunks, c.rows.length, c.tableVersion])).toEqual([[0, 3, 2000, 7], [1, 3, 2000, 7], [2, 3, 500, 7]]);
    expect(chunks[0]?.rows.some((r) => r.tier === 'faded')).toBe(true);
  });

  it('orders rows by company id then mint', () => {
    const s = snap({ memecoins: [coin('B', 'c2'), coin('Z', 'c1'), coin('A', 'c2')] });
    expect(buildTables(s, 1)[0]?.rows.map((r) => [r.companyId, r.mint])).toEqual([['c1', 'Z'], ['c2', 'A'], ['c2', 'B']]);
  });

  it('zero memecoins gives one empty chunk', () => {
    expect(buildTables(snap(), 3)).toEqual([{ version: 1, tableVersion: 3, chunk: 0, chunks: 1, rows: [] }]);
  });

  it('exactly 2,000 rows is one chunk', () => {
    expect(buildTables(many(2000), 1).map((c) => c.rows.length)).toEqual([2000]);
  });
});

describe('buildMeta', () => {
  it('carries counts, state, the rule values and the file hashes it was given', () => {
    const s = snap({
      state: 'paused', recordingEndedAt: null,
      companies: [co('b'), co('a', { hasSolana: false }), co('x', { hasSolana: false })],
      memecoins: [coin('M1', 'a', { tier: 'moon' }), coin('M2', 'a', { tier: 'faded' })],
    });
    const meta = buildMeta(s, { system: 'h1', arrivals: 'h2', planets: { b: 'p2', a: 'p1' }, tables: { version: 7, chunks: 1 } });
    expect(meta).toMatchObject({
      version: 1, generatedAt: T, state: 'paused', recordingStartedAt: T - 5000, lastRecordedAt: T - 30,
      counts: { pools: 3, companies: 2, planets: 1, standIns: 0, stars: 1, memecoins: { moon: 1, asteroid: 0, dust: 0, faded: 1 } },
      files: { system: 'h1', arrivals: 'h2', planets: { a: 'p1', b: 'p2' }, tables: { version: 7, chunks: 1 } },
    });
    expect(Object.keys(meta.files.planets)).toEqual(['a', 'b']);
    expect(meta.rules.moonLiquidityUsd).toBe(RULES.moonLiquidityUsd.value);
    expect(Object.keys(meta.rules).length).toBe(Object.keys(RULES).length);
  });
});

describe('buildMeta stand-ins', () => {
  it('counts a stand-in with a memecoin under standIns, never under planets', () => {
    const s = snap({
      companies: [co('a', { hasSolana: false }), co('unlisted:Q1', { unlisted: true }), co('star')],
      memecoins: [coin('M1', 'a'), coin('M2', 'unlisted:Q1')],
    });
    const meta = buildMeta(s, { system: 'h', arrivals: 'h', planets: {}, tables: null });
    expect(meta.counts).toMatchObject({ companies: 3, planets: 1, standIns: 1, stars: 1 });
  });
});

describe('numbers', () => {
  it('no builder output contains NaN, Infinity or undefined', () => {
    const bad = [NaN, Infinity, -Infinity];
    const s = snap({
      companies: [co('c1', { priceUsd: NaN, marketCapUsd: Infinity, volumeUsd: -Infinity, marketsUpdatedAt: NaN })],
      memecoins: bad.map((n, i) => coin(`M${i}`, 'c1', {
        tier: i === 0 ? 'moon' : 'dust', liquidityUsd: n, volume24hUsd: n, priceUsd: n, tierSince: n, firstPoolCreatedAt: n,
        lastActiveAt: n, lowSince: n, poolCount: n,
      })),
      launches24h: new Map([['c1', NaN]]),
      becamePlanetAt: new Map([['c1', Infinity]]),
      latestEvents: [{ at: NaN, kind: 'launch', mint: 'M0', companyId: 'c1', ruleId: null, detailJson: '{"a":1e999}' }],
    });
    const norms = new Map([['c1', { avgDailyVolume7dUsd: NaN, usualActivityUsd: Infinity, daysRecorded: NaN }]]);
    const files: unknown[] = [
      buildSystem(s, norms), buildSystem(s, noNorms), ...buildPlanets(s).values(), buildArrivals(s), ...buildTables(s, 1),
    ];
    for (const f of files) {
      const text = encode(f).toString('utf8');
      expect(text).not.toMatch(/NaN|Infinity|undefined/);
      expect(JSON.parse(text)).toEqual(f);
    }
    expect(buildSystem(s, noNorms).companies[0]?.planet?.bodies).toEqual([['M0', 0, null, 0, 0], ['M1', 2, null, 0, 0], ['M2', 2, null, 0, 0]]);
  });
});

describe('size', () => {
  it('20,000 bodies on 60 planets, with as many faded again, give a system.json under 2.5 MB and planets files under 1.5 MB each', () => {
    const companies: Co[] = [];
    const memecoins: Coin[] = [];
    for (let c = 0; c < 60; c++) {
      const id = `company-${String(c).padStart(2, '0')}`;
      companies.push(co(id));
      for (let i = 0; i < 668; i++) {
        memecoins.push(coin(`${c}-${i}`.padEnd(44, 'S'), id, {
          tier: i < 334 ? 'dust' : 'faded', liquidityUsd: 123456.78, volume24hUsd: 98765.4, name: 'N'.repeat(40), symbol: 'S'.repeat(10),
        }));
      }
    }
    const s = snap({ companies, memecoins });
    expect(encode(buildSystem(s, noNorms)).length).toBeLessThan(2.5 * 1024 * 1024);
    for (const f of buildPlanets(s).values()) expect(encode(f).length).toBeLessThan(1.5 * 1024 * 1024);
  });
});

describe('contentHash', () => {
  it('is 16 lowercase hex characters and changes with the bytes', () => {
    const h = contentHash(encode({ a: 1 }));
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(contentHash(encode({ a: 2 }))).not.toBe(h);
    expect(contentHash(encode({ a: 1 }))).toBe(h);
  });
});
