import type { PlanetPlace } from './sky/layout.js';

/** A direction in the sky, in degrees: azimuth in (-180, 180], right positive; elevation up positive. */
export interface Dir {
  az: number;
  el: number;
}

/** Where the viewer looks: azimuth, tilt (elevation of the view axis) and zoom (1 is the landing view). */
export interface Camera {
  az: number;
  tilt: number;
  zoom: number;
}

/** The drawing area in css px; scale = min(w / 1600, h / 900). */
export interface Viewport {
  w: number;
  h: number;
  scale: number;
}

/** A planet's belt, fixed per planet. `inner` and `outer` are in planet radii; `tilt` in radians. */
export interface BeltShape {
  inner: number;
  outer: number;
  squash: number;
  tilt: number;
}

/** One entry per belt piece (each asteroid or dust body of a planet, never a moon), in the planet's body order. */
export interface BeltPieces {
  mints: string[];
  /** 0 at the belt's inner edge, 1 at its outer edge. */
  t: Float32Array;
  /** Radians at time 0. */
  phase: Float32Array;
  /** css px at the landing zoom. */
  size: Float32Array;
  /** 0..1. */
  alpha: Float32Array;
  /** 0 dust, 1 asteroid, 2 fresh. */
  kind: Uint8Array;
  /** 1 for the brightest fifth of asteroids and every fresh piece. */
  glow: Uint8Array;
}

/** A moon of a planet. `orbit` is in planet radii, `radius` in css px, `speed` in rad/s, `phase` in radians. */
export interface SkyMoon {
  mint: string;
  name: string | null;
  orbit: number;
  radius: number;
  speed: number;
  phase: number;
}

export interface SkyPlanet {
  id: string;
  ticker: string | null;
  name: string | null;
  unlisted: boolean;
  heatRank: number | null;
  surging: boolean;
  place: PlanetPlace;
  /** Body colour and its dark companion, as #rrggbb. */
  body: string;
  dark: string;
  /**
   * One ring per issuer, innermost first. `radius` is the ring's INNER edge in css px (as `issuerRings` gives it),
   * `width` its width; `issuer` is the issuer's name, null when the data has none.
   */
  rings: Array<{ colour: string; issuer: string | null; radius: number; width: number }>;
  /** Every body of the planet: moons, asteroids and dust. */
  bodies: number;
  belt: BeltShape;
  pieces: BeltPieces;
  moons: SkyMoon[];
}

/** A star: `core` and `glow` are radii in css px (glow 0: none). `lit` when CoinGecko has market data for it. */
export interface SkyStar {
  id: string;
  ticker: string | null;
  dir: Dir;
  colour: string;
  lit: boolean;
  core: number;
  glow: number;
}

/** Everything the sky draws, from one snapshot of the data. Planets smallest first. */
export interface SkyModel {
  planets: SkyPlanet[];
  stars: SkyStar[];
  factories: Array<{ dex: string; name: string; dir: Dir }>;
}

/** Something in the sky the pointer can be over or that can be selected. */
export type Hit =
  | { kind: 'planet'; id: string }
  | { kind: 'moon'; companyId: string; mint: string }
  | { kind: 'body'; companyId: string; mint: string }
  | { kind: 'star'; id: string };

/** What is selected and what the pointer is over: a planet's id, a coin's mint on that planet, a star's id. */
export interface Selection {
  planet: string | null;
  coin: string | null;
  star: string | null;
  hover: Hit | null;
}

/** What draws the sky. It keeps what it is given and draws it when `frame` is called; nothing is drawn before a size. */
export interface SkyRenderer {
  setModel(m: SkyModel): void;
  setCamera(c: Camera): void;
  setSelection(s: Selection): void;
  /** The drawing area in css px and the device pixel ratio to draw at. */
  resize(vp: Viewport, dpr: number): void;
  /** Draws one frame. Belts, moons and twinkle take their angle from `timeSec`: the same time gives the same picture. */
  frame(timeSec: number): void;
  dispose(): void;
}

/** Makes a renderer that draws into `host`. `onContextLost` is called when the browser takes the WebGL context away. */
export type RendererFactory = (host: HTMLElement, o: { reducedMotion: boolean; onContextLost: () => void }) => SkyRenderer;
