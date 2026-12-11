import { buildRules, FACTORIES, keys, type ArrivalEvent, type Body, type TableRow } from '@solarsystem/shared';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coinKey, coinViews, companyViews, type CoinView } from '../../src/data/merge.js';
import type { Data, LoadedPlanet } from '../../src/data/store.js';
import { readMeta, readMoons, readPlanet, readSystem } from '../../src/data/validate.js';
import { insideSystem, pick, systemRadius } from '../../src/scene/pick.js';
import { piecePosition } from '../../src/scene/sky/belt.js';
import { clampCamera, focusTarget } from '../../src/scene/sky/camera.js';
import { money } from '../../src/format.js';
import { coinName, planetLabel } from '../../src/scene/sky/labels.js';
import { starDir } from '../../src/scene/sky/layout.js';
import { AT_REST, type Stance } from '../../src/scene/sky/stance.js';
import { moonPosition } from '../../src/scene/sky/moons.js';
import { planetOnScreen, project } from '../../src/scene/sky/project.js';
import { SCENE } from '../../src/scene/legend.js';
import { replayCompanies } from '../../src/scene/replay.js';
import { SkyView } from '../../src/scene/SkyView.js';
import type { Camera, Highlight, NameTarget, RendererFactory, SceneEvent, Selection, SkyModel, SkyPlanet, SkyRenderer, Viewport } from '../../src/scene/types.js';
import { launchpadSummary } from '../../src/cards/launchpad.js';
import { REPLAY } from '../../src/replay/config.js';
import { hourText } from '../../src/replay/Scrubber.js';
import { createReplayStore, type ReplayStore } from '../../src/replay/store.js';
import { fakeStore, renderWith } from '../cards-helpers.js';
import { addr, row, sampleFiles } from '../data-fixtures.js';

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

/** The sample's companies with `id` turned from a planet into a star: new data that moves a company across the sky. */
function asStar(id: string): Data['companies'] {
  return SAMPLE.companies!.map((c) => {
    if (c.id !== id) return c;
    const { planet: _gone, ...rest } = c;
    return { ...rest, kind: 'star' as const, heatRank: null, ratio: null, surging: false, newPlanet: false, weight: null };
  });
}

/** True when the renderer was last handed the model a glide was going to: the glide is over. */
const controllerGlideOver = (calls: { models: SkyModel[] }, to: SkyModel): boolean => calls.models.at(-1) === to;

/** How far apart two azimuths are, the shorter way round, in degrees. */
const azGap = (a: number, b: number): number => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** The sample's planet file of a company, as the store's loader gives it. */
function samplePlanet(id: string): LoadedPlanet | null {
  const raw = sampleFiles().get(keys.planet(id));
  const file = raw === undefined ? null : readPlanet(JSON.parse(raw.toString('utf8')));
  return file === null ? null : { file, publishedAt: null };
}

/** A renderer that draws nothing and records what it was given. */
function fakeRenderer() {
  const calls = {
    hosts: [] as HTMLElement[],
    options: [] as Array<{ reducedMotion: boolean; onContextLost: () => void }>,
    models: [] as SkyModel[],
    blends: [] as Array<{ from: SkyModel; to: SkyModel; k: number }>,
    plays: [] as Array<{ e: SceneEvent; clockSec: number }>,
    cameras: [] as Camera[],
    selections: [] as Selection[],
    highlights: [] as Array<Highlight | null>,
    sizes: [] as Array<{ vp: Viewport; dpr: number }>,
    frames: [] as number[],
    disposed: 0,
    /** Each planet's stance, as the renderer was told to read it (AT_REST until it is told). */
    stance: (_id: string): Readonly<Stance> => AT_REST,
    hints: [] as boolean[],
    /** The memecoin card's left edge, as the renderer was told it (close-up round, 8). */
    cardLefts: [] as Array<number | null>,
    /** The names the renderer says it drew last frame (close-up round, 6): none until a test sets them. */
    names: [] as NameTarget[],
  };
  const factory: RendererFactory = (host, o) => {
    calls.hosts.push(host);
    calls.options.push(o);
    const r: SkyRenderer = {
      setModel: (m) => void calls.models.push(m),
      setLayoutBlend: (from, to, k) => void calls.blends.push({ from, to, k }),
      play: (e, clockSec) => void calls.plays.push({ e, clockSec }),
      setCamera: (c) => void calls.cameras.push(c),
      setSelection: (s) => void calls.selections.push(s),
      setHighlight: (h) => void calls.highlights.push(h),
      setStances: (of) => void (calls.stance = of),
      setTurnHint: (on) => void calls.hints.push(on),
      setCardLeft: (px) => void calls.cardLefts.push(px),
      names: () => calls.names,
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
    expect(calls.hosts).toEqual([screen.getByRole('application')]);
    expect(calls.options[0]!.reducedMotion).toBe(false);
    expect(calls.models).toHaveLength(1);
    expect(calls.models[0]!.planets.length).toBe(SAMPLE.companies!.filter((c) => c.kind === 'planet').length);
    expect(calls.cameras.at(-1)).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(calls.selections.at(-1)).toEqual({ planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null });

    sizeHost(1200, 700);
    expect(calls.sizes.at(-1)!.vp).toEqual({ w: 1200, h: 700, scale: 0.75 });
    expect(calls.sizes.at(-1)!.dpr).toBeGreaterThanOrEqual(1);
    expect(calls.sizes.at(-1)!.dpr).toBeLessThanOrEqual(2);

    // A poll that changes nothing the sky draws gives no new model; new companies give one. Planets left, so that
    // layout goes on screen at once, gliding: the new model is where the glide goes.
    store.update({ arrivals: [] });
    expect(calls.models).toHaveLength(1);
    expect(calls.blends).toHaveLength(0);
    store.update({ companies: SAMPLE.companies!.slice(0, 40) });
    const next = calls.blends.at(-1)!.to;
    expect(calls.blends.at(-1)!.k).toBe(0);
    expect(next.planets.length + next.stars.length).toBe(40);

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
    expect(planets).toBe(SAMPLE.meta!.counts.planets + SAMPLE.meta!.counts.standIns);
    expect(planets).toBeGreaterThan(1);
    expect(stars).toBeGreaterThan(1000);
    const sky = screen.getByRole('application');
    expect(sky.getAttribute('aria-label')).toBe(`The sky: ${planets} planets, ${stars.toLocaleString('en-US')} stars. The arrow keys turn it. With a planet selected, the [ and ] keys turn its moons and belt, and the + and - keys zoom in and out. Page Down and Page Up step through the planets, hottest first, then the launchpads: pump.fun, StonkFun, LetsBonk, Raydium LaunchLab, Meteora; Enter opens the launchpad in focus. Search and the tables reach everything else.`);
    // One of each is not "1 planets".
    store.update({ companies: [SAMPLE.companies!.find((c) => c.kind === 'planet')!, SAMPLE.companies!.find((c) => c.kind === 'star')!] });
    expect(sky.getAttribute('aria-label')).toBe('The sky: 1 planet, 1 star. The arrow keys turn it. With a planet selected, the [ and ] keys turn its moons and belt, and the + and - keys zoom in and out. Page Down and Page Up step through the planets, hottest first, then the launchpads: pump.fun, StonkFun, LetsBonk, Raydium LaunchLab, Meteora; Enter opens the launchpad in focus. Search and the tables reach everything else.');
  });

  it('puts no text from the data into the page: the host has no children of its own', () => {
    const { factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView createRenderer={factory} />);
    expect(screen.getByRole('application').childElementCount).toBe(0);
  });
});

