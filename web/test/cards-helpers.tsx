// A store that never polls, for the panel, card and feed tests: its data is what the test gives, and can be replaced.
import { buildRules, RULE_VALUES, type RuleId, type CompanyEntry, type MetaFile, type MoonsFile, type PlanetFile, type TableChunk, type ArrivalEvent } from '@solarsystem/shared';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi, type Mock } from 'vitest';
import { coinViews, companyViews } from '../src/data/merge.js';
import { createStore, StoreProvider, type Data, type LoadedPlanet, type Store } from '../src/data/store.js';
import { createReplayStore, ReplayProvider, type ReplayStore } from '../src/replay/store.js';
import { NowProvider } from '../src/state/now.js';
import { meta as metaFile, system, T0 } from './data-fixtures.js';

export interface FakeStore extends Store {
  needTables: Mock<() => void>;
  loadPlanet: Mock<(id: string) => Promise<LoadedPlanet | null>>;
  /** Replaces the snapshot and tells the subscribers, as a poll would. */
  update(d: Partial<Data>): void;
}

/** The data a set of published files gives: companies and moons merged as the store merges them. */
export function dataFrom(o: {
  companies: CompanyEntry[];
  meta?: MetaFile;
  moons?: MoonsFile | null;
  chunks?: TableChunk[];
  arrivals?: ArrivalEvent[];
  tablesState?: Data['tablesState'];
  /** The rules meta carried; by default the keys of meta.rules. */
  rulesInForce?: ReadonlySet<RuleId>;
}): Partial<Data> {
  const meta = o.meta ?? metaFile();
  const rulesInForce = o.rulesInForce ?? new Set((Object.keys(meta.rules) as RuleId[]).filter((id) => Object.hasOwn(RULE_VALUES, id)));
  const rules = buildRules(meta.rules, rulesInForce);
  const sys = system(o.companies);
  const arrivals = { version: 1 as const, events: o.arrivals ?? [] };
  const tablesState = o.tablesState ?? (o.chunks === undefined ? 'idle' : 'ready');
  return {
    meta,
    rules,
    rulesInForce,
    companies: companyViews(sys, rules),
    moons: o.moons ? coinViews({ system: sys, chunks: [], moons: o.moons, arrivals }).filter((c) => c.tier === 'moon' && c.nameFrom === 'moons') : [],
    coins: o.chunks ? coinViews({ system: sys, chunks: o.chunks, moons: o.moons ?? null, arrivals }) : [],
    arrivals: arrivals.events,
    publishedAt: { system: meta.generatedAt, moons: o.moons ? meta.generatedAt : null, arrivals: meta.generatedAt },
    tablesState,
    tablesAsOf: tablesState === 'ready' ? T0 - 1200 : null,
  };
}

/** A planet file as the store hands it out: with the time it was published (T0 unless given). */
export const filed = (file: PlanetFile, publishedAt: number | null = T0): LoadedPlanet => ({ file, publishedAt });

export function fakeStore(data: Partial<Data>, loadPlanet?: (id: string) => Promise<LoadedPlanet | null>): FakeStore {
  const idle = createStore({
    fetcher: () => Promise.reject(new Error('no network in tests')),
    base: '/data/v1/',
    now: () => 0,
    sample: false,
    setTimer: (() => 0) as unknown as typeof setTimeout,
    isHidden: () => false,
  });
  let snapshot: Data = { ...idle.get(), ...data };
  const listeners = new Set<() => void>();
  return {
    ...idle,
    get: () => snapshot,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    needTables: vi.fn<() => void>(),
    loadPlanet: vi.fn<(id: string) => Promise<LoadedPlanet | null>>(loadPlanet ?? (() => Promise.resolve(null))),
    update(d: Partial<Data>) {
      snapshot = { ...snapshot, ...d };
      act(() => {
        for (const l of [...listeners]) l();
      });
    },
  };
}

/** A replay store whose animation frames never come: it is live until a test moves it. */
export const stillReplay = (): ReplayStore =>
  createReplayStore({ nowSec: () => T0, raf: () => 0, caf: () => {}, reducedMotion: () => false });

export const renderWith = (store: Store, ui: ReactNode, now = T0, replay: ReplayStore = stillReplay()) =>
  render(
    <StoreProvider store={store}>
      <ReplayProvider store={replay}>
        <NowProvider value={now}>{ui}</NowProvider>
      </ReplayProvider>
    </StoreProvider>,
  );

/** Puts the page at a query string, as a shared link would. */
export const at = (search: string): void => window.history.replaceState(null, '', `/${search}`);

/** The query string of the page now. */
export const search = (): URLSearchParams => new URLSearchParams(window.location.search);
