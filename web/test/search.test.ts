import type { CompanyEntry, Tier } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { buildRules } from '@solarsystem/shared';
import { companyViews, type CoinView, type CompanyView } from '../src/data/merge.js';
import { buildIndex, search, SEARCH } from '../src/search/search.js';
import { addr, company, planetEntry, row, system } from './data-fixtures.js';

const views = (entries: CompanyEntry[]): CompanyView[] => companyViews(system(entries), buildRules());

function planet(id: string, symbol: string, name: string): CompanyEntry {
  return company({ id, symbol, name, kind: 'planet', planet: planetEntry() });
}

function star(id: string, symbol: string, name: string): CompanyEntry {
  const { planet: _none, ...rest } = company({ id, symbol, name, kind: 'star' });
  return rest;
}

function coin(mint: string, companyId: string, tier: Tier, name: string, symbol: string, liquidityUsd: number): CoinView {
  return { ...row({ mint: addr(mint), companyId, tier, name, symbol, liquidityUsd }), live: false, nameFrom: 'tables', fromSystem: [] };
}

const idx = buildIndex(
  views([planet('nvidia', 'NVDA', 'Nvidia'), star('nvent', 'NVT', 'nVent Electric'), star('ford', 'F', 'Ford')]),
  [
    coin('MintA', 'nvidia', 'moon', 'Nvidia Dog', 'NDOG', 9e4),
    coin('MintB', 'nvidia', 'dust', 'dog of nv', 'DNV', 10),
    coin('MintC', 'nvidia', 'faded', 'Nvidia Cat', 'NCAT', 0),
    coin('MintD', 'ford', 'asteroid', 'x', 'NV', 5),
    coin('MintA', 'ford', 'asteroid', 'Nvidia Dog', 'NDOG', 1),
  ],
);

describe('search', () => {
  it('ranks an exact symbol first, then symbol starts, then name starts, word starts, contains', () => {
    expect(search(idx, 'nv').map((r) => r.title)).toEqual(['x', 'Nvidia', 'nVent Electric', 'Nvidia Dog', 'Nvidia Dog', 'Nvidia Cat', 'dog of nv']);
  });

  it('finds a coin by its whole mint, once per company it sits under', () => {
    expect(search(idx, addr('MintA')).map((r) => r.companyId)).toEqual(['nvidia', 'ford']);
    expect(search(idx, addr('MintA')).map((r) => r.mint)).toEqual([addr('MintA'), addr('MintA')]);
  });

  it('finds a coin by the start of its mint, with case, from four characters', () => {
    expect(search(idx, 'MintD').map((r) => r.mint)).toEqual([addr('MintD')]);
    expect(search(idx, 'mintd')).toEqual([]);
    expect(search(idx, 'Min').map((r) => r.mint)).toEqual([]);
  });

  it('treats the query as text', () => {
    for (const q of ['.*', '(', '[a-', '\\', '.*+?(', '^n', 'nv$']) expect(search(idx, q), q).toEqual([]);
  });

  it('needs two characters, except for an exact ticker', () => {
    expect(search(idx, 'f').map((r) => r.companyId)).toEqual(['ford']);
    expect(search(idx, 'n')).toEqual([]);
  });

  it('cleans and caps the query', () => {
    expect(search(idx, '  NVIDIA\u200B  ')[0]!.companyId).toBe('nvidia');
    expect(search(idx, '\u202Envidia\u202C')[0]!.companyId).toBe('nvidia');
    expect(search(idx, 'n'.repeat(500))).toEqual([]);
    expect(search(idx, '   ')).toEqual([]);
    // Capped at SEARCH.maxQuery: what is past the cap is not looked at.
    const long = buildIndex([], [coin('Mlong', 'nvidia', 'dust', `${'a'.repeat(SEARCH.maxQuery)}b`, 'LONG', 1)]);
    expect(search(long, `${'a'.repeat(SEARCH.maxQuery)}c`)).toHaveLength(1);
  });

  it('returns at most maxResults, and a planet before a star before coins on a tie', () => {
    const many = buildIndex([], Array.from({ length: 3000 }, (_, i) => coin(`M${i}`, 'nvidia', 'dust', `dog ${i}`, 'DOG', i)));
    expect(many.size).toBe(3000);
    expect(search(many, 'dog')).toHaveLength(SEARCH.maxResults);
    expect(search(many, 'dog')[0]!.title).toBe('dog 2999');
    expect(search(many, 'dog', 3).map((r) => r.title)).toEqual(['dog 2999', 'dog 2998', 'dog 2997']);
    const tie = buildIndex(views([star('b', 'AB', 'Same'), planet('a', 'AC', 'Same')]), [coin('Mq', 'a', 'moon', 'Same', 'AD', 1e9)]);
    expect(search(tie, 'same').map((r) => r.kind)).toEqual(['planet', 'star', 'moon']);
  });

  it('says what each result is', () => {
    expect(search(idx, 'nvda')[0]).toEqual({ kind: 'planet', companyId: 'nvidia', mint: null, title: 'Nvidia', sub: 'NVDA · Planet' });
    expect(search(idx, 'nvt')[0]!.sub).toBe('NVT · Star');
    expect(search(idx, 'dnv')[0]).toEqual({ kind: 'dust', companyId: 'nvidia', mint: addr('MintB'), title: 'dog of nv', sub: 'dust on NVDA' });
  });

  it('says a faded coin is faded', () => {
    expect(search(idx, 'ncat')[0]!.sub).toMatch(/^faded/);
  });
});
