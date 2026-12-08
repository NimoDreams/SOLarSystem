import { describe, expect, it, vi } from 'vitest';
import FILE from '../src/content/constellations.json';
import { readConstellations } from '../src/constellations/defs.js';
import { DEFAULT_VIEW, parseView, toSearch } from '../src/state/url.js';

// The shipped file with one more shape that is in the file but not approved, as a shape not yet approved would be.
vi.mock('../src/content/constellations.json', async (importOriginal) => {
  const real = (await importOriginal<{ default: { constellations: Array<Record<string, unknown>> } }>()).default;
  return { default: { constellations: [...real.constellations, { ...real.constellations[0], id: 'orion', name: 'Orion', approved: false }] } };
});

const MINT = 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8';

describe('parseView', () => {
  it('gives the default view for an empty query and back', () => {
    expect(parseView('')).toEqual(DEFAULT_VIEW);
    expect(parseView('?')).toEqual(DEFAULT_VIEW);
    expect(toSearch(DEFAULT_VIEW)).toBe('');
  });

  it('reads every parameter', () => {
    expect(parseView('?tab=asteroids&sort=-liquidity&tier=dust,asteroid&planet=nvidia&age=0-7&liq=1000')).toMatchObject({
      tab: 'asteroids',
      sort: { col: 'liquidity', desc: true },
      tiers: ['asteroid', 'dust'],
      planet: 'nvidia',
      ageMinDays: 0,
      ageMaxDays: 7,
      minLiquidityUsd: 1000,
    });
    expect(parseView('?sort=liquidity').sort).toEqual({ col: 'liquidity', desc: false });
  });

  it('drops what it does not understand', () => {
    expect(parseView('?tab=nope&tier=x,moon&liq=abc&age=z')).toMatchObject({
      tab: 'planets',
      tiers: ['moon'],
      minLiquidityUsd: null,
      ageMinDays: null,
    });
    expect(parseView('?tier=x,y').tiers).toBeNull();
    expect(parseView('?sort=<b>').sort).toBeNull();
    expect(parseView('?sort=-').sort).toBeNull();
  });

  it('keeps a coin only when it is an address and has a company', () => {
    expect(parseView('?company=nvidia&coin=not-base58').coin).toBeNull();
    expect(parseView(`?coin=${MINT}`).coin).toBeNull();
    expect(parseView(`?company=nvidia&coin=${MINT}`)).toMatchObject({ company: 'nvidia', coin: MINT });
  });

  it('caps and cleans text', () => {
    expect(parseView('?q=' + 'a'.repeat(5000)).q.length).toBe(64);
    expect(parseView('?q=a%E2%80%AEb%00c').q).toBe('abc');
    expect(parseView('?company=' + 'b'.repeat(500)).company?.length).toBe(120);
    expect(parseView('?planet=%E2%80%8B').planet).toBeNull();
    expect(parseView('?origin=' + 'c'.repeat(500)).origin?.length).toBe(120);
  });

  it('accepts only a plain how', () => {
    expect(parseView('?how=%3Cscript%3E').how).toBeNull();
    expect(parseView('?how=' + 'a'.repeat(41)).how).toBeNull();
    expect(parseView('?how=').how).toBe('');
    expect(parseView('?how=rule-fadeAfterDays').how).toBe('rule-fadeAfterDays');
    expect(parseView('').how).toBeNull();
  });

  it('never throws on a mangled query', () => {
    expect(() => parseView('?%E0%A4%A&=&&tab')).not.toThrow();
    expect(() => parseView('%%%')).not.toThrow();
    expect(parseView('?%E0%A4%A&=&&tab')).toEqual(DEFAULT_VIEW);
  });

  it('puts tiers in canonical order without duplicates', () => {
    expect(parseView('?tier=faded,dust,moon,dust,asteroid').tiers).toEqual(['moon', 'asteroid', 'dust', 'faded']);
    expect(toSearch(parseView('?tier=dust,moon,dust'))).toBe('?tier=moon,dust');
  });

  it('bounds numbers and ages', () => {
    expect(parseView('?liq=-5').minLiquidityUsd).toBeNull();
    expect(parseView('?liq=1e3').minLiquidityUsd).toBeNull();
    expect(parseView('?liq=Infinity').minLiquidityUsd).toBeNull();
    expect(parseView('?liq=1000000000000').minLiquidityUsd).toBe(1e12);
    expect(parseView('?liq=1000000000001').minLiquidityUsd).toBeNull();
    expect(parseView('?liq=0').minLiquidityUsd).toBe(0);
    expect(parseView('?age=7-30')).toMatchObject({ ageMinDays: 7, ageMaxDays: 30 });
    expect(parseView('?age=7-')).toMatchObject({ ageMinDays: 7, ageMaxDays: null });
    expect(parseView('?age=-30')).toMatchObject({ ageMinDays: null, ageMaxDays: 30 });
    expect(parseView('?age=30-7')).toMatchObject({ ageMinDays: null, ageMaxDays: null });
    expect(parseView('?age=7-1000000000001')).toMatchObject({ ageMinDays: 7, ageMaxDays: null });
    expect(parseView('?age=-')).toMatchObject({ ageMinDays: null, ageMaxDays: null });
    expect(parseView('?age=7')).toMatchObject({ ageMinDays: null, ageMaxDays: null });
  });
});

