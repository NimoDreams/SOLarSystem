// The intro's last shot, 'reveal' (design 7.2, 7.3): the site's real drawing code, unchanged, fed with the sample the
// development server serves at /data/v1/, loaded through the site's own store exactly as the site loads it. The
// camera is scripted from Nvidia with Super Inu selected out to the landing view. Development only: the one file of
// web/intro/ that reaches the site's drawing code (web/test/dist.test.ts holds it so).
//
// It draws only what is in the data: if Super Inu is not a moon of Nvidia there, it stops with a message and draws
// nothing at all.

import { CONSTELLATIONS } from '../src/constellations/defs.js';
import { browserFetcher } from '../src/data/fetch.js';
import { createStore, type Data } from '../src/data/store.js';
import { createRenderer } from '../src/scene/render/renderer.js';
import { focusTarget, LANDING, turnDelta } from '../src/scene/sky/camera.js';
import { buildSky } from '../src/scene/sky/model.js';
import { viewportOf, wrapAz } from '../src/scene/sky/project.js';
import type { Camera, Selection, SkyModel, SkyRenderer, Viewport } from '../src/scene/types.js';
import { FEATURES } from '../src/state/scene.js';
import { LOOK } from './commercial.js';
import { FOLLOWED } from './pads.js';
import { FPS } from './timeline.js';

/** The layout the sky is drawn at, and the device pixel ratio that makes it 1920 x 1080. */
export const LAYOUT = { w: 1600, h: 900, dpr: 1.2 } as const;
/** Added to frame / FPS for the sky's clock: a fixed moment of the belts' and moons' turning, the same on every run. */
export const SKY_TIME_OFFSET_SEC = 600;
/** Through this fraction of 'reveal' Nvidia and Super Inu stay selected; after it nothing is. */
export const SELECTED_UNTIL_K = 0.35;
/** How long the sample may take to load before the page gives up. */
const LOAD_TIMEOUT_MS = 20_000;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smoothstep = (t: number): number => t * t * (3 - 2 * t);

/**
 * The camera of 'reveal' at k through the shot: k 0 is `focus` (Nvidia selected), k 1 is the landing view. Eased in and
 * out; azimuth the shorter way round, tilt straight, zoom evenly in its logarithm, so it never passes either end. A k
 * that is not a number is 0. Never NaN for a finite focus.
 */
export function cameraAt(k: number, focus: Camera): Camera {
  const t = Number.isFinite(k) ? clamp01(k) : 0;
  if (t <= 0) return { ...focus };
  if (t >= 1) return { ...LANDING };
  const e = smoothstep(t);
  const zoomFrom = Math.max(1, focus.zoom);
  return {
    az: wrapAz(focus.az + turnDelta(focus.az, LANDING.az) * e),
    tilt: focus.tilt + (LANDING.tilt - focus.tilt) * e,
    zoom: Math.exp(Math.log(zoomFrom) * (1 - e) + Math.log(LANDING.zoom) * e),
  };
}

/** Whether the followed coin is a moon of its planet in this model. */
export function followedIsMoon(model: SkyModel): boolean {
  const planet = model.planets.find((p) => p.id === FOLLOWED.planet);
  return planet !== undefined && planet.moons.some((m) => m.mint === FOLLOWED.mint);
}

/** The message the page stops with when the data does not have the followed coin as a moon of its planet. */
export const NOT_A_MOON = `${FOLLOWED.name} (${FOLLOWED.mint}) is not a moon of ${FOLLOWED.planet} in this data`;

/** The data the site would draw now: loaded by the site's store from the development server's /data/v1/. */
async function loadSample(): Promise<Data> {
  const store = createStore({
    fetcher: (url) => browserFetcher(url),
    base: '/data/v1/',
    now: () => Date.now(),
    sample: true,
    setTimer: ((fn: () => void, ms?: number) => setTimeout(fn, ms)) as typeof setTimeout,
    isHidden: () => false,
  });
  try {
    return await new Promise<Data>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The sample data did not load from /data/v1/')), LOAD_TIMEOUT_MS);
      // The store applies a meta and its files together: the first snapshot with companies is a whole one.
      const off = store.subscribe(() => {
        const d = store.get();
        if (d.meta === null || d.companies.length === 0) return;
        clearTimeout(timer);
        off();
        resolve(d);
      });
      store.start();
    });
  } finally {
    store.stop();
  }
}

/** The real sky of 'reveal', ready to draw. */
export interface RealSky {
  model: SkyModel;
  /** The camera at k 0: Nvidia selected, where the site's selection puts it, nudged to where the climb held its rocket. */
  focus: Camera;
  /** The renderer's stacked canvases, in their DOM order (under, the WebGL layer, over). */
  canvases: HTMLCanvasElement[];
  /** Draws frame `frame` (of the whole intro), k through 'reveal'. The canvases hold it until the task ends. */
  draw(frame: number, k: number): void;
  dispose(): void;
}

const SELECTED: Selection = { planet: FOLLOWED.planet, coin: FOLLOWED.mint, star: null, constellation: null, launchpad: null, hover: null };
const NOTHING: Selection = { planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null };

/**
 * Loads the sample, builds the sky as the site builds it, and makes the site's renderer in `host` at 1600 x 900,
 * drawn at 1.2. Throws NOT_A_MOON, drawing nothing, when the data does not have the followed coin as a moon.
 */
export async function createRealSky(host: HTMLElement): Promise<RealSky> {
  const data = await loadSample();
  const nowSec = data.meta?.generatedAt ?? 0;
  const model = buildSky({ companies: data.companies, moons: data.moons, nowSec, constellations: FEATURES.constellations ? CONSTELLATIONS : [] });
  if (!followedIsMoon(model)) throw new Error(NOT_A_MOON);
  const planet = model.planets.find((p) => p.id === FOLLOWED.planet)!;
  const vp = viewportOf(LAYOUT.w, LAYOUT.h) as Viewport;
  // The site's selection view of the planet (focusTarget at its own zoom), with the planet where the climb's camera
  // held the rocket rather than left of centre for a panel: the intro shows no panels.
  const focus = focusTarget(planet.place.dir, planet.place.radius, vp, 1, LOOK.w / 2 - LOOK.climb.anchor[0]);

  let lost = false;
  const renderer: SkyRenderer = createRenderer(host, {
    reducedMotion: false,
    onContextLost: () => {
      lost = true;
    },
  });
  renderer.setModel(model);
  renderer.setHighlight(null);
  renderer.setTurnHint(false);
  renderer.setCardLeft(null);
  renderer.resize(vp, LAYOUT.dpr);
  // The renderer waits for the site's faces before it measures labels; the page loaded them already, so this is one turn.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const canvases = [...host.querySelectorAll('canvas')];
  return {
    model,
    focus,
    canvases,
    draw(frame, k) {
      if (lost) throw new Error('The browser took the WebGL context away');
      renderer.setSelection(k <= SELECTED_UNTIL_K ? SELECTED : NOTHING);
      // Told as a zoom: the edge veil the site raises while a visitor turns the sky stays down for the scripted move.
      renderer.setCamera(cameraAt(k, focus), true);
      const t = frame / FPS + SKY_TIME_OFFSET_SEC;
      renderer.frame(t, t);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
