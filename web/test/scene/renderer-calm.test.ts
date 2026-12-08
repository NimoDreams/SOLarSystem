// The renderer's veil over the wide sky's edges while it turns (SCENE.calm). WebGL is not to be had here, so three's
// renderer is a stand-in that draws nothing, and every 2D canvas answers with a context that records its fills.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createController } from '../../src/scene/controller.js';
import { SCENE } from '../../src/scene/legend.js';
import { createRenderer } from '../../src/scene/render/renderer.js';
import type { Camera, SkyRenderer } from '../../src/scene/types.js';
import { model, planet } from './sky-fixtures.js';

vi.mock('three', async (importOriginal) => {
  const real = await importOriginal<typeof import('three')>();
  class WebGLRenderer {
    setClearColor(): void {}
    setPixelRatio(): void {}
    setSize(): void {}
    render(): void {}
    dispose(): void {}
    forceContextLoss(): void {}
  }
  return { ...real, WebGLRenderer };
});

/** A veil fill: a rect drawn with a radial gradient, with the alpha and transform at the call, and its gradient. */
interface Veil {
  alpha: number;
  transform: number[];
  rect: number[];
  gradient: { circles: number[]; stops: Array<[number, string]> };
}

let veils: Veil[] = [];
let gradients = 0;
/** clearRect calls: the over layer is cleared once for each frame drawn. */
let clears = 0;

/** True for the veil's gradient: centred on the origin, from SCENE.calm.inner to SCENE.calm.outer. */
const isVeil = (circles: number[]): boolean => [0, 0, SCENE.calm.inner, 0, 0, SCENE.calm.outer].every((x, i) => circles[i] === x);

