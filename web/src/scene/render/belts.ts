// The asteroid belts (visual direction 5.4): one set of points per planet, each point one memecoin. The vertex
// shader puts a piece on its tilted ellipse exactly as `piecePoint` and `pieceSpeed` of sky/belt.ts do, on its
// planet's own clock and turned by its stance (sky/stance.ts) as `piecePosition` is, so what is drawn is where the
// model says it is. Each belt is drawn in two halves, the far one before the globe and the near
// one after it, and its glowing pieces once more as the soft sprite.
import { BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector2, Vector3, Vector4, type IUniform, type Texture } from 'three';
import { SCENE } from '../legend.js';
import { PALETTE, rgb01 } from '../palette.js';
import type { SkyPlanet } from '../types.js';
import { ADDITIVE, LIGHT } from './stars.js';

/** A glowing piece's sprite is this many times its size. */
const GLOW_SIZE = 3.3;
const GLOW_ALPHA = 0.8;
/** The dust colour; its opacity is left out here, because the model carries it as the piece's alpha. */
const DUST = PALETTE['--dust'];

const VERTEX = /* glsl */ `
uniform vec2 uCentre; // the planet's centre, css px
uniform float uUnit; // css px per planet radius
uniform float uPx; // css px per reference px, for sizes
uniform float uDpr;
uniform vec4 uShape; // inner, outer (planet radii), squash, tilt (radians)
uniform vec2 uDrift; // rad/s at the inner edge, and the power it falls off with
uniform float uTime;
uniform vec2 uStance; // the planet's stance: its lag behind the scene's time (s), and its turn (radians)
uniform float uNear; // 1 draws the half in front of the planet, 0 the half behind it
uniform float uFade; // 1, or less under the veil another planet's selection lays on this one
uniform vec3 uDust;
uniform vec3 uAsteroid;
uniform vec3 uFresh;
attribute float aT;
attribute float aPhase;
attribute float aSize;
attribute float aAlpha;
attribute float aKind;
attribute float aGlow;
attribute float aLit; // 1, or SCENE.highlightDim when a launchpad is open and the piece is not one of its coins
varying vec3 vColour;

void main() {
  float rho = uShape.x + aT * (uShape.y - uShape.x);
  float angle = aPhase + uDrift.x * pow(rho / uShape.x, -uDrift.y) * (uTime - uStance.x) + uStance.y;
  float s = sin(angle);
  bool hide = (s > 0.0) != (uNear > 0.5);
#ifdef GLOW
  hide = hide || aGlow < 0.5;
#endif
  if (hide) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }
  float x0 = rho * cos(angle);
  float y0 = rho * s * uShape.z;
  float ct = cos(uShape.w);
  float st = sin(uShape.w);
  vec2 p = uCentre + vec2(x0 * ct - y0 * st, x0 * st + y0 * ct) * uUnit;
  gl_Position = projectionMatrix * vec4(p, 0.0, 1.0);
  float size = aSize * uPx * uDpr;
  vec3 colour = aKind < 0.5 ? uDust : (aKind < 1.5 ? uAsteroid : uFresh);
#ifdef GLOW
  gl_PointSize = max(size * ${GLOW_SIZE.toFixed(1)}, 2.0);
  vColour = colour * (aAlpha * ${GLOW_ALPHA.toFixed(2)});
#else
  // A piece smaller than a device pixel is one pixel, fainter by the area it would cover.
  gl_PointSize = max(size, 1.0);
  vColour = colour * (aAlpha * min(1.0, size * size));
#endif
  vColour *= uFade * aLit;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uSprite;
${LIGHT}
varying vec3 vColour;

void main() {
#ifdef GLOW
  gl_FragColor = light(vColour * texture2D(uSprite, gl_PointCoord).a);
#else
  gl_FragColor = light(vColour);
#endif
}
`;

const vec3 = (hex: string): Vector3 => new Vector3(...rgb01(hex));

export interface Belt {
  /** Far pieces, far glows, near pieces, near glows. */
  readonly objects: [Points, Points, Points, Points];
  /** Where the planet is: its centre and the size of one planet radius in css px, and css px per reference px. */
  place(x: number, y: number, unit: number, px: number): void;
  show(visible: boolean): void;
  /** How much of its light shows: 1, or less under a veil. */
  fade(k: number): void;
  /** The planet's stance (sky/stance.ts): its pieces are drawn at the scene time less `lag`, turned by `turn`. */
  stance(lag: number, turn: number): void;
  /**
   * The open launchpad's coins (null: none open): a piece whose mint is not among them is drawn at SCENE.highlightDim
   * of its brightness. Called when the highlight or the model changes, never per frame; the same answer uploads nothing.
   */
  light(mints: ReadonlySet<string> | null): void;
  dispose(): void;
}

