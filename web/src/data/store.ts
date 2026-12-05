// The one stateful module of the data layer: it polls meta.json, fetches the files whose hashes changed,
// applies them only as a consistent set, and hands React an immutable snapshot.
import {
  buildRules,
  keys,
  type ArrivalEvent,
  type ArrivalsFile,
  type MetaFile,
  type MoonsFile,
  type PlanetFile,
  type Rule,
  type RuleId,
  type SystemFile,
  type TableChunk,
} from '@solarsystem/shared';
import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { loadJson, type Fetcher } from './fetch.js';
import { freshness } from './freshness.js';
import { coinViews, companyViews, type CoinView, type CompanyView } from './merge.js';
import { readArrivals, readChunk, readMeta, readMoons, readPlanet, readSystem } from './validate.js';

export interface Data {
  meta: MetaFile | null;
  rules: Record<RuleId, Rule>;
  companies: CompanyView[];
  /** Every memecoin row; empty until the tables are loaded. */
  coins: CoinView[];
  /** From moons.json when meta names one; otherwise from `coins` once the tables are loaded, and empty before. */
  moons: CoinView[];
  arrivals: ArrivalEvent[];
  /** When the loaded table chunks were written (the publisher versions them by that time). */
  tablesAsOf: number | null;
  tablesState: 'idle' | 'loading' | 'ready' | 'unavailable';
  freshness: ReturnType<typeof freshness>;
}

export interface StoreOptions {
  fetcher: Fetcher;
  base: string;
  /** Milliseconds, as `Date.now`. */
  now: () => number;
  sample: boolean;
  setTimer: typeof setTimeout;
  isHidden: () => boolean;
  /** Where a short reason goes when a file is refused. Never given file contents. Defaults to console.warn. */
  warn?: (reason: string) => void;
}

export type Store = ReturnType<typeof createStore>;

/** How often meta.json is asked for. */
const POLL_MS = 30_000;

type Loaded<T> = T | 'stale' | 'failed';

