import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CgClient } from '../src/cg.js';
import { fetchPage, parseMegafilterPage } from '../src/megafilter.js';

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

describe('parseMegafilterPage', () => {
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
