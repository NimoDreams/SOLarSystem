import { packState, TIER_CODES, type TableRow } from '@solarsystem/shared';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider, type Data } from '../../src/data/store.js';
import { companyViews } from '../../src/data/merge.js';
import { REPLAY } from '../../src/replay/config.js';
import { createReplayStore, ReplayProvider, type ReplayStore } from '../../src/replay/store.js';
import { useReplaySky } from '../../src/replay/useReplaySky.js';
import { SCENE } from '../../src/scene/legend.js';
import type { SceneEvent } from '../../src/scene/types.js';
import { dataFrom, fakeStore, type FakeStore } from '../cards-helpers.js';
import { addr, body, chunk, company, meta, planetEntry, replayState, row, system, T0 } from '../data-fixtures.js';
import { fakeFrames } from './frames.js';

const H = 3600;
const LETTERS = 'abcdefghijkmnpqrstuvwxyz';
const DAY = 86400;
/** A launch well inside the ruler and the recorded period. */
const L = T0 - 3 * DAY;
/** The recorder's start in these tests. */
const R = T0 - 5 * DAY;

const early = row({ mint: addr('early'), firstPoolCreatedAt: L - 10 * H, tier: 'asteroid' });
const late = row({ mint: addr('late'), firstPoolCreatedAt: L, tier: 'dust', originDex: 'pump-fun' });
/** A coin recorded as faded from the recorder's start: launched in the replay, never drawn in it. */
const gone = row({ mint: addr('gone'), firstPoolCreatedAt: L + 60, tier: 'faded' });
const STATE = replayState({ from: R, stepSec: H, companies: ['apple', 'nvidia'], coins: [[1, addr('gone'), 0, [0, packState(TIER_CODES.faded, 0, 0)]]] });

/** Today's data: one planet whose bodies today are not those of any replayed moment. */
function ready(rows: TableRow[] = [early, late, gone]): Partial<Data> {
  const today = company({ planet: planetEntry({ bodies: [body(addr('today'), 1, 3000, 500)] }) });
  return { ...dataFrom({ companies: [today], chunks: [chunk(rows)], meta: meta() }), replay: { status: 'ready', state: STATE } };
}

let replay: ReplayStore;
let store: FakeStore;

beforeEach(() => {
  const f = fakeFrames();
  replay = createReplayStore({ nowSec: () => T0, raf: f.raf, caf: f.caf, reducedMotion: () => false });
});
afterEach(() => {
  cleanup();
  replay.dispose();
  vi.unstubAllGlobals();
});

type Input = Parameters<typeof useReplaySky>[0];

function mount(data: Partial<Data> = ready()) {
  store = fakeStore(data);
  const input = (): Input => ({ companies: store.get().companies, moons: store.get().moons, nowSec: T0 });
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <StoreProvider store={store}>
      <ReplayProvider store={replay}>{children}</ReplayProvider>
    </StoreProvider>
  );
  const hook = renderHook((p: Input) => useReplaySky(p), { wrapper, initialProps: input() });
  return { ...hook, input };
}

const go = (a: Parameters<ReplayStore['dispatch']>[0]): void => act(() => replay.dispatch(a));
/** One played step at the slow speed: from `t0`, a quarter second of play, 900 s of data. */
function playStep(t0: number): void {
  go({ type: 'seek', t: t0 });
  go({ type: 'speed', speed: 'slow' });
  go({ type: 'play' });
  go({ type: 'tick', dtSec: REPLAY.maxTickSec, reducedMotion: false });
}
const mints = (events: ReadonlyArray<SceneEvent>): string[] => events.map((e) => (e as { mint: string }).mint);
const nvidiaBodies = (cs: ReturnType<typeof useReplaySky>['companies']): string[] => cs.find((c) => c.id === 'nvidia')!.planet!.bodies.map((b) => b[0]);

