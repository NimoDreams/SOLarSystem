// The one replay store of the page: the replay clock as an external store, the animation frame loop that plays it,
// and the hooks that read it. Made in main.tsx beside the data store and given by context. Only the scrubber reads
// the whole clock; the sky reads the time it draws, at most REPLAY.stepHz times a second while playing, and the
// feed only whether a replay is on screen. It imports nothing of the sky, so it can live in the page's entry script.
import { createContext, createElement, useContext, useEffect, useSyncExternalStore, type JSX, type ReactNode } from 'react';
import { liveClock, reduceClock, type ClockAction, type ReplayClock } from './clock.js';
import { REPLAY } from './config.js';

/** The time the sky draws (null: live) and what moved it there. */
export interface ReplaySkyTime {
  t: number | null;
  cause: 'play' | 'keyStep' | 'other';
}

export interface ReplayStore {
  subscribe(fn: () => void): () => void;
  get(): ReplayClock;
  /** The time the sky draws: one object until `t` changes. */
  sky(): ReplaySkyTime;
  dispatch(a: ClockAction): void;
  /**
   * Ends any replay (back to live) and stops the animation frame loop that sends `tick` (it runs only while playing).
   * Not final: a later play starts the loop again, so a provider unmounted and mounted again (React StrictMode) works.
   */
  dispose(): void;
}

const MS_PER_STEP = 1000 / REPLAY.stepHz;
/** A frame this close to the next step's time counts as reaching it: frames never land exactly on the grid. */
const STEP_SLACK_MS = 1;

export function createReplayStore(o: {
  nowSec: () => number;
  raf: typeof requestAnimationFrame;
  caf: typeof cancelAnimationFrame;
  reducedMotion: () => boolean;
}): ReplayStore {
  // Taken out once and called bare: a browser global called as a method of `o` throws "Illegal invocation".
  const { raf, caf, reducedMotion } = o;
  let clock = liveClock(o.nowSec());
  let sky: ReplaySkyTime = { t: null, cause: 'other' };
  /** The wall clock (frame time, ms) of the last play step passed to the sky. */
  let skyStepAt: number | null = null;
  let frame: number | null = null;
  let lastFrameAt: number | null = null;
  const listeners = new Set<() => void>();

  function notify(): void {
    for (const fn of [...listeners]) fn();
  }

  function stopLoop(): void {
    if (frame !== null) caf(frame);
    frame = null;
    lastFrameAt = null;
    skyStepAt = null;
  }

  function onFrame(ms: number): void {
    frame = null;
    if (!clock.playing) return;
    const dtSec = lastFrameAt === null || !Number.isFinite(ms) ? 0 : (ms - lastFrameAt) / 1000;
    lastFrameAt = ms;
    apply({ type: 'tick', dtSec, reducedMotion: reducedMotion() }, ms);
  }

  function syncLoop(): void {
    if (clock.playing) {
      if (frame === null) frame = raf(onFrame);
    } else {
      stopLoop();
    }
  }

  /**
   * What the sky is told after an action moved the clock from `prevT`: a play step at most stepHz times a second of
   * wall clock, any other move at once. An action that did not move the time leaves the sky where it is, except a
   * pause, which shows where the play had got to.
   */
  function nextSky(prevT: number | null, a: ClockAction, frameMs: number | null): ReplaySkyTime {
    if (clock.t === sky.t) return sky;
    switch (a.type) {
      case 'tick':
        // Reaching live ends the play: passed on at once.
        if (clock.t !== null && frameMs !== null && skyStepAt !== null && frameMs - skyStepAt < MS_PER_STEP - STEP_SLACK_MS) return sky;
        skyStepAt = frameMs;
        return { t: clock.t, cause: 'play' };
      case 'pause':
        return { t: clock.t, cause: 'play' };
      case 'step':
        // A step that reaches the ruler's end goes live: that is not a played hour.
        return { t: clock.t, cause: a.bySec === REPLAY.keyStepSec && clock.t !== null ? 'keyStep' : 'other' };
      default:
        return clock.t === prevT ? sky : { t: clock.t, cause: 'other' };
    }
  }

  function apply(a: ClockAction, frameMs: number | null): void {
    const next = reduceClock(clock, a);
    if (next === clock) {
      syncLoop();
      return;
    }
    const prev = clock;
    clock = next;
    // A play that starts steps the sky at its first frame; its start is passed on as any other move is.
    if (!prev.playing && clock.playing) skyStepAt = null;
    sky = nextSky(prev.t, a, frameMs);
    syncLoop();
    notify();
  }

  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    get: () => clock,
    sky: () => sky,
    dispatch(a) {
      apply(a, null);
    },
    dispose() {
      apply({ type: 'live' }, null);
      stopLoop();
    },
  };
}

const ReplayContext = createContext<ReplayStore | null>(null);

/** Gives the replay store to the page; when the provider leaves, the store is disposed (any replay ends). */
export function ReplayProvider({ store, children }: { store: ReplayStore; children?: ReactNode }): JSX.Element {
  useEffect(() => () => store.dispose(), [store]);
  return createElement(ReplayContext.Provider, { value: store }, children);
}

function useReplayStore(): ReplayStore {
  const store = useContext(ReplayContext);
  if (store === null) throw new Error('The replay hooks need a ReplayProvider above them.');
  return store;
}

/** The whole clock: re-renders at every frame while playing. Only the scrubber reads it. */
export function useReplayClock(): ReplayClock {
  const store = useReplayStore();
  return useSyncExternalStore(store.subscribe, store.get);
}

const noSubscription = (): (() => void) => () => {};
const notReplaying = (): boolean => false;

/** Whether a replay is on screen (t is not null). Re-renders only when that flips. False with no provider: the tables page has no replay. */
export function useReplaying(): boolean {
  const store = useContext(ReplayContext);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store === null ? notReplaying : () => store.get().t !== null);
}

/**
 * The time the sky draws, null when live, and what moved it there. While playing it follows the clock at most
 * REPLAY.stepHz times a second of wall clock (cause 'play'); any other change of the clock is passed on at once:
 * 'keyStep' for a forward step of exactly REPLAY.keyStepSec, 'other' for everything else (a drag, a seek, a day
 * step, a backward step, going live, a life starting). Re-renders only when `t` changes.
 */
export function useReplaySkyTime(): ReplaySkyTime {
  const store = useReplayStore();
  return useSyncExternalStore(store.subscribe, store.sky);
}

/** The coin whose life is on the ruler, or null. Re-renders only when that changes (play keeps the same object). */
export function useReplayLife(): ReplayClock['life'] {
  const store = useReplayStore();
  return useSyncExternalStore(store.subscribe, () => store.get().life);
}

export function useReplayDispatch(): (a: ClockAction) => void {
  return useReplayStore().dispatch;
}