describe('the view mode', () => {
  it('is the sky without `view`, and the drawer of tables with view=tables, both ways', () => {
    expect(parseView('').mode).toBe('sky');
    expect(parseView('?view=tables').mode).toBe('tables');
    expect(toSearch({ ...DEFAULT_VIEW, mode: 'tables' })).toBe('?view=tables');
    expect(toSearch({ ...DEFAULT_VIEW, mode: 'sky' })).toBe('');
    expect(toSearch(parseView('?view=tables&tab=moons&sort=-liquidity'))).toBe('?view=tables&tab=moons&sort=-liquidity');
  });

  it('falls back to the sky for any other value', () => {
    for (const v of ['sky', 'TABLES', 'tables ', '%3Cscript%3E', '', 'tables%00'.repeat(3)]) {
      expect(parseView(`?view=${v}`).mode, v).toBe('sky');
      expect(toSearch(parseView(`?view=${v}`)), v).toBe('');
    }
  });

  it('an old link without `view` opens the sky and keeps its tab, sort and filters for the drawer', () => {
    const v = parseView('?tab=moons&sort=-liquidity&q=pepe');
    expect(v).toMatchObject({ mode: 'sky', tab: 'moons', sort: { col: 'liquidity', desc: true }, q: 'pepe' });
    expect(toSearch({ ...v, mode: 'tables' })).toBe('?view=tables&tab=moons&sort=-liquidity&q=pepe');
  });
});

describe('toSearch', () => {
  it('writes parameters in the fixed order and omits defaults', () => {
    const v = {
      ...DEFAULT_VIEW,
      how: 'x',
      coin: MINT,
      company: 'nvidia',
      minLiquidityUsd: 5,
      ageMinDays: 1,
      ageMaxDays: null,
      origin: 'pump',
      tiers: ['moon' as const],
      planet: 'p',
      q: 'hi there',
      sort: { col: 'liquidity', desc: true },
      tab: 'stars' as const,
      mode: 'tables' as const,
    };
    expect(toSearch(v)).toBe(
      `?view=tables&tab=stars&sort=-liquidity&q=hi%20there&planet=p&tier=moon&origin=pump&age=1-&liq=5&company=nvidia&coin=${MINT}&how=x`,
    );
    expect(toSearch({ ...DEFAULT_VIEW, tab: 'planets', q: 'a' })).toBe('?q=a');
  });

  it('writes how as an empty value for the page and omits null', () => {
    expect(toSearch({ ...DEFAULT_VIEW, how: '' })).toBe('?how=');
    expect(toSearch({ ...DEFAULT_VIEW, how: null })).toBe('');
  });

  it('never uses a fragment and escapes what needs it', () => {
    const s = toSearch({ ...DEFAULT_VIEW, q: 'a&b=c#d' });
    expect(s).toBe('?q=a%26b%3Dc%23d');
    expect(parseView(s).q).toBe('a&b=c#d');
  });

  it('is stable: parsing its output gives the same view', () => {
    for (const s of [
      '?tab=moons&sort=-volume',
      `?company=nvidia&coin=${MINT}`,
      '?how=rule-fadeAfterDays',
      '?how=',
      '?tier=faded,moon&age=1-5&liq=10&q=x%20y&origin=pump',
    ])
      expect(toSearch(parseView(toSearch(parseView(s))))).toBe(toSearch(parseView(s)));
    const v = parseView('?tier=faded,moon&age=1-5&how=');
    expect(parseView(toSearch(v))).toEqual(v);
  });
});

