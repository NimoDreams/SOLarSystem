import { useEffect, useMemo, useRef, type JSX } from 'react';
import { useData } from '../data/store.js';
import { count } from '../format.js';
import { focusTarget } from './sky/camera.js';
import { buildSky } from './sky/model.js';
import { viewportOf } from './sky/project.js';
import type { Camera, RendererFactory, Selection, SkyModel, SkyRenderer, Viewport } from './types.js';
import './scene.css';

/** Never more device pixels per css pixel than this: a sharper canvas costs more than it shows. */
const MAX_DPR = 2;
const LANDING: Camera = { az: 0, tilt: 0, zoom: 1 };
const NOTHING: Selection = { planet: null, coin: null, star: null, hover: null };
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

// Always called through the window, never stored unbound (a browser refuses matchMedia without its `this`).
const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_MOTION).matches;

const pixelRatio = (): number => {
  const dpr = window.devicePixelRatio;
  return Number.isFinite(dpr) && dpr > 0 ? Math.min(MAX_DPR, Math.max(1, dpr)) : 1;
};

const plural = (n: number, one: string): string => `${count(n)} ${one}${n === 1 ? '' : 's'}`;

/**
 * Where a dev build looks, from the query string: `az`, `tilt`, `zoom`, `hover=<company id>` to draw a planet
 * as under the pointer, or `planet=<company id>` to look at one as if it were selected. The sky cannot be turned by hand until plan 4, task 4, which replaces this.
 */
function devLook(model: SkyModel, vp: Viewport | null): { camera: Camera; selection: Selection } {
  if (!import.meta.env.DEV) return { camera: LANDING, selection: NOTHING };
  const q = new URLSearchParams(window.location.search);
  const num = (key: string, fallback: number): number => {
    const v = Number(q.get(key) ?? '');
    return q.get(key) !== null && Number.isFinite(v) ? v : fallback;
  };
  const camera: Camera = { az: num('az', 0), tilt: Math.max(-30, Math.min(30, num('tilt', 0))), zoom: Math.max(1, num('zoom', 1)) };
  const planet = model.planets.find((p) => p.id === q.get('planet'));
  const hovered = model.planets.find((p) => p.id === q.get('hover'));
  if (planet === undefined) return { camera, selection: hovered === undefined ? NOTHING : { ...NOTHING, hover: { kind: 'planet', id: hovered.id } } };
  const focused = vp === null ? { ...camera, az: planet.place.dir.az } : focusTarget(planet.place.dir, planet.place.radius, vp);
  return { camera: focused, selection: { ...NOTHING, planet: planet.id } };
}

/** The renderer of this build, fetched when a sky is first shown: three.js is in its chunk and nowhere else. */
const loadRenderer = (): Promise<RendererFactory> => import('./render/renderer.js').then((m) => m.createRenderer);

/**
 * The sky: a host element the renderer draws into. It hands the renderer the model built from the data, the camera,
 * the selection and the host's size, and runs the frame loop, which rests while the page is hidden or the host has
 * no size. The picture is described by its label; the tables hold everything in it as text.
 */
export function SkyView(p: { createRenderer?: RendererFactory }): JSX.Element {
  const { companies, moons, meta } = useData();
  // The data's own time, so the same files give the same picture; read only when the arrays change.
  const generatedAt = meta?.generatedAt ?? null;
  const at = useRef(generatedAt);
  at.current = generatedAt;
  const model = useMemo(() => buildSky({ companies, moons, nowSec: at.current ?? Math.floor(Date.now() / 1000) }), [companies, moons]);

  const host = useRef<HTMLDivElement>(null);
  const live = useRef<{ renderer: SkyRenderer | null; vp: Viewport | null; model: SkyModel; look(): void }>({ renderer: null, vp: null, model, look: () => {} });
  const { createRenderer } = p;

  useEffect(() => {
    const el = host.current;
    if (el === null) return;
    const state = live.current;
    const still = reducedMotion();
    let gone = false;
    let lost = false;
    let request = 0;
    // The scene's clock: seconds of frames drawn. It stands still while nothing is drawn, and under reduced motion.
    let sceneSec = 0;
    let lastMs: number | null = null;

    const drawing = (): boolean => !gone && !lost && state.renderer !== null && state.vp !== null && !document.hidden;
    const frame = (ms: number): void => {
      request = 0;
      if (!drawing()) return;
      // A long gap (a throttled tab, a breakpoint) moves the scene by one frame's worth, not by the gap.
      if (lastMs !== null && !still) sceneSec += Math.min(0.1, Math.max(0, (ms - lastMs) / 1000));
      lastMs = ms;
      state.renderer!.frame(sceneSec);
      request = requestAnimationFrame(frame);
    };
    /** Starts the loop when there is something to draw and stops it when there is not. */
    const sync = (): void => {
      if (drawing()) {
        if (request === 0) {
          lastMs = null;
          request = requestAnimationFrame(frame);
        }
      } else if (request !== 0) {
        cancelAnimationFrame(request);
        request = 0;
      }
    };

    state.look = () => {
      if (state.renderer === null) return;
      const look = devLook(state.model, state.vp);
      state.renderer.setCamera(look.camera);
      state.renderer.setSelection(look.selection);
    };
    const size = (w: number, h: number): void => {
      if (gone) return;
      state.vp = viewportOf(w, h);
      if (state.vp !== null && state.renderer !== null) {
        state.renderer.resize(state.vp, pixelRatio());
        state.look();
      }
      sync();
    };
    const start = (make: RendererFactory): void => {
      if (gone) return;
      try {
        state.renderer = make(el, {
          reducedMotion: still,
          onContextLost: () => {
            lost = true;
            sync();
          },
        });
      } catch {
        // No WebGL after all: nothing is drawn, and the page around the sky stays usable.
        lost = true;
        return;
      }
      state.renderer.setModel(state.model);
      if (state.vp !== null) state.renderer.resize(state.vp, pixelRatio());
      state.look();
      sync();
    };

    if (createRenderer !== undefined) start(createRenderer);
    else void loadRenderer().then(start, () => void (lost = true));

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'undefined') {
      const box = el.getBoundingClientRect();
      size(box.width, box.height);
    } else {
      observer = new ResizeObserver((entries) => {
        const box = entries.at(-1)?.contentRect;
        if (box !== undefined) size(box.width, box.height);
      });
      observer.observe(el);
    }
    document.addEventListener('visibilitychange', sync);

    return () => {
      gone = true;
      sync();
      document.removeEventListener('visibilitychange', sync);
      observer?.disconnect();
      state.renderer?.dispose();
      state.renderer = null;
      state.vp = null;
      state.look = () => {};
    };
  }, [createRenderer]);

  // A new model reaches a renderer that already exists; one made later takes the current model itself.
  useEffect(() => {
    const state = live.current;
    if (state.model === model) return;
    state.model = model;
    state.renderer?.setModel(model);
    state.look();
  }, [model]);

  const label = `The sky: ${plural(model.planets.length, 'planet')}, ${plural(model.stars.length, 'star')}. The tables hold the same data.`;
  return <div ref={host} className="sky" role="img" aria-label={label} />;
}