export function createStore(o: StoreOptions) {
  const warn = o.warn ?? ((reason: string) => console.warn(`SOLarSystem: ${reason}`));
  const nowSec = (): number => Math.floor(o.now() / 1000);

  // What is applied: always one consistent set.
  let meta: MetaFile | null = null;
  let system: SystemFile | null = null;
  let arrivals: ArrivalsFile | null = null;
  let moonsFile: MoonsFile | null = null;
  const held = { system: '', arrivals: '', moons: '' };
  let rules = buildRules();
  let companies: CompanyView[] = [];
  let chunks: TableChunk[] = [];
  let tablesVersion: number | null = null;
  let tablesState: Data['tablesState'] = 'idle';
  let tablesWanted = false;
  let tablesBusy = false;
  let fetchFailing = false;
  const planets = new Map<string, { hash: string; file: PlanetFile }>();

  // The poll loop.
  let stopped = true;
  let paused = false;
  let generation = 0;

  const listeners = new Set<() => void>();
  let data: Data = snapshot([], []);

  function snapshot(coins: CoinView[], moons: CoinView[]): Data {
    return {
      meta,
      rules,
      companies,
      coins,
      moons,
      arrivals: arrivals?.events ?? [],
      tablesAsOf: tablesState === 'ready' ? tablesVersion : null,
      tablesState,
      freshness: freshness(meta, nowSec(), { sample: o.sample, fetchFailing }),
    };
  }

  function notify(): void {
    for (const fn of listeners) {
      try {
        fn();
      } catch {
        warn('a listener failed');
      }
    }
  }

  /** Rebuilds the views after the applied files changed. */
  function rebuild(): void {
    let coins: CoinView[] = [];
    let moons: CoinView[] = [];
    if (system !== null) {
      const ready = tablesState === 'ready';
      if (ready) coins = coinViews({ system, chunks, moons: moonsFile, arrivals });
      if (ready) moons = coins.filter((c) => c.tier === 'moon');
      else if (moonsFile !== null) moons = coinViews({ system, chunks: [], moons: moonsFile, arrivals }).filter((c) => c.tier === 'moon');
    }
    data = snapshot(coins, moons);
    notify();
  }

  /** Refreshes the parts of the snapshot that change with time or state alone. */
  function touch(): void {
    const next = { ...data, tablesState, tablesAsOf: tablesState === 'ready' ? tablesVersion : null, freshness: freshness(meta, nowSec(), { sample: o.sample, fetchFailing }) };
    const same =
      next.tablesState === data.tablesState &&
      next.tablesAsOf === data.tablesAsOf &&
      next.freshness.label === data.freshness.label &&
      next.freshness.detail === data.freshness.detail;
    if (same) return;
    data = next;
    notify();
  }

  async function load<T>(key: string, hash: string | undefined, read: (json: unknown) => T | null): Promise<Loaded<T>> {
    const got = await loadJson(o.fetcher, o.base, key, hash);
    if ('error' in got) return got.error === 'stale' ? 'stale' : 'failed';
    const value = read(got.json);
    if (value === null) {
      warn(`${key} was refused`);
      return 'failed';
    }
    return value;
  }

  /** One poll: meta, then the files it names that changed, applied together or not at all. */
  async function poll(): Promise<void> {
    const next = await load(keys.meta, undefined, readMeta);
    if (next === 'failed' || next === 'stale') {
      fetchFailing = true;
      return;
    }
    // A cache still serving an older meta: keep what is held. Its age shows in the label.
    if (meta !== null && next.generatedAt < meta.generatedAt) return;
    const f = next.files;
    const noMoons = f.moons === '';
    const [s, a, m] = await Promise.all([
      f.system !== held.system ? load(keys.system, f.system, readSystem) : null,
      f.arrivals !== held.arrivals ? load(keys.arrivals, f.arrivals, readArrivals) : null,
      !noMoons && f.moons !== held.moons ? load(keys.moons, f.moons, readMoons) : null,
    ]);
    const results = [s, a, m];
    if (results.some((r) => r === 'failed' || r === 'stale')) {
      // A stale file is an edge that has not caught up yet: asked again next poll, not a failure.
      fetchFailing = results.some((r) => r === 'failed');
      return;
    }
    fetchFailing = false;
    meta = next;
    rules = buildRules(meta.rules);
    if (s !== null && s !== 'failed' && s !== 'stale') [system, held.system] = [s, f.system];
    if (a !== null && a !== 'failed' && a !== 'stale') [arrivals, held.arrivals] = [a, f.arrivals];
    if (m !== null && m !== 'failed' && m !== 'stale') [moonsFile, held.moons] = [m, f.moons];
    if (noMoons) [moonsFile, held.moons] = [null, ''];
    companies = system === null ? [] : companyViews(system, rules);
    rebuild();
  }

  /** Every chunk of the table version meta names, applied only when all arrived and match what was asked. */
  async function loadTables(): Promise<void> {
    if (!tablesWanted || tablesBusy || meta === null) return;
    const t = meta.files.tables;
    if (t === null) {
      if (chunks.length === 0) tablesState = 'unavailable';
      touch();
      return;
    }
    if (tablesState === 'ready' && tablesVersion === t.version) return;
    tablesBusy = true;
    if (chunks.length === 0) {
      tablesState = 'loading';
      touch();
    }
    let got: Array<TableChunk | null> = [];
    try {
      got = await Promise.all(
        Array.from({ length: t.chunks }, async (_, i) => {
          const c = await load(keys.table(t.version, i), undefined, readChunk);
          return typeof c === 'string' || c.tableVersion !== t.version || c.chunk !== i || c.chunks !== t.chunks ? null : c;
        }),
      );
    } finally {
      tablesBusy = false;
    }
    if (got.every((c): c is TableChunk => c !== null)) {
      chunks = got;
      tablesVersion = t.version;
      tablesState = 'ready';
      rebuild();
      return;
    }
    // An expired or missing chunk: keep the last good set, if there is one.
    tablesState = chunks.length > 0 ? 'ready' : 'unavailable';
    touch();
  }

  async function tick(gen: number): Promise<void> {
    if (stopped || gen !== generation) return;
    if (o.isHidden()) {
      paused = true;
      return;
    }
    try {
      await poll();
      await loadTables();
    } catch {
      warn('a poll failed');
    } finally {
      try {
        touch();
      } catch {
        warn('a poll failed');
      }
      if (!stopped && gen === generation) o.setTimer(() => void tick(gen), POLL_MS);
    }
  }

  return {
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    get(): Data {
      return data;
    },
    /** Polls at once, then every 30 s after each poll ends; polls never overlap. */
    start(): void {
      if (!stopped) return;
      stopped = false;
      paused = false;
      generation += 1;
      void tick(generation);
    },
    stop(): void {
      stopped = true;
      paused = false;
      generation += 1;
    },
    /** Call on `visibilitychange`: a poll loop paused while the page was hidden polls at once when shown. */
    visibilityChanged(): void {
      if (stopped || !paused || o.isHidden()) return;
      paused = false;
      void tick(generation);
    },
    /** Called when a memecoin tab opens. */
    needTables(): void {
      tablesWanted = true;
      void loadTables().catch(() => warn('loading the tables failed'));
    },
    /** A planet file, only for an id meta lists; an unchanged file is not fetched again. */
    async loadPlanet(companyId: string): Promise<PlanetFile | null> {
      if (meta === null || !Object.hasOwn(meta.files.planets, companyId)) return null;
      const hash = meta.files.planets[companyId]!;
      const cached = planets.get(companyId);
      if (cached?.hash === hash) return cached.file;
      const got = await load(keys.planet(companyId), hash, readPlanet);
      if (typeof got === 'string') return cached?.file ?? null;
      if (got.companyId !== companyId) {
        warn('a planet file named another company');
        return cached?.file ?? null;
      }
      planets.set(companyId, { hash, file: got });
      return got;
    },
  };
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ store, children }: { store: Store; children?: ReactNode }) {
  return createElement(StoreContext.Provider, { value: store }, children);
}

/** The store, for its actions (needTables, loadPlanet). */
export function useStore(): Store {
  const store = useContext(StoreContext);
  if (store === null) throw new Error('The data hooks need a StoreProvider above them.');
  return store;
}

/** The current data; re-renders when it changes. */
export function useData(): Data {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.get);
}
