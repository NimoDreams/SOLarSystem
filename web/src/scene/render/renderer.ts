// The sky's renderer: three stacked canvases in one host (visual direction 5 and 9). Under: the paper and the
// graticule, 2D. Middle: stars, belts and globes, three.js, transparent, with no lights and no post-processing.
// Over: orbits, moons, labels and the frame, 2D. This file owns the canvases and the order of a frame; what each
// thing looks like is in the file named after it. three.js is imported here and in belts.ts and stars.ts only.
import { CanvasTexture, DoubleSide, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3, WebGLRenderer, type IUniform } from 'three';
import { SCENE } from '../legend.js';
import { PALETTE, rgb01 } from '../palette.js';
import { calmStep, turnedDeg } from '../sky/calm.js';
import { blendInto } from '../sky/glide.js';
import { planetOnScreen } from '../sky/project.js';
import { AT_REST, type Stance } from '../sky/stance.js';
import type { Camera, Dir, Highlight, RendererFactory, Selection, SkyModel, SkyPlanet, Viewport } from '../types.js';
import { createBelts, type Belt } from './belts.js';
import { coinOf, createEffects, landingOf, mayFly, startMove, type CoinNow, type PlanetNow } from './effects.js';
import { drawGlobe, globeExtent } from './globe.js';
import { createOverlay, VEIL, type Placed } from './overlay.js';
import { drawGraticule, drawPaper } from './paper.js';
import { ADDITIVE, createStars, LIGHT, OVER, softSprite } from './stars.js';

/** A globe's image has this many pixels for each one it covers at the landing zoom, so it stays sharp a little way in. */
const GLOBE_OVERSAMPLE = 2;
/** Globe images made ahead in one frame while planets glide (see prepareAhead). */
const GLOBES_AHEAD_PER_FRAME = 2;
/** The draw order: stars first, then five steps per planet (far belt, far glows, globe, near belt, near glows). */
const FIRST_PLANET_ORDER = 10;
const ORDER_STEP = 5;
/** Room kept below a planet for its label when judging whether it is on screen, in reference px. */
const LABEL_ROOM = 48;
/** How long the first labels wait for the page's faces before being drawn in whatever face there is. */
const FONT_WAIT_MS = 3000;
const FACES = ["16px 'Bodoni Moda'", "italic 12px 'Source Serif 4'"];

const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
// A surging planet's halo: the soft sprite in gold, added as light, pulsing (visual direction 5.2).
const HALO_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColour;
uniform float uPulse;
uniform float uFade;
varying vec2 vUv;
${LIGHT}
void main() {
  gl_FragColor = light(uColour * (texture2D(uMap, vUv).a * uPulse * uFade));
}
`;
/** The halo's brightness at the top of its pulse, and how far down the pulse takes it. */
const HALO_ALPHA = 0.55;
const HALO_DIP = 0.35;
// The image arrives with its colours already multiplied by their opacity.
const QUAD_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uFade;
varying vec2 vUv;
void main() {
  // Premultiplied: scaling every channel over the paper is the paper-coloured veil.
  gl_FragColor = texture2D(uMap, vUv) * uFade;
}
`;

/** One planet's drawables. */
interface Drawn {
  planet: SkyPlanet;
  belt: Belt | null;
  quad: Mesh<PlaneGeometry, ShaderMaterial>;
  /** The gold halo of a surging planet. */
  halo: Mesh<PlaneGeometry, ShaderMaterial> | null;
  /** From the centre to the globe image's edge, in reference px. */
  extent: number;
  /** From the centre to the furthest thing the planet draws, in reference px. */
  reach: number;
  /** Everything the globe's image depicts, as one string: while it is the same, the image is the same. */
  depicts: string;
  /** The image in use and what it was drawn for. */
  texture: CanvasTexture | null;
  look: string;
}

/** What a planet's globe image is drawn from (see drawGlobe): a new model with the same values keeps the image. */
function depiction(p: SkyPlanet): string {
  return [p.place.radius, p.body, p.dark, p.belt.tilt, ...p.rings.flatMap((r) => [r.colour, r.radius, r.width])].join('|');
}