export interface Belts {
  /** The belt of one planet, or null when it has no pieces. `order` is where its far half draws; the near half draws at `order + 3`. */
  make(p: SkyPlanet, order: number): Belt | null;
  setTime(timeSec: number): void;
  setDpr(dpr: number): void;
}

export function createBelts(sprite: Texture): Belts {
  // What every belt shares. A uniform is an object, so one object serves every material.
  const shared: Record<string, IUniform> = {
    uDpr: { value: 1 },
    uTime: { value: 0 },
    uDrift: { value: new Vector2(SCENE.driftInner, SCENE.driftPower) },
    uSprite: { value: sprite },
  };
  const pieceColours: Record<string, IUniform> = {
    uDust: { value: vec3(DUST) },
    uAsteroid: { value: vec3(PALETTE['--asteroid']) },
    uFresh: { value: vec3(PALETTE['--fresh-arrival']) },
  };
  const glowColours: Record<string, IUniform> = {
    uDust: { value: vec3(DUST) },
    uAsteroid: { value: vec3(PALETTE['--asteroid-glow']) },
    uFresh: { value: vec3(PALETTE['--gold-glow']) },
  };

  return {
    make(p, order) {
      const n = p.pieces.mints.length;
      if (n === 0) return null;
      const geometry = new BufferGeometry();
      geometry.setAttribute('aT', new BufferAttribute(p.pieces.t, 1));
      geometry.setAttribute('aPhase', new BufferAttribute(p.pieces.phase, 1));
      geometry.setAttribute('aSize', new BufferAttribute(p.pieces.size, 1));
      geometry.setAttribute('aAlpha', new BufferAttribute(p.pieces.alpha, 1));
      geometry.setAttribute('aKind', new BufferAttribute(p.pieces.kind, 1));
      geometry.setAttribute('aGlow', new BufferAttribute(p.pieces.glow, 1));
      // Every piece is one memecoin with its own mint (dust too), so each is lit or dimmed by its own mint.
      const lit = new Float32Array(n).fill(1);
      const litAttribute = new BufferAttribute(lit, 1);
      geometry.setAttribute('aLit', litAttribute);
      // No `position` attribute: the count is said outright.
      geometry.setDrawRange(0, n);

      const centre = new Vector2();
      const planet: Record<string, IUniform> = {
        uCentre: { value: centre },
        uUnit: { value: 1 },
        uPx: { value: 1 },
        uShape: { value: new Vector4(p.belt.inner, p.belt.outer, p.belt.squash, p.belt.tilt) },
        uFade: { value: 1 },
        uStance: { value: new Vector2() },
      };
      const anyGlow = p.pieces.glow.some((g) => g === 1);
      const points = (near: boolean, glow: boolean, at: number): Points => {
        const material = new ShaderMaterial({
          uniforms: { ...shared, ...planet, ...(glow ? glowColours : pieceColours), uNear: { value: near ? 1 : 0 } },
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          ...(glow ? { defines: { GLOW: '' } } : {}),
          ...ADDITIVE,
        });
        const o = new Points(geometry, material);
        o.frustumCulled = false;
        o.matrixAutoUpdate = false;
        o.renderOrder = at;
        o.visible = false;
        return o;
      };
      const objects: Belt['objects'] = [points(false, false, order), points(false, true, order + 1), points(true, false, order + 3), points(true, true, order + 4)];
      return {
        objects,
        place(x, y, unit, px) {
          centre.set(x, y);
          planet['uUnit']!.value = unit;
          planet['uPx']!.value = px;
        },
        fade(k) {
          planet['uFade']!.value = k;
        },
        stance(lag, turn) {
          (planet['uStance']!.value as Vector2).set(lag, turn);
        },
        light(mints) {
          let moved = false;
          // As the array stores it, so the same answer compares equal and uploads nothing.
          const dimmed = Math.fround(SCENE.highlightDim);
          for (let i = 0; i < n; i++) {
            const v = mints === null || mints.has(p.pieces.mints[i]!) ? 1 : dimmed;
            if (lit[i] === v) continue;
            lit[i] = v;
            moved = true;
          }
          if (moved) litAttribute.needsUpdate = true;
        },
        show(visible) {
          objects[0].visible = visible;
          objects[2].visible = visible;
          // A belt with no glowing piece never draws its glow passes.
          objects[1].visible = visible && anyGlow;
          objects[3].visible = visible && anyGlow;
        },
        dispose() {
          geometry.dispose();
          for (const o of objects) (o.material as ShaderMaterial).dispose();
        },
      };
    },
    setTime(timeSec) {
      shared['uTime']!.value = timeSec;
    },
    setDpr(dpr) {
      shared['uDpr']!.value = dpr;
    },
  };
}
