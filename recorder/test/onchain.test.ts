import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CgClient } from '../src/cg.js';
import { TOKENS_PER_CALL, fetchTokensMulti, parseTokensMulti } from '../src/onchain.js';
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