/** Below this calm level the veil is not drawn. */
const CALM_SHOWN = 0.004;

/**
 * The veil at full strength, centred on the origin in units of the half-width and half-height: clear in the paper
 * colour out to SCENE.calm.inner, SCENE.calm.alpha opaque from SCENE.calm.outer.
 */
function calmGradient(ctx: CanvasRenderingContext2D): CanvasGradient {
  const { inner, outer, alpha } = SCENE.calm;
  const [r, g, b] = rgb01(PALETTE['--paper']).map((v) => Math.round(v * 255));
  const grad = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
  grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},${alpha})`);
  return grad;
}

function layer(host: HTMLElement, name: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = `sky-layer sky-${name}`;
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('no 2D canvas');
  return ctx;
}

function globeTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  // The canvas's first row is the top of the quad, whose y runs down the screen as css px do.
  texture.flipY = false;
  texture.premultiplyAlpha = true;
  // Once the image is on the graphics card the canvas it was drawn on is emptied: nothing reads it again (the
  // texture is never updated, and a lost context ends the scene), and its pixels would otherwise be held twice.
  texture.onUpdate = () => {
    canvas.width = 0;
    canvas.height = 0;
  };
  return texture;
}

export const createRenderer: RendererFactory = (host, o) => {
  const under = layer(host, 'under');
  const middle = layer(host, 'gl');
  const over = layer(host, 'over');
  const underCtx = context(under);
  const overCtx = context(over);

  let gl: WebGLRenderer;
  try {
    gl = new WebGLRenderer({ canvas: middle, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch (e) {
    for (const c of [under, middle, over]) c.remove();
    throw e;
  }
  gl.setClearColor(0x000000, 0);
  const onLost = (): void => o.onContextLost();
  middle.addEventListener('webglcontextlost', onLost);

  const scene = new Scene();
  scene.matrixAutoUpdate = false;
  // css pixels, y down: the same numbers the 2D layers use.
  const camera = new OrthographicCamera(0, 1, 0, 1, -1, 1);
  const sprite = softSprite();
  const stars = createStars(sprite, { twinkle: !o.reducedMotion });
  stars.objects[0].renderOrder = 0;
  stars.objects[1].renderOrder = 1;
  scene.add(...stars.objects);
  const belts = createBelts(sprite);
  const quadGeometry = new PlaneGeometry(1, 1);
  const overlay = createOverlay({ reducedMotion: o.reducedMotion, compact: o.compact === true });
  const effects = createEffects({ reducedMotion: o.reducedMotion });
  // The veil over the wide sky's edges while it turns (SCENE.calm): none on the strip, none under reduced motion.
  // Its gradient is made once, at full strength in units of the half-width and half-height; a frame scales it to the
  // view by the transform and to the calm level by globalAlpha, so drawing it allocates nothing.
  const calmVeil = o.compact === true || o.reducedMotion ? null : calmGradient(overCtx);
  /** How dim the edges are (0..1), and the camera and clock of the frame that last stepped it. */
  let calm = 0;
  let calmAz = 0;
  let calmTilt = 0;
  let calmAt = Number.NaN;
  /**
   * The camera is easing to a zoom, on the selected planet's focus or off it: the veil takes it as no turn, so it
   * falls and does not rise.
   */
  let zooming = false;
  // What every halo shares: the sprite, the gold, and the pulse, which stands still under reduced motion.
  const haloShared: Record<string, IUniform> = {
    uMap: { value: sprite },
    uColour: { value: new Vector3(...rgb01(PALETTE['--gold-glow'])) },
    uPulse: { value: HALO_ALPHA },
  };

  let model: SkyModel | null = null;
  /** The model drawn before this one: where a promoted coin's belt piece, or a demoted coin's moon, was. */
  let previous: SkyModel | null = null;
  let cam: Camera = { az: 0, tilt: 0, zoom: 1 };
  let selection: Selection = { planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null };
  /** The open launchpad's highlight (round-two design, 4), or null. */
  let highlight: Highlight | null = null;
  /** Where each planet's stance is read (round-two design, 5): at rest until it is given. */
  let stanceOf: (planetId: string) => Readonly<Stance> = () => AT_REST;
  /** Whether the selected planet shows its turn hint. */
  let hint = false;
  /** The selected planet's stance and the hint as last drawn: a turn under a still clock still redraws. */
  let drawnLag = 0;
  let drawnTurn = 0;
  let drawnHint = false;
  /** The memecoin card's left edge over the sky, or null (setCardLeft). */
  let cardLeft: number | null = null;
  let vp: Viewport | null = null;
  let dpr = 1;
  let drawn: Drawn[] = [];
  let placed: Placed = { x: new Float32Array(0), y: new Float32Array(0), px: new Float32Array(0), k: new Float32Array(0), seen: new Uint8Array(0) };
  /** Where each planet is drawn now (mid-glide, part of the way): azimuth, elevation and radius, in the model's order. */
  let now = { az: new Float64Array(0), el: new Float64Array(0), radius: new Float64Array(0) };
  /** A glide under way: each planet's place in the model it is going to (its own when it is not there), and how far. */
  let blend: { to: SkyModel; az: Float64Array; el: Float64Array; radius: Float64Array; k: number } | null = null;
  /** The model's planets by id. */
  let indexOf = new Map<string, number>();
  let paper: HTMLCanvasElement | null = null;
  /** The model, camera, size or selection changed since the last frame: places and the under layer are stale. */
  let changed = true;
  let lastTime = Number.NaN;
  let fonts = false;
  let disposed = false;

  // Canvas text falls back to a system face until the page's own faces are loaded: the first labels wait for them.
  let fontTimer: ReturnType<typeof setTimeout> | null = null;
  const fontsArrived = (): void => {
    if (fontTimer !== null) clearTimeout(fontTimer);
    fontTimer = null;
    if (disposed) return;
    fonts = true;
    overlay.fontsChanged();
    changed = true;
  };
  const faces = typeof document.fonts === 'undefined' ? null : document.fonts;
  if (faces === null) fontsArrived();
  else {
    fontTimer = setTimeout(fontsArrived, FONT_WAIT_MS);
    void Promise.all(FACES.map((f) => faces.load(f))).then(fontsArrived, fontsArrived);
    // A face that arrives later (after the wait, or one of another weight) changes the widths labels were measured at.
    faces.addEventListener('loadingdone', fontsArrived);
  }

  /** Takes the planets out of the scene. A globe image named in `keep` (by planet id) is left for its next owner. */
  function clearPlanets(keep: ReadonlyMap<string, Drawn> | null = null): void {
    for (const d of drawn) {
      scene.remove(d.quad);
      d.quad.material.dispose();
      if (d.halo !== null) {
        scene.remove(d.halo);
        d.halo.material.dispose();
      }
      if (keep?.get(d.planet.id) !== d) d.texture?.dispose();
      if (d.belt !== null) {
        scene.remove(...d.belt.objects);
        d.belt.dispose();
      }
    }
    drawn = [];
  }

  /** How a planet's globe image is to be drawn now: finer and stronger when selected, stronger when hovered. */
  function lookOf(p: SkyPlanet, view: Viewport) {
    const selected = selection.planet === p.id;
    const hovered = selection.hover?.kind === 'planet' && selection.hover.id === p.id;
    const zoom = selected ? Math.min(SCENE.focusZoomMax, SCENE.focusZoomRadius / p.place.radius) : 1;
    // Quarter steps, so dragging a window's edge does not redraw every globe at every pixel.
    const resolution = Math.ceil(view.scale * dpr * zoom * (selected ? 1.15 : GLOBE_OVERSAMPLE) * 4) / 4;
    const look = `${resolution}|${selected ? 'fine' : ''}|${selected || hovered ? 'lit' : ''}`;
    return { look, draw: () => globeTexture(drawGlobe(p, { resolution, zoom, fine: selected, lit: selected || hovered })) };
  }

  /** The globe image a planet needs now. */
  function dress(d: Drawn, view: Viewport): void {
    const { look, draw } = lookOf(d.planet, view);
    if (d.look === look && d.texture !== null) return;
    d.texture?.dispose();
    d.texture = draw();
    d.look = look;
    d.quad.material.uniforms['uMap']!.value = d.texture;
  }

  /**
   * Globe images made ahead for the model a glide is going to, by planet id, so its end does not redraw every globe
   * in one frame: a few each frame while it glides (those on screen), sent to the graphics card as they are made.
   * `setModel` takes the ones that still fit and releases the rest.
   */
  let ahead = new Map<string, { depicts: string; look: string; texture: CanvasTexture }>();
  function prepareAhead(view: Viewport): void {
    if (blend === null) return;
    let budget = GLOBES_AHEAD_PER_FRAME;
    for (const q of blend.to.planets) {
      if (budget === 0) return;
      const i = indexOf.get(q.id);
      if (i === undefined || placed.seen[i] !== 1) continue;
      const depicts = depiction(q);
      if (drawn[i]!.depicts === depicts || ahead.get(q.id)?.depicts === depicts) continue;
      const { look, draw } = lookOf(q, view);
      ahead.get(q.id)?.texture.dispose();
      const texture = draw();
      gl.initTexture(texture);
      ahead.set(q.id, { depicts, look, texture });
      budget -= 1;
    }
  }

  // Scratch for placing, so a frame allocates nothing of its own.
  const dir: Dir = { az: 0, el: 0 };
  const mid = { az: 0, el: 0, radius: 0 };
  const fromPlace = { dir: { az: 0, el: 0 }, radius: 0, slot: 0 };
  const toPlace = { dir: { az: 0, el: 0 }, radius: 0, slot: 0 };

  /** Where every planet is on screen, and which are worth drawing. Mid-glide each is part of the way, scaled. */
  function place(m: SkyModel, view: Viewport): void {
    for (let i = 0; i < drawn.length; i++) {
      const d = drawn[i]!;
      const p = m.planets[i]!;
      let radius = p.place.radius;
      dir.az = p.place.dir.az;
      dir.el = p.place.dir.el;
      if (blend !== null) {
        fromPlace.dir.az = p.place.dir.az;
        fromPlace.dir.el = p.place.dir.el;
        fromPlace.radius = p.place.radius;
        toPlace.dir.az = blend.az[i]!;
        toPlace.dir.el = blend.el[i]!;
        toPlace.radius = blend.radius[i]!;
        blendInto(mid, fromPlace, toPlace, blend.k);
        dir.az = mid.az;
        dir.el = mid.el;
        radius = mid.radius;
      }
      now.az[i] = dir.az;
      now.el[i] = dir.el;
      now.radius[i] = radius;
      const scale = p.place.radius > 0 ? radius / p.place.radius : 1;
      placed.k[i] = scale;
      const at = planetOnScreen(dir, cam, view);
      let seen = false;
      if (at !== null) {
        const px = at.px;
        const reach = d.reach * px * scale;
        seen = at.x + reach > 0 && at.x - reach < view.w && at.y + reach + LABEL_ROOM * px > 0 && at.y - reach < view.h;
        placed.x[i] = at.x;
        placed.y[i] = at.y;
        placed.px[i] = px;
      }
      placed.seen[i] = seen ? 1 : 0;
      d.quad.visible = seen;
      if (d.halo !== null) d.halo.visible = seen;
      d.belt?.show(seen);
      if (!seen) continue;
      // With a planet selected, every other planet lies under a paper-coloured veil (visual direction 6.1). With a
      // launchpad open, a planet with none of its coins is dimmed toward the paper too, globe, ring and halo; its belt
      // is dimmed piece by piece (Belt.light), so a coin of the launchpad's stays bright wherever it is.
      const fade = selection.planet !== null && selection.planet !== d.planet.id ? 1 - VEIL : 1;
      const dim = highlight !== null && !highlight.counts.has(d.planet.id) ? SCENE.highlightDim : 1;
      d.quad.material.uniforms['uFade']!.value = fade * dim;
      d.belt?.fade(fade);
      const px = placed.px[i]!;
      dress(d, view);
      const side = 2 * d.extent * px * scale;
      d.quad.position.set(placed.x[i]!, placed.y[i]!, 0);
      d.quad.scale.set(side, side, 1);
      d.quad.updateMatrix();
      d.belt?.place(placed.x[i]!, placed.y[i]!, p.place.radius * px * scale, px);
      if (d.halo !== null) {
        d.halo.material.uniforms['uFade']!.value = fade * dim;
        const halo = 2 * SCENE.haloRadius * p.place.radius * px * scale;
        d.halo.position.set(placed.x[i]!, placed.y[i]!, 0);
        d.halo.scale.set(halo, halo, 1);
        d.halo.updateMatrix();
      }
    }
  }

  /** Where a planet is drawn now, for the flights: false when it is not in the model. */
  const planetNow = (id: string, out: PlanetNow): boolean => {
    const i = indexOf.get(id);
    if (i === undefined || model === null) return false;
    out.az = now.az[i]!;
    out.el = now.el[i]!;
    out.radius = now.radius[i]!;
    out.belt = model.planets[i]!.belt;
    const st = stanceOf(id);
    out.lag = st.lag;
    out.turn = st.turn;
    return true;
  };

  /** Whether planet `i` of the model is in view now (at its place in the model: mid-glide, near enough). */
  function inView(i: number, view: Viewport): boolean {
    const at = planetOnScreen(model!.planets[i]!.place.dir, cam, view);
    if (at === null) return false;
    const reach = drawn[i]!.reach * at.px;
    return at.x + reach > 0 && at.x - reach < view.w && at.y + reach > 0 && at.y - reach < view.h;
  }

  /** A coin as the model drawn now has it, for promotions and demotions. */
  const coinNow = (companyId: string, mint: string, out: CoinNow, hint: number): 'piece' | 'moon' | null => {
    const i = indexOf.get(companyId);
    return i === undefined || model === null ? null : coinOf(model.planets[i]!, mint, out, hint);
  };

  function setModel(m: SkyModel): void {
    // A planet that looks the same in the new model keeps its globe image: a poll that moves only belts and
    // moons draws and uploads no globe. Images of planets that left or changed are released.
    const kept = new Map<string, Drawn>();
    const next = new Map(m.planets.map((p) => [p.id, depiction(p)]));
    for (const d of drawn) if (d.texture !== null && next.get(d.planet.id) === d.depicts) kept.set(d.planet.id, d);
    clearPlanets(kept);
    const images = new Map<string, { texture: CanvasTexture | null; look: string }>(kept);
    // Images made ahead during a glide stand in for the ones they were made for; any other is released.
    for (const [id, a] of ahead) {
      if (!images.has(id) && next.get(id) === a.depicts) images.set(id, a);
      else a.texture.dispose();
    }
    ahead = new Map();
    if (m !== model) previous = model;
    model = m;
    blend = null;
    stars.setModel(m.stars);
    drawn = m.planets.map((planet, i) => {
      const order = FIRST_PLANET_ORDER + ORDER_STEP * i;
      const before = images.get(planet.id);
      const belt = belts.make(planet, order);
      belt?.light(highlight?.mints ?? null);
      const quad = new Mesh(quadGeometry, new ShaderMaterial({ uniforms: { uMap: { value: before?.texture ?? null }, uFade: { value: 1 } }, vertexShader: QUAD_VERTEX, fragmentShader: QUAD_FRAGMENT, side: DoubleSide, ...OVER }));
      quad.renderOrder = order + 2;
      quad.matrixAutoUpdate = false;
      quad.frustumCulled = false;
      quad.visible = false;
      scene.add(quad);
      let halo: Drawn['halo'] = null;
      if (planet.surging) {
        halo = new Mesh(quadGeometry, new ShaderMaterial({ uniforms: { ...haloShared, uFade: { value: 1 } }, vertexShader: QUAD_VERTEX, fragmentShader: HALO_FRAGMENT, side: DoubleSide, ...ADDITIVE }));
        // Under everything the planet draws, over the planets drawn before it.
        halo.renderOrder = order - 0.5;
        halo.matrixAutoUpdate = false;
        halo.frustumCulled = false;
        halo.visible = false;
        scene.add(halo);
      }
      if (belt !== null) scene.add(...belt.objects);
      const extent = globeExtent(planet);
      const lastMoon = planet.moons.at(-1);
      const moonReach = lastMoon === undefined ? 0 : lastMoon.orbit * planet.place.radius + planet.place.radius * SCENE.moonRadiusShare + 4;
      const haloReach = planet.surging ? SCENE.haloRadius * planet.place.radius : 0;
      return { planet, belt, quad, halo, extent, reach: Math.max(extent, planet.belt.outer * planet.place.radius + 8, moonReach, haloReach), depicts: next.get(planet.id)!, texture: before?.texture ?? null, look: before?.look ?? '' };
    });
    const n = m.planets.length;
    placed = { x: new Float32Array(n), y: new Float32Array(n), px: new Float32Array(n), k: new Float32Array(n).fill(1), seen: new Uint8Array(n) };
    now = { az: new Float64Array(n), el: new Float64Array(n), radius: new Float64Array(n) };
    indexOf = new Map(m.planets.map((p, i) => [p.id, i]));
    changed = true;
  }

  return {
    setModel,
    setLayoutBlend(from, to, k) {
      if (from !== model) setModel(from);
      const m = model!;
      if (blend === null || blend.to !== to) {
        const n = m.planets.length;
        const there = new Map(to.planets.map((p) => [p.id, p.place]));
        const b = { to, az: new Float64Array(n), el: new Float64Array(n), radius: new Float64Array(n), k: 0 };
        m.planets.forEach((p, i) => {
          const q = there.get(p.id) ?? p.place;
          b.az[i] = q.dir.az;
          b.el[i] = q.dir.el;
          b.radius[i] = q.radius;
        });
        blend = b;
        changed = true;
      }
      const kk = Number.isFinite(k) ? Math.min(1, Math.max(0, k)) : 1;
      if (kk !== blend.k) {
        blend.k = kk;
        changed = true;
      }
    },
    play(e, clockSec) {
      changed = true;
      if (model === null) return;
      if (e.kind === 'promoted' || e.kind === 'demoted') {
        // Only for a planet in view now, from where the coin was: the model drawn now when it still has it so (the
        // event came before the data that shows it), otherwise the model before. Found in neither, it is not shown:
        // no position is invented. The selected planet's own goes first.
        const i = indexOf.get(e.companyId);
        if (i === undefined || vp === null) return;
        startMove(effects, e, [model, previous], { shown: inView(i, vp), priority: selection.planet === e.companyId }, clockSec);
        return;
      }
      if (e.kind !== 'launch') return;
      const i = indexOf.get(e.companyId);
      if (i === undefined) return;
      const p = model.planets[i]!;
      const factory = e.factory === null ? undefined : model.factories.find((f) => f.dex === e.factory);
      const flies = e.flight && mayFly(e.factory, factory !== undefined, o.reducedMotion, effects.flying(clockSec));
      effects.launch({ companyId: p.id, from: flies ? factory!.dir : null, landing: landingOf(p.pieces, e.mint), mint: e.mint, belt: p.belt }, clockSec);
    },
    setCamera(c, zoom = false) {
      zooming = zoom;
      if (c.az === cam.az && c.tilt === cam.tilt && c.zoom === cam.zoom) return;
      cam = { az: c.az, tilt: c.tilt, zoom: c.zoom };
      changed = true;
    },
    setSelection(s) {
      selection = { planet: s.planet, coin: s.coin, star: s.star, constellation: s.constellation, launchpad: s.launchpad, hover: s.hover };
      changed = true;
    },
    setStances(of) {
      stanceOf = of;
      changed = true;
    },
    setTurnHint(on) {
      hint = on;
    },
    setCardLeft(px) {
      const next = px !== null && Number.isFinite(px) ? px : null;
      if (next === cardLeft) return;
      cardLeft = next;
      // The hint's words are placed again.
      changed = true;
    },
    names() {
      return overlay.names();
    },
    setHighlight(h) {
      if (h === highlight) return;
      highlight = h;
      // Prepared here, once: the belts' pieces are lit or dimmed now, and a frame only reads what is set.
      for (const d of drawn) d.belt?.light(h?.mints ?? null);
      changed = true;
    },
    resize(view, ratio) {
      if (vp !== null && vp.w === view.w && vp.h === view.h && dpr === ratio) return;
      vp = { w: view.w, h: view.h, scale: view.scale };
      dpr = ratio;
      for (const c of [under, over]) {
        c.width = Math.max(1, Math.round(view.w * dpr));
        c.height = Math.max(1, Math.round(view.h * dpr));
      }
      gl.setPixelRatio(dpr);
      // The canvases are sized by the stylesheet: three.js sets no style.
      gl.setSize(view.w, view.h, false);
      camera.right = view.w;
      camera.bottom = view.h;
      camera.updateProjectionMatrix();
      belts.setDpr(dpr);
      paper = drawPaper(view, dpr);
      changed = true;
    },
    frame(timeSec, clockSec) {
      if (disposed || model === null || vp === null || paper === null) return;
      // The selected planet is the one held and turned: a turn redraws even while the scene's clock stands still.
      const held = selection.planet === null ? AT_REST : stanceOf(selection.planet);
      const same = held.lag === drawnLag && held.turn === drawnTurn && hint === drawnHint;
      if (!changed && same && timeSec === lastTime && !effects.busy() && calm <= CALM_SHOWN) return;
      if (changed) {
        place(model, vp);
        prepareAhead(vp);
        stars.setView(cam, vp, dpr);
        underCtx.setTransform(1, 0, 0, 1, 0, 0);
        underCtx.drawImage(paper, 0, 0);
        underCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawGraticule(underCtx, cam, vp);
      }
      stars.setTime(timeSec);
      belts.setTime(timeSec);
      // Each belt on its planet's own clock and turn (a planet held, or let go from where it stood).
      for (const d of drawn) {
        if (d.belt === null) continue;
        const st = stanceOf(d.planet.id);
        d.belt.stance(st.lag, st.turn);
      }
      // The halo breathes on the scene's clock, so it stands still under reduced motion.
      haloShared['uPulse']!.value = HALO_ALPHA * (1 - HALO_DIP * (0.5 - 0.5 * Math.cos((2 * Math.PI * timeSec) / SCENE.haloPulseSec)));
      gl.render(scene, camera);

      overCtx.setTransform(1, 0, 0, 1, 0, 0);
      overCtx.clearRect(0, 0, over.width, over.height);
      overCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      overlay.draw(overCtx, { model, placed, cam, vp, selection, timeSec, fonts, changed, highlight, turnHint: hint, cardLeft, stance: stanceOf });
      effects.draw({ ctx: overCtx, cam, vp, timeSec, clockSec, planet: planetNow, coin: coinNow });
      if (calmVeil !== null) {
        // The first frame has no turn to measure: calmStep keeps the level for its NaN.
        calm = calmStep(calm, zooming ? 0 : turnedDeg(calmAz, calmTilt, cam.az, cam.tilt), clockSec - calmAt);
        calmAz = cam.az;
        calmTilt = cam.tilt;
        calmAt = clockSec;
        if (calm > CALM_SHOWN) {
          overCtx.save();
          overCtx.setTransform((dpr * vp.w) / 2, 0, 0, (dpr * vp.h) / 2, (dpr * vp.w) / 2, (dpr * vp.h) / 2);
          overCtx.globalAlpha = calm;
          overCtx.fillStyle = calmVeil;
          overCtx.fillRect(-1, -1, 2, 2);
          overCtx.restore();
        }
      }
      changed = false;
      lastTime = timeSec;
      drawnLag = held.lag;
      drawnTurn = held.turn;
      drawnHint = hint;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (fontTimer !== null) clearTimeout(fontTimer);
      faces?.removeEventListener('loadingdone', fontsArrived);
      middle.removeEventListener('webglcontextlost', onLost);
      clearPlanets();
      previous = null;
      for (const a of ahead.values()) a.texture.dispose();
      ahead.clear();
      scene.remove(...stars.objects);
      stars.dispose();
      quadGeometry.dispose();
      sprite.dispose();
      gl.dispose();
      // The context is given back now rather than whenever the canvas is collected.
      gl.forceContextLoss();
      for (const c of [under, middle, over]) c.remove();
    },
  };
};
