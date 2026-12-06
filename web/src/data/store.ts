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
  type ReplayStateFile,
  type Rule,
  type RuleId,
  type SystemFile,
  type TableChunk,
} from '@solarsystem/shared';
import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { loadJson, type Fetcher } from './fetch.js';
import { freshness } from './freshness.js';
import { coinKey, coinViews, companyViews, type CoinView, type CompanyView } from './merge.js';
import {
  hasMoonsFile,
  readArrivals,
  readChunk,
  readMeta,
  readMoons,
  readPlanet,
  readReplayState,
  readRulesInForce,
  readSystem,
  REPLAY_MAX_BYTES,
} from './validate.js';

export interface Data {
  meta: MetaFile | null;
  /** The rule values meta carries; a rule it does not carry holds its default and is not in force. */
  rules: Record<RuleId, Rule>;
  /**
   * The rules meta carries: the ones its recorder runs (recorder-v5 has no volume bar and no silence limit).
   * Empty until meta has loaded, so nothing is explained from the bundled defaults alone.
   */
  rulesInForce: ReadonlySet<RuleId>;
  companies: CompanyView[];
  /** Every memecoin row; empty until the tables are loaded. */
  coins: CoinView[];
  /** Exactly the rows of moons.json when meta names one; otherwise the live moons of `coins` once the tables are loaded, and empty before. */
  moons: CoinView[];
  arrivals: ArrivalEvent[];
  /**
   * When each applied file was published: the generatedAt of the first meta that named its hash. A later meta
   * naming the same hash does not move it, so a figure is never dated later than its file. Null with no file.
   */
  publishedAt: { system: number | null; moons: number | null; arrivals: number | null };
  /** When the loaded table chunks were written (the publisher versions them by that time). */
  tablesAsOf: number | null;
  tablesState: 'idle' | 'loading' | 'ready' | 'unavailable';
  /** The replay state file, fetched only once needReplay() was called. */
  replay: {
    /** idle: not asked for. none: the server names no state file. unavailable: named, but it could not be had. */
    status: 'idle' | 'loading' | 'ready' | 'none' | 'unavailable';
    state: ReplayStateFile | null;
  };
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

/** A planet file and when it was published (the first meta that named its hash). */
export interface LoadedPlanet {
  file: PlanetFile;
  publishedAt: number | null;
}

/** How often meta.json is asked for. */
const POLL_MS = 30_000;
/** How often the freshness label is recomputed from the held meta and the clock, whatever the polls do. */
const CLOCK_MS = 15_000;
/** A poll still running after this is abandoned: its late results are ignored and the next poll is scheduled. */
const ROUND_DEADLINE_MS = 60_000;

type Loaded<T> = T | 'stale' | 'failed';

const sameRules = (a: Record<RuleId, number>, b: Record<RuleId, number>): boolean =>
  (Object.keys(a) as RuleId[]).every((id) => a[id] === b[id]);
const sameSet = (a: ReadonlySet<RuleId>, b: ReadonlySet<RuleId>): boolean => a.size === b.size && [...a].every((id) => b.has(id));

/** meta.json read, with the rules it carries. */
const readMetaInForce = (json: unknown): { meta: MetaFile; inForce: ReadonlySet<RuleId> } | null => {
  const meta = readMeta(json);
  return meta === null ? null : { meta, inForce: readRulesInForce(json) };
};
const NONE: ReadonlySet<RuleId> = new Set();

export function createStore(o: StoreOptions) {
  const warn = o.warn ?? ((reason: string) => console.warn(`SOLarSystem: ${reason}`));
  // The injected functions are taken out once and called bare, never as methods of `o`: a browser
  // global such as setTimeout throws "Illegal invocation" when called with another object as `this`.
  const { fetcher, now, setTimer, isHidden } = o;
  const nowSec = (): number => Math.floor(now() / 1000);

  // What is applied: always one consistent set.
  let meta: MetaFile | null = null;
  let system: SystemFile | null = null;
  let arrivals: ArrivalsFile | null = null;
  let moonsFile: MoonsFile | null = null;
  const held = { system: '', arrivals: '', moons: '' };
  let rules = buildRules();
  let rulesInForce = NONE;
  let companies: CompanyView[] = [];
  let chunks: TableChunk[] = [];
  let tablesVersion: number | null = null;
  let tablesState: Data['tablesState'] = 'idle';
  let tablesWanted = false;
  // The replay state file: held with the hash meta named it by; one object, replaced only when status or file change.
  let replay: Data['replay'] = { status: 'idle', state: null };
  let replayHash = '';
  let replayWanted = false;
  let fetchFailing = false;
  const heldAt: Data['publishedAt'] = { system: null, moons: null, arrivals: null };
  const planets = new Map<string, { hash: string; file: PlanetFile; publishedAt: number | null }>();
  // The generatedAt of the first meta that named each file hash, for the hashes the held and the newest meta name.
  let named = new Map<string, number>();
  const nameKey = (kind: string, id: string, hash: string): string => JSON.stringify([kind, id, hash]);

  /** Records when each hash in these metas was first named; a hash already recorded keeps its first time. */
  function remember(metas: MetaFile[]): void {
    const next = new Map<string, number>();
    for (const m of metas) {
      const add = (k: string): void => {
        if (!next.has(k)) next.set(k, named.get(k) ?? m.generatedAt);
      };
      add(nameKey('system', '', m.files.system));
      add(nameKey('arrivals', '', m.files.arrivals));
      if (m.files.moons !== '') add(nameKey('moons', '', m.files.moons));
      for (const [id, h] of Object.entries(m.files.planets)) add(nameKey('planet', id, h));
    }
    named = next;
  }
  const firstNamed = (kind: string, id: string, hash: string): number | null => named.get(nameKey(kind, id, hash)) ?? null;

  // Work that finishes after the thing it belonged to was cancelled applies nothing. `generation`
  // changes on start() and stop(); `roundSeq` when a poll starts or is abandoned; `tablesLoading`
  // names the table load in flight (0: none).
  let stopped = true;
  let paused = false;
  let generation = 0;
  let roundSeq = 0;
  let tablesLoading = 0;
  let tablesSeq = 0;
  let replayLoading = 0;
  let replaySeq = 0;

  const listeners = new Set<() => void>();
  let data: Data = snapshot([], []);

  function snapshot(coins: CoinView[], moons: CoinView[]): Data {
    return {
      meta,
      rules,
      rulesInForce,
      companies,
      coins,
      moons,
      arrivals: arrivals?.events ?? [],
      publishedAt: { ...heldAt, moons: moonsFile === null ? null : heldAt.moons },
      tablesAsOf: tablesState === 'ready' ? tablesVersion : null,
      tablesState,
      replay,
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
    const ready = tablesState === 'ready';
    if (system !== null) {
      if (ready) coins = coinViews({ system, chunks, moons: moonsFile, arrivals });
      if (meta !== null && hasMoonsFile(meta) && moonsFile !== null) {
        // Exactly the rows of moons.json, before and after the tables load.
        const inFile = new Set(moonsFile.moons.map(coinKey));
        moons = coinViews({ system, chunks: [], moons: moonsFile, arrivals }).filter((c) => inFile.has(coinKey(c)));
      } else if (ready) {
        // No moons file: the moons of this minute's bodies. A chunk row in no body may be a former moon.
        moons = coins.filter((c) => c.tier === 'moon' && c.live);
      }
    }
    data = snapshot(coins, moons);
    notify();
  }

  /** Refreshes the parts of the snapshot that change with time or state alone; notifies only on a change. */
  function touch(): void {
    const next = {
      ...data,
      tablesState,
      tablesAsOf: tablesState === 'ready' ? tablesVersion : null,
      replay,
      freshness: freshness(meta, nowSec(), { sample: o.sample, fetchFailing }),
    };
    const same =
      next.replay === data.replay &&
      next.tablesState === data.tablesState &&
      next.tablesAsOf === data.tablesAsOf &&
      next.freshness.label === data.freshness.label &&
      next.freshness.tone === data.freshness.tone &&
      next.freshness.detail === data.freshness.detail;
    if (same) return;
    data = next;
    notify();
  }

  async function load<T>(key: string, hash: string | undefined, read: (json: unknown) => T | null, maxBytes?: number): Promise<Loaded<T>> {
    const got = await loadJson(fetcher, o.base, key, hash, maxBytes);
    if ('error' in got && got.error === 'size') warn(`${key} was refused: over its size cap`);
    if ('error' in got) return got.error === 'stale' ? 'stale' : 'failed';
    const value = read(got.json);
    if (value === null) {
      warn(`${key} was refused`);
      return 'failed';
    }
    return value;
  }

  const isFile = <T>(r: Loaded<T> | null): r is T => r !== null && r !== 'failed' && r !== 'stale';

  /** One poll: meta, then the files it names that changed, applied together or not at all. `valid` turns false if the poll was cancelled. */
  async function poll(valid: () => boolean): Promise<void> {
    const read = await load(keys.meta, undefined, readMetaInForce);
    if (!valid()) return;
    if (read === 'failed' || read === 'stale') {
      fetchFailing = true;
      return;
    }
    const next = read.meta;
    // A cache still serving an older meta: keep what is held. Its age shows in the label.
    if (meta !== null && next.generatedAt < meta.generatedAt) return;
    remember(meta === null ? [next] : [meta, next]);
    const f = next.files;
    const moonsNamed = hasMoonsFile(next);
    const [s, a, m] = await Promise.all([
      f.system !== held.system ? load(keys.system, f.system, readSystem) : null,
      f.arrivals !== held.arrivals ? load(keys.arrivals, f.arrivals, readArrivals) : null,
      moonsNamed && f.moons !== held.moons ? load(keys.moons, f.moons, readMoons) : null,
    ]);
    if (!valid()) return;
    const results = [s, a, m];
    if (results.some((r) => r === 'failed' || r === 'stale')) {
      // A stale file is an edge that has not caught up yet: asked again next poll, not a failure.
      fetchFailing = results.some((r) => r === 'failed');
      return;
    }
    // Checked again: nothing may have been applied meanwhile that is newer than this meta.
    if (meta !== null && next.generatedAt < meta.generatedAt) return;
    fetchFailing = false;
    const moonsDropped = !moonsNamed && moonsFile !== null;
    const filesChanged = results.some((r) => r !== null) || moonsDropped;
    const rulesChanged = meta === null || !sameRules(meta.rules, next.rules) || !sameSet(rulesInForce, read.inForce);
    meta = next;
    if (rulesChanged) [rules, rulesInForce] = [buildRules(meta.rules, read.inForce), read.inForce];
    if (isFile(s)) [system, held.system, heldAt.system] = [s, f.system, firstNamed('system', '', f.system)];
    if (isFile(a)) [arrivals, held.arrivals, heldAt.arrivals] = [a, f.arrivals, firstNamed('arrivals', '', f.arrivals)];
    if (isFile(m)) [moonsFile, held.moons, heldAt.moons] = [m, f.moons, firstNamed('moons', '', f.moons)];
    if (!moonsNamed) [moonsFile, held.moons, heldAt.moons] = [null, '', null];
    if (!filesChanged && !rulesChanged) {
      // Nothing to merge again: the views keep their identity.
      data = { ...data, meta, freshness: freshness(meta, nowSec(), { sample: o.sample, fetchFailing }) };
      notify();
      return;
    }
    companies = system === null ? [] : companyViews(system, rules);
    rebuild();
  }

  /** Every chunk of the table version meta names, applied only when all arrived and match what was asked. */
  async function loadTables(valid: () => boolean): Promise<void> {
    // A round abandoned by its deadline must not start a load that would shut out the live round's.
    if (!valid()) return;
    if (!tablesWanted || tablesLoading !== 0 || meta === null) return;
    const t = meta.files.tables;
    if (t === null) {
      if (chunks.length === 0) tablesState = 'unavailable';
      touch();
      return;
    }
    if (tablesState === 'ready' && tablesVersion === t.version) return;
    const token = ++tablesSeq;
    tablesLoading = token;
    if (chunks.length === 0) {
      tablesState = 'loading';
      touch();
    }
    let got: Array<TableChunk | null>;
    try {
      got = await Promise.all(
        Array.from({ length: t.chunks }, async (_, i) => {
          const c = await load(keys.table(t.version, i), undefined, readChunk);
          return typeof c === 'string' || c.tableVersion !== t.version || c.chunk !== i || c.chunks !== t.chunks ? null : c;
        }),
      );
    } catch (e) {
      if (tablesLoading === token) tablesLoading = 0;
      throw e;
    }
    const current = tablesLoading === token;
    if (current) tablesLoading = 0;
    // Abandoned or cancelled meanwhile: apply nothing.
    if (!current || !valid()) return;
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

  function needTables(): void {
    tablesWanted = true;
    const gen = generation;
    void loadTables(() => !stopped && gen === generation).catch(() => warn('loading the tables failed'));
  }

  /** Holds this replay status and file; a new object only when one of them changed, so an unchanged replay keeps its identity. */
  function setReplay(status: Data['replay']['status'], state: ReplayStateFile | null): void {
    if (replay.status !== status || replay.state !== state) replay = { status, state };
  }

  /**
   * The state file meta names, once needReplay() was called and when its hash differs from the held one. A file
   * that fails, is stale, is over REPLAY_MAX_BYTES or does not validate keeps the held one; with none held the status is unavailable.
   */
  async function loadReplay(valid: () => boolean): Promise<void> {
    if (!valid()) return;
    if (!replayWanted || replayLoading !== 0 || meta === null) return;
    const r = meta.files.replay;
    if (r === null) {
      // The server names no state file (recorder-v6 and older, or one rolled back to it): replay is launches only.
      replayHash = '';
      setReplay('none', null);
      touch();
      return;
    }
    if (replay.state !== null && replayHash === r.state) return;
    const token = ++replaySeq;
    replayLoading = token;
    if (replay.state === null) {
      setReplay('loading', null);
      touch();
    }
    let got: Loaded<ReplayStateFile>;
    try {
      got = await load(keys.replayState, r.state, readReplayState, REPLAY_MAX_BYTES);
    } catch (e) {
      if (replayLoading === token) replayLoading = 0;
      throw e;
    }
    const current = replayLoading === token;
    if (current) replayLoading = 0;
    // Abandoned or cancelled meanwhile: apply nothing.
    if (!current || !valid()) return;
    if (isFile(got)) {
      replayHash = r.state;
      setReplay('ready', got);
    } else {
      setReplay(replay.state === null ? 'unavailable' : 'ready', replay.state);
    }
    touch();
  }

  /** One poll with a deadline; the next is scheduled when it ends or is abandoned, so polls never overlap. */
  function round(gen: number): void {
    if (stopped || gen !== generation) return;
    if (isHidden()) {
      paused = true;
      return;
    }
    const id = ++roundSeq;
    const valid = (): boolean => !stopped && gen === generation && id === roundSeq;
    let done = false;
    const finish = (abandoned: boolean): void => {
      if (done) return;
      done = true;
      if (abandoned && valid()) {
        roundSeq += 1;
        tablesLoading = 0;
        replayLoading = 0;
        fetchFailing = true;
      }
      try {
        touch();
      } catch {
        warn('a poll failed');
      }
      if (!stopped && gen === generation) setTimer(() => round(gen), POLL_MS);
    };
    setTimer(() => finish(true), ROUND_DEADLINE_MS);
    void (async () => {
      try {
        await poll(valid);
        await Promise.all([loadTables(valid), loadReplay(valid)]);
      } catch {
        warn('a poll failed');
      } finally {
        finish(false);
      }
    })();
  }

  /** The label's own clock: it turns "Delayed" by age even when no poll ends. */
  function clock(gen: number): void {
    if (stopped || gen !== generation) return;
    touch();
    setTimer(() => clock(gen), CLOCK_MS);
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
    /** Polls at once, then 30 s after each poll ends; polls never overlap. */
    start(): void {
      if (!stopped) return;
      stopped = false;
      paused = false;
      generation += 1;
      tablesLoading = 0;
      replayLoading = 0;
      const gen = generation;
      round(gen);
      setTimer(() => clock(gen), CLOCK_MS);
    },
    stop(): void {
      stopped = true;
      paused = false;
      generation += 1;
      tablesLoading = 0;
      replayLoading = 0;
    },
    /** Call on `visibilitychange`: a poll loop paused while the page was hidden polls at once when shown. */
    visibilityChanged(): void {
      if (stopped || !paused || isHidden()) return;
      paused = false;
      round(generation);
    },
    /** Called when a memecoin tab opens. */
    needTables,
    /** Called when the visitor first reaches for the scrubber: loads the tables (as needTables) and the state file meta names. */
    needReplay(): void {
      replayWanted = true;
      needTables();
      const gen = generation;
      void loadReplay(() => !stopped && gen === generation).catch(() => warn('loading the replay state failed'));
    },
    /**
     * A planet file, only for an id meta lists, with when it was published; an unchanged file is not fetched
     * again. When a new file cannot be had, the held one comes back with its own time, never the newer one's.
     */
    async loadPlanet(companyId: string): Promise<LoadedPlanet | null> {
      if (meta === null || !Object.hasOwn(meta.files.planets, companyId)) return null;
      const gen = generation;
      const hash = meta.files.planets[companyId]!;
      const publishedAt = firstNamed('planet', companyId, hash);
      const cached = planets.get(companyId);
      const held: LoadedPlanet | null = cached === undefined ? null : { file: cached.file, publishedAt: cached.publishedAt };
      if (cached?.hash === hash) return held;
      const got = await load(keys.planet(companyId), hash, readPlanet);
      // Stopped or restarted meanwhile: apply nothing.
      if (gen !== generation) return null;
      if (typeof got === 'string') return held;
      if (got.companyId !== companyId) {
        warn('a planet file named another company');
        return held;
      }
      planets.set(companyId, { hash, file: got, publishedAt });
      return { file: got, publishedAt };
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
