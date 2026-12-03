import { getEventListeners } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { abortableSleep } from '../src/sleep.js';

describe('abortableSleep', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('leaves no abort listener behind after 1,000 completed sleeps on one signal', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    for (let i = 0; i < 1000; i++) {
      const p = abortableSleep(5000, ac.signal);
      expect(getEventListeners(ac.signal, 'abort')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(5000);
      await p;
    }
    expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves at once on an already aborted signal and sets no timer', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    ac.abort();
    let done = false;
    void abortableSleep(60_000, ac.signal).then(() => (done = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
  });

  it('resolves promptly when aborted mid-sleep and clears its timer', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    let done = false;
    const p = abortableSleep(60_000, ac.signal).then(() => (done = true));
    expect(vi.getTimerCount()).toBe(1);
    ac.abort();
    await p;
    expect(done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
  });

  it('waits the full time when not aborted', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    let done = false;
    void abortableSleep(150, ac.signal).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(149);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });
});
