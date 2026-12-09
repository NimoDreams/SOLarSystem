import { describe, expect, it } from 'vitest';
import { ARRIVALS_LIMIT, BASE_CURRENCIES, EXCLUDED_TOKENS, RULES, activity } from '@solarsystem/shared';
import { openDb } from '../src/db.js';
import { takeSnapshot } from '../src/publish/snapshot.js';
import {
  buildArrivals, buildMeta, buildMoons, buildPlanets, buildSystem, buildTables, contentHash, encode, type PlanetNorm,
} from '../src/publish/build.js';
import type { Snapshot } from '../src/publish/snapshot.js';

const T = 1_800_000_000;
type Coin = Snapshot['memecoins'][number];
type Co = Snapshot['companies'][number];

const co = (id: string, o: Partial<Co> = {}): Co => ({
  id, symbol: id.toUpperCase(), name: `Company ${id}`, unlisted: false, hasSolana: true,
  priceUsd: 10, marketCapUsd: 1000, volumeUsd: 100, marketsUpdatedAt: T - 60, assetType: null, ...o,
});
type Tok = Snapshot['tokens'][number];
const tok = (mint: string, companyId: string, o: Partial<Tok> = {}): Tok => ({
  mint, companyId, issuerId: null, issuerName: null, symbol: null, priceUsd: null, liquidityUsd: null, volume24hUsd: null,
  change24hPct: null, fetchedAt: null, ...o,
});
const coin = (mint: string, companyId: string, o: Partial<Coin> = {}): Coin => ({
  mint, companyId, name: `Coin ${mint}`, symbol: mint, originDex: 'pump-fun', tier: 'dust', tierSince: T - 100,
  firstPoolCreatedAt: T - 1000, lastActiveAt: T - 10, liquidityUsd: 10, volume24hUsd: 5, priceUsd: 1,
  lowLiquidityStreak: 0, lowSince: null, poolCount: 1, topPool: `P-${mint}`,
  change24hPct: null, marketCapUsd: null, fdvUsd: null, quoteMint: 'Q1', dexes: [], details: null, ...o,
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
        tok('T3', 'c1'),
        tok('T2', 'c1', { issuerId: 'zeta', issuerName: 'Zeta' }),
        tok('T1', 'c1', { issuerId: 'zeta', issuerName: 'Zeta' }),
        tok('T0', 'c1', { issuerId: 'alpha', issuerName: 'Alpha' }),
        tok('X', 'other', { issuerId: 'alpha', issuerName: 'Nope' }),
      ],
    });
    const bare = (mint: string) => ({ mint, symbol: null, priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null });
    expect(buildSystem(s, noNorms).companies[0]?.issuers).toEqual([
      { id: 'alpha', name: 'Alpha', tokens: [bare('T0')] },
      { id: 'unknown', name: null, tokens: [bare('T3')] },
      { id: 'zeta', name: 'Zeta', tokens: [bare('T1'), bare('T2')] },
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
    tokens: [tok('T1', 'c1', { issuerId: 'i', issuerName: 'I' })],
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
      tokens: [tok('T1', 'c1', { issuerId: 'i', issuerName: bad })],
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
        { at: T - 1, kind: 'promoted', mint: 'M1', companyId: 'c1', ruleId: 'moonLiquidityUsd', detailJson: '{"liquidityUsd":60000,"s":"x","n":null,"o":{"a":1}}' },
        { at: T - 2, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: '{not json' },
        { at: T - 3, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: '[1,2]' },
        { at: T - 4, kind: 'launch', mint: 'M1', companyId: 'c1', ruleId: null, detailJson: null },
      ],
    });
    const ev = buildArrivals(s).events;
    expect(ev.map((e) => e.at)).toEqual([T - 1, T - 2, T - 3, T - 4]);
    expect(ev[0]).toEqual({
      at: T - 1, kind: 'promoted', mint: 'M1', companyId: 'c1', symbol: 'ONE', name: 'One', originDex: 'raydium',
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
    const meta = buildMeta(s, { system: 'h1', arrivals: 'h2', moons: 'h3', planets: { b: 'p2', a: 'p1' }, tables: { version: 7, chunks: 1 }, replay: null });
    expect(meta).toMatchObject({
      version: 1, generatedAt: T, state: 'paused', recordingStartedAt: T - 5000, lastRecordedAt: T - 30,
      counts: { pools: 3, companies: 2, planets: 1, standIns: 0, stars: 1, memecoins: { moon: 1, asteroid: 0, dust: 0, faded: 1 } },
      files: { system: 'h1', arrivals: 'h2', moons: 'h3', planets: { a: 'p1', b: 'p2' }, tables: { version: 7, chunks: 1 }, replay: null },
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
    const meta = buildMeta(s, { system: 'h', arrivals: 'h', moons: 'h', planets: {}, tables: null, replay: null });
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
        lastActiveAt: n, lowSince: n, poolCount: n, change24hPct: n,
        details: { holders: n, top10Pct: n, mintAuthority: null, freezeAuthority: null, detailsFetchedAt: n, lockedLiquidityPct: n, lockedFetchedAt: n },
      })),
      tokens: bad.map((n, i) => tok(`T${i}`, 'c1', { priceUsd: n, liquidityUsd: n, volume24hUsd: n, change24hPct: n, fetchedAt: n })),
      launches24h: new Map([['c1', NaN]]),
      becamePlanetAt: new Map([['c1', Infinity]]),
      latestEvents: [{ at: NaN, kind: 'launch', mint: 'M0', companyId: 'c1', ruleId: null, detailJson: '{"a":1e999}' }],
    });
    const norms = new Map([['c1', { avgDailyVolume7dUsd: NaN, usualActivityUsd: Infinity, daysRecorded: NaN }]]);
    const files: unknown[] = [
      buildSystem(s, norms), buildSystem(s, noNorms), ...buildPlanets(s).values(), buildArrivals(s), ...buildTables(s, 1), buildMoons(s),
    ];
    for (const f of files) {
      const text = encode(f).toString('utf8');
      expect(text).not.toMatch(/NaN|Infinity|undefined/);
      expect(JSON.parse(text)).toEqual(f);
    }
    expect(buildSystem(s, noNorms).companies[0]?.planet?.bodies).toEqual([['M0', 0, null, null, null], ['M1', 2, null, null, null], ['M2', 2, null, null, null]]);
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

