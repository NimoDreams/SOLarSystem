// Browsers refuse to run a global such as setTimeout or fetch with another object as `this`
// ("Illegal invocation"); jsdom does not. These tests hold the page to what a browser allows.
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createStore } from '../src/data/store.js';
import { read, WEB } from './helpers.js';

/** Throws as a browser global does when it is called as a method of some other object. */
function strict<A extends unknown[], R>(f: (...a: A) => R): (this: unknown, ...a: A) => R {
  return function (this: unknown, ...a: A): R {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return f(...a);
  };
}

describe('injected functions', () => {
  it('main.tsx passes no bare global to createStore', () => {
    const main = read(path.join(WEB, 'src/main.tsx'));
    const options = /createStore\(\{([\s\S]*?)\}\);/.exec(main)?.[1];
    expect(options).toBeDefined();
    // Each function option must be a wrapper (an arrow function), never a name passed by reference.
    for (const name of ['fetcher', 'now', 'setTimer', 'isHidden']) {
      const value = new RegExp(`\\b${name}:\\s*([^,\\n]+)`).exec(options!)?.[1]?.trim();
      expect(value, name).toBeDefined();
      expect(value, `${name}: ${value}`).toMatch(/^\(\(?[^)]*\)\s*(:\s*\w+\s*)?=>|^\(\(/);
    }
    expect(options).not.toMatch(/setTimer:\s*setTimeout\b/);
    expect(options).not.toMatch(/fetcher:\s*(fetch|browserFetcher)\s*,/);
    expect(options).not.toMatch(/now:\s*Date\.now\s*,/);
  });

  it('the store calls its injected functions bare, never as methods of its options', async () => {
    const delays: number[] = [];
    const setTimer = strict((_fn: () => void, ms?: number) => {
      delays.push(ms ?? 0);
      return 0;
    }) as unknown as typeof setTimeout;
    const store = createStore({
      fetcher: strict(() => Promise.reject(new Error('offline'))),
      base: '/data/v1/',
      now: strict(() => 0),
      sample: false,
      setTimer,
      isHidden: strict(() => false),
      warn: () => {},
    });
    expect(() => store.start()).not.toThrow();
    // The poll ran to its end and scheduled the next one.
    await vi.waitFor(() => expect(delays).toContain(30_000));
    expect(() => store.visibilityChanged()).not.toThrow();
    expect(() => store.needTables()).not.toThrow();
    store.stop();
  });
});
