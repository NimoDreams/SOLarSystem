// The stars (visual direction 5.6): every star is one point, placed by the vertex shader from its direction, drawn
// once as a soft glow in its issuer's colour and once as a small core. Also the two things every glow in the scene
// shares: the soft sprite and the blend that adds light to the paper beneath.
import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CustomBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
  type IUniform,
  type Texture,
} from 'three';
import { SCENE } from '../legend.js';
import { PALETTE, rgb01 } from '../palette.js';
import type { Camera, SkyStar, Viewport } from '../types.js';

const RAD = Math.PI / 180;
const UNLIT_ALPHA = 0.4;
const GLOW_ALPHA = 0.5;
const TWINKLE = 0.12;

/**
 * Light is added: colour on colour. Each fragment also carries, as its opacity, its brightest channel, laid over
 * the opacity already there. A canvas pixel brighter than it is opaque is not a colour the page can be trusted to
 * show (seen: light over bare paper vanished while the same light over a globe showed), so light brings just
 * enough opacity to be a real colour, and the paper under a glow is covered by no more than the glow adds.
 */
export const ADDITIVE = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
} as const;

/** GLSL: a light's colour with the opacity ADDITIVE expects. */
export const LIGHT = /* glsl */ `
vec4 light(vec3 c) {
  return vec4(c, min(1.0, max(c.r, max(c.g, c.b))));
}
`;

/** Paint over what is there, for colours already multiplied by their opacity. */
export const OVER = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
} as const;

/**
 * Whether a star is drawn as a lit one: a warm white core that twinkles, and its glow. A star with market data is;
 * so is every star at a constellation vertex, with or without it (visual direction 5.7: a white core and a warm gold
 * glow). Any other star without market data is a small grey point with no glow.
 */
export const shines = (s: Pick<SkyStar, 'lit' | 'vertex'>): boolean => s.lit || s.vertex;

