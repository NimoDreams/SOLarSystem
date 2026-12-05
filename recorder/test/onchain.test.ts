import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, type CgClient } from '../src/cg.js';
import { POOLS_PER_CALL, TOKENS_PER_CALL, fetchPoolsMulti, fetchPoolsMultiDetailed, fetchTokenInfo, fetchTokensMulti, parsePoolsMulti, parseTokenInfo, parseTokensMulti } from '../src/onchain.js';
import { SOLANA_MINT } from '../src/rwa.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/tokens-multi.json', import.meta.url), 'utf8')) as unknown;
const MINT = 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8';
const OTHER = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';

function body(opts: { poolBase?: string; change?: unknown; price?: unknown } = {}): unknown {
  return {
    data: [
      {
        id: `solana_${MINT}`,
        type: 'token',
        attributes: {
          address: MINT,
          price_usd: opts.price ?? '12.5',
          total_reserve_in_usd: '3000.5',
          volume_usd: { h24: '700' },
        },
        relationships: { top_pools: { data: [{ id: 'solana_pool1', type: 'pool' }] } },
      },
    ],
    included: [
      {
        id: 'solana_pool1',
        type: 'pool',
        attributes: { price_change_percentage: { h24: 'change' in opts ? opts.change : '-1.5' } },
        relationships: { base_token: { data: { id: `solana_${opts.poolBase ?? MINT}`, type: 'token' } } },
      },
    ],
  };
}

describe('parseTokensMulti', () => {
  it('reads price, liquidity and volume from the fixture', () => {
    const r = parseTokensMulti(fixture);
    expect(r.length).toBeGreaterThan(0);
    for (const t of r) expect(SOLANA_MINT.test(t.mint)).toBe(true);
    expect(r.some((t) => t.priceUsd !== null && t.liquidityUsd !== null)).toBe(true);
  });

  it('reads one token in full', () => {
    expect(parseTokensMulti(body())).toEqual([
      { mint: MINT, priceUsd: 12.5, liquidityUsd: 3000.5, volume24hUsd: 700, change24hPct: -1.5 },
    ]);
  });

  it("takes the 24h change only from a top pool whose base token is the mint", () => {
    expect(parseTokensMulti(body({ poolBase: OTHER }))[0]!.change24hPct).toBeNull();
    expect(parseTokensMulti(body({ change: null }))[0]!.change24hPct).toBeNull();
    expect(parseTokensMulti(body({ change: 'abc' }))[0]!.change24hPct).toBeNull();
    const noIncluded = body() as { included?: unknown };
    delete noIncluded.included;
    expect(parseTokensMulti(noIncluded)[0]!.change24hPct).toBeNull();
  });

  it('turns missing, non-numeric and impossible values into null', () => {
    const r = parseTokensMulti(body({ price: 'x' }))[0]!;
    expect(r.priceUsd).toBeNull();
    const neg = body() as { data: Array<{ attributes: Record<string, unknown> }> };
    neg.data[0]!.attributes.total_reserve_in_usd = '-5';
    neg.data[0]!.attributes.volume_usd = null;
    expect(parseTokensMulti(neg)[0]).toMatchObject({ liquidityUsd: null, volume24hUsd: null });
  });

  it('returns [] for a body with no data array, and skips items it cannot read', () => {
    expect(parseTokensMulti(null)).toEqual([]);
    expect(parseTokensMulti({})).toEqual([]);
    expect(parseTokensMulti({ data: 'x' })).toEqual([]);
    const good = (body() as { data: unknown[] }).data[0];
    const r = parseTokensMulti({ data: [null, 5, { attributes: null }, { attributes: { address: 'not base58!' } }, { attributes: { address: MINT.slice(0, 5) } }, good, good] });
    expect(r.map((t) => t.mint)).toEqual([MINT]);
  });
});

describe('fetchTokensMulti', () => {
  it('makes one call with the mints joined and top pools included', async () => {
    const calls: Array<{ path: string; params?: Record<string, string | number> }> = [];
    const cg: CgClient = { async get(path, params) { calls.push({ path, ...(params ? { params } : {}) }); return body(); } };
    const r = await fetchTokensMulti(cg, [MINT, OTHER]);
    expect(calls).toEqual([{ path: `/onchain/networks/solana/tokens/multi/${MINT},${OTHER}`, params: { include: 'top_pools' } }]);
    expect(r).toHaveLength(1);
  });

  it('refuses more than TOKENS_PER_CALL mints and any mint that is not base58', async () => {
    const cg: CgClient = { async get() { throw new Error('should not be called'); } };
    expect(TOKENS_PER_CALL).toBe(50);
    await expect(fetchTokensMulti(cg, Array(51).fill(MINT))).rejects.toThrow();
    await expect(fetchTokensMulti(cg, [MINT, 'a/b'])).rejects.toThrow();
    await expect(fetchTokensMulti(cg, [])).rejects.toThrow();
  });
});

