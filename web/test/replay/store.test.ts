import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { REPLAY } from '../../src/replay/config.js';
import { fakeFrames } from './frames.js';
import { createReplayStore, ReplayProvider, useReplaying, useReplaySkyTime, type ReplayStore } from '../../src/replay/store.js';

const NOW = 1_796_500_000;

afterEach(cleanup);

function setup(o: { reducedMotion?: boolean } = {}) {
  const f = fakeFrames();
  const store = createReplayStore({ nowSec: () => NOW, raf: f.raf, caf: f.caf, reducedMotion: () => o.reducedMotion ?? false });
  return { store, ...f };
}

const wrapper =
  (store: ReplayStore) =>
  ({ children }: { children?: ReactNode }) =>
    createElement(ReplayProvider, { store }, children);

describe('the replay store', () => {
  it('starts live on a 30-day ruler ending at nowSec', () => {
    const { store } = setup();
    expect(store.get()).toMatchObject({ t: null, playing: false, to: NOW, from: NOW - REPLAY.rulerDays * 86400 });
  });

  it('runs the frame loop only while playing, and stops it at live and on dispose', () => {
    const { store, frames, pending } = setup();
    expect(pending()).toBe(0);
    store.dispatch({ type: 'seek', t: NOW - 86400 });
    expect(pending()).toBe(0);
    store.dispatch({ type: 'play' });
    expect(pending()).toBe(1);
    frames(10);
    expect(pending()).toBe(1);
    expect(store.get().t!).toBeGreaterThan(NOW - 86400);
    store.dispatch({ type: 'pause' });
    frames(1);
    expect(pending()).toBe(0);
    // Played to the end: live, and the loop stops by itself.
    store.dispatch({ type: 'play' });
    frames(13 * 60);
    expect(store.get().t).toBeNull();
    expect(pending()).toBe(0);
    store.dispatch({ type: 'play' });
    expect(pending()).toBe(1);
    // Disposed: the replay ends and the loop stops.
    store.dispose();
    expect(pending()).toBe(0);
    expect(store.get().t).toBeNull();
    expect(store.get().playing).toBe(false);
    // Not final: a provider mounted again (StrictMode) can still play.
    store.dispatch({ type: 'play' });
    expect(pending()).toBe(1);
    store.dispose();
    expect(pending()).toBe(0);
  });

  it('the provider disposes the store when it leaves, and a mount, unmount and mount again still plays', () => {
    const { store, pending } = setup();
    const first = renderHook(() => useReplaying(), { wrapper: wrapper(store) });
    act(() => store.dispatch({ type: 'play' }));
    expect(pending()).toBe(1);
    first.unmount();
    expect(store.get().t).toBeNull();
    expect(pending()).toBe(0);
    const second = renderHook(() => useReplaying(), { wrapper: wrapper(store) });
    act(() => store.dispatch({ type: 'play' }));
    expect(second.result.current).toBe(true);
    expect(pending()).toBe(1);
  });

  it('a forward key step that reaches live is passed on as other, not keyStep', () => {
    const { store } = setup();
    const { result } = renderHook(() => useReplaySkyTime(), { wrapper: wrapper(store) });
    act(() => store.dispatch({ type: 'step', bySec: -REPLAY.keyStepSec }));
    expect(result.current).toEqual({ t: NOW - REPLAY.keyStepSec, cause: 'other' });
    act(() => store.dispatch({ type: 'step', bySec: REPLAY.keyStepSec }));
    expect(store.get().t).toBeNull();
    expect(result.current).toEqual({ t: null, cause: 'other' });
  });

  it('ticks with the reduced motion setting: whole days a second', () => {
    const { store, frames } = setup({ reducedMotion: true });
    store.dispatch({ type: 'play' });
    const t0 = store.get().t!;
    frames(65);
    expect(store.get().t! - t0).toBe(86400);
  });

  it('the sky time changes about 120 times over a 12 s fast play at 60 frames a second, not 720', () => {
    const { store, frames } = setup();
    const { result } = renderHook(() => useReplaySkyTime(), { wrapper: wrapper(store) });
    const seen: Array<{ t: number | null; cause: string }> = [];
    let last = result.current;
    act(() => store.dispatch({ type: 'play' }));
    for (let i = 0; i < 12 * 60 + 30; i++) {
      act(() => frames(1));
      if (result.current !== last) {
        last = result.current;
        seen.push(last);
      }
    }
    expect(store.get().t).toBeNull();
    expect(seen.length).toBeGreaterThanOrEqual(110);
    expect(seen.length).toBeLessThanOrEqual(130);
    // The start is a move like a seek; every step after it, the last one (live) too, is play.
    expect(seen[0]!.cause).toBe('other');
    expect(seen.slice(1).every((s) => s.cause === 'play')).toBe(true);
    expect(result.current.t).toBeNull();
  });

  it('at the slow speed it changes about 10 times a second', () => {
    const { store, frames } = setup();
    const { result } = renderHook(() => useReplaySkyTime(), { wrapper: wrapper(store) });
    act(() => {
      store.dispatch({ type: 'speed', speed: 'slow' });
      store.dispatch({ type: 'play' });
    });
    let changes = 0;
    let last = result.current;
    for (let i = 0; i < 5 * 60; i++) {
      act(() => frames(1));
      if (result.current !== last) {
        last = result.current;
        changes += 1;
      }
    }
    expect(changes).toBeGreaterThanOrEqual(45);
    expect(changes).toBeLessThanOrEqual(52);
    // The sky is never more than a step of wall clock behind the clock.
    expect(store.get().t! - result.current.t!).toBeLessThanOrEqual(REPLAY.slowRate / REPLAY.stepHz + 1);
  });

  it('passes a seek while paused on at once as other, a Right key step as keyStep, anything else as other', () => {
    const { store } = setup();
    const { result } = renderHook(() => useReplaySkyTime(), { wrapper: wrapper(store) });
    expect(result.current).toEqual({ t: null, cause: 'other' });
    act(() => store.dispatch({ type: 'seek', t: NOW - 5 * 86400 }));
    expect(result.current).toEqual({ t: NOW - 5 * 86400, cause: 'other' });
    act(() => store.dispatch({ type: 'step', bySec: REPLAY.keyStepSec }));
    expect(result.current).toEqual({ t: NOW - 5 * 86400 + REPLAY.keyStepSec, cause: 'keyStep' });
    act(() => store.dispatch({ type: 'step', bySec: REPLAY.keyBigStepSec }));
    expect(result.current.cause).toBe('other');
    act(() => store.dispatch({ type: 'step', bySec: -REPLAY.keyStepSec }));
    expect(result.current.cause).toBe('other');
    // An unchanged time is no change: the same object stays.
    const held = result.current;
    act(() => store.dispatch({ type: 'speed', speed: 'slow' }));
    expect(result.current).toBe(held);
    act(() => store.dispatch({ type: 'live' }));
    expect(result.current).toEqual({ t: null, cause: 'other' });
  });

  it('a pause catches the sky up with the clock at once', () => {
    const { store, frames } = setup();
    const { result } = renderHook(() => useReplaySkyTime(), { wrapper: wrapper(store) });
    act(() => store.dispatch({ type: 'play' }));
    act(() => frames(9));
    expect(result.current.t).not.toBe(store.get().t);
    act(() => store.dispatch({ type: 'pause' }));
    expect(result.current.t).toBe(store.get().t);
  });

  it('useReplaying re-renders only when the replay starts or ends', () => {
    const { store, frames } = setup();
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders += 1;
        return useReplaying();
      },
      { wrapper: wrapper(store) },
    );
    expect(result.current).toBe(false);
    const before = renders;
    act(() => store.dispatch({ type: 'play' }));
    expect(result.current).toBe(true);
    for (let i = 0; i < 60; i++) act(() => frames(1));
    act(() => store.dispatch({ type: 'seek', t: NOW - 3 * 86400 }));
    expect(renders).toBe(before + 1);
    act(() => store.dispatch({ type: 'live' }));
    expect(result.current).toBe(false);
    expect(renders).toBe(before + 2);
  });

  it('useReplaying is false without a provider (the tables page has no replay)', () => {
    const { result } = renderHook(() => useReplaying());
    expect(result.current).toBe(false);
  });
});