describe('SkyView: turning, picking and the URL', () => {
  const VP: Viewport = { w: 1600, h: 900, scale: 1 };

  function setup(loadPlanet?: (id: string) => Promise<LoadedPlanet | null>) {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore(SAMPLE, loadPlanet);
    renderWith(store, <SkyView createRenderer={factory} />);
    sizeHost(1600, 900);
    runFrame();
    const sky = screen.getByRole('application');
    const model = calls.models[0]!;
    return { calls, store, sky, model };
  }
  const camera = (calls: ReturnType<typeof fakeRenderer>['calls']): Camera => calls.cameras.at(-1)!;
  const time = (calls: ReturnType<typeof fakeRenderer>['calls']): number => calls.frames.at(-1)!;
  /** Long enough for any camera move to arrive: frames of 0.1 s, the longest step the loop takes. */
  const settle = (n = 80): void => {
    for (let i = 0; i < n; i++) runFrame(100);
  };
  const click = (el: Element, x: number, y: number, o: Record<string, unknown> = {}): void => {
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, ...o });
    fireEvent.pointerUp(el, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, ...o });
  };
  const hottest = (m: SkyModel): SkyPlanet => m.planets.find((p) => p.heatRank === 1)!;
  const search = (): URLSearchParams => new URLSearchParams(window.location.search);
  /** A screen point where nothing can be picked. */
  function emptySpot(m: SkyModel, cam: Camera): { x: number; y: number } {
    for (let y = 60; y < 860; y += 20) for (let x = 60; x < 1540; x += 20) if (pick(m, cam, VP, x, y, null, 0) === null) return { x, y };
    throw new Error('no empty spot');
  }
  /** A star at the landing view that a click at its centre picks. */
  function clickableStar(m: SkyModel, cam: Camera): { id: string; x: number; y: number } {
    for (const st of m.stars) {
      const at = project(st.dir, cam, VP);
      if (at === null || at.x < 40 || at.x > 1560 || at.y < 40 || at.y > 860) continue;
      if (pick(m, cam, VP, at.x, at.y, null, 0)?.kind === 'star') {
        const hit = pick(m, cam, VP, at.x, at.y, null, 0) as { id: string };
        return { id: hit.id, x: at.x, y: at.y };
      }
    }
    throw new Error('no clickable star');
  }

  it('a planet click sets company and clears coin in one history entry, and turns to it', () => {
    const { calls, sky, model } = setup();
    const hot = hottest(model);
    // Another planet's moon is open, from a neighbour of the hottest planet so that it stays in view.
    const other = model.planets
      .filter((p) => p.id !== hot.id && p.moons.length > 0)
      .sort((a, b) => Math.abs(a.place.dir.az - hot.place.dir.az) - Math.abs(b.place.dir.az - hot.place.dir.az))[0]!;
    act(() => {
      window.history.pushState(null, '', `/?company=${other.id}&coin=${other.moons[0]!.mint}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    settle();
    const at = planetOnScreen(hot.place.dir, camera(calls), VP)!;
    expect(at.x).toBeGreaterThan(0);
    expect(at.x).toBeLessThan(1600);
    expect(pick(model, camera(calls), VP, at.x, at.y, other.id, time(calls))).toEqual({ kind: 'planet', id: hot.id });
    const pushes = vi.spyOn(window.history, 'pushState');
    click(sky, at.x, at.y);
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(`?company=${encodeURIComponent(hot.id)}`);
    settle();
    const want = focusTarget(hot.place.dir, hot.place.radius, VP);
    expect(camera(calls).az).toBeCloseTo(want.az, 3);
    expect(camera(calls).zoom).toBeCloseTo(want.zoom, 3);
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: null, star: null });
  });

  /** A launchpad that a click at its centre picks, from the camera given. */
  function clickablePad(m: SkyModel, cam: Camera): { dex: string; name: string; x: number; y: number } {
    for (const f of m.factories) {
      const at = project(f.dir, cam, VP);
      if (at === null || at.x < 40 || at.x > 1560 || at.y < 40 || at.y > 860) continue;
      const hit = pick(m, cam, VP, at.x, at.y, null, 0);
      if (hit?.kind === 'launchpad') return { dex: hit.dex, name: f.name, x: at.x, y: at.y };
    }
    throw new Error('no clickable launchpad');
  }

  /** The launchpads sit below the band, out of the landing view on a wide screen: tilt down to them. */
  const lookDown = (sky: Element): void => {
    fireEvent.keyDown(sky, { key: 'ArrowDown' });
    fireEvent.keyDown(sky, { key: 'ArrowDown' });
    settle();
  };

  it('a launchpad is hovered with a tip and clicked open: the URL names it in one entry, the planet closes, the camera stays', () => {
    const { calls, sky, model } = setup();
    lookDown(sky);
    const pad = clickablePad(model, camera(calls));
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: pad.x, clientY: pad.y });
    runFrame();
    expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'launchpad', dex: pad.dex });
    const tip = document.querySelector('.sky-tip')!;
    expect(tip.querySelector('.sky-tip-title')!.textContent).toBe(pad.name);
    expect(tip.querySelector('.sky-tip-sub')!.textContent).toBe('Launchpad');
    act(() => {
      window.history.pushState(null, '', `/?company=${encodeURIComponent(hottest(model).id)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    settle();
    lookDown(sky);
    const before = camera(calls);
    const again = clickablePad(model, before);
    const pushes = vi.spyOn(window.history, 'pushState');
    click(sky, again.x, again.y);
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(`?launchpad=${again.dex}`);
    expect(calls.selections.at(-1)).toMatchObject({ planet: null, star: null, constellation: null, launchpad: again.dex });
    settle();
    expect(camera(calls)).toEqual(before);
    // Esc closes it, as a constellation with nothing in it.
    fireEvent.keyDown(sky, { key: 'Escape' });
    expect(window.location.search).toBe('');
    expect(calls.selections.at(-1)!.launchpad).toBeNull();
  });

  it('a launchpad in the URL from elsewhere is selected; a company there instead closes it', () => {
    const { calls, model } = setup();
    act(() => {
      window.history.pushState(null, '', '/?launchpad=stonkfun');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(calls.selections.at(-1)).toMatchObject({ launchpad: 'stonkfun', planet: null });
    act(() => {
      window.history.pushState(null, '', `/?company=${encodeURIComponent(hottest(model).id)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(calls.selections.at(-1)).toMatchObject({ launchpad: null, planet: hottest(model).id });
  });

  it('a moon click sets coin; a click on empty sky steps back and clears both in one entry', () => {
    const { calls, sky, model } = setup();
    const hot = model.planets.find((p) => p.moons.length > 0 && p.heatRank !== null)!;
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    settle();
    // The moon is found where the last frame drew it, though it moves.
    const t = time(calls);
    expect(t).toBeGreaterThan(1);
    const centre = planetOnScreen(hot.place.dir, camera(calls), VP)!;
    // Where its held planet draws it.
    const st = calls.stance(hot.id);
    expect(st.lag).toBeGreaterThan(0);
    const m = moonPosition(hot.belt, hot.moons[0]!, t - st.lag, st.turn);
    const unit = hot.place.radius * centre.px;
    click(sky, centre.x + m.x * unit, centre.y + m.y * unit);
    expect(search().get('company')).toBe(hot.id);
    expect(search().get('coin')).toBe(hot.moons[0]!.mint);
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: hot.moons[0]!.mint });
    const zoomed = camera(calls).zoom;
    expect(zoomed).toBeGreaterThan(1);

    const pushes = vi.spyOn(window.history, 'pushState');
    const spot = emptySpot(model, camera(calls));
    // Not this planet's moon or piece either.
    expect(pick(model, camera(calls), VP, spot.x, spot.y, hot.id, time(calls), calls.stance(hot.id))).toBeNull();
    click(sky, spot.x, spot.y);
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
    settle();
    expect(camera(calls).zoom).toBeCloseTo(1, 3);
  });

  describe('a constellation\u2019s name and a star\u2019s ticker are targets (close-up round, 6)', () => {
    /** A 40 by 16 box round (x, y), as the overlay hands over a name it drew. */
    const boxAt = (kind: NameTarget['kind'], id: string, at: { x: number; y: number }): NameTarget => ({ kind, id, x: at.x - 20, y: at.y - 8, w: 40, h: 16 });

    it('a click on a constellation\u2019s name selects it; hovering the name lights it', () => {
      const { calls, sky, model } = setup();
      const spot = emptySpot(model, camera(calls));
      calls.names = [boxAt('constellation', 'solana', spot)];
      fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: spot.x, clientY: spot.y });
      runFrame();
      expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'constellation', id: 'solana' });
      click(sky, spot.x, spot.y);
      expect(window.location.search).toBe('?constellation=solana');
      runFrame();
      expect(calls.selections.at(-1)).toMatchObject({ constellation: 'solana', star: null, planet: null });
    });

    it('a click on a ticker of the selected constellation selects its star with the constellation kept', () => {
      const { calls, sky, model } = setup();
      const solana = model.constellations.find((c) => c.id === 'solana')!;
      const member = solana.vertices.find((v) => v.star !== null)!.star!;
      const first = emptySpot(model, camera(calls));
      calls.names = [boxAt('constellation', 'solana', first)];
      click(sky, first.x, first.y);
      settle();
      const spot = emptySpot(model, camera(calls));
      calls.names = [boxAt('star', member, spot)];
      click(sky, spot.x, spot.y);
      expect(search().get('company')).toBe(member);
      expect(search().get('constellation')).toBe('solana');
      runFrame();
      expect(calls.selections.at(-1)).toMatchObject({ star: member, constellation: 'solana' });
    });

    it('with no names drawn the same point is empty sky', () => {
      const { calls, sky, model } = setup();
      const spot = emptySpot(model, camera(calls));
      click(sky, spot.x, spot.y);
      expect(window.location.search).toBe('');
    });
  });

  it('a star click selects it without moving the camera, and the URL echo does not turn it', () => {
    const { calls, sky, model } = setup();
    const star = clickableStar(model, camera(calls));
    const before = camera(calls);
    click(sky, star.x, star.y);
    expect(window.location.search).toBe(`?company=${encodeURIComponent(star.id)}`);
    settle(30);
    expect(camera(calls)).toEqual(before);
    expect(calls.selections.at(-1)).toMatchObject({ planet: null, coin: null, star: star.id });
  });

  it('turns to a company set from outside (a history move, as Back and Forward make), a star included', () => {
    const { calls, model } = setup();
    const p = model.planets.find((x) => x.place.dir.az > 60)!;
    act(() => {
      window.history.pushState(null, '', `/?company=${p.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    settle();
    const want = focusTarget(p.place.dir, p.place.radius, VP);
    expect(camera(calls).az).toBeCloseTo(want.az, 2);
    const st = model.stars.find((x) => Math.abs(x.dir.az) > 90)!;
    act(() => {
      window.history.pushState(null, '', `/?company=${st.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    settle();
    expect(camera(calls).az).toBeCloseTo(st.dir.az, 2);
    expect(camera(calls).zoom).toBeCloseTo(1, 3);
    expect(calls.selections.at(-1)).toMatchObject({ star: st.id });
  });

  it('arrow keys turn the focused sky; Esc steps back one level per press, one entry each, and is not the page\'s', () => {
    const { calls, sky, model } = setup();
    const hot = model.planets.find((p) => p.moons.length > 0)!;
    window.history.replaceState(null, '', `/?company=${hot.id}&coin=${hot.moons[0]!.mint}`);
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    settle();
    const from = camera(calls);
    fireEvent.keyDown(sky, { key: 'ArrowRight' });
    settle();
    expect(camera(calls).az - from.az).toBeCloseTo(6 / from.zoom, 2);

    const pushes = vi.spyOn(window.history, 'pushState');
    const seen: boolean[] = [];
    const onKey = (e: globalThis.KeyboardEvent): void => void seen.push(e.defaultPrevented);
    document.addEventListener('keydown', onKey);
    // First the coin: the planet stays selected and in view, and the camera stays where the visitor turned it.
    const turned = camera(calls);
    fireEvent.keyDown(sky, { key: 'Escape' });
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(`?company=${encodeURIComponent(hot.id)}`);
    settle();
    expect(camera(calls)).toEqual(turned);
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: null });
    // Then the planet, back to the landing zoom.
    fireEvent.keyDown(sky, { key: 'Escape' });
    document.removeEventListener('keydown', onKey);
    expect(seen).toEqual([true, true]);
    expect(pushes).toHaveBeenCalledTimes(2);
    expect(window.location.search).toBe('');
    settle();
    expect(camera(calls).zoom).toBeCloseTo(1, 3);
    expect(calls.selections.at(-1)).toMatchObject({ planet: null, coin: null, star: null });
  });

  it('Esc with only a star selected clears it in one entry', () => {
    const { sky, model, calls } = setup();
    const star = clickableStar(model, camera(calls));
    click(sky, star.x, star.y);
    const pushes = vi.spyOn(window.history, 'pushState');
    fireEvent.keyDown(sky, { key: 'Escape' });
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
  });

  describe('Page keys step through the planets (call 9)', () => {
    /** The planets in the order the Page keys visit them: heat rank ascending, unranked after them by id. */
    const byHeat = (m: SkyModel): SkyPlanet[] =>
      [...m.planets].sort((a, b) => (a.heatRank ?? Infinity) - (b.heatRank ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const page = (sky: Element, key: 'PageDown' | 'PageUp', o: Record<string, unknown> = {}): boolean => fireEvent.keyDown(sky, { key, ...o });
    const live = (): HTMLElement => document.querySelector<HTMLElement>('[aria-live="polite"]')!;

    it('Page Down selects the hottest planet from nothing, then the next by heat rank; Page Up goes back; both wrap', () => {
      const { sky, model } = setup();
      const order = byHeat(model);
      expect(order.length).toBeGreaterThan(2);
      expect(order[0]!.heatRank).toBe(1);
      // The sample has unranked planets: they come last.
      expect(order.at(-1)!.heatRank).toBeNull();
      expect(page(sky, 'PageDown')).toBe(false);
      expect(search().get('company')).toBe(order[0]!.id);
      page(sky, 'PageDown');
      expect(search().get('company')).toBe(order[1]!.id);
      page(sky, 'PageUp');
      expect(search().get('company')).toBe(order[0]!.id);
      // Before the hottest planet are the five launchpads, which a Page key only puts in focus; before them the last planet.
      for (let i = 0; i < FACTORIES.length; i++) page(sky, 'PageUp');
      expect(search().get('company')).toBe(order[0]!.id);
      page(sky, 'PageUp');
      expect(search().get('company')).toBe(order.at(-1)!.id);
      for (let i = 0; i < FACTORIES.length; i++) page(sky, 'PageDown');
      expect(search().get('company')).toBe(order.at(-1)!.id);
      page(sky, 'PageDown');
      expect(search().get('company')).toBe(order[0]!.id);
      // From nothing, Page Up wraps to the last stop: the last launchpad, in focus; then the last planet.
      fireEvent.keyDown(sky, { key: 'Escape' });
      expect(window.location.search).toBe('');
      page(sky, 'PageUp');
      expect(window.location.search).toBe('');
      for (let i = 1; i < FACTORIES.length; i++) page(sky, 'PageUp');
      page(sky, 'PageUp');
      expect(search().get('company')).toBe(order.at(-1)!.id);
    });

    it('Page Down past the last planet reaches the five launchpads in order; Enter opens the one in focus', () => {
      const { calls, sky, model } = setup();
      const order = byHeat(model);
      act(() => {
        window.history.pushState(null, '', `/?company=${encodeURIComponent(order.at(-1)!.id)}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      FACTORIES.forEach((f, i) => {
        page(sky, 'PageDown');
        expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'launchpad', dex: f.dex });
        expect(live().textContent).toBe(`${f.name}, launchpad ${i + 1} of 5. Enter opens it.`);
      });
      // Only in focus: the planet is still what the URL holds.
      expect(search().get('company')).toBe(order.at(-1)!.id);
      page(sky, 'PageUp');
      expect(fireEvent.keyDown(sky, { key: 'Enter' })).toBe(false);
      expect(window.location.search).toBe(`?launchpad=${FACTORIES[3]!.dex}`);
      expect(calls.selections.at(-1)).toMatchObject({ planet: null, launchpad: FACTORIES[3]!.dex });
      // From an open launchpad the Page keys go on from it.
      page(sky, 'PageDown');
      expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'launchpad', dex: FACTORIES[4]!.dex });
      page(sky, 'PageDown');
      expect(search().get('company')).toBe(order[0]!.id);
      // Enter with no launchpad in focus does nothing.
      expect(fireEvent.keyDown(sky, { key: 'Enter' })).toBe(true);
      expect(search().get('company')).toBe(order[0]!.id);
    });

    it('a Page key from a star or a coin goes to the planets: a coin\'s planet steps on from itself', () => {
      const { sky, model, calls } = setup();
      const order = byHeat(model);
      const star = clickableStar(model, camera(calls));
      click(sky, star.x, star.y);
      page(sky, 'PageDown');
      expect(search().get('company')).toBe(order[0]!.id);
      const withMoon = order.find((p) => p.moons.length > 0)!;
      act(() => {
        window.history.pushState(null, '', `/?company=${withMoon.id}&coin=${withMoon.moons[0]!.mint}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      page(sky, 'PageDown');
      expect(window.location.search).toBe(`?company=${encodeURIComponent(order[(order.indexOf(withMoon) + 1) % order.length]!.id)}`);
    });

    it('a Page key writes the planet to the URL and turns the sky to it', () => {
      const { calls, sky, model } = setup();
      const order = byHeat(model);
      // A constellation selected is let go: a planet is not one of its stars.
      act(() => {
        window.history.pushState(null, '', `/?constellation=${model.constellations[0]!.id}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      const pushes = vi.spyOn(window.history, 'pushState');
      page(sky, 'PageDown');
      page(sky, 'PageDown');
      expect(pushes).toHaveBeenCalledTimes(2);
      const second = order[1]!;
      expect(window.location.search).toBe(`?company=${encodeURIComponent(second.id)}`);
      settle();
      const want = focusTarget(second.place.dir, second.place.radius, VP);
      expect(camera(calls).az).toBeCloseTo(want.az, 3);
      expect(camera(calls).zoom).toBeCloseTo(want.zoom, 3);
      expect(calls.selections.at(-1)).toMatchObject({ planet: second.id, coin: null, star: null, constellation: null });
    });

    it('a launchpad put in focus is turned to, at the zoom the view has', () => {
      const { calls, sky, model } = setup();
      const order = byHeat(model);
      act(() => {
        window.history.pushState(null, '', `/?company=${encodeURIComponent(order.at(-1)!.id)}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      for (const [i, f] of FACTORIES.entries()) {
        const zoom = camera(calls).zoom;
        page(sky, 'PageDown');
        expect(calls.selections.at(-1)!.hover, f.dex).toEqual({ kind: 'launchpad', dex: f.dex });
        settle();
        const want = clampCamera({ az: model.factories[i]!.dir.az, tilt: model.factories[i]!.dir.el, zoom });
        expect(camera(calls).az, f.dex).toBeCloseTo(want.az, 3);
        expect(camera(calls).tilt, f.dex).toBeCloseTo(want.tilt, 3);
        expect(camera(calls).zoom, f.dex).toBeCloseTo(zoom, 6);
        // It is on screen, where Enter's choice can be seen.
        const at = project(model.factories[i]!.dir, camera(calls), VP)!;
        expect(at.x).toBeGreaterThan(0);
        expect(at.x).toBeLessThan(1600);
        expect(at.y).toBeGreaterThan(0);
        expect(at.y).toBeLessThan(900);
      }
    });

    it('the pointer taking the hover away ends the focus: the next Page key goes on from the planet, and Enter opens nothing', () => {
      const { calls, sky, model } = setup();
      const order = byHeat(model);
      act(() => {
        window.history.pushState(null, '', `/?company=${encodeURIComponent(order.at(-1)!.id)}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      page(sky, 'PageDown');
      page(sky, 'PageDown');
      expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'launchpad', dex: FACTORIES[1]!.dex });
      settle();
      const spot = emptySpot(model, camera(calls));
      fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: spot.x, clientY: spot.y });
      runFrame();
      expect(calls.selections.at(-1)!.hover).toBeNull();
      expect(fireEvent.keyDown(sky, { key: 'Enter' })).toBe(true);
      expect(search().get('launchpad')).toBeNull();
      page(sky, 'PageDown');
      runFrame();
      expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'launchpad', dex: FACTORIES[0]!.dex });
    });

    it('announces the planet: "<name>, heat rank 2 of 107"', () => {
      const { sky, model } = setup();
      const order = byHeat(model);
      const ranked = model.planets.filter((p) => p.heatRank !== null).length;
      const region = live();
      expect(region.classList.contains('visually-hidden')).toBe(true);
      expect(region.hasAttribute('style')).toBe(false);
      expect(region.textContent).toBe('');
      page(sky, 'PageDown');
      page(sky, 'PageDown');
      const second = order[1]!;
      expect(region.textContent).toBe(`${planetLabel(second.ticker, second.name)}, heat rank 2 of ${ranked}`);
      // An unranked planet says so (back past the hottest and the five launchpads).
      for (let i = 0; i < FACTORIES.length + 2; i++) page(sky, 'PageUp');
      const last = order.at(-1)!;
      expect(region.textContent).toBe(`${planetLabel(last.ticker, last.name)}, no heat rank`);
    });

    it('has the application role and a label that names the keys', () => {
      const { sky, model } = setup();
      expect(sky.getAttribute('role')).toBe('application');
      expect(sky.getAttribute('aria-roledescription')).toBe('sky map');
      expect(sky.getAttribute('aria-label')).toBe(
        `The sky: ${model.planets.length} planets, ${model.stars.length.toLocaleString('en-US')} stars. The arrow keys turn it. With a planet selected, the [ and ] keys turn its moons and belt, and the + and - keys zoom in and out. Page Down and Page Up step through the planets, hottest first, then the launchpads: pump.fun, StonkFun, LetsBonk, Raydium LaunchLab, Meteora; Enter opens the launchpad in focus. Search and the tables reach everything else.`,
      );
    });

    it('ignores Page keys with Alt, Ctrl or Meta held', () => {
      const { sky } = setup();
      const pushes = vi.spyOn(window.history, 'pushState');
      for (const held of ['altKey', 'ctrlKey', 'metaKey']) {
        expect(page(sky, 'PageDown', { [held]: true }), held).toBe(true);
        expect(page(sky, 'PageUp', { [held]: true }), held).toBe(true);
      }
      expect(pushes).not.toHaveBeenCalled();
      expect(window.location.search).toBe('');
      expect(live().textContent).toBe('');
    });

    it('does nothing behind "How it works" or from a text field', () => {
      const { sky } = setup();
      act(() => {
        window.history.pushState(null, '', '/?how=sky');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      expect(page(sky, 'PageDown')).toBe(true);
      expect(search().get('company')).toBeNull();
      act(() => {
        window.history.pushState(null, '', '/');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      // A field never passes its keys to the sky.
      const field = document.createElement('input');
      document.body.append(field);
      field.focus();
      page(field, 'PageDown');
      field.remove();
      expect(search().get('company')).toBeNull();
      expect(live().textContent).toBe('');
    });

    it('under reduced motion the camera cuts to the planet', () => {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
      const { calls, sky, model } = setup();
      const hot = byHeat(model)[0]!;
      page(sky, 'PageDown');
      runFrame();
      const want = focusTarget(hot.place.dir, hot.place.radius, VP);
      expect(camera(calls).az).toBeCloseTo(want.az, 3);
      expect(camera(calls).zoom).toBeCloseTo(want.zoom, 3);
    });
  });

  it('right and middle buttons do nothing, a second pointer is ignored, and a drag is not a click', () => {
    const { calls, sky, model } = setup();
    const hot = hottest(model);
    const at = planetOnScreen(hot.place.dir, camera(calls), VP)!;
    click(sky, at.x, at.y, { button: 2 });
    click(sky, at.x, at.y, { button: 1 });
    expect(window.location.search).toBe('');
    // A drag of 5 px from the planet turns the sky and selects nothing.
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    fireEvent.pointerDown(sky, { button: 0, pointerId: 2, pointerType: 'touch', clientX: 10, clientY: 10 });
    fireEvent.pointerMove(sky, { pointerId: 2, pointerType: 'touch', clientX: 400, clientY: 10 });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 2, pointerType: 'touch', clientX: 400, clientY: 10 });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x + 5, clientY: at.y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x + 5, clientY: at.y });
    expect(window.location.search).toBe('');
    runFrame();
    expect(camera(calls).az).toBeLessThan(0);
    expect(camera(calls).az).toBeGreaterThan(-1);
  });

  it('a press whose release was lost does not block the next one', () => {
    const { calls, sky, model } = setup();
    const hot = hottest(model);
    const at = planetOnScreen(hot.place.dir, camera(calls), VP)!;
    // Pressed, then released away from the sky with no capture: no pointerup ever reaches it.
    fireEvent.pointerDown(sky, { button: 0, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 300, clientY: 300 });
    fireEvent.pointerDown(sky, { button: 0, pointerId: 8, pointerType: 'touch', isPrimary: true, clientX: at.x, clientY: at.y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 8, pointerType: 'touch', isPrimary: true, clientX: at.x, clientY: at.y });
    expect(search().get('company')).toBe(hot.id);
    // A cancelled press ends too.
    fireEvent.pointerDown(sky, { button: 0, pointerId: 9, pointerType: 'mouse', isPrimary: true, clientX: 300, clientY: 300 });
    fireEvent.pointerCancel(sky, { pointerId: 9, pointerType: 'mouse' });
    const star = clickableStar(model, camera(calls));
    fireEvent.pointerDown(sky, { button: 0, pointerId: 10, pointerType: 'touch', isPrimary: false, clientX: star.x, clientY: star.y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 10, pointerType: 'touch', isPrimary: false, clientX: star.x, clientY: star.y });
    expect(search().get('company')).toBe(star.id);
  });

  it('shows one text tooltip for a hovered planet and star, and none while dragging', () => {
    const { calls, sky, model } = setup();
    const hot = hottest(model);
    const at = planetOnScreen(hot.place.dir, camera(calls), VP)!;
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    const tips = (): Element[] => [...document.querySelectorAll('.sky-tip')];
    expect(tips()).toHaveLength(1);
    expect(tips()[0]!.textContent).toBe(`${hot.ticker!.toUpperCase()}${hot.bodies.toLocaleString('en-US')} bodies`);
    expect(tips()[0]!.childElementCount).toBe(2);
    runFrame();
    expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'planet', id: hot.id });

    const star = clickableStar(model, camera(calls));
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: star.x, clientY: star.y });
    const c = SAMPLE.companies!.find((x) => x.id === star.id)!;
    expect(c.priceUsd).not.toBeNull();
    // Title, the issuers, then the price, each its own line.
    const lines = [...tips()[0]!.children].map((e) => e.textContent);
    expect(lines[0]).toBe(planetLabel(c.symbol, c.name));
    expect(lines[0]).toBe(lines[0]!.toUpperCase());
    expect(lines.at(-1)).toBe(money(c.priceUsd));
    expect(tips()[0]!.querySelectorAll('.sky-tip-issuer').length).toBe(c.issuers.length);

    fireEvent.pointerLeave(sky, { pointerId: 1, pointerType: 'mouse' });
    expect(tips()).toHaveLength(0);
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x + 40, clientY: at.y });
    expect(tips()).toHaveLength(0);
  });

  it('a star with no price says "no market data"', () => {
    const { sky, model } = setup();
    for (const st of model.stars) {
      const c = SAMPLE.companies!.find((x) => x.id === st.id)!;
      if (c.priceUsd !== null) continue;
      act(() => {
        window.history.pushState(null, '', `/?company=${st.id}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      const at = project(st.dir, { az: st.dir.az, tilt: Math.max(-30, Math.min(30, st.dir.el)), zoom: 1 }, VP)!;
      fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
      const tip = document.querySelector('.sky-tip');
      if (tip === null) continue;
      expect(tip.lastElementChild!.textContent).toBe('no market data');
      return;
    }
    throw new Error('no unpriced star could be hovered');
  });

  it("picks and names a selected planet's belt piece only once its planet file is in", async () => {
    let answer: (v: LoadedPlanet | null) => void = () => {};
    const { calls, store, sky, model } = setup((id) => new Promise((resolve) => (answer = (v) => resolve(v ?? samplePlanet(id)))));
    const hot = hottest(model);
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    settle();
    expect(store.loadPlanet).toHaveBeenCalledWith(hot.id);
    // A near piece on screen, clear of moons, that the picking finds at its own place.
    const centre = planetOnScreen(hot.place.dir, camera(calls), VP)!;
    const unit = hot.place.radius * centre.px;
    let found: { x: number; y: number; mint: string } | null = null;
    for (let i = 0; i < hot.pieces.mints.length && found === null; i++) {
      const st = calls.stance(hot.id);
      const o = piecePosition(hot.belt, hot.pieces, i, time(calls) - st.lag, st.turn);
      const x = centre.x + o.x * unit;
      const y = centre.y + o.y * unit;
      const hit = pick(model, camera(calls), VP, x, y, hot.id, time(calls), st);
      if (hit?.kind === 'body' && hit.mint === hot.pieces.mints[i]) found = { x, y, mint: hit.mint };
    }
    expect(found).not.toBeNull();
    // Until then the point is read as if the planet had no belt: whatever lies under the piece, if anything.
    const beltless = { ...model, planets: model.planets.map((p) => (p.id === hot.id ? { ...p, pieces: { ...p.pieces, mints: [] } } : p)) };
    const under = pick(beltless, camera(calls), VP, found!.x, found!.y, hot.id, time(calls), calls.stance(hot.id));
    expect(under?.kind).not.toBe('body');
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: found!.x, clientY: found!.y });
    runFrame(0);
    expect(calls.selections.at(-1)!.hover).toEqual(under);
    expect(search().get('coin')).toBeNull();

    await act(async () => {
      answer(null);
      await Promise.resolve();
    });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: found!.x, clientY: found!.y });
    const row = samplePlanet(hot.id)!.file.memecoins.find((r) => r.mint === found!.mint);
    expect(document.querySelector('.sky-tip')!.textContent).toBe(coinName(row?.name ?? null, found!.mint));
    click(sky, found!.x, found!.y);
    expect(search().get('coin')).toBe(found!.mint);
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: found!.mint });
  });

  describe('constellations (call 6, Review Focus 3 and 4)', () => {
    /** A point on one of the constellation's lines, in view of `cam`, that a click there picks it at. */
    function onLine(m: SkyModel, cam: Camera): { x: number; y: number } {
      const c = m.constellations.find((x) => x.id === 'solana')!;
      for (const [i, j] of c.lines) {
        const a = project(c.vertices[i]!.dir, cam, VP);
        const b = project(c.vertices[j]!.dir, cam, VP);
        if (a === null || b === null) continue;
        for (const t of [0.5, 0.3, 0.7]) {
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          if (x < 40 || x > 1560 || y < 40 || y > 860) continue;
          if (pick(m, cam, VP, x, y, null, 0)?.kind === 'constellation') return { x, y };
        }
      }
      throw new Error('no line of the constellation in view');
    }
    /** A member star in view of `cam` that a click at its centre picks. */
    function memberStar(m: SkyModel, cam: Camera): { id: string; x: number; y: number } {
      const c = m.constellations.find((x) => x.id === 'solana')!;
      for (const v of c.vertices) {
        if (v.star === null) continue;
        const at = project(v.dir, cam, VP);
        if (at === null || at.x < 40 || at.x > 1560 || at.y < 40 || at.y > 860) continue;
        const hit = pick(m, cam, VP, at.x, at.y, null, 0);
        if (hit?.kind === 'star' && hit.id === v.star) return { id: v.star, x: at.x, y: at.y };
      }
      throw new Error('no member star in view');
    }
    function selectSolana() {
      const s = setup();
      const at = onLine(s.model, camera(s.calls));
      click(s.sky, at.x, at.y);
      settle();
      return s;
    }

    it('gives the renderer the approved constellations, seated on the sample\'s stars', () => {
      const { model } = setup();
      expect(model.constellations.map((c) => c.id)).toEqual(['solana', 'coingecko', 'superteam', 'theo']);
      expect(model.stars.filter((x) => x.vertex)).toHaveLength(744);
    });

    it('selects a constellation from a click on its line and writes it to the URL', () => {
      const { calls, sky, model } = setup();
      const at = onLine(model, camera(calls));
      const pushes = vi.spyOn(window.history, 'pushState');
      click(sky, at.x, at.y);
      expect(pushes).toHaveBeenCalledTimes(1);
      expect(window.location.search).toBe('?constellation=solana');
      settle();
      const solana = model.constellations[0]!;
      expect(camera(calls).az).toBeCloseTo(solana.centre.az, 3);
      expect(camera(calls).tilt).toBeCloseTo(solana.centre.el, 3);
      expect(camera(calls).zoom).toBeCloseTo(SCENE.constellationZoom, 3);
      expect(calls.selections.at(-1)).toMatchObject({ planet: null, star: null, constellation: 'solana' });
    });

    it('names a hovered constellation in the tooltip', () => {
      const { calls, sky, model } = setup();
      const at = onLine(model, camera(calls));
      fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
      const tip = document.querySelector('.sky-tip')!;
      expect([...tip.children].map((e) => e.textContent)).toEqual(['Solana', 'Constellation']);
      runFrame();
      expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'constellation', id: 'solana' });
    });

    it('keeps the constellation when a member star is clicked, and clears it for a planet', () => {
      const { calls, sky, model } = selectSolana();
      const there = camera(calls);
      const member = memberStar(model, there);
      click(sky, member.x, member.y);
      expect(window.location.search).toBe(`?company=${encodeURIComponent(member.id)}&constellation=solana`);
      settle(30);
      expect(camera(calls)).toEqual(there);
      expect(calls.selections.at(-1)).toMatchObject({ star: member.id, constellation: 'solana' });
      // A planet in view at the constellation's zoom.
      const planet = model.planets.find((p) => {
        const at = planetOnScreen(p.place.dir, there, VP);
        return at !== null && at.x > 40 && at.x < 1560 && at.y > 40 && at.y < 860 && pick(model, there, VP, at.x, at.y, null, 0)?.kind === 'planet';
      })!;
      const at = planetOnScreen(planet.place.dir, there, VP)!;
      click(sky, at.x, at.y);
      expect(window.location.search).toBe(`?company=${encodeURIComponent((pick(model, there, VP, at.x, at.y, null, 0) as { id: string }).id)}`);
      runFrame();
      expect(calls.selections.at(-1)).toMatchObject({ constellation: null });
    });

    it('clears the constellation for a click on a star that is not one of its own', () => {
      const { calls, sky, model } = selectSolana();
      const there = camera(calls);
      const members = new Set(model.constellations[0]!.vertices.map((v) => v.star));
      const other = model.stars.find((st) => {
        if (members.has(st.id)) return false;
        const at = project(st.dir, there, VP);
        return at !== null && at.x > 40 && at.x < 1560 && at.y > 40 && at.y < 860 && pick(model, there, VP, at.x, at.y, null, 0)?.kind === 'star';
      })!;
      const at = project(other.dir, there, VP)!;
      const hit = pick(model, there, VP, at.x, at.y, null, 0) as { id: string };
      click(sky, at.x, at.y);
      expect(window.location.search).toBe(`?company=${encodeURIComponent(hit.id)}`);
    });

    it('opens a link to a member star with its constellation: both kept, the sky turned to the constellation', () => {
      const { calls, model } = setup();
      const member = model.constellations[0]!.vertices[0]!.star!;
      act(() => {
        window.history.pushState(null, '', `/?company=${member}&constellation=solana`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      expect(window.location.search).toBe(`?company=${encodeURIComponent(member)}&constellation=solana`);
      expect(calls.selections.at(-1)).toMatchObject({ star: member, constellation: 'solana' });
      expect(camera(calls).zoom).toBeCloseTo(SCENE.constellationZoom, 3);
    });

    it('clears a constellation that came in a link with a company that is not one of its stars', () => {
      const { calls, model } = setup();
      const planet = hottest(model);
      act(() => {
        window.history.pushState(null, '', `/?company=${planet.id}&constellation=solana`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      // The company wins, and the constellation leaves the URL in place of the entry, not as a new one.
      expect(window.location.search).toBe(`?company=${encodeURIComponent(planet.id)}`);
      settle();
      expect(calls.selections.at(-1)).toMatchObject({ planet: planet.id, constellation: null });
      expect(camera(calls).zoom).toBeCloseTo(focusTarget(planet.place.dir, planet.place.radius, VP).zoom, 3);
    });

    it('a link with a coin and a constellation keeps the planet and its coin, and clears the constellation', () => {
      const { calls, model } = setup();
      const p = model.planets.find((x) => x.moons.length > 0)!;
      const mint = p.moons[0]!.mint;
      const pushes = vi.spyOn(window.history, 'pushState');
      window.history.replaceState(null, '', `/?company=${p.id}&coin=${mint}&constellation=solana`);
      act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
      expect(window.location.search).toBe(`?company=${encodeURIComponent(p.id)}&coin=${mint}`);
      expect(pushes).not.toHaveBeenCalled();
      runFrame();
      expect(calls.selections.at(-1)).toMatchObject({ planet: p.id, coin: mint, constellation: null });
    });

    it('a link with a non-member company replaces its entry: Back leaves the page it came from', () => {
      const { model } = setup();
      const planet = hottest(model);
      window.history.replaceState(null, '', `/?company=${planet.id}&constellation=solana`);
      const pushes = vi.spyOn(window.history, 'pushState');
      act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
      settle(3);
      expect(pushes).not.toHaveBeenCalled();
      expect(window.location.search).toBe(`?company=${encodeURIComponent(planet.id)}`);
    });

    it('steps back with Esc: star card, then constellation, then nothing', () => {
      const { calls, sky, model } = selectSolana();
      const there = camera(calls);
      const member = memberStar(model, there);
      click(sky, member.x, member.y);
      settle(5);
      const pushes = vi.spyOn(window.history, 'pushState');
      fireEvent.keyDown(sky, { key: 'Escape' });
      expect(pushes).toHaveBeenCalledTimes(1);
      expect(window.location.search).toBe('?constellation=solana');
      settle(30);
      expect(camera(calls)).toEqual(there);
      expect(calls.selections.at(-1)).toMatchObject({ star: null, constellation: 'solana' });
      fireEvent.keyDown(sky, { key: 'Escape' });
      expect(pushes).toHaveBeenCalledTimes(2);
      expect(window.location.search).toBe('');
      settle();
      expect(camera(calls).zoom).toBeCloseTo(1, 3);
      expect(calls.selections.at(-1)).toMatchObject({ star: null, constellation: null });
    });

    it('selects a constellation from its compass mark', () => {
      const { calls } = setup();
      const mark = screen.getByRole('button', { name: 'Constellation Solana' });
      expect(mark.getAttribute('aria-pressed')).toBe('false');
      fireEvent.click(mark);
      expect(window.location.search).toBe('?constellation=solana');
      expect(mark.getAttribute('aria-pressed')).toBe('true');
      settle();
      expect(camera(calls).zoom).toBeCloseTo(SCENE.constellationZoom, 3);
    });
  });

  describe('when the data changes under a selection', () => {
    it('clears a coin that left the planet, replacing the entry, and keeps the planet', () => {
      const { calls, store, model } = setup();
      const hot = model.planets.find((p) => p.pieces.mints.length > 0 && p.moons.length > 0)!;
      const mint = hot.pieces.mints[0]!;
      act(() => {
        window.history.pushState(null, '', `/?company=${hot.id}&coin=${mint}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      const pushes = vi.spyOn(window.history, 'pushState');
      const replaces = vi.spyOn(window.history, 'replaceState');
      store.update({
        companies: SAMPLE.companies!.map((c) => (c.id === hot.id ? { ...c, planet: { ...c.planet!, bodies: c.planet!.bodies.filter((b) => b[0] !== mint) } } : c)),
      });
      expect(window.location.search).toBe(`?company=${encodeURIComponent(hot.id)}`);
      expect(pushes).not.toHaveBeenCalled();
      expect(replaces).toHaveBeenCalledTimes(1);
      runFrame();
      expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: null });
    });

    it('keeps a coin that is still the planet\'s, and steps back when the company is gone', () => {
      const { calls, store, model } = setup();
      const hot = model.planets.find((p) => p.moons.length > 0)!;
      const mint = hot.moons[0]!.mint;
      act(() => {
        window.history.pushState(null, '', `/?company=${hot.id}&coin=${mint}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      // The moon demoted to an asteroid while its card is open: still one of the planet's bodies.
      store.update({
        companies: SAMPLE.companies!.map((c) =>
          c.id === hot.id ? { ...c, planet: { ...c.planet!, bodies: c.planet!.bodies.map((b) => (b[0] === mint ? ([b[0], 1, b[2], b[3], b[4]] as typeof b) : b)) } } : c,
        ),
      });
      expect(search().get('coin')).toBe(mint);
      store.update({ companies: SAMPLE.companies!.filter((c) => c.id !== hot.id) });
      expect(window.location.search).toBe('');
      settle();
      expect(camera(calls).zoom).toBeCloseTo(1, 3);
      expect(calls.selections.at(-1)).toMatchObject({ planet: null, coin: null, star: null });
    });

    it('a refresh that drops the coin or the company never turns the camera back to the planet', () => {
      const { calls, store, sky, model } = setup();
      const hot = model.planets.find((p) => p.pieces.mints.length > 1 && p.moons.length > 0)!;
      const mint = hot.pieces.mints[0]!;
      act(() => {
        window.history.pushState(null, '', `/?company=${hot.id}&coin=${mint}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      fireEvent.keyDown(sky, { key: 'ArrowRight' });
      fireEvent.keyDown(sky, { key: 'ArrowRight' });
      settle();
      const turned = camera(calls);
      expect(turned.az).not.toBeCloseTo(focusTarget(hot.place.dir, hot.place.radius, VP).az, 1);
      const without = (drop: string) =>
        SAMPLE.companies!.map((c) => (c.id === hot.id ? { ...c, planet: { ...c.planet!, bodies: c.planet!.bodies.filter((b) => b[0] !== drop) } } : c));
      store.update({ companies: without(mint) });
      settle();
      expect(search().get('coin')).toBeNull();
      expect(camera(calls)).toEqual(turned);
      // A second refresh with the planet still selected moves nothing either.
      store.update({ companies: without(hot.pieces.mints[1]!) });
      settle();
      expect(camera(calls)).toEqual(turned);
      // The company gone: back to the landing zoom facing the same way, never a turn toward where it was.
      store.update({ companies: SAMPLE.companies!.filter((c) => c.id !== hot.id) });
      settle();
      expect(window.location.search).toBe('');
      expect(camera(calls).az).toBeCloseTo(turned.az, 9);
      expect(camera(calls).tilt).toBeCloseTo(turned.tilt, 9);
      expect(camera(calls).zoom).toBeCloseTo(1, 3);
    });

    it('waits for the data before applying a shared link, then turns to it', () => {
      const { calls, factory } = fakeRenderer();
      const p = SAMPLE.companies!.find((c) => c.kind === 'planet' && c.heatRank === 5)!;
      window.history.replaceState(null, '', `/?company=${p.id}`);
      const store = fakeStore({ ...SAMPLE, companies: [], moons: [] });
      renderWith(store, <SkyView createRenderer={factory} />);
      sizeHost(1600, 900);
      settle(10);
      expect(window.location.search).toBe(`?company=${encodeURIComponent(p.id)}`);
      store.update({ companies: SAMPLE.companies!, moons: SAMPLE.moons! });
      settle();
      const planet = calls.models.at(-1)!.planets.find((x) => x.id === p.id)!;
      expect(camera(calls).az).toBeCloseTo(focusTarget(planet.place.dir, planet.place.radius, VP).az, 2);
      expect(calls.selections.at(-1)).toMatchObject({ planet: p.id });
    });

    it('wide: new data that moves the selected planet leaves the camera where it was', () => {
      const { calls, store, model } = setup();
      const p = model.planets.find((x) => x.heatRank !== null && azGap(starDir(x.id).az, x.place.dir.az) > 20)!;
      act(() => {
        window.history.pushState(null, '', `/?company=${p.id}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      settle();
      const focused = camera(calls);
      expect(azGap(focused.az, focusTarget(p.place.dir, p.place.radius, VP).az)).toBeLessThan(1e-2);
      store.update({ companies: asStar(p.id) });
      settle();
      // Still selected, now as a star somewhere else: the wide sky stays where the visitor was looking.
      expect(window.location.search).toBe(`?company=${encodeURIComponent(p.id)}`);
      expect(calls.selections.at(-1)).toMatchObject({ planet: null, star: p.id });
      const moved = calls.models.at(-1)!.stars.find((x) => x.id === p.id)!;
      expect(azGap(moved.dir.az, p.place.dir.az)).toBeGreaterThan(20);
      expect(camera(calls)).toEqual(focused);
    });

    it('wide: a planet selected mid-glide is followed, zoomed in on, as before', () => {
      let wall = 10_000;
      vi.spyOn(performance, 'now').mockImplementation(() => wall);
      const { calls, store, model } = setup();
      store.update({ companies: replayCompanies(SAMPLE.companies!, null, 1) });
      wall += SCENE.rerankEverySec * 1000;
      runFrame();
      const to = calls.blends.at(-1)!.to;
      const p = model.planets.find((x) => azGap(x.place.dir.az, to.planets.find((y) => y.id === x.id)!.place.dir.az) > 5)!;
      const end = to.planets.find((x) => x.id === p.id)!.place;
      wall += (SCENE.rerankGlideSec * 1000) / 2;
      runFrame();
      act(() => {
        window.history.pushState(null, '', `/?company=${p.id}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      // The rest of the glide, a tenth at a time, then the camera's ease.
      for (let i = 0; i < 6; i++) {
        wall += (SCENE.rerankGlideSec * 1000) / 10;
        runFrame(100);
      }
      expect(controllerGlideOver(calls, to)).toBe(true);
      settle();
      // The wide focus: zoomed in, the planet left of centre for its panel, near where the glide ended it.
      const want = focusTarget(end.dir, end.radius, VP);
      expect(camera(calls).zoom).toBeGreaterThan(SCENE.stripZoom);
      expect(azGap(camera(calls).az, want.az)).toBeLessThan(1);
      expect(Math.abs(camera(calls).tilt - want.tilt)).toBeLessThan(1);
    });
  });
});

describe('SkyView: things that happen', () => {
  const META = SAMPLE.meta!;
  const NOW = META.generatedAt;
  const hot = SAMPLE.companies!.find((c) => c.kind === 'planet' && c.heatRank === 1)!;
  const other = SAMPLE.companies!.find((c) => c.kind === 'planet' && c.heatRank === 2)!;
  const launch = (o: Partial<ArrivalEvent> & { mint: string }): ArrivalEvent => ({
    at: NOW - 5,
    kind: 'launch',
    companyId: hot.id,
    symbol: null,
    name: null,
    originDex: 'pump-fun',
    ruleId: null,
    detail: {},
    ...o,
  });
  const OLD = [launch({ mint: 'old-a', at: NOW - 30 }), launch({ mint: 'old-b', at: NOW - 4000, companyId: other.id })];
  const loaded = { ...SAMPLE, arrivals: OLD, publishedAt: { system: NOW, moons: NOW, arrivals: NOW } };

  function setup() {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore(loaded);
    renderWith(store, <SkyView createRenderer={factory} />);
    sizeHost(1600, 900);
    runFrame();
    return { calls, store, pings: () => document.querySelectorAll('.compass-ping') };
  }

  it('shows nothing for the arrivals there before; then plays each new one for a planet, and rings its dot for every launch', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { calls, store, pings } = setup();
    expect(calls.plays).toEqual([]);
    expect(pings()).toHaveLength(0);

    const fresh = [
      launch({ mint: 'flies' }),
      launch({ mint: 'orca', originDex: 'orca', companyId: other.id, at: NOW - 6 }),
      launch({ mint: 'nowhere', companyId: 'not-a-company' }),
      launch({ mint: 'stale', at: NOW - SCENE.freshHours * 3600 }),
    ];
    store.update({ arrivals: [...fresh, ...OLD] });
    expect(calls.plays.map((p) => p.e)).toEqual([
      { kind: 'launch', companyId: hot.id, mint: 'flies', factory: 'pump-fun', flight: true },
      { kind: 'launch', companyId: other.id, mint: 'orca', factory: null, flight: false },
    ]);
    // One ring per launch shown, flight or not, each at its planet's dot: at once for one that does not fly, and
    // when it lands for one that flies.
    let t = 0;
    const until = (ms: number) => {
      act(() => void vi.advanceTimersByTime(ms - t));
      t = ms;
    };
    expect(pings()).toHaveLength(1);
    // The ring alone fades over the landing ring's time; the flight's ring goes out when it lands, and fades the same.
    until(SCENE.traceFadeSec * 1000 - 1);
    expect(pings()).toHaveLength(1);
    until(SCENE.traceFadeSec * 1000);
    expect(pings()).toHaveLength(0);
    until(SCENE.flightSec * 1000 - 1);
    expect(pings()).toHaveLength(0);
    until(SCENE.flightSec * 1000);
    expect(pings()).toHaveLength(1);
    until((SCENE.flightSec + SCENE.traceFadeSec) * 1000);
    expect(pings()).toHaveLength(0);
    vi.useRealTimers();

    // The same list again: nothing more.
    store.update({ arrivals: [...fresh, ...OLD].reverse() });
    expect(calls.plays).toHaveLength(2);
  });

  it('waits for the arrivals file before watching, so its first list is what came before', () => {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore({ ...SAMPLE, arrivals: [], publishedAt: { system: NOW, moons: NOW, arrivals: null } });
    renderWith(store, <SkyView createRenderer={factory} />);
    sizeHost(1600, 900);
    store.update({ arrivals: [launch({ mint: 'a' }), ...OLD], publishedAt: { system: NOW, moons: NOW, arrivals: NOW } });
    expect(calls.plays).toEqual([]);
    store.update({ arrivals: [launch({ mint: 'b' }), launch({ mint: 'a' }), ...OLD] });
    expect(calls.plays.map((p) => (p.e as { mint: string }).mint)).toEqual(['b']);
  });

  /** One poll as the store publishes it: new data time, and the arrivals list (the same array when it did not change). */
  const poll = (store: ReturnType<typeof fakeStore>, sec: number, arrivals: ArrivalEvent[]) =>
    store.update({ meta: { ...META, generatedAt: sec }, arrivals });

  it('counts an unchanged list as seen on every poll, so a launch after a quiet spell longer than the gap still flies', () => {
    const { calls, store } = setup();
    const step = 100;
    const polls = Math.ceil(SCENE.arrivalGapSec / step) + 1;
    for (let i = 1; i <= polls; i++) poll(store, NOW + i * step, OLD);
    expect(polls * step).toBeGreaterThan(SCENE.arrivalGapSec);
    expect(calls.plays).toEqual([]);
    const sec = NOW + (polls + 1) * step;
    poll(store, sec, [launch({ mint: 'after-quiet', at: sec - 5 }), ...OLD]);
    expect(calls.plays.map((p) => p.e)).toEqual([{ kind: 'launch', companyId: hot.id, mint: 'after-quiet', factory: 'pump-fun', flight: true }]);
  });

  it('a list first seen after a real gap in polling counts as a first list: it plays nothing, and the next poll plays what is new', () => {
    const { calls, store } = setup();
    const late = NOW + SCENE.arrivalGapSec + 1;
    const first = [launch({ mint: 'during-gap', at: late - 5 }), ...OLD];
    poll(store, late, first);
    expect(calls.plays).toEqual([]);
    poll(store, late + 60, [launch({ mint: 'next', at: late + 55 }), ...first]);
    expect(calls.plays.map((p) => (p.e as { mint: string }).mint)).toEqual(['next']);
  });

  it('holds new ranks until the beat, showing the newest content at the old places, then glides and settles', () => {
    let wall = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => wall);
    const { calls, store } = setup();
    const first = calls.models.at(-1)!;
    const placeIn = (m: SkyModel, id: string) => m.planets.find((p) => p.id === id)!.place;

    // The ranks turn by one: every planet moves.
    const turned = replayCompanies(SAMPLE.companies!, null, 1);
    store.update({ companies: turned });
    const held = calls.models.at(-1)!;
    expect(held).not.toBe(first);
    expect(placeIn(held, hot.id)).toEqual(placeIn(first, hot.id));
    expect(held.planets.find((p) => p.id === hot.id)!.heatRank).toBe(2);
    runFrame();
    expect(calls.blends).toEqual([]);

    wall += SCENE.rerankEverySec * 1000;
    runFrame();
    expect(calls.blends.at(-1)!.k).toBe(0);
    expect(calls.blends.at(-1)!.from).toBe(held);
    const target = calls.blends.at(-1)!.to;
    expect(placeIn(target, hot.id)).not.toEqual(placeIn(first, hot.id));

    wall += (SCENE.rerankGlideSec * 1000) / 2;
    runFrame();
    expect(calls.blends.at(-1)!.k).toBeCloseTo(0.5, 9);
    // The compass's dot is half-way too.
    const dot = screen.getByRole('listitem', { name: planetLabel(hot.symbol, hot.name) }).parentElement!;
    expect(dot.getAttribute('transform')).toMatch(/^translate\(/);

    wall += (SCENE.rerankGlideSec * 1000) / 2;
    runFrame();
    expect(calls.models.at(-1)).toBe(target);
    expect(dot.getAttribute('transform')).toBeNull();
  });
});

describe('SkyView: replaying', () => {
  const META = SAMPLE.meta!;
  const NOW = META.generatedAt;
  const H = 3600;
  const hot = SAMPLE.companies!.find((c) => c.kind === 'planet' && c.heatRank === 1)!;
  /** A launch replayed, well inside the ruler. */
  const L = NOW - 3 * 86400;
  const coin = (o: Partial<TableRow>): CoinView => ({ ...row({ companyId: hot.id, tier: 'dust', ...o }), live: false, nameFrom: 'tables', fromSystem: [] });
  const COINS = [coin({ mint: addr('rpe'), firstPoolCreatedAt: L - 10 * H }), coin({ mint: addr('rpn'), firstPoolCreatedAt: L, originDex: 'pump-fun' })];
  const launch = (mint: string, at: number): ArrivalEvent => ({ at, kind: 'launch', companyId: hot.id, symbol: null, name: null, originDex: 'pump-fun', ruleId: null, detail: {}, mint });
  const OLD = [launch('old-a', NOW - 30)];
  const loaded: Partial<Data> = {
    ...SAMPLE,
    rules: buildRules(META.rules),
    arrivals: OLD,
    publishedAt: { system: NOW, moons: NOW, arrivals: NOW },
    coins: COINS,
    tablesState: 'ready',
    tablesAsOf: NOW - 1200,
    replay: { status: 'none', state: null },
  };

  function setup(o: { strict?: boolean; data?: Partial<Data> } = {}) {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore({ ...loaded, ...o.data });
    const replay: ReplayStore = createReplayStore({ nowSec: () => NOW, raf: () => 0, caf: () => {}, reducedMotion: () => false });
    const ui = <SkyView createRenderer={factory} />;
    renderWith(store, o.strict === true ? <StrictMode>{ui}</StrictMode> : ui, NOW, replay);
    sizeHost(1600, 900);
    runFrame();
    const go = (a: Parameters<ReplayStore['dispatch']>[0]): void => act(() => replay.dispatch(a));
    return { calls, store, go };
  }
  const hotIn = (m: SkyModel): SkyPlanet => m.planets.find((p) => p.id === hot.id)!;
  const search = (): URLSearchParams => new URLSearchParams(window.location.search);
  const poll = (store: ReturnType<typeof fakeStore>, sec: number, arrivals: ArrivalEvent[]) => store.update({ meta: { ...META, generatedAt: sec }, arrivals });

  describe('an open launchpad\u2019s highlight (round-two design, 4)', () => {
    const open = (url: string): void =>
      act(() => {
        window.history.pushState(null, '', url);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
    /** The highlight the launchpad card's own figures give. */
    const want = (store: ReturnType<typeof fakeStore>): Highlight => {
      const d = store.get();
      const s = launchpadSummary('pump-fun', d.coins, d.companies)!;
      return { dex: s.dex, counts: s.counts, mints: s.mints };
    };

    it('is null while the tables load, the card\u2019s figures once they are ready, and null again when the launchpad closes', () => {
      const { calls, store } = setup({ data: { tablesState: 'loading' } });
      expect(calls.highlights).toEqual([null]);
      open('/?launchpad=pump-fun');
      runFrame();
      expect(calls.highlights.at(-1)).toBeNull();
      store.update({ tablesState: 'ready' });
      runFrame();
      const h = calls.highlights.at(-1)!;
      expect(h).toEqual(want(store));
      expect([...h.counts.keys()]).toEqual([hot.id]);
      expect(h.mints.has(addr('rpn'))).toBe(true);
      // The compass dims every dot but the planet's that has its coin.
      const dims = [...document.querySelectorAll('.compass-dot.compass-dim')].map((d) => d.getAttribute('aria-label'));
      const dots = screen.getAllByRole('listitem').filter((d) => d.classList.contains('compass-dot'));
      expect(dims).toHaveLength(dots.length - 1);
      expect(dims).not.toContain(planetLabel(hot.symbol, hot.name));
      // A poll with the same figures hands over nothing new; closing ends it.
      const given = calls.highlights.length;
      runFrame();
      expect(calls.highlights).toHaveLength(given);
      open('/');
      runFrame();
      expect(calls.highlights.at(-1)).toBeNull();
      expect(document.querySelectorAll('.compass-dim')).toHaveLength(0);
    });

    it('is null when the figures cannot be had', () => {
      const { calls } = setup({ data: { tablesState: 'unavailable' } });
      open('/?launchpad=pump-fun');
      runFrame();
      expect(calls.highlights.every((h) => h === null)).toBe(true);
    });

    it('ends when a replay starts, and when a planet is selected instead', () => {
      const { calls, store, go } = setup();
      open('/?launchpad=pump-fun');
      runFrame();
      expect(calls.highlights.at(-1)).toEqual(want(store));
      go({ type: 'seek', t: L - H });
      runFrame();
      expect(calls.highlights.at(-1)).toBeNull();
      go({ type: 'live' });
      runFrame();
      open('/?launchpad=pump-fun');
      runFrame();
      expect(calls.highlights.at(-1)).toEqual(want(store));
      open(`/?company=${encodeURIComponent(hot.id)}`);
      runFrame();
      expect(calls.highlights.at(-1)).toBeNull();
    });

    it('a launchpad with none of its coins in the sky dims every planet and counts none', () => {
      const { calls } = setup();
      open('/?launchpad=meteora-dbc');
      runFrame();
      const h = calls.highlights.at(-1)!;
      expect(h).not.toBeNull();
      expect(h.dex).toBe('meteora-dbc');
      expect(h.counts.size).toBe(0);
      expect(h.mints.size).toBe(0);
    });
  });

  it('during a replay a launchpad is not a control: not hovered, not clicked, not opened from the URL or the Page keys', () => {
    const { calls, go } = setup();
    const sky = screen.getByRole('application');
    go({ type: 'seek', t: L - H });
    runFrame();
    // The launchpads sit below the band, out of the landing view on a wide screen: tilt down to them.
    fireEvent.keyDown(sky, { key: 'ArrowDown' });
    fireEvent.keyDown(sky, { key: 'ArrowDown' });
    for (let i = 0; i < 80; i++) runFrame(100);
    const m = calls.models.at(-1)!;
    const cam = calls.cameras.at(-1)!;
    const VP: Viewport = { w: 1600, h: 900, scale: 1 };
    const f = m.factories.find((x) => {
      const at = project(x.dir, cam, VP);
      return at !== null && at.x > 40 && at.x < 1560 && at.y > 40 && at.y < 860 && pick(m, cam, VP, at.x, at.y, null, 0)?.kind === 'launchpad';
    })!;
    const at = project(f.dir, cam, VP)!;
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    runFrame();
    expect(calls.selections.at(-1)?.hover?.kind).not.toBe('launchpad');
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    expect(search().get('launchpad')).toBeNull();
    act(() => {
      window.history.pushState(null, '', '/?launchpad=pump-fun');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    runFrame();
    expect(calls.selections.at(-1)?.launchpad ?? null).toBeNull();
    expect(sky.getAttribute('aria-label')).not.toContain('launchpad');
    // The Page keys step through the planets alone: Page Up from the hottest is the last planet.
    const planets = m.planets.length;
    for (let i = 0; i < planets + 1; i++) fireEvent.keyDown(sky, { key: 'PageDown' });
    expect(calls.selections.at(-1)?.hover?.kind).not.toBe('launchpad');
    expect(search().get('company')).not.toBeNull();
  });

  it('a replay starting ends a launchpad\'s keyboard focus and its ring', () => {
    const { calls, go } = setup();
    const sky = screen.getByRole('application');
    const planets = calls.models.at(-1)!.planets.length;
    for (let i = 0; i < planets + 1; i++) fireEvent.keyDown(sky, { key: 'PageDown' });
    runFrame();
    expect(calls.selections.at(-1)!.hover).toEqual({ kind: 'launchpad', dex: FACTORIES[0]!.dex });
    go({ type: 'seek', t: L - H });
    runFrame();
    expect(calls.selections.at(-1)!.hover).toBeNull();
    go({ type: 'live' });
    runFrame();
    expect(fireEvent.keyDown(sky, { key: 'Enter' })).toBe(true);
    expect(search().get('launchpad')).toBeNull();
  });

  it('gives the renderer the replayed model and plays the replayed launch, once', () => {
    const { calls, store, go } = setup();
    const live = calls.models.at(-1)!;
    expect(hotIn(live).bodies).toBe(hot.planet!.bodies.length);
    go({ type: 'seek', t: L - H });
    runFrame();
    const replayed = calls.models.at(-1)!;
    expect(hotIn(replayed).bodies).toBe(1);
    expect(hotIn(replayed).pieces.mints).toEqual([addr('rpe')]);
    // Planets keep their places.
    expect(replayed.planets.map((p) => [p.id, p.place])).toEqual(live.planets.map((p) => [p.id, p.place]));
    expect(calls.plays).toEqual([]);
    // Played across the launch at the slow speed.
    go({ type: 'seek', t: L - 600 });
    go({ type: 'speed', speed: 'slow' });
    go({ type: 'play' });
    go({ type: 'tick', dtSec: REPLAY.maxTickSec, reducedMotion: false });
    expect(calls.plays.map((p) => p.e)).toEqual([{ kind: 'launch', companyId: hot.id, mint: addr('rpn'), factory: 'pump-fun', flight: true }]);
    runFrame();
    expect(hotIn(calls.models.at(-1)!).bodies).toBe(2);
    // Renders for other reasons play nothing again.
    store.update({ arrivals: [...OLD] });
    go({ type: 'pause' });
    runFrame();
    expect(calls.plays).toHaveLength(1);
  });

  it('plays each step once under StrictMode too', () => {
    const { calls, go } = setup({ strict: true });
    go({ type: 'seek', t: L - 1800 });
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    runFrame();
    expect(calls.plays.map((p) => (p.e as { mint: string }).mint)).toEqual([addr('rpn')]);
  });

  it('the arrivals watcher is not shown the list during a replay; back to live, the list there is a first list', () => {
    const { calls, store, go } = setup();
    go({ type: 'seek', t: L - H });
    // A poll during a short replay brings a launch: nothing plays for it.
    const during = [launch('during', NOW + 25), ...OLD];
    poll(store, NOW + 30, during);
    expect(calls.plays).toEqual([]);
    // Live again well within the watcher's gap: the launch that came during the replay does not fly.
    go({ type: 'live' });
    expect(calls.plays).toEqual([]);
    expect(30).toBeLessThan(SCENE.arrivalGapSec);
    // The next new launch plays, once.
    const next = [launch('next', NOW + 55), ...during];
    poll(store, NOW + 60, next);
    expect(calls.plays.map((p) => (p.e as { mint: string }).mint)).toEqual(['next']);
    poll(store, NOW + 90, next);
    expect(calls.plays).toHaveLength(1);
  });

  it('the watcher follows the clock: replaying before the launch record is in, it is shown no list', () => {
    const { calls, store, go } = setup({ data: { coins: [], tablesState: 'loading', tablesAsOf: null } });
    go({ type: 'seek', t: L - H });
    // The sky is still today's (nothing to replay it from), but the clock is off live.
    expect(hotIn(calls.models.at(-1)!).bodies).toBe(hot.planet!.bodies.length);
    const during = [launch('during', NOW + 25), ...OLD];
    poll(store, NOW + 30, during);
    expect(calls.plays).toEqual([]);
    go({ type: 'live' });
    expect(calls.plays).toEqual([]);
    poll(store, NOW + 60, [launch('next', NOW + 55), ...during]);
    expect(calls.plays.map((p) => (p.e as { mint: string }).mint)).toEqual(['next']);
  });

  it('keeps a selected coin through a replay: the URL holds it while it is not a body, it is ringed again once it is', () => {
    // A coin that is one of the planet's bodies today, launched at L in the launch record.
    const mint = hot.planet!.bodies[0]![0];
    const { calls, go } = setup({ data: { coins: [...COINS, coin({ mint, firstPoolCreatedAt: L + 600 })] } });
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}&coin=${mint}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: mint });
    const replaces = vi.spyOn(window.history, 'replaceState');
    const pushes = vi.spyOn(window.history, 'pushState');
    // Before its launch: not a body, so not ringed; the URL (and so its card) keeps it.
    go({ type: 'seek', t: L - H });
    runFrame();
    expect(hotIn(calls.models.at(-1)!).pieces.mints).not.toContain(mint);
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: null });
    expect(search().get('company')).toBe(hot.id);
    expect(search().get('coin')).toBe(mint);
    // Played on past its launch: ringed again.
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: mint });
    // Back before it, then live: selected as before.
    go({ type: 'seek', t: L - 3 * H });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ coin: null });
    go({ type: 'live' });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: mint });
    expect(search().get('coin')).toBe(mint);
    expect(replaces).not.toHaveBeenCalled();
    expect(pushes).not.toHaveBeenCalled();
  });

  it("while a coin's life replays it is ringed, its card open or closed, whenever it is a body; when the life ends the URL's selection is back, unturned", () => {
    const mint = hot.planet!.bodies[0]![0];
    const { calls, go } = setup({ data: { coins: [...COINS, coin({ mint, firstPoolCreatedAt: L + 600 })] } });
    const sky = screen.getByRole('application');
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}&coin=${mint}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const settle = (): void => {
      for (let i = 0; i < 80; i++) runFrame(100);
    };
    settle();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: mint });
    // A life whose ruler starts an hour before the coin is a body (its launch record is later): nothing is ringed.
    go({ type: 'life', companyId: hot.id, mint, launchedAt: L - 3600 });
    go({ type: 'pause' });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: null });
    // Esc on the sky closes the card; the life goes on, and its coin is ringed once it is a body.
    fireEvent.keyDown(sky, { key: 'Escape' });
    expect(search().get('coin')).toBeNull();
    expect(search().get('company')).toBe(hot.id);
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: mint });
    // Esc from the page (the card's own listener writes the URL): still ringed.
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}&coin=${mint}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: mint });
    // The visitor turns the sky; the life ends: nothing is ringed (the URL has no coin), and the sky does not turn back.
    fireEvent.keyDown(sky, { key: 'ArrowRight' });
    settle();
    const turned = calls.cameras.at(-1)!;
    go({ type: 'live' });
    settle();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: null });
    expect(calls.cameras.at(-1)).toEqual(turned);
    expect(search().get('coin')).toBeNull();
  });

  it("a life of another company's coin rings nothing on the selected planet", () => {
    const mint = hot.planet!.bodies[0]![0];
    const { calls, go } = setup({ data: { coins: [...COINS, coin({ mint, firstPoolCreatedAt: L + 600 })] } });
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    runFrame();
    go({ type: 'life', companyId: 'another', mint, launchedAt: L + 600 });
    go({ type: 'pause' });
    go({ type: 'step', bySec: REPLAY.keyStepSec });
    runFrame();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id, coin: null });
  });

  it('a new system.json mid-replay changes no replayed body; back to live, the renderer has the newest data at once', () => {
    const { calls, store, go } = setup();
    go({ type: 'seek', t: L - H });
    runFrame();
    const newer = SAMPLE.companies!.map((c) => (c.id === hot.id ? { ...c, planet: { ...c.planet!, bodies: c.planet!.bodies.slice(0, 5) } } : c));
    store.update({ companies: newer, meta: { ...META, generatedAt: NOW + 60 } });
    runFrame();
    expect(hotIn(calls.models.at(-1)!).pieces.mints).toEqual([addr('rpe')]);
    const blendsBefore = calls.blends.length;
    go({ type: 'live' });
    // Back to live the system has shrunk, so room is made and the newest data arrives with a glide.
    expect(calls.blends.length).toBeGreaterThan(blendsBefore);
    const glide = calls.blends.at(-1)!;
    expect(hotIn(glide.from).bodies).toBe(5);
    expect(hotIn(glide.to).bodies).toBe(5);
  });

  it('a Page key during a replay selects and turns as when live, and leaves the replay running', () => {
    const { calls, go } = setup();
    go({ type: 'seek', t: L - H });
    const sky = screen.getByRole('application');
    expect(sky.getAttribute('aria-label')).toContain('Replaying');
    fireEvent.keyDown(sky, { key: 'PageDown' });
    expect(search().get('company')).toBe(hot.id);
    expect(sky.getAttribute('aria-label')).toContain('Replaying');
    for (let i = 0; i < 80; i++) runFrame(100);
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id });
    expect(calls.cameras.at(-1)!.zoom).toBeGreaterThan(1);
  });

  it('says it is replaying, with the date, in its label', () => {
    const { go } = setup();
    const sky = screen.getByRole('application');
    const live = sky.getAttribute('aria-label')!;
    expect(live).not.toContain('Replaying');
    go({ type: 'seek', t: L - H });
    // During a replay no launchpad can be opened, so the label names none.
    const launchpads = ', then the launchpads: pump.fun, StonkFun, LetsBonk, Raydium LaunchLab, Meteora; Enter opens the launchpad in focus.';
    expect(live).toContain(launchpads);
    expect(sky.getAttribute('aria-label')).toBe(live.replace(' stars. ', ` stars. Replaying ${hourText(L - H)}. `).replace(launchpads, '.'));
    expect(hourText(L - H)).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:00 UTC$/);
    go({ type: 'live' });
    expect(sky.getAttribute('aria-label')).toBe(live);
  });
});