const infoFixture = JSON.parse(readFileSync(new URL('./fixtures/token-info.json', import.meta.url), 'utf8')) as unknown;
const poolsFixture = JSON.parse(readFileSync(new URL('./fixtures/pools-multi.json', import.meta.url), 'utf8')) as unknown;

function infoBody(a: Record<string, unknown> = {}): unknown {
  return {
    data: {
      attributes: {
        holders: { count: 1234, distribution_percentage: { top_10: '41.5' } },
        mint_authority: 'no',
        freeze_authority: 'yes',
        ...a,
      },
    },
  };
}

describe('parseTokenInfo', () => {
  it('reads holders, top-10 share and the two authorities from the fixture', () => {
    expect(parseTokenInfo(infoFixture)).toEqual({ holders: 176301, top10Pct: 43.2831, mintAuthority: true, freezeAuthority: true });
    const text = JSON.stringify(infoFixture);
    for (const key of ['description', 'websites', 'image_url', 'banner_image_url', 'developer_address']) expect(text).not.toContain(`"${key}"`);
    expect(text).not.toMatch(/_url"|_handle"/);
  });

  it('reads one token in full', () => {
    expect(parseTokenInfo(infoBody())).toEqual({ holders: 1234, top10Pct: 41.5, mintAuthority: false, freezeAuthority: true });
  });

  it('"yes" and "no" become true and false; anything else is unknown', () => {
    for (const [v, want] of [['yes', true], ['no', false], ['YES', null], ['', null], [null, null], [1, null], [true, null]] as const) {
      expect(parseTokenInfo(infoBody({ mint_authority: v }))!.mintAuthority).toBe(want);
      expect(parseTokenInfo(infoBody({ freeze_authority: v }))!.freezeAuthority).toBe(want);
    }
  });

  it('rejects holder counts that are negative or not integers, and shares outside 0 to 100', () => {
    for (const count of [-1, 1.5, '12', null, NaN]) {
      expect(parseTokenInfo(infoBody({ holders: { count, distribution_percentage: { top_10: '10' } } }))!.holders).toBeNull();
    }
    expect(parseTokenInfo(infoBody({ holders: { count: 0, distribution_percentage: { top_10: '10' } } }))!.holders).toBe(0);
    for (const top of ['-0.1', '100.1', 'abc', '', null, 150]) {
      expect(parseTokenInfo(infoBody({ holders: { count: 5, distribution_percentage: { top_10: top } } }))!.top10Pct).toBeNull();
    }
    for (const [top, want] of [['0', 0], ['100', 100], [55, 55]] as const) {
      expect(parseTokenInfo(infoBody({ holders: { count: 5, distribution_percentage: { top_10: top } } }))!.top10Pct).toBe(want);
    }
  });

  it('returns null for a body with no attributes, and nulls for a missing holders block', () => {
    for (const j of [null, 5, 'x', {}, { data: null }, { data: [] }, { data: {} }, { data: { attributes: null } }]) expect(parseTokenInfo(j)).toBeNull();
    expect(parseTokenInfo({ data: { attributes: {} } })).toEqual({ holders: null, top10Pct: null, mintAuthority: null, freezeAuthority: null });
  });
});

describe('fetchTokenInfo', () => {
  it('asks for the mint\'s info and refuses a mint that is not base58', async () => {
    const paths: string[] = [];
    const cg: CgClient = { async get(path) { paths.push(path); return infoBody(); } };
    expect((await fetchTokenInfo(cg, MINT))!.holders).toBe(1234);
    expect(paths).toEqual([`/onchain/networks/solana/tokens/${MINT}/info`]);
    await expect(fetchTokenInfo(cg, 'a/../b')).rejects.toThrow();
    expect(paths).toHaveLength(1);
  });

  it('a 404 and a body with no attributes are "no usable info"; every other failure propagates', async () => {
    const failing = (e: Error): CgClient => ({ async get() { throw e; } });
    expect(await fetchTokenInfo(failing(new Error('GET /x failed: HTTP 404')), MINT)).toBeNull();
    expect(await fetchTokenInfo({ async get() { return {}; } }, MINT)).toBeNull();
    await expect(fetchTokenInfo(failing(new AccessEndedError('refused')), MINT)).rejects.toThrow(AccessEndedError);
    await expect(fetchTokenInfo(failing(new AbortedError()), MINT)).rejects.toThrow(AbortedError);
    await expect(fetchTokenInfo(failing(new Error('GET /x failed after 4 retries: HTTP 503')), MINT)).rejects.toThrow('503');
    await expect(fetchTokenInfo(failing(new Error('GET /x failed after 4 retries: HTTP 429')), MINT)).rejects.toThrow('429');
    await expect(fetchTokenInfo(failing(new Error('GET /x failed: HTTP 429')), MINT)).rejects.toThrow('429');
    expect(await fetchTokenInfo(failing(new Error('GET /x failed: HTTP 400')), MINT)).toBeNull();
    await expect(fetchTokenInfo(failing(new Error('GET /x returned a non-JSON body')), MINT)).rejects.toThrow('non-JSON');
  });
});