describe('new fields', () => {
  it('system.json carries assetType and, per issuer, each token with its symbol and Solana figures, ordered by mint', () => {
    const s = snap({
      companies: [co('c1', { assetType: 'Stock' })],
      tokens: [
        tok('T2', 'c1', { issuerId: 'i', issuerName: 'I', symbol: 'TSLAx', priceUsd: 250.5, liquidityUsd: 9000, volume24hUsd: 400, change24hPct: -1.5, fetchedAt: T - 30 }),
        tok('T1', 'c1', { issuerId: 'i', issuerName: 'I', symbol: 'TSLAr' }),
      ],
    });
    const c = buildSystem(s, noNorms).companies[0];
    expect(c?.assetType).toBe('Stock');
    expect(c?.issuers[0]?.tokens).toEqual([
      { mint: 'T1', symbol: 'TSLAr', priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null },
      { mint: 'T2', symbol: 'TSLAx', priceUsd: 250.5, liquidityUsd: 9000, volume24hUsd: 400, change24hPct: -1.5, fetchedAt: T - 30 },
    ]);
  });

  it('a token with no stock_tokens row has null figures, not zeros', () => {
    const s = snap({ companies: [co('c1')], tokens: [tok('T1', 'c1', { issuerId: 'i' })] });
    const t = buildSystem(s, noNorms).companies[0]?.issuers[0]?.tokens[0];
    expect(t).toMatchObject({ priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null });
    expect(JSON.stringify(t)).not.toMatch(/:0[,}]/);
  });

  it('a body with unknown liquidity or volume carries null; a known zero stays 0', () => {
    const s = snap({
      companies: [co('c1')],
      memecoins: [
        coin('A', 'c1', { firstPoolCreatedAt: 1, liquidityUsd: null, volume24hUsd: null }),
        coin('B', 'c1', { firstPoolCreatedAt: 2, liquidityUsd: 0, volume24hUsd: 7.4 }),
      ],
    });
    const planet = buildSystem(s, noNorms).companies[0]?.planet;
    expect(planet?.bodies).toEqual([['A', 2, 1, null, null], ['B', 2, 2, 0, 7]]);
    expect(planet?.liquidityUsd).toBe(0);
    expect(planet?.volume24hUsd).toBe(7);
  });

  it('rows carry the 24h change, the quote mint, the sorted de-duplicated DEX list (at most 8, cleaned) and details', () => {
    const details = { holders: 5, top10Pct: 41.2, mintAuthority: true, freezeAuthority: false, detailsFetchedAt: T - 3, lockedLiquidityPct: 100, lockedFetchedAt: T - 4 };
    const dexes = ['raydium', 'orca', 'b\u202Eb', 'orca', '\u202E', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'];
    const s = snap({
      companies: [co('c1')],
      memecoins: [coin('M1', 'c1', { change24hPct: -3.5, quoteMint: 'QQ', dexes, details }), coin('M2', 'c1')],
    });
    const rows = [buildPlanets(s).get('c1')?.memecoins[0], buildTables(s, 1)[0]?.rows[0]];
    for (const r of rows) {
      expect(r).toMatchObject({ change24hPct: -3.5, quoteMint: 'QQ', details });
      expect(r?.dexes).toEqual(['bb', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']);
    }
    expect(buildPlanets(s).get('c1')?.memecoins[1]).toMatchObject({ change24hPct: null, details: null, dexes: [] });
  });

  it('every row carries the market cap and FDV, null when it has none or a stored value is not finite', () => {
    const s = snap({
      companies: [co('c1')],
      memecoins: [
        coin('M1', 'c1', { marketCapUsd: 1234.5, fdvUsd: 99999, tier: 'moon' }),
        coin('M2', 'c1'),
        coin('M3', 'c1', { marketCapUsd: NaN, fdvUsd: Infinity }),
      ],
    });
    const planet = buildPlanets(s).get('c1')!.memecoins;
    const moons = buildMoons(s).moons;
    const table = buildTables(s, 10).flatMap((c) => c.rows);
    const of = (rows: Array<{ mint: string }>, mint: string) => rows.find((r) => r.mint === mint);
    for (const rows of [planet, table]) {
      expect(of(rows, 'M1')).toMatchObject({ marketCapUsd: 1234.5, fdvUsd: 99999 });
      expect(of(rows, 'M2')).toMatchObject({ marketCapUsd: null, fdvUsd: null });
      expect(of(rows, 'M3')).toMatchObject({ marketCapUsd: null, fdvUsd: null });
    }
    expect(of(moons, 'M1')).toMatchObject({ marketCapUsd: 1234.5, fdvUsd: 99999 });
  });

  it('moons.json holds exactly the moons as table rows, by company id then mint', () => {
    const s = snap({
      companies: [co('c1'), co('c2')],
      memecoins: [
        coin('B', 'c2', { tier: 'moon' }), coin('A', 'c2', { tier: 'moon' }), coin('Z', 'c1', { tier: 'moon' }),
        coin('D', 'c1', { tier: 'dust' }), coin('F', 'c1', { tier: 'faded' }), coin('S', 'c1', { tier: 'asteroid' }),
      ],
    });
    const m = buildMoons(s);
    expect(m.version).toBe(1);
    expect(m.moons.map((r) => [r.companyId, r.mint])).toEqual([['c1', 'Z'], ['c2', 'A'], ['c2', 'B']]);
    expect(buildTables(s, 1)[0]?.rows.find((r) => r.mint === 'Z')).toEqual(m.moons[0]);
    expect(buildMoons(snap())).toEqual({ version: 1, moons: [] });
  });

  it('hostile text in an asset type or a token symbol is cleaned or dropped', () => {
    const s = snap({
      companies: [co('c1', { assetType: 'St\u202Eock' }), co('c2', { assetType: '\u200B' })],
      tokens: [tok('T1', 'c1', { symbol: 'T\u200BSLA' }), tok('T2', 'c2', { symbol: '\u202E' })],
    });
    const [c1, c2] = buildSystem(s, noNorms).companies;
    expect(c1?.assetType).toBe('Stock');
    expect(c2?.assetType).toBeNull();
    expect(c1?.issuers[0]?.tokens[0]?.symbol).toBe('TSLA');
    expect(c2?.issuers[0]?.tokens[0]?.symbol).toBeNull();
    expect(encode(buildSystem(s, noNorms)).toString('utf8')).not.toMatch(/[\u200B\u202E]/);
  });

  it('arrivals leave out faded and revived events and never exceed 200', () => {
    const ev = (i: number, kind: string) => ({ at: T - i, kind, mint: `M${i}`, companyId: 'c1', ruleId: null, detailJson: null });
    const s = snap({
      latestEvents: [
        ev(1, 'faded'), ev(2, 'revived'), ev(3, 'launch'), ev(4, 'star_to_planet'), ev(5, 'promoted'), ev(6, 'demoted'), ev(7, 'surprise'),
        ...Array.from({ length: 300 }, (_, i) => ev(10 + i, 'launch')),
      ],
    });
    const kinds = buildArrivals(s).events.map((e) => e.kind);
    expect(kinds.slice(0, 4)).toEqual(['launch', 'star_to_planet', 'promoted', 'demoted']);
    expect(kinds).toHaveLength(ARRIVALS_LIMIT);
    expect(kinds).not.toContain('faded');
    expect(kinds).not.toContain('revived');
  });
});

describe('size with tokens', () => {
  it('1,100 companies with 3 issuer tokens each give a system.json under 2.5 MB alongside 20,000 bodies', () => {
    const companies: Co[] = [];
    const tokens: Tok[] = [];
    const memecoins: Coin[] = [];
    for (let c = 0; c < 1100; c++) {
      const id = `company-${String(c).padStart(4, '0')}`;
      companies.push(co(id, { name: 'C'.repeat(30), assetType: 'Tokenized stock' }));
      for (let t = 0; t < 3; t++) {
        tokens.push(tok(`${c}-${t}`.padEnd(44, 'T'), id, {
          issuerId: `issuer-${t}`, issuerName: 'Issuer name', symbol: 'TSLAx', priceUsd: 123.456789, liquidityUsd: 123456.78, volume24hUsd: 98765.4, change24hPct: -12.345678, fetchedAt: T,
        }));
      }
    }
    for (let c = 0; c < 60; c++) for (let i = 0; i < 334; i++) memecoins.push(coin(`${c}-${i}`.padEnd(44, 'S'), `company-${String(c).padStart(4, '0')}`, { tier: 'dust', liquidityUsd: 123456.78, volume24hUsd: 98765.4 }));
    const bytes = encode(buildSystem(snap({ companies, tokens, memecoins }), noNorms)).length;
    expect(bytes).toBeLessThan(2.5 * 1024 * 1024);
  });
});

describe('tokens that cannot be memecoins', () => {
  it('appear in no published file, and a company left with none is a star', () => {
    const USDC = BASE_CURRENCIES.find((c) => c.symbol === 'USDC')!.mint;
    const db = openDb(':memory:');
    db.prepare("INSERT INTO companies (id, symbol, name, unlisted, has_solana) VALUES ('tesla', 'TSLA', 'Tesla', 0, 1), ('nvidia', 'NVDA', 'Nvidia', 0, 1)").run();
    db.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol) VALUES ('Q1', 'tesla', 't1', 'TSLAx'), ('Q2', 'nvidia', 't2', 'NVDAx')").run();
    const put = (mint: string, quote: string, companyId: string, tier: string) => {
      db.prepare("INSERT INTO pools (address, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, volume_24h_usd, updated_at) VALUES (?, ?, ?, 'orca', ?, ?, 90000, 9000, ?)")
        .run(`P-${mint}-${quote}`, mint, quote, T - 100, T - 100, T - 100);
      db.prepare("INSERT INTO memecoins (mint, company_id, name, symbol, tier, tier_since) VALUES (?, ?, 'n', 's', ?, ?)").run(mint, companyId, tier, T - 100);
      db.prepare("INSERT INTO events (at, kind, mint, company_id) VALUES (?, 'launch', ?, ?), (?, 'star_to_planet', ?, ?)").run(T - 100, mint, companyId, T - 100, mint, companyId);
    };
    put('M1', 'Q1', 'tesla', 'dust');
    put('Q2', 'Q1', 'tesla', 'moon');
    put(USDC, 'Q2', 'nvidia', 'moon');
    const s = takeSnapshot(db, T);
    const files: unknown[] = [buildSystem(s, noNorms), ...buildPlanets(s).values(), buildArrivals(s), ...buildTables(s, 1), buildMoons(s)];
    const text = JSON.stringify(files);
    expect(text).not.toContain(USDC);
    expect(buildMoons(s).moons).toEqual([]);
    expect([...buildPlanets(s).keys()]).toEqual(['tesla']);
    expect(buildSystem(s, noNorms).companies.map((c) => [c.id, c.kind])).toEqual([['nvidia', 'star'], ['tesla', 'planet']]);
    const meta = buildMeta(s, { system: 'h', arrivals: 'h', moons: 'h', planets: {}, tables: null, replay: null });
    expect(meta.counts).toMatchObject({ pools: 1, planets: 1, stars: 1, memecoins: { moon: 0, asteroid: 0, dust: 1, faded: 0 } });
    // Q2 is still Nvidia's token in system.json, but no table row, moon or arrival names it as a memecoin
    expect(buildTables(s, 1).flatMap((t) => t.rows.map((r) => r.mint))).toEqual(['M1']);
    expect(buildArrivals(s).events.map((a) => a.mint)).toEqual(['M1', 'M1']);
    db.close();
  });

  it('a token the owner excluded, stored by an earlier release under two companies, appears in no published file or count', () => {
    const ANT = EXCLUDED_TOKENS.find((t) => t.symbol === 'ANT')!.mint;
    const db = openDb(':memory:');
    db.prepare("INSERT INTO companies (id, symbol, name, unlisted, has_solana) VALUES ('tesla', 'TSLA', 'Tesla', 0, 1), ('nvidia', 'NVDA', 'Nvidia', 0, 1)").run();
    db.prepare("INSERT INTO company_tokens (mint, company_id, token_id, symbol) VALUES ('Q1', 'tesla', 't1', 'TSLAx'), ('Q2', 'nvidia', 't2', 'NVDAx')").run();
    const put = (mint: string, quote: string, companyId: string, tier: string, kinds: string[]) => {
      db.prepare("INSERT INTO pools (address, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, volume_24h_usd, updated_at) VALUES (?, ?, ?, 'orca', ?, ?, 90000, 9000, ?)")
        .run(`P-${mint}-${quote}`, mint, quote, T - 100, T - 100, T - 100);
      db.prepare("INSERT INTO memecoins (mint, company_id, name, symbol, tier, tier_since, liquidity_usd, volume_24h_usd) VALUES (?, ?, ?, ?, ?, ?, 90000, 9000)")
        .run(mint, companyId, mint === ANT ? 'Anthropic - Backpack Securities' : 'Real Meme', mint === ANT ? 'ANT' : 'REAL', tier, T - 100);
      for (const k of kinds) db.prepare('INSERT INTO events (at, kind, mint, company_id) VALUES (?, ?, ?, ?)').run(T - 100, k, mint, companyId);
    };
    put('M1', 'Q1', 'tesla', 'dust', ['launch', 'star_to_planet']);
    put(ANT, 'Q1', 'tesla', 'moon', ['launch', 'promoted']);
    put(ANT, 'Q2', 'nvidia', 'moon', ['launch', 'star_to_planet', 'promoted']);
    const s = takeSnapshot(db, T);
    const files: unknown[] = [buildSystem(s, noNorms), ...buildPlanets(s).values(), buildArrivals(s), ...buildTables(s, 1), buildMoons(s)];
    const text = JSON.stringify(files);
    expect(text).not.toContain(ANT);
    expect(text).not.toContain('Backpack');
    expect(buildMoons(s).moons).toEqual([]);
    expect([...buildPlanets(s).keys()]).toEqual(['tesla']);
    expect(buildSystem(s, noNorms).companies.map((c) => [c.id, c.kind])).toEqual([['nvidia', 'star'], ['tesla', 'planet']]);
    const meta = buildMeta(s, { system: 'h', arrivals: 'h', moons: 'h', planets: {}, tables: null, replay: null });
    expect(meta.counts).toMatchObject({ pools: 1, planets: 1, stars: 1, memecoins: { moon: 0, asteroid: 0, dust: 1, faded: 0 } });
    expect(buildArrivals(s).events.map((a) => a.mint)).toEqual(['M1', 'M1']);
    db.close();
  });
});