describe('SkyView compact: the strip over the tables under 900 px (call 10)', () => {
  // A strip on a phone: 375 px wide, clamp(200px, 38vh, 340px) of an 812 px window tall.
  const W = 375;
  const H = 308;
  const SVP: Viewport = { w: W, h: H, scale: Math.min(W / 1600, H / 900) };

  function setup(o: { replay?: ReplayStore } = {}) {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore(SAMPLE);
    renderWith(store, <SkyView compact createRenderer={factory} />, undefined, o.replay);
    sizeHost(W, H);
    runFrame();
    const sky = screen.getByRole('application');
    const model = calls.models[0]!;
    return { calls, store, sky, model };
  }
  const camera = (calls: ReturnType<typeof fakeRenderer>['calls']): Camera => calls.cameras.at(-1)!;
  const time = (calls: ReturnType<typeof fakeRenderer>['calls']): number => calls.frames.at(-1)!;
  const settle = (n = 80): void => {
    for (let i = 0; i < n; i++) runFrame(100);
  };
  const tap = (el: Element, x: number, y: number): void => {
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y });
    fireEvent.pointerUp(el, { button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y });
  };
  const drag = (el: Element, from: { x: number; y: number }, to: { x: number; y: number }): void => {
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: from.x, clientY: from.y });
    for (let i = 1; i <= 5; i++) {
      fireEvent.pointerMove(el, { pointerId: 1, pointerType: 'mouse', clientX: from.x + ((to.x - from.x) * i) / 5, clientY: from.y + ((to.y - from.y) * i) / 5 });
    }
    fireEvent.pointerUp(el, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: to.x, clientY: to.y });
  };
  const search = (): URLSearchParams => new URLSearchParams(window.location.search);
  const goTo = (query: string): void =>
    act(() => {
      window.history.pushState(null, '', `/${query}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
  const inStrip = (x: number, y: number): boolean => x > 20 && x < W - 20 && y > 20 && y < H - 20;
  /** A planet a tap at its centre picks, in view of `cam`. */
  function tappablePlanet(m: SkyModel, cam: Camera): { planet: SkyPlanet; x: number; y: number } {
    for (const planet of m.planets) {
      const at = planetOnScreen(planet.place.dir, cam, SVP);
      if (at === null || !inStrip(at.x, at.y)) continue;
      const hit = pick(m, cam, SVP, at.x, at.y, null, 0);
      if (hit?.kind === 'planet' && hit.id === planet.id) return { planet, x: at.x, y: at.y };
    }
    throw new Error('no planet in the strip');
  }

  it('lands at the strip zoom, level', () => {
    const { calls } = setup();
    expect(camera(calls)).toEqual({ az: 0, tilt: 0, zoom: SCENE.stripZoom });
  });

  it('compact: a sideways drag turns the sky and a vertical one does not tilt it', () => {
    const { calls, sky } = setup();
    drag(sky, { x: 200, y: 150 }, { x: 260, y: 150 });
    settle();
    const turned = camera(calls);
    expect(turned.az).toBeLessThan(-1);
    expect(turned.tilt).toBe(0);
    drag(sky, { x: 200, y: 60 }, { x: 200, y: 260 });
    settle();
    expect(camera(calls)).toEqual(turned);
    // A vertical drag that ends on something is not a tap.
    expect(window.location.search).toBe('');
    // Up and Down are left to the page, which scrolls; Left and Right turn.
    for (const key of ['ArrowUp', 'ArrowDown']) {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      act(() => void sky.dispatchEvent(e));
      expect(e.defaultPrevented, key).toBe(false);
    }
    settle();
    expect(camera(calls)).toEqual(turned);
    fireEvent.keyDown(sky, { key: 'ArrowRight' });
    settle();
    expect(camera(calls).az).toBeGreaterThan(turned.az);
    expect(camera(calls).tilt).toBe(0);
  });

  it('compact: a tap on a planet selects it without zooming; belt pieces and moons are not picked', () => {
    const { calls, sky, model } = setup();
    const { planet, x, y } = tappablePlanet(model, camera(calls));
    tap(sky, x, y);
    expect(window.location.search).toBe(`?company=${encodeURIComponent(planet.id)}`);
    settle();
    // Turned to it, centred, at the strip zoom: no focus zoom and no offset for a panel.
    expect(camera(calls).az).toBeCloseTo(planet.place.dir.az, 3);
    expect(camera(calls).tilt).toBeCloseTo(planet.place.dir.el, 3);
    expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
    expect(calls.selections.at(-1)).toMatchObject({ planet: planet.id, coin: null });

    // A planet with moons, selected: a tap on its moon or a belt piece selects no coin.
    const withMoons = model.planets.find((p) => p.moons.length > 0 && p.pieces.mints.length > 0)!;
    goTo(`?company=${withMoons.id}`);
    settle();
    const cam = camera(calls);
    const t = time(calls);
    const centre = planetOnScreen(withMoons.place.dir, cam, SVP)!;
    const unit = withMoons.place.radius * centre.px;
    // The strip holds a selected planet too.
    const st = calls.stance(withMoons.id);
    const m = moonPosition(withMoons.belt, withMoons.moons[0]!, t - st.lag, st.turn);
    const moonAt = { x: centre.x + m.x * unit, y: centre.y + m.y * unit };
    expect(pick(model, cam, SVP, moonAt.x, moonAt.y, withMoons.id, t, st)).toMatchObject({ kind: 'moon' });
    tap(sky, moonAt.x, moonAt.y);
    expect(search().get('coin')).toBeNull();
    goTo(`?company=${withMoons.id}`);
    settle();
    const held = calls.stance(withMoons.id);
    const piece = piecePosition(withMoons.belt, withMoons.pieces, 0, time(calls) - held.lag, held.turn);
    const pieceAt = { x: centre.x + piece.x * unit, y: centre.y + piece.y * unit };
    tap(sky, pieceAt.x, pieceAt.y);
    expect(search().get('coin')).toBeNull();
  });

  it('compact: renders no compass and no scrubber, and the clock stays live', () => {
    const replay = createReplayStore({ nowSec: () => SAMPLE.meta!.generatedAt, raf: () => 0, caf: () => {}, reducedMotion: () => false });
    const { calls, sky, model } = setup({ replay });
    expect(screen.queryByRole('group', { name: /^Compass/ })).toBeNull();
    expect(document.querySelector('.compass')).toBeNull();
    expect(document.querySelector('.scrubber')).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(replay.get().t).toBeNull();
    // No hover tip either.
    const { x, y } = tappablePlanet(model, camera(calls));
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y });
    expect(document.querySelector('.sky-tip')).toBeNull();
    expect(sky.getAttribute('aria-label')).toMatch(/left and right arrow keys turn it/i);
  });

  it('a selected star above the strip brings the camera to its elevation; stepping back levels it', () => {
    const { calls, sky, model } = setup();
    const high = model.stars.find((s) => !s.vertex && s.dir.el > 20 && s.dir.el < SCENE.tiltLimitDeg && Math.abs(s.dir.az) > 40)!;
    const higher = model.stars.find((s) => !s.vertex && s.dir.el > SCENE.tiltLimitDeg + 5)!;
    goTo(`?company=${encodeURIComponent(high.id)}`);
    settle();
    expect(camera(calls).az).toBeCloseTo(high.dir.az, 3);
    expect(camera(calls).tilt).toBeCloseTo(high.dir.el, 3);
    expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
    // A sideways drag keeps the elevation the selection gave.
    drag(sky, { x: 200, y: 150 }, { x: 140, y: 150 });
    settle();
    expect(camera(calls).tilt).toBeCloseTo(high.dir.el, 3);
    // Esc steps back: level, at the strip zoom, facing the same way.
    const az = camera(calls).az;
    fireEvent.keyDown(sky, { key: 'Escape' });
    expect(window.location.search).toBe('');
    settle();
    expect(camera(calls)).toMatchObject({ tilt: 0, zoom: SCENE.stripZoom });
    expect(camera(calls).az).toBeCloseTo(az, 3);
    // Higher than the tilt limit: as far as the limit; the panel closed elsewhere levels it too.
    goTo(`?company=${encodeURIComponent(higher.id)}`);
    settle();
    expect(camera(calls).tilt).toBeCloseTo(SCENE.tiltLimitDeg, 3);
    goTo('');
    settle();
    expect(camera(calls).tilt).toBe(0);
    expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
  });

  it('tells the renderer it is the strip, so its text has a floor', () => {
    const { calls } = setup();
    expect(calls.options[0]).toMatchObject({ compact: true });
  });

  it('levels when the data lets go of the selected star', () => {
    const { calls, store, model } = setup();
    const high = model.stars.find((s) => !s.vertex && s.dir.el > 20 && s.dir.el < SCENE.tiltLimitDeg)!;
    goTo(`?company=${encodeURIComponent(high.id)}`);
    settle();
    expect(camera(calls).tilt).toBeCloseTo(high.dir.el, 3);
    store.update({ companies: SAMPLE.companies!.filter((c) => c.id !== high.id) });
    expect(window.location.search).toBe('');
    settle();
    expect(camera(calls).tilt).toBe(0);
    expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
  });

  it('a touch press the browser cancels (a vertical swipe taken by the page) neither taps nor turns', () => {
    const { calls, sky, model } = setup();
    const { x, y } = tappablePlanet(model, camera(calls));
    const before = camera(calls);
    fireEvent.pointerDown(sky, { button: 0, pointerId: 3, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y });
    fireEvent.pointerMove(sky, { pointerId: 3, pointerType: 'touch', clientX: x, clientY: y + 3 });
    fireEvent.pointerCancel(sky, { pointerId: 3, pointerType: 'touch', clientX: x, clientY: y + 3 });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 3, pointerType: 'touch', clientX: x, clientY: y + 3 });
    expect(window.location.search).toBe('');
    settle();
    expect(camera(calls)).toEqual(before);
    // The next tap works.
    tap(sky, x, y);
    expect(search().get('company')).not.toBeNull();
  });

  it('a selected constellation is turned to, and a tap on its line in view selects it', () => {
    const { calls, sky, model } = setup();
    const solana = model.constellations.find((c) => c.id === 'solana')!;
    // At landing it is above the strip.
    for (const v of solana.vertices) {
      const at = project(v.dir, camera(calls), SVP);
      expect(at === null || at.y < 0).toBe(true);
    }
    goTo('?constellation=solana');
    settle();
    expect(camera(calls).az).toBeCloseTo(solana.centre.az, 3);
    expect(camera(calls).tilt).toBeCloseTo(solana.centre.el, 3);
    expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
    // Its member star chosen from a table: the camera turns to the star, the constellation stays.
    const member = solana.vertices.find((v) => v.star !== null)!;
    goTo(`?company=${encodeURIComponent(member.star!)}&constellation=solana`);
    settle();
    expect(camera(calls).tilt).toBeCloseTo(Math.min(member.dir.el, SCENE.tiltLimitDeg), 3);
    expect(calls.selections.at(-1)).toMatchObject({ star: member.star, constellation: 'solana' });
    // From a star alone, a tap on the constellation's line in view selects the constellation.
    goTo(`?company=${encodeURIComponent(member.star!)}`);
    settle();
    const cam = camera(calls);
    let spot: { x: number; y: number } | null = null;
    for (const [i, j] of solana.lines) {
      const a = project(solana.vertices[i]!.dir, cam, SVP);
      const b = project(solana.vertices[j]!.dir, cam, SVP);
      if (a === null || b === null) continue;
      for (const t of [0.5, 0.3, 0.7]) {
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        if (inStrip(x, y) && pick(model, cam, SVP, x, y, null, 0)?.kind === 'constellation') spot ??= { x, y };
      }
    }
    expect(spot).not.toBeNull();
    tap(sky, spot!.x, spot!.y);
    expect(window.location.search).toBe('?constellation=solana');
    settle();
    expect(camera(calls).tilt).toBeCloseTo(solana.centre.el, 3);
    expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
  });

  it('compact: a tap on a constellation\u2019s name selects it (close-up round, 6)', () => {
    const { calls, sky, model } = setup();
    const cam = camera(calls);
    let spot: { x: number; y: number } | null = null;
    for (let y = 40; y < H - 40 && spot === null; y += 10) for (let x = 40; x < W - 40 && spot === null; x += 10) if (pick(model, cam, SVP, x, y, null, 0) === null) spot = { x, y };
    expect(spot).not.toBeNull();
    calls.names = [{ kind: 'constellation', id: 'solana', x: spot!.x - 15, y: spot!.y - 6, w: 30, h: 12 }];
    tap(sky, spot!.x, spot!.y);
    expect(window.location.search).toBe('?constellation=solana');
  });

  it('compact: when new data moves the selected planet, the strip turns to its new place', () => {
    const { calls, store, model } = setup();
    // A planet whose place as a star is well round the sky from its place as a planet.
    const p = model.planets.find((x) => x.heatRank !== null && azGap(starDir(x.id).az, x.place.dir.az) > 20)!;
    goTo(`?company=${encodeURIComponent(p.id)}`);
    settle();
    expect(azGap(camera(calls).az, p.place.dir.az)).toBeLessThan(1e-3);
    expect(camera(calls).tilt).toBeCloseTo(p.place.dir.el, 3);
    // The data makes it a star: still selected, now somewhere else.
    store.update({ companies: asStar(p.id) });
    expect(window.location.search).toBe(`?company=${encodeURIComponent(p.id)}`);
    settle();
    expect(calls.selections.at(-1)).toMatchObject({ planet: null, star: p.id });
    const moved = calls.models.at(-1)!.stars.find((x) => x.id === p.id)!;
    expect(azGap(moved.dir.az, p.place.dir.az)).toBeGreaterThan(20);
    // The strip turned to its new place, centred, at the strip zoom.
    const want = clampCamera({ az: moved.dir.az, tilt: moved.dir.el, zoom: SCENE.stripZoom });
    expect(azGap(camera(calls).az, want.az)).toBeLessThan(1e-3);
    expect(camera(calls).tilt).toBeCloseTo(want.tilt, 3);
    expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
  });

  it('compact: new data that leaves the selected planet where it was does not turn the strip', () => {
    let wall = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => wall);
    const { calls, sky, store, model } = setup();
    const p = model.planets.find((x) => x.heatRank === 5)!;
    goTo(`?company=${encodeURIComponent(p.id)}`);
    settle();
    expect(azGap(camera(calls).az, p.place.dir.az)).toBeLessThan(1e-3);
    // The visitor drags sideways after selecting.
    drag(sky, { x: 200, y: 150 }, { x: 260, y: 150 });
    settle();
    const dragged = camera(calls);
    expect(azGap(dragged.az, p.place.dir.az)).toBeGreaterThan(1);
    expect(search().get('company')).toBe(p.id);
    // New ranks arrive, past the beat: the selected planet's place is held, so it is where it was.
    store.update({ companies: replayCompanies(SAMPLE.companies!, null, 1) });
    wall += SCENE.rerankEverySec * 1000;
    settle();
    const now = calls.models.at(-1)!.planets.find((x) => x.id === p.id)!;
    expect(now.heatRank).not.toBe(p.heatRank);
    expect(now.place.dir).toEqual(p.place.dir);
    expect(camera(calls)).toEqual(dragged);
    // New content at the same place (a body gone) turns nothing either.
    store.update({ companies: SAMPLE.companies!.map((c) => (c.id === p.id ? { ...c, planet: { ...c.planet!, bodies: c.planet!.bodies.slice(1) } } : c)) });
    settle();
    expect(calls.selections.at(-1)).toMatchObject({ planet: p.id });
    expect(camera(calls)).toEqual(dragged);
  });

  describe('compact: a planet selected while the planets glide (polish design, goal 3)', () => {
    /** Mounts the strip, starts a re-rank glide and runs it half-way; returns a planet that moves by more than 5 degrees. */
    function midGlide() {
      const wall = { ms: 10_000 };
      vi.spyOn(performance, 'now').mockImplementation(() => wall.ms);
      const s = setup();
      s.store.update({ companies: replayCompanies(SAMPLE.companies!, null, 1) });
      wall.ms += SCENE.rerankEverySec * 1000;
      runFrame();
      const to = s.calls.blends.at(-1)!.to;
      const placeIn = (m: SkyModel, id: string) => m.planets.find((x) => x.id === id)!.place;
      const p = s.model.planets.find((x) => azGap(x.place.dir.az, placeIn(to, x.id).dir.az) > 5 && Math.abs(placeIn(to, x.id).dir.el) < SCENE.tiltLimitDeg)!;
      wall.ms += (SCENE.rerankGlideSec * 1000) / 2;
      runFrame();
      expect(s.calls.blends.at(-1)!.k).toBeCloseTo(0.5, 9);
      /** The rest of the glide, a tenth at a time. */
      const finish = (): void => {
        for (let i = 0; i < 6; i++) {
          wall.ms += (SCENE.rerankGlideSec * 1000) / 10;
          runFrame(100);
        }
        expect(controllerGlideOver(s.calls, to)).toBe(true);
      };
      return { ...s, p, end: placeIn(to, p.id), finish };
    }

    it('compact: a planet selected mid-glide is still in the middle of the strip when the glide ends', () => {
      const { calls, p, end, finish } = midGlide();
      goTo(`?company=${encodeURIComponent(p.id)}`);
      finish();
      settle();
      expect(calls.selections.at(-1)).toMatchObject({ planet: p.id });
      expect(azGap(camera(calls).az, end.dir.az)).toBeLessThan(1e-3);
      expect(camera(calls).tilt).toBeCloseTo(end.dir.el, 3);
      expect(camera(calls).zoom).toBeCloseTo(SCENE.stripZoom, 3);
    });

    it('compact: after a drag mid-glide the strip is not pulled back to the planet', () => {
      const { calls, sky, p, end, finish } = midGlide();
      goTo(`?company=${encodeURIComponent(p.id)}`);
      runFrame(100);
      drag(sky, { x: 200, y: 150 }, { x: 260, y: 150 });
      settle();
      const dragged = camera(calls);
      expect(search().get('company')).toBe(p.id);
      finish();
      settle();
      expect(camera(calls)).toEqual(dragged);
      expect(azGap(camera(calls).az, end.dir.az)).toBeGreaterThan(1);
    });
  });
});

describe('SkyView: a selected planet held and turned in the hand (round-two design, 5)', () => {
  const VP: Viewport = { w: 1600, h: 900, scale: 1 };
  function setup() {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore(SAMPLE);
    renderWith(store, <SkyView createRenderer={factory} />);
    sizeHost(1600, 900);
    runFrame();
    const sky = screen.getByRole('application');
    return { calls, store, sky, model: calls.models[0]! };
  }
  const settle = (n = 80): void => {
    for (let i = 0; i < n; i++) runFrame(100);
  };
  const camera = (calls: ReturnType<typeof fakeRenderer>['calls']): Camera => calls.cameras.at(-1)!;
  const time = (calls: ReturnType<typeof fakeRenderer>['calls']): number => calls.frames.at(-1)!;
  const search = (): URLSearchParams => new URLSearchParams(window.location.search);
  /** Selects the planet with moons and a belt through the URL and lets the camera arrive. */
  function holdOne(calls: ReturnType<typeof fakeRenderer>['calls'], model: SkyModel): SkyPlanet {
    const hot = model.planets.find((p) => p.moons.length > 0 && p.pieces.mints.length > 0 && p.heatRank !== null)!;
    act(() => {
      window.history.pushState(null, '', `/?company=${hot.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    settle();
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id });
    return hot;
  }
  /** Where a moon of `p` is drawn on screen now, on its planet's held clock. */
  function moonOnScreen(calls: ReturnType<typeof fakeRenderer>['calls'], p: SkyPlanet, i: number): { x: number; y: number } {
    const centre = planetOnScreen(p.place.dir, camera(calls), VP)!;
    const st = calls.stance(p.id);
    const o = moonPosition(p.belt, p.moons[i]!, time(calls) - st.lag, st.turn);
    const unit = p.place.radius * centre.px;
    return { x: centre.x + o.x * unit, y: centre.y + o.y * unit };
  }

  it('holds the selected planet still while the scene clock runs on, and lets it go from where it stood', () => {
    const { calls, model } = setup();
    const hot = holdOne(calls, model);
    const at = time(calls) - calls.stance(hot.id).lag;
    settle(20);
    expect(time(calls)).toBeGreaterThan(at + 1);
    expect(time(calls) - calls.stance(hot.id).lag).toBeCloseTo(at, 9);
    act(() => {
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    runFrame(100);
    // Let go where the last frame drew it: the first frame after moves it on by that frame's 0.1 s alone.
    const from = time(calls) - calls.stance(hot.id).lag;
    expect(from).toBeCloseTo(at + 0.1, 9);
    settle(10);
    expect(time(calls) - calls.stance(hot.id).lag).toBeCloseTo(from + 1, 6);
  });

  it('a model update that adds a moon to the held planet draws it at the held time', () => {
    const { calls, store, model } = setup();
    const hot = holdOne(calls, model);
    const at = time(calls) - calls.stance(hot.id).lag;
    const mint = 'NewMoon1111111111111111111111111111111111111';
    store.update({
      companies: SAMPLE.companies!.map((c) => (c.id === hot.id ? { ...c, planet: { ...c.planet!, bodies: [...c.planet!.bodies, [mint, 0, 1, 50_000, 1e6] as Body] } } : c)),
    });
    settle(10);
    const now = calls.models.at(-1)!.planets.find((p) => p.id === hot.id)!;
    expect(now.moons.some((m) => m.mint === mint)).toBe(true);
    expect(calls.selections.at(-1)).toMatchObject({ planet: hot.id });
    expect(time(calls) - calls.stance(hot.id).lag).toBeCloseTo(at, 9);
  });

  it('tells the renderer to show the hint until the first turn, and again for the next planet selected', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    expect(calls.hints.at(-1)).toBe(true);
    fireEvent.keyDown(sky, { key: ']' });
    runFrame();
    expect(calls.hints.at(-1)).toBe(false);
    expect(calls.stance(hot.id).turn).toBeCloseTo((-SCENE.turnKeyDeg * Math.PI) / 180, 9);
    fireEvent.keyDown(sky, { key: '[' });
    runFrame();
    expect(calls.stance(hot.id).turn).toBeCloseTo(0, 9);
    const other = model.planets.find((p) => p.id !== hot.id && p.moons.length > 0)!;
    act(() => {
      window.history.pushState(null, '', `/?company=${other.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    runFrame();
    expect(calls.hints.at(-1)).toBe(true);
  });

  it('a drag inside the orbits turns the system, not the sky; the grab hand inside, the grabbing hand while turning', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    const cam = camera(calls);
    const centre = planetOnScreen(hot.place.dir, cam, VP)!;
    expect(sky.classList.contains('sky-grab')).toBe(false);
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: centre.x, clientY: centre.y });
    expect(sky.classList.contains('sky-grab')).toBe(true);
    expect(sky.classList.contains('sky-grabbing')).toBe(false);
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: centre.x, clientY: centre.y });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: centre.x + 40, clientY: centre.y });
    expect(sky.classList.contains('sky-grabbing')).toBe(true);
    runFrame();
    expect(camera(calls)).toEqual(cam);
    expect(calls.stance(hot.id).turn).toBeLessThan(0);
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: centre.x + 40, clientY: centre.y });
    // Not a click: the planet stays selected, and nothing carries on.
    expect(search().get('company')).toBe(hot.id);
    expect(sky.classList.contains('sky-grabbing')).toBe(false);
    expect(sky.classList.contains('sky-grab')).toBe(true);
    const turned = calls.stance(hot.id).turn;
    settle(10);
    expect(camera(calls)).toEqual(cam);
    expect(calls.stance(hot.id).turn).toBe(turned);
    // Far outside the orbits: no grab hand, and a drag there turns the sky.
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: 40, clientY: 40 });
    expect(sky.classList.contains('sky-grab')).toBe(false);
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 40, clientY: 40 });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: 40 });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: 40 });
    runFrame();
    expect(camera(calls).az).not.toBeCloseTo(cam.az, 3);
    expect(calls.stance(hot.id).turn).toBe(turned);
  });

  it('a press on a moon that does not move still selects the moon, where its held planet draws it', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    fireEvent.keyDown(sky, { key: ']' });
    runFrame();
    const at = moonOnScreen(calls, hot, 0);
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x + 2, clientY: at.y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x + 2, clientY: at.y });
    expect(search().get('coin')).toBe(hot.moons[0]!.mint);
  });

  /**
   * Turns `p` by ] until its outermost moon sits where a point just off its far side, within its pick reach, is
   * outside the grown ellipse of the outermost orbit (close-up round, 2); that point, with the long radius.
   */
  function pastTheOrbit(calls: ReturnType<typeof fakeRenderer>['calls'], sky: HTMLElement, p: SkyPlanet): { x: number; y: number; r: number } {
    const i = p.moons.length - 1;
    for (let k = 0; k < 24; k++) {
      const cam = camera(calls);
      const centre = planetOnScreen(p.place.dir, cam, VP)!;
      const r = systemRadius(p, cam, VP)!;
      const a = r;
      const b = r * p.belt.squash;
      const m = moonOnScreen(calls, p, i);
      const ct = Math.cos(p.belt.tilt);
      const st = Math.sin(p.belt.tilt);
      const u = (m.x - centre.x) * ct + (m.y - centre.y) * st;
      const v = -(m.x - centre.x) * st + (m.y - centre.y) * ct;
      // The ellipse's outward normal at the moon, back on screen.
      const nu = u / (a * a);
      const nv = v / (b * b);
      const n = Math.hypot(nu, nv);
      const nx = (nu * ct - nv * st) / n;
      const ny = (nu * st + nv * ct) / n;
      const reach = (p.moons[i]!.radius + SCENE.pickMoonPx) * centre.px;
      const x = m.x + nx * reach * 0.97;
      const y = m.y + ny * reach * 0.97;
      if (insideSystem(p, cam, VP, x, y) === null) return { x, y, r };
      fireEvent.keyDown(sky, { key: ']' });
      runFrame();
    }
    throw new Error('no place on the orbit puts the moon past the grown ellipse');
  }

  it('a press on a moon of the selected planet outside the grown ellipse turns the system (close-up round, 2)', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    const at = pastTheOrbit(calls, sky, hot);
    const cam = camera(calls);
    const before = calls.stance(hot.id).turn;
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    expect(sky.classList.contains('sky-grab')).toBe(true);
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x + 40, clientY: at.y });
    expect(sky.classList.contains('sky-grabbing')).toBe(true);
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x + 40, clientY: at.y });
    expect(calls.stance(hot.id).turn - before).toBeCloseTo(-40 / at.r, 6);
    runFrame();
    expect(camera(calls)).toEqual(cam);
    // Not a click: the planet stays selected, no coin opened.
    expect(search().get('company')).toBe(hot.id);
    expect(search().get('coin')).toBeNull();
  });

  it('a press and release there without moving clickPx selects the moon (close-up round, anti-goal)', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    const at = pastTheOrbit(calls, sky, hot);
    const before = calls.stance(hot.id).turn;
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: at.x + SCENE.clickPx - 1, clientY: at.y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x, clientY: at.y });
    expect(search().get('coin')).toBe(hot.moons.at(-1)!.mint);
    expect(calls.stance(hot.id).turn).toBe(before);
  });

  it('compact: the strip holds the selected planet still, but nothing turns it, and there is no hint and no grab hand', () => {
    const W = 375;
    const H = 308;
    const SVP: Viewport = { w: W, h: H, scale: Math.min(W / 1600, H / 900) };
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView compact createRenderer={factory} />);
    sizeHost(W, H);
    runFrame();
    const sky = screen.getByRole('application');
    const hot = holdOne(calls, calls.models[0]!);
    const at = time(calls) - calls.stance(hot.id).lag;
    settle(10);
    expect(time(calls) - calls.stance(hot.id).lag).toBeCloseTo(at, 9);
    expect(calls.hints.length).toBeGreaterThan(0);
    expect(calls.hints.every((h) => !h)).toBe(true);
    fireEvent.keyDown(sky, { key: ']' });
    expect(calls.stance(hot.id).turn).toBe(0);
    const centre = planetOnScreen(hot.place.dir, camera(calls), SVP)!;
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: centre.x, clientY: centre.y });
    expect(sky.classList.contains('sky-grab')).toBe(false);
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: centre.x, clientY: centre.y });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: centre.x + 40, clientY: centre.y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: centre.x + 40, clientY: centre.y });
    expect(calls.stance(hot.id).turn).toBe(0);
    expect(sky.getAttribute('aria-label')).not.toContain('[ and ]');
  });

  it('says the [ and ] keys in its label on the wide sky', () => {
    const { sky } = setup();
    expect(sky.getAttribute('aria-label')).toContain('With a planet selected, the [ and ] keys turn its moons and belt');
  });

  /** The zoom rule's marker position, as a share of its length; null when there is no rule. */
  const marker = (): number | null => {
    const rule = screen.queryByRole('img', { name: /^Zoom / });
    if (rule === null) return null;
    const left = (rule.querySelector('.zoom-rule-marker') as HTMLElement).style.left;
    return Number.parseFloat(left) / 100;
  };

  it('the wheel over a selected planet zooms in by exp(-deltaY x wheelZoomRate), and the page does not scroll', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    const base = camera(calls).zoom;
    expect(base).toBeCloseTo(clampCamera(focusTarget(hot.place.dir, hot.place.radius, VP)).zoom, 9);
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    act(() => void sky.dispatchEvent(wheel));
    expect(wheel.defaultPrevented).toBe(true);
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(Math.exp(0.15), 6);
    // The planet stays where it sat beside the panel.
    expect(project(hot.place.dir, camera(calls), VP)!.x).toBeCloseTo(VP.w / 2 - SCENE.focusOffsetX * VP.w, 3);
    // A pinch is a wheel event with ctrlKey: the same.
    const pinch = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void sky.dispatchEvent(pinch));
    expect(pinch.defaultPrevented).toBe(true);
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(Math.exp(0.3), 6);
    // Never past twice the selection's view, never out past it.
    act(() => void sky.dispatchEvent(new WheelEvent('wheel', { deltaY: -5000, bubbles: true, cancelable: true })));
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.selectZoomMax, 6);
    act(() => void sky.dispatchEvent(new WheelEvent('wheel', { deltaY: 5000, bubbles: true, cancelable: true })));
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(1, 6);
  });

  it('the wheel over a selected crowd, Theo - NIO, zooms up to crowdZoomMax times its selection view, and the rule says so', () => {
    const { calls, sky } = setup();
    const goTo = (query: string): void =>
      act(() => {
        window.history.pushState(null, '', `/${query}`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
    goTo('?constellation=theo');
    settle();
    expect(camera(calls).zoom).toBeCloseTo(SCENE.constellationZoom, 3);
    expect(screen.getByRole('img', { name: `Zoom 1 times; from 1 to ${String(SCENE.crowdZoomMax)}` })).toBeTruthy();
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    act(() => void sky.dispatchEvent(wheel));
    expect(wheel.defaultPrevented).toBe(true);
    settle();
    expect(camera(calls).zoom / SCENE.constellationZoom).toBeCloseTo(Math.exp(0.15), 6);
    act(() => void sky.dispatchEvent(new WheelEvent('wheel', { deltaY: -5000, bubbles: true, cancelable: true })));
    settle();
    expect(camera(calls).zoom / SCENE.constellationZoom).toBeCloseTo(SCENE.crowdZoomMax, 6);
    expect(marker()).toBeCloseTo(1, 6);
    // The minus and plus keys step it, keyZoomStep a press.
    fireEvent.keyDown(sky, { key: '-' });
    settle();
    expect(camera(calls).zoom / SCENE.constellationZoom).toBeCloseTo(SCENE.crowdZoomMax / SCENE.keyZoomStep, 6);
    fireEvent.keyDown(sky, { key: '+' });
    settle();
    expect(camera(calls).zoom / SCENE.constellationZoom).toBeCloseTo(SCENE.crowdZoomMax, 6);
    // One of its stars opened from the panel and closed again: the view stays as far in as it was.
    goTo('?constellation=theo&company=nio');
    settle();
    goTo('?constellation=theo');
    settle();
    expect(camera(calls).zoom / SCENE.constellationZoom).toBeCloseTo(SCENE.crowdZoomMax, 6);
    expect(marker()).toBeCloseTo(1, 6);
    // One of the three small constellations has no rule, and the wheel is left alone.
    goTo('?constellation=solana');
    settle();
    expect(marker()).toBeNull();
    const idle = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    act(() => void sky.dispatchEvent(idle));
    expect(idle.defaultPrevented).toBe(false);
  });

  it('with nothing selected the wheel is left alone and nothing zooms', () => {
    const { calls, sky } = setup();
    settle(5);
    const before = camera(calls);
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    act(() => void sky.dispatchEvent(wheel));
    expect(wheel.defaultPrevented).toBe(false);
    settle(5);
    expect(camera(calls)).toEqual(before);
    expect(marker()).toBeNull();
  });

  it('+ and - step the zoom by keyZoomStep', () => {
    const { calls, sky, model } = setup();
    holdOne(calls, model);
    const base = camera(calls).zoom;
    fireEvent.keyDown(sky, { key: '+' });
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.keyZoomStep, 6);
    fireEvent.keyDown(sky, { key: '+' });
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.keyZoomStep ** 2, 6);
    fireEvent.keyDown(sky, { key: '-' });
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.keyZoomStep, 6);
    // Ctrl with + is the browser's own zoom: left alone.
    fireEvent.keyDown(sky, { key: '+', ctrlKey: true });
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.keyZoomStep, 6);
  });

  it('the rule shows only while a planet is selected, its marker moving with the zoom; Esc ends it', () => {
    const { calls, sky, model } = setup();
    expect(marker()).toBeNull();
    holdOne(calls, model);
    expect(marker()).toBe(0);
    expect(screen.getByRole('img', { name: 'Zoom 1 times; from 1 to 2' })).toBeTruthy();
    fireEvent.keyDown(sky, { key: '+' });
    runFrame();
    expect(marker()).toBeCloseTo((SCENE.keyZoomStep - 1) / (SCENE.selectZoomMax - 1), 6);
    act(() => void sky.dispatchEvent(new WheelEvent('wheel', { deltaY: -5000, bubbles: true, cancelable: true })));
    runFrame();
    expect(marker()).toBe(1);
    fireEvent.keyDown(sky, { key: 'Escape' });
    runFrame();
    expect(marker()).toBeNull();
  });

  it('a drag of the sky while zoomed keeps the zoom and the rule; the wheel then zooms where the view is (close-up round, 3)', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    const base = camera(calls).zoom;
    fireEvent.keyDown(sky, { key: '+' });
    settle();
    expect(marker()).not.toBeNull();
    const step = marker();
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 40, clientY: 40 });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: 40 });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: 40 });
    settle();
    expect(marker()).toBe(step);
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.keyZoomStep, 6);
    const moved = camera(calls);
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    act(() => void sky.dispatchEvent(wheel));
    expect(wheel.defaultPrevented).toBe(true);
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.keyZoomStep * Math.exp(0.15), 6);
    // Where the view is: its direction kept, not turned back to the planet.
    expect(camera(calls).az).toBeCloseTo(moved.az, 9);
    expect(camera(calls).tilt).toBeCloseTo(moved.tilt, 9);
    expect(marker()).toBeGreaterThan(step!);
    // An arrow key keeps it too.
    fireEvent.keyDown(sky, { key: 'ArrowLeft' });
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(SCENE.keyZoomStep * Math.exp(0.15), 6);
    fireEvent.keyDown(sky, { key: '-' });
    settle();
    expect(camera(calls).zoom / base).toBeCloseTo(Math.exp(0.15), 6);
    const other = model.planets.find((p) => p.id !== hot.id)!;
    act(() => {
      window.history.pushState(null, '', `/?company=${other.id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    runFrame();
    expect(marker()).toBe(0);
  });

  it('turning while zoomed uses the orbit at the zoom drawn: a press inside it at full zoom turns the system', () => {
    const { calls, sky, model } = setup();
    const hot = holdOne(calls, model);
    act(() => void sky.dispatchEvent(new WheelEvent('wheel', { deltaY: -5000, bubbles: true, cancelable: true })));
    settle();
    const cam = camera(calls);
    const centre = planetOnScreen(hot.place.dir, cam, VP)!;
    // Along the orbit's long axis, nine tenths of the way out at full zoom: outside it, grown, at the selection's own view.
    const r = insideSystem(hot, cam, VP, centre.x, centre.y)!.r;
    const x = centre.x + Math.cos(hot.belt.tilt) * r * 0.9;
    const y = centre.y + Math.sin(hot.belt.tilt) * r * 0.9;
    expect(insideSystem(hot, { ...cam, zoom: cam.zoom / SCENE.selectZoomMax }, VP, x, y)).toBeNull();
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y });
    expect(sky.classList.contains('sky-grab')).toBe(true);
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y });
    fireEvent.pointerMove(sky, { pointerId: 1, pointerType: 'mouse', clientX: x + 40, clientY: y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: x + 40, clientY: y });
    // Turned by the orbit's radius at the zoom drawn.
    expect(calls.stance(hot.id).turn).toBeCloseTo(-40 / r, 6);
    runFrame();
    expect(camera(calls)).toEqual(cam);
    expect(calls.stance(hot.id).turn).toBeLessThan(0);
    expect(marker()).toBe(1);
  });

  it('compact: no rule, and the wheel and + are left alone', () => {
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(SAMPLE), <SkyView compact createRenderer={factory} />);
    sizeHost(375, 308);
    runFrame();
    const sky = screen.getByRole('application');
    holdOne(calls, calls.models[0]!);
    const before = camera(calls);
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    act(() => void sky.dispatchEvent(wheel));
    expect(wheel.defaultPrevented).toBe(false);
    fireEvent.keyDown(sky, { key: '+' });
    settle(10);
    expect(camera(calls)).toEqual(before);
    expect(marker()).toBeNull();
    expect(sky.getAttribute('aria-label')).not.toContain('zoom');
  });

  it('says the + and - keys in its label on the wide sky', () => {
    const { sky } = setup();
    expect(sky.getAttribute('aria-label')).toContain('With a planet selected, the [ and ] keys turn its moons and belt, and the + and - keys zoom in and out.');
  });
});