describe('useReplaySky', () => {
  it('live: gives back the very same arrays and no events', () => {
    const { result, input, rerender } = mount();
    const i = input();
    rerender(i);
    expect(result.current.companies).toBe(i.companies);
    expect(result.current.moons).toBe(i.moons);
    expect(result.current.nowSec).toBe(T0);
    expect(result.current.replaying).toBe(false);
    expect(result.current.events).toEqual([]);
    const events = result.current.events;
    rerender({ ...i });
    expect(result.current.events).toBe(events);
  });

  it("replaying: a planet's bodies are those of the sky time; nowSec is the sky time", () => {
    const { result, input, rerender } = mount();
    go({ type: 'seek', t: L - H });
    expect(result.current.replaying).toBe(true);
    expect(result.current.nowSec).toBe(L - H);
    expect(nvidiaBodies(result.current.companies)).toEqual([addr('early')]);
    go({ type: 'seek', t: L + H });
    expect(nvidiaBodies(result.current.companies)).toEqual([addr('early'), addr('late')]);
    // Everything else is today's.
    const c = result.current.companies.find((x) => x.id === 'nvidia')!;
    const today = input().companies.find((x) => x.id === 'nvidia')!;
    expect({ ...c, planet: { ...c.planet!, bodies: [] } }).toEqual({ ...today, planet: { ...today.planet!, bodies: [] } });
    // The same arrays between steps: nothing downstream rebuilds on an unrelated render.
    const before = result.current;
    rerender(input());
    expect(result.current.companies).toBe(before.companies);
    expect(result.current.moons).toBe(before.moons);
    expect(result.current.events).toBe(before.events);
    // Back to live: today's arrays again.
    go({ type: 'live' });
    expect(result.current.companies).toBe(input().companies);
    expect(result.current.replaying).toBe(false);
  });

  it('a tick across a launch gives one launch event; a drag across the same launch gives none', () => {
    const { result } = mount();
    playStep(L - 600);
    expect(result.current.events).toEqual([{ kind: 'launch', companyId: 'nvidia', mint: addr('late'), factory: 'pump-fun', flight: true }]);
    // The coin faded from the start launched in the same step: it is not drawn, so nothing flies for it.
    expect(nvidiaBodies(result.current.companies)).not.toContain(addr('gone'));
    go({ type: 'pause' });
    go({ type: 'seek', t: L - 600 });
    expect(result.current.events).toEqual([]);
    go({ type: 'seek', t: L + 300 });
    expect(result.current.events).toEqual([]);
  });

  it('a one-hour key step forward gives its launches; a one-day step and a backward step give none', () => {
    const { result } = mount();
    go({ type: 'seek', t: L - 1800 });
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    expect(mints(result.current.events)).toEqual([addr('late')]);
    go({ type: 'step', bySec: -REPLAY.keyStepSec });
    expect(result.current.events).toEqual([]);
    go({ type: 'seek', t: L - 1800 });
    go({ type: 'step', bySec: REPLAY.keyBigStepSec });
    expect(result.current.events).toEqual([]);
    expect(nvidiaBodies(result.current.companies)).toContain(addr('late'));
  });

  it('300 launches in one step give 12 flights and 40 rings', () => {
    const burst = Array.from({ length: 300 }, (_, k) => row({ mint: addr(`b${LETTERS[k % 24]}${LETTERS[Math.floor(k / 24)]}`), firstPoolCreatedAt: L + k, tier: 'dust', originDex: 'pump-fun' }));
    const { result } = mount(ready([early, ...burst]));
    playStep(L - 1);
    const events = result.current.events;
    expect(events.filter((e) => e.kind === 'launch' && e.flight)).toHaveLength(SCENE.maxFlights);
    expect(events.filter((e) => e.kind === 'launch' && !e.flight)).toHaveLength(REPLAY.maxRings);
    expect(SCENE.maxFlights).toBe(12);
    expect(REPLAY.maxRings).toBe(40);
    // The belt gains all 300.
    expect(nvidiaBodies(result.current.companies)).toHaveLength(301);
  });

  it('under reduced motion launches come without flights', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
    const { result } = mount();
    go({ type: 'seek', t: L - 1800 });
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    expect(result.current.events).toEqual([{ kind: 'launch', companyId: 'nvidia', mint: addr('late'), factory: 'pump-fun', flight: false }]);
  });

  it('a new system.json during a replay changes no body', () => {
    const { result, rerender } = mount();
    go({ type: 'seek', t: L + H });
    const bodies = result.current.companies.find((c) => c.id === 'nvidia')!.planet!.bodies;
    const nowSec = result.current.nowSec;
    // A poll brings new companies: other bodies today, another heat rank, a new planet.
    const fresh = companyViews(
      system([
        company({ planet: planetEntry({ bodies: [body(addr('newer'), 0, 90000, 9000)], launches24h: 40 }) }),
        company({ id: 'apple', symbol: 'aapl', name: 'Apple', planet: planetEntry() }),
      ]),
      store.get().rules,
    );
    rerender({ companies: fresh, moons: [], nowSec: T0 + 60 });
    expect(result.current.companies.find((c) => c.id === 'nvidia')!.planet!.bodies).toEqual(bodies);
    expect(result.current.companies.find((c) => c.id === 'apple')!.planet!.bodies).toEqual([]);
    expect(result.current.nowSec).toBe(nowSec);
    expect(result.current.events).toEqual([]);
  });

  it("before the tables are ready it gives today's data", () => {
    const { result, input, rerender } = mount({ ...dataFrom({ companies: [company()], meta: meta() }), replay: { status: 'loading', state: null } });
    go({ type: 'seek', t: L - 600 });
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    rerender(input());
    expect(result.current.companies).toBe(input().companies);
    expect(result.current.moons).toBe(input().moons);
    expect(result.current.nowSec).toBe(T0);
    expect(result.current.events).toEqual([]);
    // The tables arrive mid-replay: the replayed moment is drawn, and what passed before is not played.
    store.update(ready());
    rerender(input());
    expect(result.current.replaying).toBe(true);
    expect(nvidiaBodies(result.current.companies)).toEqual([addr('early'), addr('late')]);
    expect(result.current.events).toEqual([]);
  });
});