describe('parsePoolsMulti', () => {
  it('reads locked liquidity from the pools fixture, null when absent', () => {
    expect(parsePoolsMulti(poolsFixture)).toEqual([
      { address: 'DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro', lockedLiquidityPct: null },
      { address: '4a4WEZF5XQoRYBW7JDUcHiGUP4dhSBd5VrgWoTbg1fQB', lockedLiquidityPct: 100 },
      { address: 'B4VFURUHHzyt8YzBGBV9jiarBvjh1EbMAbRNBnNqaxUD', lockedLiquidityPct: 99.959999999988 },
      { address: '7a8xxAJBELDo6P9dikSYctdw6ce8F4mWr3ahcAD8Ao49', lockedLiquidityPct: null },
      { address: '7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN', lockedLiquidityPct: null },
    ]);
  });

  it('reads strings and null, skips what it cannot read, and lists an address once', () => {
    const a = (address: unknown, locked: unknown) => ({ attributes: { address, locked_liquidity_percentage: locked } });
    const r = parsePoolsMulti({ data: [a(MINT, '100.0'), a(OTHER, null), a(MINT, '5'), a('not base58!', '1'), a(MINT.slice(0, 5), '1'), null, 5, { attributes: null }, a('Xr' + 'k'.repeat(38), 'abc'), a('Xs' + 'k'.repeat(38), '101'), a('Xt' + 'k'.repeat(38), -1)] });
    expect(r).toEqual([
      { address: MINT, lockedLiquidityPct: 100 },
      { address: OTHER, lockedLiquidityPct: null },
      { address: 'Xr' + 'k'.repeat(38), lockedLiquidityPct: null },
      { address: 'Xs' + 'k'.repeat(38), lockedLiquidityPct: null },
      { address: 'Xt' + 'k'.repeat(38), lockedLiquidityPct: null },
    ]);
    expect(parsePoolsMulti(null)).toEqual([]);
    expect(parsePoolsMulti({ data: 'x' })).toEqual([]);
  });
});

describe('fetchPoolsMulti', () => {
  it('makes one call with the addresses joined', async () => {
    const paths: string[] = [];
    const cg: CgClient = { async get(path) { paths.push(path); return { data: [] }; } };
    expect(await fetchPoolsMulti(cg, [MINT, OTHER])).toEqual([]);
    expect(paths).toEqual([`/onchain/networks/solana/pools/multi/${MINT},${OTHER}`]);
  });

  it('refuses more than POOLS_PER_CALL addresses, none, and any that is not base58', async () => {
    const cg: CgClient = { async get() { throw new Error('should not be called'); } };
    expect(POOLS_PER_CALL).toBe(40);
    await expect(fetchPoolsMulti(cg, Array(41).fill(MINT))).rejects.toThrow();
    await expect(fetchPoolsMulti(cg, [MINT, 'a/b'])).rejects.toThrow();
    await expect(fetchPoolsMulti(cg, [])).rejects.toThrow();
  });
});

describe('fetchPoolsMultiDetailed', () => {
  it('makes one call with the addresses joined, asking for the tokens and the DEX, and returns the body', async () => {
    const calls: Array<[string, unknown]> = [];
    const answer = { data: [{ id: 'x' }] };
    const cg: CgClient = { async get(path, params) { calls.push([path, params]); return answer; } };
    expect(await fetchPoolsMultiDetailed(cg, [MINT, OTHER])).toBe(answer);
    expect(calls).toEqual([[`/onchain/networks/solana/pools/multi/${MINT},${OTHER}`, { include: 'base_token,quote_token,dex' }]]);
  });

  it('refuses more than POOLS_PER_CALL addresses, none, and any that is not base58', async () => {
    const cg: CgClient = { async get() { throw new Error('should not be called'); } };
    await expect(fetchPoolsMultiDetailed(cg, Array(41).fill(MINT))).rejects.toThrow();
    await expect(fetchPoolsMultiDetailed(cg, [MINT, 'a/b'])).rejects.toThrow();
    await expect(fetchPoolsMultiDetailed(cg, [])).rejects.toThrow();
  });
});
