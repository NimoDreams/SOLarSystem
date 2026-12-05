import type { ArrivalEvent } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { createArrivalWatcher } from '../../src/scene/events.js';
import { SCENE } from '../../src/scene/legend.js';

const NOW = 1_800_000_000;

function arrival(o: Partial<ArrivalEvent> & { mint: string }): ArrivalEvent {
  return { at: NOW - 10, kind: 'launch', companyId: 'nvidia', symbol: null, name: null, originDex: 'pump-fun', ruleId: null, detail: {}, ...o };
}

/** A list as the feed holds it: earlier arrivals, then `more` on top. */
const OLD = [arrival({ mint: 'old1', at: NOW - 5000 }), arrival({ mint: 'old2', at: NOW - 60 })];

describe('createArrivalWatcher', () => {
  it('gives nothing for the first list it sees, however fresh or long (Review Focus 6: the first load)', () => {
    const watch = createArrivalWatcher();
    const first = Array.from({ length: 200 }, (_, i) => arrival({ mint: `m${i}`, at: NOW - i }));
    expect(watch(first, NOW)).toEqual([]);
    // The same list again: still nothing.
    expect(watch(first, NOW + 15)).toEqual([]);
  });

  it('gives one event per arrival it has not seen, and nothing for a list that has not changed', () => {
    const watch = createArrivalWatcher();
    watch(OLD, NOW);
    const list = [arrival({ mint: 'a', at: NOW - 5 }), arrival({ mint: 'b', at: NOW - 3, originDex: 'stonkfun', companyId: 'tesla' }), ...OLD];
    expect(watch(list, NOW)).toEqual([
      { kind: 'launch', companyId: 'tesla', mint: 'b', factory: 'stonkfun', flight: true },
      { kind: 'launch', companyId: 'nvidia', mint: 'a', factory: 'pump-fun', flight: true },
    ]);
    expect(watch(list, NOW + 15)).toEqual([]);
    expect(watch([...list].reverse(), NOW + 30)).toEqual([]);
  });

  it('tells arrivals apart by kind, mint, company and time, and gives a repeated row once', () => {
    const watch = createArrivalWatcher();
    watch(OLD, NOW);
    const a = arrival({ mint: 'a' });
    const list = [a, a, { ...a, companyId: 'tesla' }, { ...a, at: a.at + 1 }, { ...a, kind: 'promoted' }, ...OLD];
    const got = watch(list, NOW);
    expect(got).toHaveLength(4);
    expect(got.filter((e) => e.kind === 'launch')).toHaveLength(3);
    expect(got.filter((e) => e.kind === 'promoted')).toEqual([{ kind: 'promoted', companyId: 'nvidia', mint: 'a' }]);
  });

  it(`gives nothing older than ${SCENE.launchMaxAgeSec} seconds at the data's time, as after a long hidden spell`, () => {
    const watch = createArrivalWatcher();
    watch(OLD, NOW);
    const list = [
      arrival({ mint: 'edge', at: NOW - SCENE.launchMaxAgeSec }),
      arrival({ mint: 'late', at: NOW - SCENE.launchMaxAgeSec - 1 }),
      arrival({ mint: 'ages', at: NOW - 3600 }),
      ...OLD,
    ];
    expect(watch(list, NOW).map((e) => (e.kind === 'launch' ? e.mint : ''))).toEqual(['edge']);
    // A time that is not a number shows nothing rather than everything.
    const again = createArrivalWatcher();
    again(OLD, NOW);
    expect(again([arrival({ mint: 'x' }), ...OLD], Number.NaN)).toEqual([]);
  });

  it(`300 launches in one poll: exactly ${SCENE.maxFlights} fly, the newest, and 288 land with the ring alone (Review Focus 6)`, () => {
    const watch = createArrivalWatcher();
    watch(OLD, NOW);
    const burst = Array.from({ length: 300 }, (_, i) => arrival({ mint: `b${i}`, at: NOW - 100 + (i % 100) / 10 }));
    const got = watch([...burst, ...OLD], NOW);
    expect(got).toHaveLength(300);
    const flying = got.filter((e) => e.kind === 'launch' && e.flight);
    expect(flying).toHaveLength(SCENE.maxFlights);
    expect(got.filter((e) => e.kind === 'launch' && !e.flight)).toHaveLength(300 - SCENE.maxFlights);
    // The flights are the newest of the burst, and come first.
    const at = new Map(burst.map((b) => [b.mint, b.at]));
    const newest = Math.min(...flying.map((e) => at.get((e as { mint: string }).mint)!));
    const rest = got.filter((e) => e.kind === 'launch' && !e.flight).map((e) => at.get((e as { mint: string }).mint)!);
    expect(Math.max(...rest)).toBeLessThanOrEqual(newest);
    expect(got.slice(0, SCENE.maxFlights)).toEqual(flying);
  });

  it('names the factory of a launch from one; any other launchpad has none and does not fly or take a flight', () => {
    const watch = createArrivalWatcher();
    watch(OLD, NOW);
    const got = watch(
      [
        arrival({ mint: 'orca', originDex: 'orca', at: NOW - 1 }),
        arrival({ mint: 'none', originDex: null, at: NOW - 2 }),
        ...['pump-fun', 'stonkfun', 'letsbonk-fun', 'raydium-launchlab', 'meteora-dbc'].map((dex, i) => arrival({ mint: dex, originDex: dex, at: NOW - 10 - i })),
        ...OLD,
      ],
      NOW,
    );
    expect(got.slice(0, 2)).toEqual([
      { kind: 'launch', companyId: 'nvidia', mint: 'orca', factory: null, flight: false },
      { kind: 'launch', companyId: 'nvidia', mint: 'none', factory: null, flight: false },
    ]);
    expect(got.slice(2).map((e) => (e.kind === 'launch' ? [e.factory, e.flight] : null))).toEqual([
      ['pump-fun', true],
      ['stonkfun', true],
      ['letsbonk-fun', true],
      ['raydium-launchlab', true],
      ['meteora-dbc', true],
    ]);
  });

  it('turns a star becoming a planet into newPlanet, and passes promotions and demotions on', () => {
    const watch = createArrivalWatcher();
    watch(OLD, NOW);
    const got = watch(
      [
        arrival({ mint: 'p', kind: 'promoted', at: NOW - 1 }),
        arrival({ mint: 'd', kind: 'demoted', at: NOW - 2 }),
        arrival({ mint: 's', kind: 'star_to_planet', companyId: 'apple', at: NOW - 3 }),
        arrival({ mint: 'f', kind: 'faded', at: NOW - 4 }),
        ...OLD,
      ],
      NOW,
    );
    expect(got).toEqual([
      { kind: 'promoted', companyId: 'nvidia', mint: 'p' },
      { kind: 'demoted', companyId: 'nvidia', mint: 'd' },
      { kind: 'newPlanet', companyId: 'apple' },
    ]);
  });

  it('forgets arrivals that left the list, so its memory is bounded by the list', () => {
    const watch = createArrivalWatcher();
    const a = arrival({ mint: 'a', at: NOW - 1 });
    watch([a], NOW);
    watch([arrival({ mint: 'b', at: NOW - 1 })], NOW);
    // `a` left the list and comes back: it is new again (and still fresh, so it shows).
    expect(watch([a], NOW)).toHaveLength(1);
  });
});