/** The one soft round sprite of every glow, drawn on a canvas: only its opacity is read. */
export function softSprite(): CanvasTexture {
  const side = 64;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('no 2D canvas');
  const g = ctx.createRadialGradient(side / 2, side / 2, 0, side / 2, side / 2, side / 2);
  // A bell: bright in the middle, a third as bright half way out, gone at the edge.
  for (let i = 0; i <= 16; i++) {
    const d = i / 16;
    const a = Math.exp(-d * d * 3) * (1 - d * d);
    g.addColorStop(d, `rgba(255, 255, 255, ${a.toFixed(4)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, side, side);
  return new CanvasTexture(canvas);
}

// The projection is `project` of sky/project.ts, on the graphics card: the same numbers give the same place.
const VERTEX = /* glsl */ `
uniform vec3 uCam; // azimuth in radians, sine and cosine of the tilt
uniform float uFocal;
uniform vec2 uMiddle;
uniform float uPx;
uniform float uDpr;
uniform float uTime;
uniform float uTwinkle;
attribute vec2 aDir; // azimuth and elevation in radians
attribute vec3 aColour;
attribute vec2 aSize; // core and glow radius, reference px
attribute float aSeed;
attribute float aLit;
varying vec3 vColour;
varying float vAlpha;
varying float vRadius;
varying float vSide;

void main() {
  float da = aDir.x - uCam.x;
  float cosEl = cos(aDir.y);
  float x = cosEl * sin(da);
  float y = sin(aDir.y);
  float z = cosEl * cos(da);
  float zc = z * uCam.z + y * uCam.y;
  bool hide = zc <= 0.05;
#ifdef GLOW
  hide = hide || aSize.y <= 0.0;
#endif
  if (hide) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }
  float yc = y * uCam.z - z * uCam.y;
  float kp = 2.0 / (1.0 + zc);
  vec2 p = uMiddle + vec2(uFocal * x * kp, -uFocal * yc * kp);
  gl_Position = projectionMatrix * vec4(p, 0.0, 1.0);
  float wave = uTwinkle * sin(uTime * (0.7 + 1.6 * aSeed) + 40.0 * aSeed);
#ifdef GLOW
  vColour = aColour;
  vAlpha = ${GLOW_ALPHA.toFixed(2)} * (1.0 + wave);
  vRadius = aSize.y * uPx * uDpr;
  vSide = 2.0 * vRadius;
#else
  vColour = mix(aColour, vec3(${rgb01(PALETTE['--star-core']).map((v) => v.toFixed(4)).join(', ')}), aLit);
  vAlpha = mix(${UNLIT_ALPHA.toFixed(2)}, 1.0 - uTwinkle + wave, aLit);
  vRadius = aSize.x * uPx * uDpr;
  vSide = 2.0 * vRadius + 2.0;
#endif
  gl_PointSize = vSide;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uSprite;
${LIGHT}
varying vec3 vColour;
varying float vAlpha;
varying float vRadius;
varying float vSide;

void main() {
#ifdef GLOW
  gl_FragColor = light(vColour * (vAlpha * texture2D(uSprite, gl_PointCoord).a));
#else
  float d = length(gl_PointCoord - 0.5) * vSide;
  float a = clamp(vRadius - d + 0.5, 0.0, 1.0) * vAlpha;
  gl_FragColor = vec4(vColour * a, a);
#endif
}
`;

export interface Stars {
  /** The glows, then the cores: drawn in that order, before everything else. */
  readonly objects: [Points, Points];
  setModel(stars: ReadonlyArray<SkyStar>): void;
  setView(cam: Camera, vp: Viewport, dpr: number): void;
  setTime(timeSec: number): void;
  dispose(): void;
}

export function createStars(sprite: Texture, o: { twinkle: boolean }): Stars {
  const uniforms: Record<string, IUniform> = {
    uCam: { value: new Vector3(0, 0, 1) },
    uFocal: { value: SCENE.focalRef },
    uMiddle: { value: new Vector2() },
    uPx: { value: 1 },
    uDpr: { value: 1 },
    uTime: { value: 0 },
    uTwinkle: { value: o.twinkle ? TWINKLE : 0 },
    uSprite: { value: sprite },
  };
  const glowMaterial = new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { GLOW: '' }, ...ADDITIVE });
  const coreMaterial = new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, ...OVER });
  let geometry = new BufferGeometry();
  const glow = new Points(geometry, glowMaterial);
  const cores = new Points(geometry, coreMaterial);
  for (const points of [glow, cores]) {
    points.frustumCulled = false;
    points.matrixAutoUpdate = false;
  }

  return {
    objects: [glow, cores],
    setModel(stars) {
      const n = stars.length;
      const dir = new Float32Array(2 * n);
      const colour = new Float32Array(3 * n);
      const size = new Float32Array(2 * n);
      const seed = new Float32Array(n);
      const lit = new Float32Array(n);
      stars.forEach((s, i) => {
        dir[2 * i] = s.dir.az * RAD;
        dir[2 * i + 1] = s.dir.el * RAD;
        colour.set(rgb01(s.colour), 3 * i);
        size[2 * i] = s.core;
        size[2 * i + 1] = shines(s) ? s.glow : 0;
        // The golden ratio spreads the twinkle's pace and phase evenly over the stars, in their order.
        seed[i] = (i * 0.618034) % 1;
        lit[i] = shines(s) ? 1 : 0;
      });
      const next = new BufferGeometry();
      next.setAttribute('aDir', new BufferAttribute(dir, 2));
      next.setAttribute('aColour', new BufferAttribute(colour, 3));
      next.setAttribute('aSize', new BufferAttribute(size, 2));
      next.setAttribute('aSeed', new BufferAttribute(seed, 1));
      next.setAttribute('aLit', new BufferAttribute(lit, 1));
      // No `position` attribute: the count is said outright.
      next.setDrawRange(0, n);
      geometry.dispose();
      geometry = next;
      glow.geometry = next;
      cores.geometry = next;
      glow.visible = n > 0;
      cores.visible = n > 0;
    },
    setView(cam, vp, dpr) {
      (uniforms['uCam']!.value as Vector3).set(cam.az * RAD, Math.sin(cam.tilt * RAD), Math.cos(cam.tilt * RAD));
      uniforms['uFocal']!.value = SCENE.focalRef * vp.scale * cam.zoom;
      (uniforms['uMiddle']!.value as Vector2).set(vp.w / 2, vp.h / 2);
      uniforms['uPx']!.value = vp.scale;
      uniforms['uDpr']!.value = dpr;
    },
    setTime(timeSec) {
      uniforms['uTime']!.value = timeSec;
    },
    dispose() {
      geometry.dispose();
      glowMaterial.dispose();
      coreMaterial.dispose();
    },
  };
}