describe('a constellation in the URL (Review Focus 3)', () => {
  it('reads and writes a constellation', () => {
    expect(parseView('?constellation=solana').constellation).toBe('solana');
    expect(toSearch({ ...DEFAULT_VIEW, constellation: 'solana' })).toBe('?constellation=solana');
    expect(toSearch({ ...DEFAULT_VIEW, company: 'securitize', constellation: 'solana', how: '' })).toBe('?company=securitize&constellation=solana&how=');
  });

  it.each(['?constellation=nope', '?constellation=Solana', '?constellation=', '?constellation=solana%00'])('drops %s', (s) => {
    expect(parseView(s).constellation).toBeNull();
  });

  it('drops an id that is in the file but not approved', () => {
    // It is in the file and well formed: only its approval keeps it out.
    expect(readConstellations(FILE).find((d) => d.id === 'orion')).toMatchObject({ approved: false });
    expect(parseView('?constellation=orion').constellation).toBeNull();
    expect(toSearch(parseView('?company=securitize&constellation=orion'))).toBe('?company=securitize');
  });

  it('reads a link with a coin and a constellation as written; which wins is decided where the data is', () => {
    const v = parseView(`?company=nvidia&coin=${MINT}&constellation=solana`);
    expect(v).toMatchObject({ company: 'nvidia', coin: MINT, constellation: 'solana' });
    expect(toSearch(v)).toBe(`?company=nvidia&coin=${MINT}&constellation=solana`);
  });

  it('opens a link from before constellations unchanged', () => {
    expect(toSearch(parseView('?view=tables&tab=moons&company=nvidia'))).toBe('?view=tables&tab=moons&company=nvidia');
    expect(parseView('?view=tables&tab=moons&company=nvidia').constellation).toBeNull();
  });
});

describe('a launchpad in the URL (Review Focus 3)', () => {
  it('reads and writes one of the five', () => {
    expect(parseView('?launchpad=pump-fun').launchpad).toBe('pump-fun');
    expect(toSearch({ ...DEFAULT_VIEW, launchpad: 'meteora-dbc' })).toBe('?launchpad=meteora-dbc');
    for (const s of ['?launchpad=pump-fun', '?view=tables&tab=moons&launchpad=raydium-launchlab&how=']) expect(toSearch(parseView(s))).toBe(s);
  });

  it.each(['?launchpad=evil', '?launchpad=__proto__', '?launchpad=constructor', '?launchpad=Pump-Fun', '?launchpad=', '?launchpad=pump-fun%00'])('drops %s', (s) => {
    expect(parseView(s).launchpad).toBeNull();
    expect(toSearch(parseView(s))).toBe('');
  });

  it('a company or a constellation in the address wins over a launchpad', () => {
    const v = parseView('?launchpad=pump-fun&company=x');
    expect(v).toMatchObject({ company: 'x', launchpad: null });
    expect(toSearch(v)).toBe('?company=x');
    expect(parseView('?launchpad=pump-fun&constellation=solana')).toMatchObject({ constellation: 'solana', launchpad: null });
  });
});

