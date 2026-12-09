import { ALL_RULES, cleanText, keys } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import {
  hasMoonsFile,
  readArrivals,
  readChunk,
  readMeta,
  readMoons,
  readPlanet,
  readReplayState,
  readRulesInForce,
  readSystem,
} from '../src/data/validate.js';
import { addr, arrival, arrivals, body, chunk, company, json, meta, moons, planetEntry, row, sampleFiles, system } from './data-fixtures.js';

const cp = String.fromCodePoint;

describe('validation of published files', () => {
  it('cuts dollar bars and event thresholds down to whole dollars, and leaves other values alone', () => {
    const m = readMeta(json({ ...meta(), rules: { ...meta().rules, moonLiquidityUsd: 50000.5, activeVolumeUsd: 1.9, surgeRatio: 2.5, moonDemoteMinGapSec: 86400 } }));
    expect(m?.rules.moonLiquidityUsd).toBe(50000);
    expect(m?.rules.activeVolumeUsd).toBe(1);
    expect(m?.rules.surgeRatio).toBe(2.5);
    expect(m?.rules.moonDemoteMinGapSec).toBe(86400);
    const e = readArrivals(json(arrivals([arrival({ kind: 'promoted', detail: { liquidityUsd: 61234.99, threshold: 50000.5 } })])));
    expect(e?.events[0]?.detail).toEqual({ liquidityUsd: 61234.99, threshold: 50000 });
  });

  it('names as in force only the rules meta carries as numbers', () => {
    expect([...readRulesInForce(json(meta()))].sort()).toEqual([...ALL_RULES].sort());
    const { moonVolumeUsd: _v, moonSilentDays: _s, ...v5 } = meta().rules;
    const old = readRulesInForce(json({ ...meta(), rules: v5 }));
    expect(old.size).toBe(12);
    expect(old.has('moonVolumeUsd')).toBe(false);
    expect(old.has('moonSilentDays')).toBe(false);
    // Missing, not a number, or not finite: not in force. An unknown key is ignored.
    expect(readRulesInForce(json({ ...meta(), rules: { ...meta().rules, moonVolumeUsd: '5000', normDays: null, somethingNew: 3 } })).size).toBe(12);
    expect(readRulesInForce(json({ ...meta(), rules: undefined })).size).toBe(0);
    expect(readRulesInForce(null).size).toBe(0);
    // The sample is recorder-v6 data: all fourteen rules are in force, the volume bar and the silence limit included.
    const sample = readRulesInForce(JSON.parse(sampleFiles().get(keys.meta)!.toString('utf8')));
    expect([...sample].sort()).toEqual([...ALL_RULES].sort());
    expect(sample.size).toBe(14);
  });

  it('accepts every file of the sample', () => {
    const files = sampleFiles();
    // meta, system, arrivals and moons, then one file per planet and one per table chunk, as meta lists them,
    // and the replay state file when meta names one.
    const listed = readMeta(JSON.parse(files.get(keys.meta)!.toString('utf8')))!;
    const expectedPlanets = Object.keys(listed.files.planets).length;
    const expectedChunks = listed.files.tables!.chunks;
    const expectedReplay = listed.files.replay === null ? 0 : 1;
    expect(files.size).toBe(4 + expectedPlanets + expectedChunks + expectedReplay);
    // A planet file for each planet, the stand-in company (a planet outside the heat ranking) included.
    expect(expectedPlanets).toBe(listed.counts.planets + listed.counts.standIns);
    expect(expectedChunks).toBeGreaterThan(0);
    // The sample is a real capture with a replay file: it is held and named by meta.
    expect(expectedReplay).toBe(1);
    const parse = (key: string): unknown => JSON.parse(files.get(key)!.toString('utf8'));
    let planets = 0;
    let chunks = 0;
    for (const key of files.keys()) {
      const raw = parse(key) as Record<string, unknown>;
      if (key === 'meta.json') {
        const m = readMeta(raw);
        expect(m).not.toBeNull();
        expect(Object.keys(m!.files.planets).length).toBe(Object.keys((raw['files'] as { planets: object }).planets).length);
      } else if (key === 'system.json') {
        const s = readSystem(raw);
        expect(s?.companies.length).toBe((raw['companies'] as unknown[]).length);
        const bodies = (c: { planet?: { bodies: unknown[] } }): number => c.planet?.bodies.length ?? 0;
        const sum = (cs: Array<{ planet?: { bodies: unknown[] } }>): number => cs.reduce((a, c) => a + bodies(c), 0);
        expect(sum(s!.companies)).toBe(sum(raw['companies'] as Array<{ planet?: { bodies: unknown[] } }>));
      } else if (key === 'arrivals.json') {
        expect(readArrivals(raw)?.events.length).toBe((raw['events'] as unknown[]).length);
      } else if (key === 'moons.json') {
        expect(readMoons(raw)?.moons.length).toBe((raw['moons'] as unknown[]).length);
      } else if (key.startsWith('planets/')) {
        planets += 1;
        expect(readPlanet(raw)?.memecoins.length).toBe((raw['memecoins'] as unknown[]).length);
      } else if (key.startsWith('tables/')) {
        chunks += 1;
        expect(readChunk(raw)?.rows.length).toBe((raw['rows'] as unknown[]).length);
      } else if (key === keys.replayState) {
        expect(expectedReplay).toBe(1);
        // A valid file reads back as itself.
        expect(readReplayState(raw)).toEqual(raw);
        const replay = readReplayState(raw);
        expect(replay).not.toBeNull();
        expect(replay!.coins.length).toBeGreaterThan(0);
        expect(replay!.from).not.toBeNull();
      } else {
        throw new Error(`unexpected sample file ${key}`);
      }
    }
    expect(planets).toBe(expectedPlanets);
    expect(chunks).toBe(expectedChunks);
    // A valid file reads back as itself: nothing in the sample needed cleaning.
    expect(readSystem(parse('system.json'))).toEqual(parse('system.json'));
    // The sample is from before the market cap and FDV: its rows read back with both null and nothing else changed.
    const withNulls = (f: { moons: object[] }) => ({ ...f, moons: f.moons.map((r) => ({ ...r, marketCapUsd: null, fdvUsd: null })) });
    expect(readMoons(parse('moons.json'))).toEqual(withNulls(parse('moons.json') as { moons: object[] }));
  });

  it('drops a row whose mint is not base58 and keeps its neighbours', () => {
    const good1 = row({ mint: addr('one') });
    const good2 = row({ mint: addr('two') });
    const bad = row({ mint: 'not base58 0OIl!' });
    const badPool = row({ mint: addr('three'), topPool: 'javascript:alert(1)' });
    const c = readChunk(json(chunk([good1, bad, badPool, good2])));
    expect(c?.rows.map((r) => r.mint)).toEqual([good1.mint, good2.mint]);
    const p = readPlanet(json({ version: 1, companyId: 'nvidia', memecoins: [good1, bad].map(({ companyId: _, ...m }) => m) }));
    expect(p?.memecoins.map((r) => r.mint)).toEqual([good1.mint]);
    const s = readSystem(
      json(system([company({ planet: planetEntry({ bodies: [body(addr('one'), 1, 5, 5), body('bad mint', 1, 5, 5), body(addr('two'), 2, 1, 0)] }) })])),
    );
    expect(s?.companies[0]?.planet?.bodies.map((b) => b[0])).toEqual([addr('one'), addr('two')]);
    const a = readArrivals(json(arrivals([arrival({ mint: '<b>' }), arrival()])));
    expect(a?.events.length).toBe(1);
    // Only the kinds the feed shows: fades, revivals and anything unknown are dropped.
    const kinds = readArrivals(json(arrivals(['launch', 'faded', 'revived', 'promoted', 'demoted', 'star_to_planet', 'x'].map((kind) => arrival({ kind })))));
    expect(kinds?.events.map((e) => e.kind)).toEqual(['launch', 'promoted', 'demoted', 'star_to_planet']);
  });

  it('cleans hostile names and symbols again', () => {
    const hostile = `Ev${cp(0x202e)}il${cp(0x200b)}${cp(0xe0041)} <script>x</script>`;
    const emoji = cp(0x1f680).repeat(200);
    const r = row({ name: hostile, symbol: emoji, originDex: `pump${cp(0x0007)}`, dexes: [`a${cp(0x2066)}`, '   ', 'raydium'] });
    const c = readChunk(json(chunk([r])));
    const out = c!.rows[0]!;
    expect(out.name).toBe('Evil <script>x</script>');
    expect(out.name).toBe(cleanText(hostile));
    expect([...out.symbol!].length).toBe(80);
    expect(out.originDex).toBe('pump');
    expect(out.dexes).toEqual(['a', 'raydium']);
    const s = readSystem(json(system([company({ name: `${cp(0x200f)}`, symbol: `nv${cp(0x202e)}da` })])));
    expect(s?.companies[0]?.name).toBeNull();
    expect(s?.companies[0]?.symbol).toBe('nvda');
    const e = readArrivals(json(arrivals([arrival({ name: `a${cp(0xfeff)}b`, symbol: null })])));
    expect(e?.events[0]?.name).toBe('ab');
    expect(e?.events[0]?.symbol).toBeNull();
  });

  it('decodes the HTML entities the API sends in names and symbols, once', () => {
    const r = row({ name: 'S&amp;P 500', symbol: '&lt;img src=x&gt;', originDex: 'pump&amp;fun' });
    const out = readChunk(json(chunk([r])))!.rows[0]!;
    expect(out.name).toBe('S&P 500');
    expect(out.symbol).toBe('<img src=x>');
    // One pass: an escaped entity becomes the entity's text, never the character.
    const once = readChunk(json(chunk([row({ name: '&amp;lt;b&amp;gt; &quot;x&quot; &#39;y&apos; &amp;amp;' })])))!.rows[0]!;
    expect(once.name).toBe('&lt;b&gt; "x" \'y\' &amp;');
    // Unknown or numeric entities other than &#39; are left as they are.
    expect(readChunk(json(chunk([row({ name: '&nbsp;&#60;&copy;' })])))!.rows[0]!.name).toBe('&nbsp;&#60;&copy;');
    const s = readSystem(json(system([company({ name: 'AT&amp;T', symbol: 'T&amp;' })])));
    expect(s?.companies[0]?.name).toBe('AT&T');
    expect(s?.companies[0]?.symbol).toBe('T&');
    expect(readArrivals(json(arrivals([arrival({ name: 'Tom &amp; Jerry' })])))?.events[0]?.name).toBe('Tom & Jerry');
  });

  it('keeps a company id byte for byte: entities in it are not decoded', () => {
    const s = readSystem(json(system([company({ id: 'at&amp;t' })])));
    expect(s?.companies[0]?.id).toBe('at&amp;t');
  });

  it('reads the recorder-v4 shapes: issuers with mints, rows without details, meta without a moons hash', () => {
    const v4Company = {
      ...company(),
      assetType: undefined,
      issuers: [{ id: 'xstocks-ecosystem', name: 'xStocks', mints: [addr('zeta'), 'bad mint', addr('gamma')] }],
      planet: { ...planetEntry(), bodies: [[addr('one'), 1, null, 10, 0]] },
    };
    const s = readSystem(json(system([v4Company as never])));
    const c = s!.companies[0]!;
    expect(c.assetType).toBeNull();
    expect(c.issuers[0]?.tokens).toEqual([
      { mint: addr('zeta'), symbol: null, priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null },
      { mint: addr('gamma'), symbol: null, priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null },
    ]);
    expect(c.planet?.bodies[0]).toEqual([addr('one'), 1, null, 10, 0]);

    const { change24hPct: _a, quoteMint: _b, dexes: _c, details: _d, ...v4Row } = row();
    const r = readChunk(json(chunk([v4Row as never])))!.rows[0]!;
    expect(r.change24hPct).toBeNull();
    expect(r.quoteMint).toBeNull();
    expect(r.dexes).toEqual([]);
    expect(r.details).toBeNull();

    const { moons: _m, ...v4Files } = meta().files;
    const m = readMeta(json({ ...meta(), files: v4Files }));
    expect(m).not.toBeNull();
    expect(hasMoonsFile(m!)).toBe(false);
    expect(hasMoonsFile(readMeta(json(meta()))!)).toBe(true);
    expect(m!.files.system).toBe('aaaaaaaaaaaaaaaa');
  });

  it('keeps details whose values are all null as published', () => {
    const details = {
      holders: null,
      top10Pct: null,
      mintAuthority: null,
      freezeAuthority: null,
      detailsFetchedAt: null,
      lockedLiquidityPct: null,
      lockedFetchedAt: null,
    };
    const r = readMoons(json(moons([row({ tier: 'moon', details })])))!.moons[0]!;
    expect(r.details).toEqual(details);
  });

  it('returns null for a string, an array, null, or an object with the wrong version', () => {
    const readers = [readMeta, readSystem, readArrivals, readPlanet, readMoons, readChunk];
    for (const read of readers) {
      expect(read('{"version":1}')).toBeNull();
      expect(read([])).toBeNull();
      expect(read(null)).toBeNull();
      expect(read(undefined)).toBeNull();
    }
    expect(readMeta(json({ ...meta(), version: 2 }))).toBeNull();
    expect(readSystem(json({ ...system([]), version: 2 }))).toBeNull();
    expect(readArrivals(json({ ...arrivals([]), version: 2 }))).toBeNull();
    expect(readPlanet({ version: 2, companyId: 'nvidia', memecoins: [] })).toBeNull();
    expect(readMoons(json({ ...moons([]), version: 2 }))).toBeNull();
    expect(readChunk(json({ ...chunk([]), version: 2 }))).toBeNull();
    // A file whose main list is not a list, or a meta naming no system file, is not a file of that kind.
    expect(readSystem({ version: 1, companies: {} })).toBeNull();
    expect(readMeta(json({ ...meta(), files: { ...meta().files, system: 42 } }))).toBeNull();
    expect(readMeta(json({ ...meta(), state: 'unknown' }))).toBeNull();
    // A table list no publisher could write is no table list, not a flood of requests.
    expect(readMeta(json({ ...meta(), files: { ...meta().files, tables: { version: 1, chunks: 1e9 } } }))?.files.tables).toBeNull();
    expect(readMeta(json({ ...meta(), files: { ...meta().files, planets: { nvidia: 'not a hash', apple: 'eeeeeeeeeeeeeeee' } } }))?.files.planets).toEqual({
      apple: 'eeeeeeeeeeeeeeee',
    });
  });

  it('reads files.replay when its hash and build time are well formed, and gives null otherwise', () => {
    const replay = { state: 'eeeeeeeeeeeeeeee', builtAt: 1_796_430_000 };
    expect(readMeta(json(meta({}, { replay })))?.files.replay).toEqual(replay);
    expect(readMeta(json(meta({}, { replay: { ...replay, builtAt: 0 } })))?.files.replay).toEqual({ ...replay, builtAt: 0 });
    // A recorder-v6 meta has no replay field at all.
    const { replay: _r, ...v6Files } = meta().files;
    expect(readMeta(json({ ...meta(), files: v6Files }))?.files.replay).toBeNull();
    for (const bad of [
      null,
      'eeeeeeeeeeeeeeee',
      { state: 'not a hash', builtAt: 1 },
      { state: 'EEEEEEEEEEEEEEEE', builtAt: 1 },
      { state: 'eeeeeeeeeeeeeeee' },
      { state: 'eeeeeeeeeeeeeeee', builtAt: -1 },
      { state: 'eeeeeeeeeeeeeeee', builtAt: 1.5 },
      { state: 'eeeeeeeeeeeeeeee', builtAt: '1' },
    ]) {
      const m = readMeta(json({ ...meta(), files: { ...meta().files, replay: bad } }));
      // A bad replay field never costs the rest of meta.
      expect(m?.files.system).toBe(meta().files.system);
      expect(m?.files.replay).toBeNull();
    }
  });

  it('reads the market cap and FDV: absent is null (a recorder-v7 file), unusable is null and the row is kept', () => {
    const { marketCapUsd: _a, fdvUsd: _b, ...v7Row } = row();
    const old = readChunk(json(chunk([v7Row as never])))!.rows[0]!;
    expect(old).toMatchObject({ marketCapUsd: null, fdvUsd: null });
    for (const bad of ['5', 0, -3, NaN, null]) {
      const r = readChunk({ ...(json(chunk([])) as object), rows: [{ ...row(), marketCapUsd: bad, fdvUsd: bad }] })!.rows;
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ marketCapUsd: null, fdvUsd: null });
    }
    expect(readChunk(json(chunk([row({ marketCapUsd: 1234.5, fdvUsd: 99999 })])))!.rows[0]).toMatchObject({ marketCapUsd: 1234.5, fdvUsd: 99999 });
  });

  it('a non-finite or string number becomes null, never 0', () => {
    const r = readChunk({
      ...(json(chunk([])) as object),
      rows: [{ ...row(), liquidityUsd: '5000', volume24hUsd: null, priceUsd: 1e400, change24hPct: 'NaN', lastActiveAt: true }],
    })!.rows[0]!;
    expect(r.liquidityUsd).toBeNull();
    expect(r.volume24hUsd).toBeNull();
    expect(r.priceUsd).toBeNull();
    expect(r.change24hPct).toBeNull();
    expect(r.lastActiveAt).toBeNull();
    // A zero stays a zero.
    expect(readChunk(json(chunk([row({ volume24hUsd: 0 })])))!.rows[0]!.volume24hUsd).toBe(0);
    const s = readSystem(json(system([company({ priceUsd: 'x' as never, planet: planetEntry({ bodies: [[addr('one'), 1, null, 'x', null] as never] }) })])));
    expect(s!.companies[0]!.priceUsd).toBeNull();
    expect(s!.companies[0]!.planet!.bodies[0]).toEqual([addr('one'), 1, null, null, null]);
  });

  it('drops a row with a tier outside the four and a body with a code outside the three', () => {
    const c = readChunk(json(chunk([row({ tier: 'comet' as never }), row({ mint: addr('two') })])));
    expect(c?.rows.map((r) => r.mint)).toEqual([addr('two')]);
    const s = readSystem(json(system([company({ planet: planetEntry({ bodies: [body(addr('one'), 3 as never, 1, 1), body(addr('two'), 0, 1, 1)] }) })])));
    expect(s?.companies[0]?.planet?.bodies.map((b) => b[0])).toEqual([addr('two')]);
  });
});
