import type { Tier } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { launchpadNamed } from '@solarsystem/shared';
import { launchpadSummary } from '../src/cards/launchpad.js';
import type { CoinView, CompanyView } from '../src/data/merge.js';

const co = (id: string, kind: 'planet' | 'star'): CompanyView => ({ id, kind, symbol: id.toUpperCase(), name: `${id} Inc.` }) as unknown as CompanyView;

const coin = (mint: string, companyId: string, originDex: string | null, tier: Tier, volume24hUsd: number | null, liquidityUsd: number | null): CoinView =>
  ({ mint, companyId, originDex, tier, volume24hUsd, liquidityUsd, name: mint, symbol: null }) as unknown as CoinView;

// Three planets and a star; two launchpads; one faded coin and one null volume.
const companies = [co('aaa', 'planet'), co('bbb', 'planet'), co('ccc', 'planet'), co('sss', 'star')];
const coins = [
  coin('m1', 'bbb', 'pump-fun', 'moon', 500, 1000),
  coin('m2', 'aaa', 'pump-fun', 'asteroid', 300, 200),
  coin('m3', 'aaa', 'pump-fun', 'dust', null, 50),
  coin('m4', 'bbb', 'pump-fun', 'asteroid', 300, null),
  coin('m5', 'ccc', 'pump-fun', 'faded', 9000, 9000),
  coin('m6', 'sss', 'pump-fun', 'moon', 8000, 8000),
  coin('m7', 'ccc', 'meteora-dbc', 'moon', 700, 700),
  coin('m8', 'ccc', 'pump-fun', 'moon', 100, 10),
];

describe('launchpadNamed', () => {
  it('is one of the five by equality only', () => {
    expect(launchpadNamed('pump-fun')).toEqual({ dex: 'pump-fun', name: 'pump.fun' });
    for (const bad of ['evil', '__proto__', 'constructor', 'toString', 'PUMP-FUN', ' pump-fun', '', null, undefined, 3]) expect(launchpadNamed(bad)).toBeNull();
  });
});

describe('launchpadSummary', () => {
  it('counts what it has in the sky now: not faded, on planets', () => {
    const s = launchpadSummary('pump-fun', coins, companies)!;
    expect(s.dex).toBe('pump-fun');
    expect(s.name).toBe('pump.fun');
    expect(s.moons).toBe(2);
    expect(s.belt).toBe(3);
    expect(s.volume24hUsd).toBe(500 + 300 + 0 + 300 + 100);
    expect(s.liquidityUsd).toBe(1000 + 200 + 50 + 0 + 10);
    // aaa and bbb both have two: the tie goes by id.
    expect(s.planets).toEqual([
      { companyId: 'aaa', symbol: 'AAA', name: 'aaa Inc.', count: 2 },
      { companyId: 'bbb', symbol: 'BBB', name: 'bbb Inc.', count: 2 },
      { companyId: 'ccc', symbol: 'CCC', name: 'ccc Inc.', count: 1 },
    ]);
    // m2 and m4 tie at 300: the tie goes by mint; the null volume is last.
    expect(s.coins.map((c) => c.mint)).toEqual(['m1', 'm2', 'm4', 'm8', 'm3']);
    expect([...s.mints].sort()).toEqual(['m1', 'm2', 'm3', 'm4', 'm8']);
    expect(s.mints.has('m5')).toBe(false);
    expect(s.mints.has('m6')).toBe(false);
    expect([...s.counts].sort()).toEqual([
      ['aaa', 2],
      ['bbb', 2],
      ['ccc', 1],
    ]);
  });

  it('lists at most five planets and five coins', () => {
    const many = Array.from({ length: 7 }, (_, i) => co(`p${i}`, 'planet'));
    const lots = many.map((p, i) => coin(`c${i}`, p.id, 'stonkfun', 'asteroid', i, i));
    const s = launchpadSummary('stonkfun', lots, many)!;
    expect(s.planets).toHaveLength(5);
    expect(s.coins.map((c) => c.mint)).toEqual(['c6', 'c5', 'c4', 'c3', 'c2']);
    expect(s.mints.size).toBe(7);
  });

  it('is null for a dex that is not one of the five', () => {
    expect(launchpadSummary('evil', coins, companies)).toBeNull();
    expect(launchpadSummary('__proto__', coins, companies)).toBeNull();
  });

  it('gives zeros and empty lists for a launchpad with no coins', () => {
    const s = launchpadSummary('letsbonk-fun', coins, companies)!;
    expect(s).toMatchObject({ moons: 0, belt: 0, volume24hUsd: 0, liquidityUsd: 0, planets: [], coins: [] });
    expect(s.mints.size).toBe(0);
    expect(s.counts.size).toBe(0);
    expect(launchpadSummary('pump-fun', [], [])).toMatchObject({ moons: 0, belt: 0, planets: [], coins: [] });
  });
});