/** A 2D context that records every fillRect made with the veil's gradient, and counts the veil gradients made. */
function recordingContext(): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: '', transform: [1, 0, 0, 1, 0, 0] };
  const saved: Array<Record<string, unknown>> = [];
  return new Proxy(state, {
    get(target, key) {
      if (key === 'canvas') return undefined;
      if (key === 'save') return () => saved.push({ ...state });
      if (key === 'restore') return () => Object.assign(state, saved.pop());
      if (key === 'setTransform') return (...m: number[]) => (state['transform'] = m);
      if (key === 'clearRect') return () => void (clears += 1);
      if (key === 'measureText') return (t: string) => ({ width: 7 * t.length });
      if (key === 'createRadialGradient')
        return (...circles: number[]) => {
          if (isVeil(circles)) gradients++;
          const g = { circles, stops: [] as Array<[number, string]>, addColorStop: (at: number, c: string) => g.stops.push([at, c]) };
          return g;
        };
      if (key === 'createLinearGradient' || key === 'createPattern') return () => ({ addColorStop: () => undefined });
      if (key === 'getImageData' || key === 'createImageData') return (_x: number, _y: number, w = 1, h = 1) => ({ data: new Uint8ClampedArray(4 * w * h), width: w, height: h });
      if (key === 'fillRect')
        return (...rect: number[]) => {
          const f = state['fillStyle'] as { circles?: number[] } | string;
          if (typeof f === 'object' && f !== null && 'circles' in f && isVeil(f.circles!)) {
            veils.push({ alpha: state['globalAlpha'] as number, transform: state['transform'] as number[], rect, gradient: f as Veil['gradient'] });
          }
        };
      if (key in target) return target[key as string];
      return () => undefined;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const VP = { w: 1600, h: 900, scale: 1 };
const FRAME = 1 / 60;

/** A renderer on a sky with one planet ahead, sized and given its model. */
function sky(o: { compact?: boolean; reducedMotion?: boolean } = {}): SkyRenderer {
  const host = document.createElement('div');
  const r = createRenderer(host, { reducedMotion: o.reducedMotion === true, compact: o.compact === true, onContextLost: () => undefined });
  r.resize(VP, 1);
  r.setModel(model([planet('a', { az: 0, el: 0 }, 12)]));
  return r;
}

/** Draws `n` frames, turning the camera by `degPerFrame` in azimuth each one, from `from` (scene and clock seconds). */
function turn(r: SkyRenderer, n: number, degPerFrame: number, from = 0): number {
  let t = from;
  let cam: Camera = { az: 0, tilt: 0, zoom: 1 };
  for (let i = 0; i < n; i++) {
    cam = { ...cam, az: i * degPerFrame };
    r.setCamera(cam);
    r.frame(t, t);
    t += FRAME;
  }
  return t;
}

describe('the veil over the edges while the sky turns', () => {
  beforeEach(() => {
    veils = [];
    gradients = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (kind === '2d' ? recordingContext() : null)) as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('is filled while the wide sky turns, in the paper colour from inner to outer, scaled to the half-width and half-height', () => {
    const r = sky();
    turn(r, 30, 1);
    expect(veils.length).toBeGreaterThan(0);
    const v = veils.at(-1)!;
    expect(v.gradient.circles).toEqual([0, 0, SCENE.calm.inner, 0, 0, SCENE.calm.outer]);
    expect(v.gradient.stops[0]![1]).toMatch(/,0\)$/);
    expect(v.gradient.stops[1]![1]).toMatch(new RegExp(`,${SCENE.calm.alpha}\\)$`));
    expect(v.alpha).toBeGreaterThan(0.99);
    expect(v.transform).toEqual([800, 0, 0, 450, 800, 450]);
    expect(v.rect).toEqual([-1, -1, 2, 2]);
    // One gradient, made once: a frame allocates none.
    expect(gradients).toBe(1);
    r.dispose();
  });

  it('fades away once the sky stops, and is not drawn below the bar', () => {
    const r = sky();
    let t = turn(r, 20, 1);
    const turning = veils.length;
    // Still: the same camera frame after frame, for two seconds.
    for (let i = 0; i < 120; i++, t += FRAME) r.frame(t, t);
    const fading = veils.slice(turning).map((v) => v.alpha);
    expect(fading.length).toBeGreaterThan(0);
    for (let i = 1; i < fading.length; i++) expect(fading[i]!).toBeLessThan(fading[i - 1]!);
    const after = veils.length;
    for (let i = 0; i < 60; i++, t += FRAME) r.frame(t, t);
    expect(veils.length).toBe(after);
    r.dispose();
  });

  it('is not drawn for a slow turn, under the bar', () => {
    const r = sky();
    turn(r, 60, 0.01);
    expect(veils).toEqual([]);
    r.dispose();
  });

  it('is never drawn on the compact strip', () => {
    const r = sky({ compact: true });
    turn(r, 20, 1);
    expect(veils).toEqual([]);
    expect(gradients).toBe(0);
    r.dispose();
  });

  it('is never drawn under reduced motion', () => {
    const r = sky({ reducedMotion: true });
    turn(r, 20, 1);
    expect(veils).toEqual([]);
    expect(gradients).toBe(0);
    r.dispose();
  });
});

describe('a selected planet held and turned (round-two design, 5)', () => {
  beforeEach(() => {
    clears = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (kind === '2d' ? recordingContext() : null)) as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('a turn, or the hint going, redraws though the scene clock stands still (as under reduced motion); nothing else does', () => {
    const host = document.createElement('div');
    const r = createRenderer(host, { reducedMotion: true, onContextLost: () => undefined });
    r.resize(VP, 1);
    r.setModel(model([planet('a', { az: 0, el: 0 }, 12, { moons: [] })]));
    const stance = { lag: 0, turn: 0 };
    r.setStances((id) => (id === 'a' ? stance : { lag: 0, turn: 0 }));
    r.setSelection({ planet: 'a', coin: null, star: null, constellation: null, launchpad: null, hover: null });
    r.setTurnHint(true);
    r.frame(5, 5);
    const drawn = clears;
    expect(drawn).toBeGreaterThan(0);
    r.frame(5, 5);
    expect(clears).toBe(drawn);
    stance.turn = 0.25;
    r.frame(5, 5);
    expect(clears).toBe(drawn + 1);
    r.frame(5, 5);
    expect(clears).toBe(drawn + 1);
    r.setTurnHint(false);
    r.frame(5, 5);
    expect(clears).toBe(drawn + 2);
    r.dispose();
  });
});

describe('the veil and a zoom on a selected planet (final review, issue 3)', () => {
  beforeEach(() => {
    veils = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (kind === '2d' ? recordingContext() : null)) as never);
  });
  afterEach(() => vi.restoreAllMocks());

  /** A renderer and a controller on one sky, a planet ahead and one far behind, fed as SkyView feeds them. */
  function both() {
    const r = createRenderer(document.createElement('div'), { reducedMotion: false, onContextLost: () => undefined });
    r.resize(VP, 1);
    const m = model([planet('near', { az: 40, el: 2 }, 30), planet('far', { az: -140, el: 4 }, 12)]);
    r.setModel(m);
    const c = createController({ reducedMotion: false });
    c.setSize(VP);
    c.offerModel(m, 0);
    let t = 0;
    /** Draws `n` frames, the controller's camera eased one frame each, after `before` (when given) on the first. */
    const frames = (n: number, before?: () => void): void => {
      for (let i = 0; i < n; i++, t += FRAME) {
        if (i === 0) before?.();
        c.tick(FRAME, t);
        const s = c.state();
        r.setCamera(s.camera, s.zooming);
        r.frame(t, t);
      }
    };
    return { r, c, frames };
  }

  it('zooming a focused planet in and out leaves the veil at 0; selecting the far planet still raises it', () => {
    const { r, c, frames } = both();
    frames(1, () => c.select({ company: 'near', coin: null }, { turn: true }));
    frames(600);
    expect(c.state().camera).toEqual(c.state().target);
    veils = [];
    // Three notches of the wheel at once, then most of the way back out, then plus to the most.
    frames(120, () => c.zoomBy(1.6));
    frames(120, () => c.zoomBy(0.7));
    frames(120, () => c.zoomBy(SCENE.selectZoomMax));
    expect(c.state().zoom!.extra).toBe(SCENE.selectZoomMax);
    expect(veils).toEqual([]);
    frames(60, () => c.select({ company: 'far', coin: null }, { turn: true }));
    expect(veils.length).toBeGreaterThan(0);
    expect(Math.max(...veils.map((v) => v.alpha))).toBeGreaterThan(0.5);
    r.dispose();
  });
});
