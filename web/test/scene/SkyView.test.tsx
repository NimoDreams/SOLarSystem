import { buildRules, keys } from '@solarsystem/shared';
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coinKey, coinViews, companyViews } from '../../src/data/merge.js';
import type { Data } from '../../src/data/store.js';
import { readMeta, readMoons, readSystem } from '../../src/data/validate.js';
import { SkyView } from '../../src/scene/SkyView.js';
import type { Camera, RendererFactory, Selection, SkyModel, SkyRenderer, Viewport } from '../../src/scene/types.js';
import { fakeStore, renderWith } from '../cards-helpers.js';
import { sampleFiles } from '../data-fixtures.js';

/** The sample snapshot as the store would hold it. */
function sampleData(): Partial<Data> {
  const files = sampleFiles();
  const json = (k: string): unknown => JSON.parse(files.get(k)!.toString('utf8'));
  const meta = readMeta(json(keys.meta))!;
  const sys = readSystem(json(keys.system))!;
  const moonsFile = readMoons(json(keys.moons))!;
  const inFile = new Set(moonsFile.moons.map(coinKey));
  return {
    meta,
    companies: companyViews(sys, buildRules(meta.rules)),
    moons: coinViews({ system: sys, chunks: [], moons: moonsFile, arrivals: null }).filter((c) => inFile.has(coinKey(c))),
  };
}

const SAMPLE = sampleData();

/** A renderer that draws nothing and records what it was given. */
function fakeRenderer() {
  const calls = {
    hosts: [] as HTMLElement[],
    options: [] as Array<{ reducedMotion: boolean; onContextLost: () => void }>,
    models: [] as SkyModel[],
    cameras: [] as Camera[],
    selections: [] as Selection[],
    sizes: [] as Array<{ vp: Viewport; dpr: number }>,
    frames: [] as number[],
    disposed: 0,
  };
  const factory: RendererFactory = (host, o) => {
    calls.hosts.push(host);
    calls.options.push(o);
    const r: SkyRenderer = {
      setModel: (m) => void calls.models.push(m),
      setCamera: (c) => void calls.cameras.push(c),
      setSelection: (s) => void calls.selections.push(s),
      resize: (vp, dpr) => void calls.sizes.push({ vp, dpr }),
      frame: (t) => void calls.frames.push(t),
      dispose: () => void (calls.disposed += 1),
    };
    return r;
  };
  return { calls, factory };
}

// The frame clock and the size of the host, both in the test's hands.
let queued: Array<{ id: number; fn: FrameRequestCallback }> = [];
let nextId = 1;
let clock = 0;
let observers: Array<{ fn: ResizeObserverCallback; target: Element | null }> = [];
let hidden = false;

/** Runs the animation frames that are waiting, as the browser would at its next repaint. */
function runFrame(ms = 16): void {
  clock += ms;
  const due = queued;
  queued = [];
  act(() => {
    for (const q of due) q.fn(clock);
  });
}

