// The sky's renderer: three stacked canvases in one host (visual direction 5 and 9). Under: the paper and the
// graticule, 2D. Middle: stars, belts and globes, three.js, transparent, with no lights and no post-processing.
// Over: orbits, moons, labels and the frame, 2D. This file owns the canvases and the order of a frame; what each
// thing looks like is in the file named after it. three.js is imported here and in belts.ts and stars.ts only.
import { CanvasTexture, DoubleSide, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderer } from 'three';
import { SCENE } from '../legend.js';
import { planetOnScreen } from '../sky/project.js';
import type { Camera, RendererFactory, Selection, SkyModel, SkyPlanet, Viewport } from '../types.js';
import { createBelts, type Belt } from './belts.js';
import { drawGlobe, globeExtent } from './globe.js';
import { createOverlay, VEIL, type Placed } from './overlay.js';
import { drawGraticule, drawPaper } from './paper.js';
import { createStars, OVER, softSprite } from './stars.js';

/** A globe's image has this many pixels for each one it covers at the landing zoom, so it stays sharp a little way in. */
const GLOBE_OVERSAMPLE = 2;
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
  const overlay = createOverlay();

  let model: SkyModel | null = null;
  let cam: Camera = { az: 0, tilt: 0, zoom: 1 };
  let selection: Selection = { planet: null, coin: null, star: null, hover: null };
  let vp: Viewport | null = null;
  let dpr = 1;
  let drawn: Drawn[] = [];
  let placed: Placed = { x: new Float32Array(0), y: new Float32Array(0), px: new Float32Array(0), seen: new Uint8Array(0) };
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
      if (keep?.get(d.planet.id) !== d) d.texture?.dispose();
      if (d.belt !== null) {
        scene.remove(...d.belt.objects);
        d.belt.dispose();
      }
    }
    drawn = [];
  }

  /** The globe image a planet needs now: finer and stronger when selected, stronger when hovered. */
  function dress(d: Drawn, view: Viewport): void {
    const p = d.planet;
    const selected = selection.planet === p.id;
    const hovered = selection.hover?.kind === 'planet' && selection.hover.id === p.id;
    const zoom = selected ? Math.min(SCENE.focusZoomMax, SCENE.focusZoomRadius / p.place.radius) : 1;
    // Quarter steps, so dragging a window's edge does not redraw every globe at every pixel.
    const resolution = Math.ceil(view.scale * dpr * zoom * (selected ? 1.15 : GLOBE_OVERSAMPLE) * 4) / 4;
    const look = `${resolution}|${selected ? 'fine' : ''}|${selected || hovered ? 'lit' : ''}`;
    if (d.look === look && d.texture !== null) return;
    d.texture?.dispose();
    d.texture = globeTexture(drawGlobe(p, { resolution, zoom, fine: selected, lit: selected || hovered }));
    d.look = look;
    d.quad.material.uniforms['uMap']!.value = d.texture;
  }

  /** Where every planet is on screen, and which are worth drawing. */
  function place(m: SkyModel, view: Viewport): void {
    for (let i = 0; i < drawn.length; i++) {
      const d = drawn[i]!;
      const at = planetOnScreen(m.planets[i]!.place.dir, cam, view);
      let seen = false;
      if (at !== null) {
        const px = at.px;
        const reach = d.reach * px;
        seen = at.x + reach > 0 && at.x - reach < view.w && at.y + reach + LABEL_ROOM * px > 0 && at.y - reach < view.h;
        placed.x[i] = at.x;
        placed.y[i] = at.y;
        placed.px[i] = px;
      }
      placed.seen[i] = seen ? 1 : 0;
      d.quad.visible = seen;
      d.belt?.show(seen);
      if (!seen) continue;
      // With a planet selected, every other planet lies under a paper-coloured veil (visual direction 6.1).
      const fade = selection.planet !== null && selection.planet !== d.planet.id ? 1 - VEIL : 1;
      d.quad.material.uniforms['uFade']!.value = fade;
      d.belt?.fade(fade);
      const px = placed.px[i]!;
      dress(d, view);
      const side = 2 * d.extent * px;
      d.quad.position.set(placed.x[i]!, placed.y[i]!, 0);
      d.quad.scale.set(side, side, 1);
      d.quad.updateMatrix();
      d.belt?.place(placed.x[i]!, placed.y[i]!, d.planet.place.radius * px, px);
    }
  }

  return {
    setModel(m) {
      // A planet that looks the same in the new model keeps its globe image: a poll that moves only belts and
      // moons draws and uploads no globe. Images of planets that left or changed are released.
      const kept = new Map<string, Drawn>();
      const next = new Map(m.planets.map((p) => [p.id, depiction(p)]));
      for (const d of drawn) if (d.texture !== null && next.get(d.planet.id) === d.depicts) kept.set(d.planet.id, d);
      clearPlanets(kept);
      model = m;
      stars.setModel(m.stars);
      drawn = m.planets.map((planet, i) => {
        const order = FIRST_PLANET_ORDER + ORDER_STEP * i;
        const before = kept.get(planet.id);
        const belt = belts.make(planet, order);
        const quad = new Mesh(quadGeometry, new ShaderMaterial({ uniforms: { uMap: { value: before?.texture ?? null }, uFade: { value: 1 } }, vertexShader: QUAD_VERTEX, fragmentShader: QUAD_FRAGMENT, side: DoubleSide, ...OVER }));
        quad.renderOrder = order + 2;
        quad.matrixAutoUpdate = false;
        quad.frustumCulled = false;
        quad.visible = false;
        scene.add(quad);
        if (belt !== null) scene.add(...belt.objects);
        const extent = globeExtent(planet);
        const lastMoon = planet.moons.at(-1);
        const moonReach = lastMoon === undefined ? 0 : lastMoon.orbit * planet.place.radius + planet.place.radius * SCENE.moonRadiusShare + 4;
        return { planet, belt, quad, extent, reach: Math.max(extent, planet.belt.outer * planet.place.radius + 8, moonReach), depicts: next.get(planet.id)!, texture: before?.texture ?? null, look: before?.look ?? '' };
      });
      const n = m.planets.length;
      placed = { x: new Float32Array(n), y: new Float32Array(n), px: new Float32Array(n), seen: new Uint8Array(n) };
      changed = true;
    },
    setCamera(c) {
      if (c.az === cam.az && c.tilt === cam.tilt && c.zoom === cam.zoom) return;
      cam = { az: c.az, tilt: c.tilt, zoom: c.zoom };
      changed = true;
    },
    setSelection(s) {
      selection = { planet: s.planet, coin: s.coin, star: s.star, hover: s.hover };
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
    frame(timeSec) {
      if (disposed || model === null || vp === null || paper === null) return;
      if (!changed && timeSec === lastTime) return;
      if (changed) {
        place(model, vp);
        stars.setView(cam, vp, dpr);
        underCtx.setTransform(1, 0, 0, 1, 0, 0);
        underCtx.drawImage(paper, 0, 0);
        underCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawGraticule(underCtx, cam, vp);
      }
      stars.setTime(timeSec);
      belts.setTime(timeSec);
      gl.render(scene, camera);

      overCtx.setTransform(1, 0, 0, 1, 0, 0);
      overCtx.clearRect(0, 0, over.width, over.height);
      overCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      overlay.draw(overCtx, { model, placed, cam, vp, selection, timeSec, fonts, changed });
      changed = false;
      lastTime = timeSec;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (fontTimer !== null) clearTimeout(fontTimer);
      faces?.removeEventListener('loadingdone', fontsArrived);
      middle.removeEventListener('webglcontextlost', onLost);
      clearPlanets();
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
