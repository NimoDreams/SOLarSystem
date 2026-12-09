import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CgClient } from '../src/cg.js';
import { fetchPage, fetchPageDetailed, parseMegafilterPage } from '../src/megafilter.js';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const fixture = (name: string): Json => JSON.parse(readFileSync(resolve(dir, `${name}.json`), 'utf8'));
const clone = (j: Json): Json => structuredClone(j);

function withIncludedRemoved(j: Json): Json {
  const c = clone(j);
  c.included = [];
  return c;
}
function withNulls(j: Json, keys: string[]): Json {
  const c = clone(j);
  for (const k of keys) c.data[0].attributes[k] = null;
  return c;
}
function withFirstPoolDuplicated(j: Json): Json {
  const c = clone(j);
  c.data = [c.data[0], ...c.data];
  return c;
}
function withName(j: Json, name: string): Json {
  const c = clone(j);
  const baseId = c.data[0].relationships.base_token.data.id;
  c.included.find((i: Json) => i.type === 'token' && i.id === baseId).attributes.name = name;
  return c;
}

function withAttr(j: Json, attrs: Json): Json {
  const c = clone(j);
  Object.assign(c.data[0].attributes, attrs);
  return c;
}

describe('parseMegafilterPage', () => {
  it('reads the market cap and FDV, and treats anything unusable as null', () => {
    const f = fixture('megafilter-volume');
    const read = (attrs: Json) => {
      const r = parseMegafilterPage(withAttr(f, attrs))[0]!;
      return [r.marketCapUsd, r.fdvUsd];
    };
    expect(read({ market_cap_usd: '1234.5', fdv_usd: '99999' })).toEqual([1234.5, 99999]);
    for (const bad of [null, undefined, '0', '-5', 'abc', Infinity]) {
      expect(read({ market_cap_usd: bad, fdv_usd: bad })).toEqual([null, null]);
    }
  });

  it('reads the 24h price change, and treats anything unusable as null', () => {
    const f = fixture('megafilter-volume');
    expect(parseMegafilterPage(f)[0]!.change24hPct).toBe(1.63);
    expect(parseMegafilterPage(withAttr(f, { price_change_percentage: { h24: 'abc' } }))[0]!.change24hPct).toBeNull();
    expect(parseMegafilterPage(withAttr(f, { price_change_percentage: null }))[0]!.change24hPct).toBeNull();
    expect(parseMegafilterPage(withAttr(f, { price_change_percentage: {} }))[0]!.change24hPct).toBeNull();
  });

  it('parses a real page into 20 well-formed rows', () => {
    for (const name of ['megafilter-newest', 'megafilter-volume']) {
      const rows = parseMegafilterPage(fixture(name));
      expect(rows).toHaveLength(20);
      for (const r of rows) {
        expect(r.address).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
        expect(r.quoteMint).toBeTruthy();
        expect(r.baseMint).toBeTruthy();
        expect(r.dex).toBeTruthy();
        expect(Number.isInteger(r.createdAt)).toBe(true);
      }
    }
  });

  it('maps fields from the first fixture pool', () => {
    expect(parseMegafilterPage(fixture('megafilter-newest'))[0]).toMatchObject({
      address: fixture('megafilter-newest').data[0].attributes.address,
      createdAt: Math.floor(Date.parse(fixture('megafilter-newest').data[0].attributes.pool_created_at) / 1000),
      dex: fixture('megafilter-newest').data[0].relationships.dex.data.id,
      liquidityUsd: Number(fixture('megafilter-newest').data[0].attributes.reserve_in_usd),
    });
  });

  it('never throws on malformed input', () => {
    expect(parseMegafilterPage(null)).toEqual([]);
    expect(parseMegafilterPage({ data: 'x' })).toEqual([]);
    expect(parseMegafilterPage({ data: [null, 5, {}], included: 'x' })).toEqual([]);
  });

  it('skips rows with no quote token', () => {
    expect(parseMegafilterPage(withIncludedRemoved(fixture('megafilter-newest')))).toEqual([]);
  });

  it('turns missing numbers into null', () => {
    expect(parseMegafilterPage(withNulls(fixture('megafilter-newest'), ['reserve_in_usd', 'volume_usd']))[0]).toMatchObject({
      liquidityUsd: null,
      volume24hUsd: null,
    });
  });

  it('keeps one row per address', () => {
    expect(parseMegafilterPage(withFirstPoolDuplicated(fixture('megafilter-newest')))).toHaveLength(20);
  });

  it('cleans and truncates names', () => {
    const rows = parseMegafilterPage(withName(fixture('megafilter-newest'), '\u0007  <b>' + 'x'.repeat(10000)));
    expect(rows[0]!.baseName.length).toBe(64);
    expect(rows[0]!.baseName.startsWith('<b>x')).toBe(true);
  });
});

describe('fetchPage', () => {
  it('requests the megafilter with the exact parameters', async () => {
    const calls: Array<{ path: string; params: unknown }> = [];
    const cg: CgClient = {
      async get(path, params) {
        calls.push({ path, params });
        return fixture('megafilter-volume');
      },
    };
    const rows = await fetchPage(cg, 'h24_volume_usd_desc', 3);
    expect(rows).toHaveLength(20);
    expect(calls).toEqual([
      {
        path: '/onchain/pools/megafilter',
        params: {
          networks: 'solana',
          quote_token_preset: 'rwa_stock',
          include: 'quote_token,dex,base_token',
          sort: 'h24_volume_usd_desc',
          page: 3,
        },
      },
    ]);
  });
});

describe('fetchPageDetailed', () => {
  const clientOf = (body: unknown) => ({ get: async () => body });
  it('reports the raw data length next to the parsed rows', async () => {
    const r = await fetchPageDetailed(clientOf(fixture('megafilter-volume')), 'h24_volume_usd_desc', 1);
    expect(r.rows).toHaveLength(20);
    expect(r.rawCount).toBe(20);
  });
  it('reports 0 for an empty list and null when the body has no data array', async () => {
    expect((await fetchPageDetailed(clientOf({ data: [] }), 'h24_volume_usd_desc', 1)).rawCount).toBe(0);
    expect(await fetchPageDetailed(clientOf({ error: 'x' }), 'h24_volume_usd_desc', 1)).toEqual({ rows: [], rawCount: null });
    expect((await fetchPageDetailed(clientOf('nope'), 'h24_volume_usd_desc', 1)).rawCount).toBeNull();
  });
  it('keeps the raw count when every row is malformed', async () => {
    expect(await fetchPageDetailed(clientOf({ data: [{}, {}, {}] }), 'h24_volume_usd_desc', 1)).toEqual({ rows: [], rawCount: 3 });
  });
});