describe('SkyView: the memecoin card beside the planet card (close-up round, 7 and 8)', () => {
  /** Where the memecoin card's left edge is on a window `w` wide, from SCENE. */
  const cardAt = (w: number): number => w - SCENE.sideEdge - SCENE.sideWidth - SCENE.sideGap - SCENE.coinCardWidth;
  const settle = (n = 80): void => {
    for (let i = 0; i < n; i++) runFrame(100);
  };
  const goTo = (query: string): void =>
    act(() => {
      window.history.pushState(null, '', `/${query}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
  function setup(o: { compact?: boolean; w?: number; h?: number } = {}) {
    const { calls, factory } = fakeRenderer();
    const store = fakeStore(SAMPLE);
    renderWith(store, <SkyView compact={o.compact === true} createRenderer={factory} />);
    sizeHost(o.w ?? 1600, o.h ?? 900);
    runFrame();
    const model = calls.models[0]!;
    const planet = model.planets.find((p) => p.moons.length > 0)!;
    return { calls, model, planet };
  }

  it('tells the renderer the card\'s left edge while a planet and its coin are open on the wide sky, and none otherwise', () => {
    const { calls, planet } = setup();
    expect(calls.cardLefts.at(-1) ?? null).toBeNull();
    goTo(`?company=${planet.id}`);
    settle(2);
    expect(calls.cardLefts.at(-1) ?? null).toBeNull();
    goTo(`?company=${planet.id}&coin=${planet.moons[0]!.mint}`);
    settle(2);
    expect(calls.cardLefts.at(-1)).toBe(cardAt(1600));
    goTo(`?company=${planet.id}`);
    settle(2);
    expect(calls.cardLefts.at(-1)).toBeNull();
  });

  it('tells it again when the size changes: none under sideBySideMinWidth, the new edge at or over it', () => {
    const { calls, planet } = setup();
    goTo(`?company=${planet.id}&coin=${planet.moons[0]!.mint}`);
    settle(2);
    expect(calls.cardLefts.at(-1)).toBe(cardAt(1600));
    sizeHost(SCENE.sideBySideMinWidth - 1, 800);
    settle(2);
    expect(calls.cardLefts.at(-1)).toBeNull();
    sizeHost(SCENE.sideBySideMinWidth, 800);
    settle(2);
    expect(calls.cardLefts.at(-1)).toBe(cardAt(SCENE.sideBySideMinWidth));
    sizeHost(1300, 800);
    settle(2);
    expect(calls.cardLefts.at(-1)).toBe(cardAt(1300));
  });

  it('moves the focus so the system stays clear of the card when it opens, and back when it closes', () => {
    const { calls, planet } = setup({ w: 1100, h: 700 });
    const vp: Viewport = { w: 1100, h: 700, scale: Math.min(1100 / 1600, 700 / 900) };
    goTo(`?company=${planet.id}`);
    settle();
    const plain = calls.cameras.at(-1)!;
    expect(plain.az).toBeCloseTo(focusTarget(planet.place.dir, planet.place.radius, vp).az, 3);
    goTo(`?company=${planet.id}&coin=${planet.moons[0]!.mint}`);
    settle();
    const withCard = calls.cameras.at(-1)!;
    const at = planetOnScreen(planet.place.dir, withCard, vp)!;
    const a = systemRadius(planet, withCard, vp)!;
    const t = planet.belt.tilt;
    const reach = Math.hypot(a * Math.cos(t), a * planet.belt.squash * Math.sin(t));
    const free = cardAt(1100) - SCENE.focusClearPx;
    // Never further right than 13% left of centre; the system's right end 16 px short of the card, or (too wide for
    // the free sky) centred in it.
    expect(at.x).toBeLessThanOrEqual(vp.w / 2 - SCENE.focusOffsetX * vp.w + 0.01);
    if (2 * reach <= free - SCENE.focusClearPx) {
      expect(at.x + reach).toBeLessThanOrEqual(free + 0.5);
      expect(at.x - reach).toBeGreaterThanOrEqual(SCENE.focusClearPx - 0.5);
    } else expect(at.x - reach - SCENE.focusClearPx).toBeCloseTo(free - (at.x + reach), 0);
    // The sample's system is wide enough at this size that the view had to move.
    expect(plain.az).not.toBeCloseTo(withCard.az, 2);
    goTo(`?company=${planet.id}`);
    settle();
    expect(calls.cameras.at(-1)!.az).toBeCloseTo(plain.az, 3);
  });

  it('on the strip there is no card beside the planet card', () => {
    const { calls, planet } = setup({ compact: true, w: 375, h: 308 });
    goTo(`?company=${planet.id}&coin=${planet.moons[0]!.mint}`);
    settle(2);
    expect(calls.cardLefts.every((v) => v === null)).toBe(true);
  });
});