/** Tells every observer the host's size, as a layout would. */
function sizeHost(width: number, height: number): void {
  act(() => {
    for (const o of observers) {
      if (o.target !== null) o.fn([{ target: o.target, contentRect: { width, height } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    }
  });
}

function setHidden(value: boolean): void {
  hidden = value;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(() => {
  queued = [];
  nextId = 1;
  clock = 0;
  observers = [];
  hidden = false;
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    queued.push({ id: nextId, fn });
    return nextId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queued = queued.filter((q) => q.id !== id);
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly entry: { fn: ResizeObserverCallback; target: Element | null };
      constructor(fn: ResizeObserverCallback) {
        this.entry = { fn, target: null };
        observers.push(this.entry);
      }
      observe(target: Element): void {
        this.entry.target = target;
      }
      unobserve(): void {
        this.entry.target = null;
      }
      disconnect(): void {
        this.entry.target = null;
      }
    },
  );
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SkyView', () => {
  it('gives the renderer a model, a camera and a size, and disposes it on unmount', () => {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore(SAMPLE);
    const view = renderWith(store, <SkyView createRenderer={factory} />);
    expect(calls.hosts).toEqual([screen.getByRole('img')]);
    expect(calls.options[0]!.reducedMotion).toBe(false);
    expect(calls.models).toHaveLength(1);
    expect(calls.models[0]!.planets.length).toBe(SAMPLE.companies!.filter((c) => c.kind === 'planet').length);
    expect(calls.cameras.at(-1)).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(calls.selections.at(-1)).toEqual({ planet: null, coin: null, star: null, hover: null });

    sizeHost(1200, 700);
    expect(calls.sizes.at(-1)!.vp).toEqual({ w: 1200, h: 700, scale: 0.75 });
    expect(calls.sizes.at(-1)!.dpr).toBeGreaterThanOrEqual(1);
    expect(calls.sizes.at(-1)!.dpr).toBeLessThanOrEqual(2);

    // A poll that changes nothing the sky draws gives no new model; new companies give one.
    store.update({ arrivals: [] });
    expect(calls.models).toHaveLength(1);
    store.update({ companies: SAMPLE.companies!.slice(0, 40) });
    expect(calls.models).toHaveLength(2);
    expect(calls.models[1]!.planets.length + calls.models[1]!.stars.length).toBe(40);

    expect(calls.disposed).toBe(0);
    view.unmount();
    expect(calls.disposed).toBe(1);
    // Nothing is left running: no frame is waiting, and a late size or frame reaches nothing.
    expect(queued).toEqual([]);
    const frames = calls.frames.length;
    sizeHost(800, 600);
    runFrame();
    expect(calls.frames).toHaveLength(frames);
  });

  it('caps the device pixel ratio at 2', () => {
    vi.stubGlobal('devicePixelRatio', 3);
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    sizeHost(1600, 900);
    expect(calls.sizes.at(-1)).toEqual({ vp: { w: 1600, h: 900, scale: 1 }, dpr: 2 });
  });

  it('draws nothing while the host has no size, and resumes when it has one', () => {
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    sizeHost(0, 0);
    runFrame();
    runFrame();
    expect(calls.frames).toEqual([]);
    expect(calls.sizes).toEqual([]);

    sizeHost(1200, 700);
    runFrame();
    runFrame();
    expect(calls.frames).toHaveLength(2);
    expect(calls.frames[1]!).toBeGreaterThan(calls.frames[0]!);

    // The drawer animating shut, a minimised window: back to nothing, with no size passed on.
    sizeHost(1200, 1);
    runFrame();
    expect(calls.frames).toHaveLength(2);
    expect(calls.sizes).toHaveLength(1);
    sizeHost(1000, 600);
    runFrame();
    expect(calls.frames).toHaveLength(3);
  });

  it('stops the loop while the page is hidden', () => {
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    sizeHost(1200, 700);
    runFrame();
    expect(calls.frames).toHaveLength(1);

    setHidden(true);
    runFrame();
    runFrame();
    expect(calls.frames).toHaveLength(1);
    expect(queued).toEqual([]);

    // The time the page was hidden is not played back: the scene's clock stood still.
    const before = calls.frames[0]!;
    clock += 60_000;
    setHidden(false);
    runFrame();
    expect(calls.frames).toHaveLength(2);
    expect(calls.frames[1]! - before).toBeLessThan(1);
  });

  it('holds the scene clock still under reduced motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    expect(calls.options[0]!.reducedMotion).toBe(true);
    sizeHost(1200, 700);
    runFrame();
    runFrame(5000);
    expect(calls.frames).toEqual([0, 0]);
  });

  it('follows the reduced motion setting while the page is open', () => {
    let reduced = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() {
        return q.includes('prefers-reduced-motion') && reduced;
      },
      media: q,
      addEventListener: (_: string, fn: () => void) => void listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => void listeners.delete(fn),
    }));
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    sizeHost(1200, 700);
    runFrame();
    runFrame();
    expect(calls.options.map((o) => o.reducedMotion)).toEqual([false]);
    expect(calls.frames[1]!).toBeGreaterThan(0);

    reduced = true;
    act(() => {
      for (const fn of [...listeners]) fn();
    });
    // A renderer for the new setting replaces the old one, with the model and the size it had.
    expect(calls.options.map((o) => o.reducedMotion)).toEqual([false, true]);
    expect(calls.disposed).toBe(1);
    expect(calls.models).toHaveLength(2);
    sizeHost(1200, 700);
    const before = calls.frames.length;
    runFrame();
    runFrame(3000);
    expect(calls.frames.slice(before)).toEqual([0, 0]);
  });

  it('stops drawing when the renderer loses its context', () => {
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    sizeHost(1200, 700);
    runFrame();
    act(() => calls.options[0]!.onContextLost());
    runFrame();
    runFrame();
    expect(calls.frames).toHaveLength(1);
  });

  it('describes itself to assistive technology', () => {
    const { factory } = fakeRenderer();
    const store = fakeStore(SAMPLE);
    renderWith(store, <SkyView createRenderer={factory} />);
    const planets = SAMPLE.companies!.filter((c) => c.kind === 'planet').length;
    const stars = SAMPLE.companies!.filter((c) => c.kind === 'star').length;
    expect(planets).toBe(99);
    expect(stars).toBeGreaterThan(1000);
    const sky = screen.getByRole('img');
    expect(sky.getAttribute('aria-label')).toBe(`The sky: 99 planets, ${stars.toLocaleString('en-US')} stars. The tables hold the same data.`);
    // One of each is not "1 planets".
    store.update({ companies: [SAMPLE.companies!.find((c) => c.kind === 'planet')!, SAMPLE.companies!.find((c) => c.kind === 'star')!] });
    expect(sky.getAttribute('aria-label')).toBe('The sky: 1 planet, 1 star. The tables hold the same data.');
  });

  it('puts no text from the data into the page: the host has no children of its own', () => {
    const { factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    expect(screen.getByRole('img').childElementCount).toBe(0);
  });
});
