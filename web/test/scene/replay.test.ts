import type { ArrivalEvent } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import type { CompanyView } from '../../src/data/merge.js';
import { replayCompanies, replayLabel, replayMode, replayOrder, retime } from '../../src/scene/replay.js';

const e = (mint: string, at: number, originDex: string | null, kind = 'launch'): ArrivalEvent => ({ at, kind, mint, companyId: 'c', symbol: null, name: null, originDex, ruleId: null, detail: {} });

describe('the dev-only replay switch', () => {
  it('reads its mode from ?replaySample=, and nothing else', () => {
    expect(replayMode('?replaySample=1')).toBe('one');
    expect(replayMode('?replaySample=burst')).toBe('burst');
    expect(replayMode('?replaySample=glide')).toBe('glide');
    for (const s of ['', '?replaySample=', '?replaySample=0', '?replaySample=yes', '?stress=1']) expect(replayMode(s), s).toBeNull();
    for (const m of ['one', 'burst', 'glide'] as const) expect(replayLabel(m)).toMatch(/^Sample launches replayed.*\(development only\)$/);
  });

  it('replays only real launches: the newest of each launchpad first, then the rest newest first, re-timed', () => {
    const list = [e('p1', 10, 'pump-fun'), e('p2', 30, 'pump-fun'), e('s1', 20, 'stonkfun'), e('o1', 5, 'orca'), e('x', 40, 'pump-fun', 'promoted')];
    expect(replayOrder(list).map((x) => x.mint)).toEqual(['p2', 's1', 'o1', 'p1']);
    expect(retime(list[0]!, 99)).toEqual({ ...list[0], at: 99 });
  });

  it('draws the hottest planet surging and turns the ranks, keeping the rest of each company', () => {
    const c = (id: string, heatRank: number | null): CompanyView => ({ id, heatRank, surging: false }) as unknown as CompanyView;
    const companies = [c('a', 1), c('b', 2), c('c', 3), c('star', null)];
    expect(replayCompanies(companies, 'a', 0).map((x) => [x.id, x.heatRank, x.surging])).toEqual([
      ['a', 1, true],
      ['b', 2, false],
      ['c', 3, false],
      ['star', null, false],
    ]);
    expect(replayCompanies(companies, 'a', 1).map((x) => x.heatRank)).toEqual([2, 3, 1, null]);
    expect(replayCompanies(companies, null, 0)[1]).toBe(companies[1]);
  });
});
