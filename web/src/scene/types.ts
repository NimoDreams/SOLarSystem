import type { Stance } from './sky/stance.js';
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
  /** Its 24h volume on the scale moon sizes use, 0..1: with the planet's radius it gives `radius`. */
  share: number;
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
   * The issuer ring: none when the planet has no issuer, else one, in ink, as wide as its count of issuers says
   * (round-two design, 2). `radius` is the ring's INNER edge in css px (as `issuerRing` gives it), `width` its width;
   * `issuer` is the note that names the issuers ("Issued by xStocks and Ondo", made by `issuerNote` from names already
   * through `sceneLabel`), '' when none has a name.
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
  /** True when the star is drawn at a constellation vertex (at the vertex, not at its own place). */
  vertex: boolean;
}

/** A tribute constellation with its stars seated: a vertex with no star is only where lines meet. */
export interface SkyConstellation {
  id: string;
  name: string;
  tribute: string;
  centre: Dir;
  vertices: Array<{ dir: Dir; star: string | null; ticker: string | null }>;
  lines: Array<[number, number]>;
}

/** Everything the sky draws, from one snapshot of the data. Planets smallest first. */
export interface SkyModel {
  planets: SkyPlanet[];
  stars: SkyStar[];
  constellations: SkyConstellation[];
  factories: Array<{ dex: string; name: string; dir: Dir }>;
}

/** Something in the sky the pointer can be over or that can be selected. */
export type Hit =
  | { kind: 'planet'; id: string }
  | { kind: 'moon'; companyId: string; mint: string }
  | { kind: 'body'; companyId: string; mint: string }
  | { kind: 'star'; id: string }
  | { kind: 'constellation'; id: string }
  | { kind: 'launchpad'; dex: string };

/**
 * A name the overlay drew last frame, as a target (close-up round, 6): a constellation's name, or a ticker beside one of
 * a selected constellation's stars. `id` is the constellation's or the star's id, never the text drawn. The box is in
 * css px: its top left corner and its size.
 */
export interface NameTarget {
  kind: 'constellation' | 'star';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What is selected and what the pointer is over: a planet's id, a coin's mint on that planet, a star's id, a
 * constellation's id, a launchpad's dex id. A launchpad is exclusive with all the others.
 */
export interface Selection {
  planet: string | null;
  coin: string | null;
  star: string | null;
  constellation: string | null;
  launchpad: string | null;
  hover: Hit | null;
}

/**
 * Something that happened, for the sky to show (visual direction 5.5, 5.8): a launch, with the factory it came
 * from (null when its launchpad is not one of the factories) and whether it may fly; a promotion or demotion; a
 * star that became a planet.
 */
export type SceneEvent =
  | { kind: 'launch'; companyId: string; mint: string; factory: string | null; flight: boolean }
  | { kind: 'promoted' | 'demoted'; companyId: string; mint: string }
  | { kind: 'newPlanet'; companyId: string };

/**
 * An open launchpad's highlight (round-two design, 4): its dex id, how many of its coins each planet has in the sky now
 * (company id to count), and every one of those coins' mints. A planet not in `counts`, and a moon or belt piece not in
 * `mints`, is drawn at SCENE.highlightDim of its brightness; nothing moves.
 */
export interface Highlight {
  dex: string;
  counts: ReadonlyMap<string, number>;
  mints: ReadonlySet<string>;
}

/** What draws the sky. It keeps what it is given and draws it when `frame` is called; nothing is drawn before a size. */
export interface SkyRenderer {
  setModel(m: SkyModel): void;
  /**
   * The camera to draw with. `zooming`: it is easing to a zoom for a selected planet, on its focus or wherever the
   * view is (the controller's `zooming`), and the edge veil does not rise for that movement.
   */
  setCamera(c: Camera, zooming?: boolean): void;
  setSelection(s: Selection): void;
  /** The open launchpad's highlight, or null for none: the sky as usual. */
  setHighlight(h: Highlight | null): void;
  /**
   * Where to read each planet's stance (sky/stance.ts), given once: its moons and belt are drawn at `timeSec - lag`,
   * turned by `turn`. Until it is given every planet is at rest.
   */
  setStances(of: (planetId: string) => Readonly<Stance>): void;
  /** Whether the selected planet shows its turn hint (round-two design, 5): on until it is first turned. */
  setTurnHint(on: boolean): void;
  /**
   * The memecoin card's left edge in css px while it stands beside the planet card over the sky (close-up round, 7),
   * or null: the overlay keeps the hint's words out from under it.
   */
  setCardLeft(px: number | null): void;
  /** The names drawn in the last frame, as targets for `pick` (close-up round, 6). Read it at once: the next frame reuses it. */
  names(): ReadonlyArray<NameTarget>;
  /** The drawing area in css px and the device pixel ratio to draw at. */
  resize(vp: Viewport, dpr: number): void;
  /**
   * Draws `from` with each planet part of the way, `k` (0..1, already eased), from its place in `from` to its place
   * in `to`: straight in elevation, the shorter way round in azimuth, its size in proportion. `from` becomes the
   * model drawn, as with `setModel`; a planet missing from `to` stays where it is.
   */
  setLayoutBlend(from: SkyModel, to: SkyModel, k: number): void;
  /**
   * Shows an event. A launch flies from its factory and lands with a ring, or only rings when it may not fly; a
   * promotion or demotion moves the coin between its belt piece and its moon over `SCENE.promoteSec` (not under
   * reduced motion, not for a planet behind the viewer, not past the cap); a new planet only redraws. `clockSec` is
   * the event clock, which runs on under reduced motion.
   */
  play(e: SceneEvent, clockSec: number): void;
  /**
   * Draws one frame. Belts, moons, twinkle and the halo's pulse take their angle from `timeSec`: the same time gives
   * the same picture. Flights and rings take theirs from `clockSec`, the clock `play` was given.
   */
  frame(timeSec: number, clockSec: number): void;
  dispose(): void;
}

/** Makes a renderer that draws into `host`. `onContextLost` is called when the browser takes the WebGL context away. */
/** `compact`: the strip under 900 px (call 10), whose text is drawn no smaller than SCENE.stripTextMinPx. */
export type RendererFactory = (host: HTMLElement, o: { reducedMotion: boolean; onContextLost: () => void; compact?: boolean }) => SkyRenderer;
