// What the sky is looking at and what is selected (visual direction 6, 6.1, 6.2): turning by drag and keys, the
// camera's target and its easing, the selection and the hover; and where the planets are (2.4): a new layout waits
// for the re-rank beat, then the planets glide to it. A selected planet is held still and can be turned by hand
// (round-two design, 5; sky/stance.ts). No React, no drawing: SkyView feeds it the pointer, the keys, the models and
// the clock, and reads its state each frame. A system that grows or shrinks does not wait for the beat: its neighbours
// glide aside at once, in the order on screen (plan 10).
import { SCENE } from './legend.js';
import { clampCamera, clampTilt, focusOffsetPx, focusTarget, focusZoom, LANDING, stepCamera, turnDelta } from './sky/camera.js';
import { blendInto, blendPlace, easeInOut, placesOf, sameLayout, samePlaces, sameSeats, scalePlanet } from './sky/glide.js';
import { relayout, type PlanetPlace, type SystemIn } from './sky/layout.js';
import { memberIds } from './sky/constellations.js';
import { seatModel, systemsOf } from './sky/model.js';
import { planetScale, project, wrapAz } from './sky/project.js';
import { createStances, outermostOrbit, type Stance } from './sky/stance.js';
import type { Camera, Hit, Selection, SkyConstellation, SkyModel, SkyPlanet, Viewport } from './types.js';

export interface ControllerState {
  camera: Camera;
  target: Camera;
  selection: Selection;
  dragging: boolean;
  /** The selected planet has been turned by hand since it was selected: its hint is gone. */
  turned: boolean;
  /**
   * How far in from its selection view a selected planet, or a selected crowded constellation with no planet, is zoomed,
   * and the most it can be: null with neither selected, and for a planet on the strip (the page keeps a crowd from
   * zooming there). Kept when the view is moved off its focus (close-up round, 3).
   */
  zoom: { extra: number; max: number } | null;
  /**
   * The camera is easing to a zoom on the selected planet (the wheel, a pinch, plus or minus), on its focus or off it,
   * begun with the camera at rest: the edge veil does not rise for it. A turn to a selection or a search, or a drag, is
   * not one.
   */
  zooming: boolean;
  /**
   * The memecoin card's left edge in css px when it stands beside the planet card (close-up round, 7), else null: a
   * focus on the selected planet keeps its system clear of it (close-up round, 8).
   */
  sideCard: number | null;
}

export type ControllerKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Escape' | '[' | ']';

const NOTHING: Selection = { planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null };
/** A release carries the last move on for this many moves' worth, easing out. */
const RELEASE_CARRY = 4;
/** Closer than this to the target in every field, the camera is there. */
const ARRIVED = 1e-4;
const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;
/** The size focus targets are worked out for before the sky has a size of its own. */
const REFERENCE: Viewport = { w: 1600, h: 900, scale: 1 };

/** Where `azNow` works out a gliding planet's place, so a frame of the compass allocates nothing. */
const scratch = { az: 0, el: 0, radius: 0 };
/** `focusOffsetPx`'s argument, filled in place by `offsetFor` (which runs every frame of a glide) and never kept by it. */
const offsetArg: { w: number; right: number; left: number; cardLeft: number | null } = { w: 0, right: 0, left: 0, cardLeft: null };

const sameHit = (a: Hit | null, b: Hit | null): boolean => JSON.stringify(a) === JSON.stringify(b);
const finite = (...v: number[]): boolean => v.every(Number.isFinite);
const isCoinOf = (p: SkyPlanet, mint: string): boolean => p.moons.some((m) => m.mint === mint) || p.pieces.mints.includes(mint);

/** True when two lists of systems have the same planets, each with the same count of moons and the same belt. */
function sameSystems(a: ReadonlyArray<SystemIn>, b: ReadonlyArray<SystemIn>): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(b.map((s) => [s.id, s]));
  return a.every((s) => {
    const t = byId.get(s.id);
    return t !== undefined && t.moons === s.moons && t.belt === s.belt;
  });
}

/** A glide under way: the planets' places when it began, the newest content seated there, and when it began. */
interface Glide {
  places: ReadonlyMap<string, PlanetPlace>;
  model: SkyModel;
  startMs: number;
  /** How far it has gone, eased, at the last update. */
  k: number;
  /** What is drawn at `k`, worked out when asked for. */
  drawn: { k: number; model: SkyModel } | null;
}

/**
 * `rerankEverySec` is the beat (SCENE's by default; only a dev build's replay switch passes a shorter one, to show a
 * glide without waiting). `landingZoom` is the zoom of the landing view and of every step back (1 by default; the
 * strip under 900 px lands closer in).
 */
export function createController(o: { reducedMotion: boolean; rerankEverySec?: number | undefined; landingZoom?: number | undefined }) {
  let reduced = o.reducedMotion;
  const landing: Camera = clampCamera({ ...LANDING, zoom: o.landingZoom ?? LANDING.zoom });
  const beatMs = (o.rerankEverySec ?? SCENE.rerankEverySec) * 1000;
  /** The newest model offered: its content is always what is drawn. */
  let newest: SkyModel | null = null;
  /** The layout on screen (the one a glide is going to): every planet's place when it was last applied. */
  let layout: ReadonlyMap<string, PlanetPlace> | null = null;
  /** The newest content at the layout's places: the model on screen (once a glide is over). */
  let model: SkyModel | null = null;
  /**
   * The systems the layout on screen was laid out for: room is made only when the newest model's systems are not
   * these (a hand-made or replay-held layout need not be the one `relayout` would give its own systems). Set by every
   * path that puts a layout on screen.
   */
  let laidFor: ReadonlyArray<SystemIn> = [];
  /** True while the newest model's layout differs from the one on screen. */
  let waiting = false;
  /**
   * The newest model's systems in the order and at the sizes on screen, when that differs from the layout on screen:
   * room to make at once, but not while the pointer is down or a planet is selected. Worked out once per model.
   */
  let room: ReadonlyMap<string, PlanetPlace> | null = null;
  let appliedMs = Number.NEGATIVE_INFINITY;
  let glide: Glide | null = null;
  let vp: Viewport | null = null;
  let camera: Camera = { ...landing };
  let target: Camera = { ...landing };
  let selection: Selection = NOTHING;
  let dragging = false;
  /**
   * The press being followed: where it went down, and where the pointer was at the last move that turned the sky or
   * the held planet. `turnR` (css px) when it turns the held planet's system rather than the sky.
   */
  let press: { x: number; y: number; lastX: number; lastY: number; turnR: number | null } | null = null;
  /** The last move of the drag, carried on after release; zeroed when a frame passes with no move. */
  let carry = { az: 0, tilt: 0 };
  let moved = false;
  /** The planet the target is the focus of, until something else moves the camera: a new size or model re-aims it. */
  let focusOn: string | null = null;
  /** The focus is the strip's (compact): the planet centred at the zoom the camera has, not zoomed in on. */
  let centred = false;
  /** While replaying, a selected coin that is not a body at the replayed moment is held, not dropped (plan 5, call 5). */
  let holding = false;
  /**
   * While replaying, planets and their places stay today's (plan 5): no room is made, and a model with the planets,
   * slots and sizes on screen is seated at the places on screen rather than waiting for the beat.
   */
  let keepPlaces = false;
  /** The coin held: selected, but not ringed until a model has it again. */
  let held: string | null = null;
  /** Every planet's stance; the selected planet is the one held. */
  const stances = createStances();
  /** The scene time of the last tick: a planet selected between frames is held from where the last frame drew it. */
  let sceneNow = 0;
  /** The selected planet has been turned since it was selected. */
  let turned = false;
  /**
   * How far in from its selection view the selected planet is zoomed (round-two design, 5): 1 to selectZoomMax. Back to
   * 1 only when the planet held changes or the selection ends, not when the view is moved (close-up round, 3).
   */
  let extra = 1;
  /** The camera is easing to a zoom on the selected planet (ControllerState.zooming). */
  let zooming = false;
  /** The memecoin card's left edge, when it stands beside the planet card (ControllerState.sideCard). */
  let sideCard: number | null = null;

  /**
   * The planet held follows the selected planet: when it changes, the new one is held from the last frame's scene time,
   * the one before runs on from where it stood, the hint comes back, and a turn in hand ends with nothing carried on.
   */
  function settle(): void {
    // The tilt limit falls back when a crowded constellation is let go: a target above it comes down to it.
    const limit = tiltLimit();
    if (target.tilt > limit) target = { ...target, tilt: limit };
    const id = selection.planet;
    if (stances.held() === id) return;
    stances.hold(id, sceneNow);
    turned = false;
    extra = 1;
    zooming = false;
    // A turn in hand ends: the drag with it, so the camera eases on before the release.
    if (press !== null && press.turnR !== null) {
      press = null;
      dragging = false;
    }
  }

  /** The selected planet, when it has moons or belt pieces to turn. */
  function turnable(): boolean {
    const p = selection.planet === null ? undefined : planetOf(selection.planet);
    return p !== undefined && (p.moons.length > 0 || p.pieces.mints.length > 0);
  }

  const planetOf = (id: string): SkyPlanet | undefined => model?.planets.find((p) => p.id === id);
  const starOf = (id: string) => model?.stars.find((s) => s.id === id);
  const launchpadOf = (dex: string | null) => (dex === null ? undefined : model?.factories.find((f) => f.dex === dex));
  const constellationOf = (id: string | null): SkyConstellation | undefined =>
    id === null ? undefined : model?.constellations.find((c) => c.id === id);
  /** The constellation `id` when the model has it and the star `star` is one of its seated stars. */
  const memberOf = (id: string | null, star: string): SkyConstellation | undefined => {
    const c = constellationOf(id);
    return c !== undefined && memberIds(c).includes(star) ? c : undefined;
  };

  /** The highest elevation of each crowded constellation's vertices, worked out once. */
  const tops = new WeakMap<SkyConstellation, number>();

  /** The selected constellation when it is a crowd (more than tickerCrowd vertices) on the wide sky with no planet selected. */
  function crowdOf(): SkyConstellation | undefined {
    if (selection.planet !== null || centred) return undefined;
    const c = constellationOf(selection.constellation);
    return c !== undefined && c.vertices.length > SCENE.tickerCrowd ? c : undefined;
  }

  /**
   * How far up the view may tilt: tiltLimitDeg, or to the top of a selected crowd when that is higher, so that every
   * star of it can be brought on screen however far in the view is zoomed.
   */
  function tiltLimit(): number {
    const c = crowdOf();
    if (c === undefined) return SCENE.tiltLimitDeg;
    const known = tops.get(c);
    if (known !== undefined) return known;
    let top: number = SCENE.tiltLimitDeg;
    for (const v of c.vertices) top = Math.max(top, v.dir.el);
    tops.set(c, top);
    return top;
  }

  /**
   * The limit the camera itself is held to this frame: the tilt limit, or where the camera is when it is above it (a
   * crowd just let go while the view was high in it), so that it eases down to the target and is not cut there.
   */
  const cameraTiltLimit = (): number => Math.max(tiltLimit(), camera.tilt);

  /** Whether any vertex of `c` is on screen now. */
  function inView(c: SkyConstellation): boolean {
    const size = vp;
    if (size === null) return false;
    return c.vertices.some((v) => {
      const at = project(v.dir, camera, size);
      return at !== null && at.x >= 0 && at.x <= size.w && at.y >= 0 && at.y <= size.h;
    });
  }

  /** How far in a selected crowd is zoomed, read from the target: 1 at its selection view to crowdZoomMax. */
  const crowdExtra = (): number => Math.min(SCENE.crowdZoomMax, Math.max(1, target.zoom / SCENE.constellationZoom));

  /** Turns to a constellation: its centre in the middle of the screen (the tilt within its limit), zoomed in. */
  function aimAt(c: SkyConstellation): void {
    aim({ az: c.centre.az, tilt: c.centre.el, zoom: SCENE.constellationZoom });
  }

  function aim(c: Camera): void {
    target = clampCamera(c, tiltLimit());
    focusOn = null;
    zooming = false;
  }

  /** The camera is at its target in every field. */
  const atTarget = (): boolean =>
    Math.abs(turnDelta(camera.az, target.az)) < ARRIVED && Math.abs(camera.tilt - target.tilt) < ARRIVED && Math.abs(camera.zoom - target.zoom) < ARRIVED;

  /** A planet is selected on the wide sky (not the strip's focus): a zoom zooms, on its focus or off it. */
  const zoomable = (): boolean => selection.planet !== null && !centred;

  /** A crowded constellation is selected with no planet: a zoom zooms where the view is. */
  const crowdZoomable = (): boolean => crowdOf() !== undefined;

  /** The camera is on the wide sky's focus of the selected planet: a zoom there zooms about the planet. */
  const onFocus = (): boolean => zoomable() && focusOn === selection.planet;

  /** Planet `p` as drawn now: mid-glide, part of the way to its place. */
  const drawnPlanet = (p: SkyPlanet): SkyPlanet => (glide === null ? p : (drawnModel()?.planets.find((q) => q.id === p.id) ?? p));

  /** What is drawn now: the model on screen, or mid-glide its planets part of the way there. */
  function drawnModel(): SkyModel | null {
    if (glide === null) return model;
    if (glide.drawn?.k === glide.k) return glide.drawn.model;
    const g = glide;
    const to = layout!;
    const planets = g.model.planets.map((p) => {
      const there = to.get(p.id);
      return there === undefined ? p : scalePlanet(p, blendPlace(p.place, there, g.k));
    });
    g.drawn = { k: g.k, model: { ...g.model, planets } };
    return g.drawn.model;
  }

  /**
   * How far left of centre the focus of planet `p` (as drawn) puts it at zoom factor `x`, in css px: focusOffsetX of the
   * width, or with the memecoin card beside the planet card, as far as keeps its system clear of it (close-up round, 8).
   * The reach of its outermost orbit (at least the globe's own radius) depends a little on where the planet is drawn,
   * through the projection's stretch: worked out from the last offset a few times over, which settles it to well under
   * a pixel. Allocates nothing: `focusOffsetPx`'s argument is the module's `offsetArg`, filled in place.
   */
  function offsetFor(p: SkyPlanet, size: Viewport, x: number): number {
    const least = SCENE.focusOffsetX * size.w;
    if (sideCard === null) return least;
    const zoom = focusZoom(p.place.radius, x);
    const f = SCENE.focalRef * size.scale * zoom;
    const rho = Math.max(1, outermostOrbit(p));
    const t = p.belt.tilt;
    let d = least;
    for (let i = 0; i < 4; i++) {
      // The depth of a point d px from the centre on the middle row, under the stereographic projection.
      const s = d / (2 * f);
      const z = (1 - s * s) / (1 + s * s);
      const a = rho * p.place.radius * size.scale * planetScale(zoom, z);
      const reach = Math.hypot(a * Math.cos(t), a * p.belt.squash * Math.sin(t));
      offsetArg.w = size.w;
      offsetArg.right = reach;
      offsetArg.left = reach;
      offsetArg.cardLeft = sideCard;
      d = focusOffsetPx(offsetArg);
    }
    return d;
  }

  function focus(p: SkyPlanet): void {
    const drawn = drawnPlanet(p);
    const size = vp ?? REFERENCE;
    const x = p.id === selection.planet ? extra : 1;
    target = clampCamera(focusTarget(drawn.place.dir, drawn.place.radius, size, x, offsetFor(drawn, size, x)));
    focusOn = p.id;
    centred = false;
  }

  /**
   * The strip's focus: the target is the planet's place as drawn (mid-glide, part of the way), at the zoom it has.
   * Written into the target in place, as it is re-aimed every frame of a glide.
   */
  function centre(id: string): void {
    const to = layout?.get(id);
    if (to === undefined) return;
    const from = glide?.places.get(id);
    const dir = glide !== null && from !== undefined ? blendInto(scratch, from, to, glide.k) : to.dir;
    target.az = wrapAz(dir.az);
    target.tilt = clampTilt(dir.el);
    focusOn = id;
    centred = true;
    zooming = false;
  }

  /** The focus re-aimed, the strip's or the wide sky's. */
  function refocus(p: SkyPlanet): void {
    if (centred) centre(p.id);
    else focus(p);
  }

  /** Where every planet is drawn now (mid-glide, part of the way). */
  function placesNow(): Map<string, PlanetPlace> {
    return placesOf(drawnModel() ?? { planets: [], stars: [], constellations: [], factories: [] });
  }

  /**
   * A layout goes on screen, `to`, with the newest content seated there, `seated`: the newest model's own (`beat`, and
   * the beat counts again from now) or a room layout. The planets glide there from where they are, or cut under
   * reduced motion. Still waiting after, unless `to` is the newest model's own layout.
   */
  function apply(to: ReadonlyMap<string, PlanetPlace>, seated: SkyModel, nowMs: number, beat: boolean): void {
    if (newest === null) return;
    // While a layout waits, the model on screen is already the newest content at the places on screen: with no glide
    // under way it is what the glide starts from, and the renderer has it already.
    const onScreen = waiting && glide === null ? model : null;
    const from = layout === null ? null : placesNow();
    layout = to;
    model = seated;
    laidFor = systemsOf(newest);
    waiting = !samePlaces(to, newest);
    room = null;
    if (beat) appliedMs = nowMs;
    glide = null;
    if (from === null || reduced) return;
    const fromModel = onScreen ?? seatModel(newest, from);
    if (fromModel !== seated) glide = { places: from, model: fromModel, startMs: nowMs, k: 0, drawn: null };
  }

  /**
   * The newest model's systems in the slots and at the radii on screen, when they are not the systems the layout on
   * screen was laid out for and that moves a planet; null otherwise, and when a planet came or went (that is the
   * new-planet path's, not "nothing changed").
   */
  function roomFor(m: SkyModel): ReadonlyMap<string, PlanetPlace> | null {
    if (layout === null || keepPlaces) return null;
    const systems = systemsOf(m);
    if (sameSystems(systems, laidFor)) return null;
    const r = relayout(systems, layout);
    return r === null || sameLayout(r, layout) ? null : r;
  }

  /** A waiting layout goes on screen if it may; if not, room is made for the newest systems, if it may be. */
  function catchUp(nowMs: number): void {
    if (!waiting || newest === null) return;
    if (mayApply(nowMs)) apply(placesOf(newest), newest, nowMs, true);
    else if (room !== null && free()) apply(room, seatModel(newest, room), nowMs, false);
  }

  /** True when the newest model's planets are not the layout's: a planet came in or left. */
  function newPlanets(): boolean {
    if (newest === null || layout === null) return false;
    if (newest.planets.length !== layout.size) return true;
    return newest.planets.some((p) => !layout!.has(p.id));
  }

  /** Nothing holds the planets still: the pointer is up and no planet is selected. */
  const free = (): boolean => press === null && selection.planet === null;

  /**
   * A waiting layout may go on screen when the pointer is up and no planet is selected, and either the beat has passed
   * since the last or the planets themselves changed (a new planet goes to its place at once, not on a neighbour's).
   * Room made for a system that grew (`room`) does not wait for the beat, and does not restart it.
   */
  const mayApply = (nowMs: number): boolean => free() && (nowMs - appliedMs >= beatMs || newPlanets());

  /** Whether what the pointer is over is still in the model on screen. */
  function stillThere(h: Hit): boolean {
    if (h.kind === 'planet') return planetOf(h.id) !== undefined;
    if (h.kind === 'star') return starOf(h.id) !== undefined;
    if (h.kind === 'constellation') return constellationOf(h.id) !== undefined;
    if (h.kind === 'launchpad') return launchpadOf(h.dex) !== undefined;
    const p = planetOf(h.companyId);
    return p !== undefined && (h.kind === 'moon' ? p.moons.some((m) => m.mint === h.mint) : p.pieces.mints.includes(h.mint));
  }

  /** The coin to ring on `planet` for `want`; while holding, one that is not its body now is held for a later model. */
  function coinOn(planet: SkyPlanet, want: string | null): string | null {
    const coin = want !== null && isCoinOf(planet, want) ? want : null;
    held = holding && coin === null ? want : null;
    return coin;
  }

  /** Keeps what is selected, and what is hovered, while it is still there in the model on screen (Review Focus 3). */
  function keepSelection(): void {
    const s = selection;
    const company = s.planet ?? s.star;
    const hover = s.hover !== null && stillThere(s.hover) ? s.hover : null;
    if (company !== null) {
      const planet = planetOf(company);
      const star = starOf(company);
      if (planet !== undefined) {
        const coin = coinOn(planet, s.coin ?? held);
        selection =
          s.planet === planet.id && s.coin === coin && s.star === null && s.hover === hover
            ? s
            : { planet: planet.id, coin, star: null, constellation: null, launchpad: null, hover };
        if (focusOn === planet.id) refocus(planet);
      } else if (star !== undefined) {
        // The company is still there, now as a star: it stays selected, and its coin goes. Its constellation stays
        // while the star is still seated in it; otherwise the company wins (call 6).
        held = null;
        const lit = memberOf(s.constellation, star.id)?.id ?? null;
        selection =
          s.planet === null && s.coin === null && s.star === star.id && s.constellation === lit && s.hover === hover
            ? s
            : { ...NOTHING, star: star.id, constellation: lit, hover };
      } else if (constellationOf(s.constellation) !== undefined) {
        // A member star gone from the data: its constellation stays selected, and the camera stays where it is.
        held = null;
        selection = { ...NOTHING, constellation: s.constellation, hover };
      } else {
        selection = { ...selection, hover };
        stepBack();
      }
    } else if (s.launchpad !== null) {
      if (launchpadOf(s.launchpad) === undefined) {
        selection = { ...selection, hover };
        stepBack();
      } else if (s.hover !== hover) selection = { ...s, hover };
    } else if (s.constellation !== null) {
      if (constellationOf(s.constellation) === undefined) {
        selection = { ...selection, hover };
        stepBack();
      } else if (s.hover !== hover) selection = { ...s, hover };
    } else if (s.hover !== hover) {
      selection = { ...NOTHING, hover };
    }
    if (focusOn !== null && planetOf(focusOn) === undefined) focusOn = null;
  }

  function stepBack(): void {
    held = null;
    selection = selection.hover === null ? NOTHING : { ...NOTHING, hover: selection.hover };
    // The current direction, at the landing zoom.
    aim({ az: camera.az, tilt: camera.tilt, zoom: landing.zoom });
  }

  /**
   * Selects a company (a planet or a star) and its coin, or a constellation, or one of a constellation's stars with
   * the constellation kept lit (call 6), or a launchpad. A constellation with a company that is not one of its stars is
   * not kept: the company wins; a company or a constellation wins over a launchpad. With `turn`, the camera turns to
   * what is selected; a star of the constellation already selected leaves the camera where it is, and so does a
   * launchpad (round-two design, 4: opening one only opens its card).
   */
  function select(
    what: { company: string | null; coin: string | null; constellation?: string | null; launchpad?: string | null },
    so: { turn: boolean },
  ): void {
    const wanted = what.constellation ?? null;
    if (what.company === null && wanted === null && (what.launchpad ?? null) !== null) {
      const pad = launchpadOf(what.launchpad ?? null);
      if (pad === undefined) {
        stepBack();
        return;
      }
      held = null;
      selection = { ...NOTHING, launchpad: pad.dex, hover: selection.hover };
      // A planet's focus is let go as stepping back lets it go: the current direction, at the landing zoom. Nothing
      // else moves, and a new size or a re-rank no longer re-aims the camera.
      if (focusOn !== null) aim({ az: camera.az, tilt: camera.tilt, zoom: landing.zoom });
      return;
    }
    if (what.company === null) {
      const c = constellationOf(wanted);
      if (c === undefined) {
        stepBack();
        return;
      }
      held = null;
      // A crowd already selected and in view is not turned to again: the view stays where it was put and as far in as it
      // was zoomed (closing one of its stars' cards, a click on its name or between its stars). Turned out of view, it
      // is turned to as any constellation is (its mark on the compass strip).
      const stays = selection.constellation === c.id && selection.planet === null && c.vertices.length > SCENE.tickerCrowd && inView(c);
      selection = { ...NOTHING, constellation: c.id, hover: selection.hover };
      if (so.turn && !stays) aimAt(c);
      return;
    }
    const planet = planetOf(what.company);
    if (planet !== undefined) {
      // A coin that is not one of the planet's bodies this minute (a faded coin from the tables) has nothing to ring;
      // while replaying it is held, to be ringed when a later moment has it.
      const coin = coinOn(planet, what.coin);
      selection = { ...NOTHING, planet: planet.id, coin, hover: selection.hover };
      // A planet newly selected is held, and its focus starts at its own selection view.
      settle();
      if (so.turn) {
        zooming = false;
        focus(planet);
      }
      return;
    }
    const star = starOf(what.company);
    held = null;
    if (star !== undefined) {
      const c = memberOf(wanted, star.id);
      const wasLit = c !== undefined && selection.constellation === c.id;
      selection = { ...NOTHING, star: star.id, constellation: c?.id ?? null, hover: selection.hover };
      if (!so.turn || wasLit) return;
      if (c !== undefined) aimAt(c);
      else aim({ az: star.dir.az, tilt: star.dir.el, zoom: landing.zoom });
      return;
    }
    stepBack();
  }

  return {
    state(): ControllerState {
      settle();
      return {
        camera: { ...camera },
        target: { ...target },
        selection,
        dragging,
        turned,
        zoom: zoomable() ? { extra, max: SCENE.selectZoomMax } : crowdZoomable() ? { extra: crowdExtra(), max: SCENE.crowdZoomMax } : null,
        zooming,
        sideCard,
      };
    },

    /** The stance planet `id` is drawn and picked with (sky/stance.ts): held while it is the selected planet. */
    stance(id: string): Readonly<Stance> {
      settle();
      return stances.of(id);
    },

    /** The size the sky has now; a focus the viewer has not moved away from is re-aimed for it. */
    setSize(size: Viewport): void {
      if (!(finite(size.w, size.h, size.scale) && size.w > 0 && size.h > 0 && size.scale > 0)) return;
      vp = size;
      const p = focusOn === null ? undefined : planetOf(focusOn);
      if (p !== undefined) refocus(p);
    },

    /**
     * The memecoin card's left edge in css px while it stands beside the planet card, or null (one that is not a finite
     * number is null). A focus on the selected planet the viewer has not moved away from is re-aimed to keep its system
     * clear of the card (close-up round, 8); this call leaves a view that is not on that focus alone. (A selection made
     * with the card, such as a moon chosen from the planet card's list, may still turn the view back; that is `select`.)
     */
    setSideCard(leftPx: number | null): void {
      const next = leftPx !== null && Number.isFinite(leftPx) ? leftPx : null;
      if (next === sideCard) return;
      sideCard = next;
      if (centred || focusOn === null || focusOn !== selection.planet) return;
      const p = planetOf(focusOn);
      if (p !== undefined) focus(p);
    },

    /**
     * A new model from the data. Its content (belts, moons, labels, the surge, stars) is on screen at once; its
     * layout (planets' places and sizes) only when allowed: the first model's at once, a later one's when the pointer
     * is up, no planet is selected, and the beat has passed since the last was applied or a planet came or went. Until then it waits, and
     * whatever is offered meanwhile replaces it: the layout applied is always the newest. A model whose layout is the
     * one on screen is not held. A model whose systems need more or less room than those on screen has it made at
     * once, in the order and at the sizes on screen, under the same hold but not the beat; it is 'held' while its own
     * layout is still not the one on screen. Keeps what is selected while it is still there (Review Focus 3).
     */
    offerModel(m: SkyModel, nowMs: number): 'applied' | 'held' {
      newest = m;
      // A glide under way goes on, with the newest content.
      if (glide !== null) glide = { ...glide, model: seatModel(m, glide.places), drawn: null };
      let result: 'applied' | 'held' = 'applied';
      if (layout === null || layout.size === 0 || samePlaces(layout, m)) {
        if (layout === null || layout.size === 0) appliedMs = nowMs;
        layout = placesOf(m);
        model = m;
        laidFor = systemsOf(m);
        waiting = false;
        room = null;
      } else if (keepPlaces && sameSeats(layout, m)) {
        // A replayed moment: its systems may differ from today's, its order and sizes do not. Today's places stay.
        model = seatModel(m, layout);
        waiting = false;
        room = null;
      } else {
        model = seatModel(m, layout);
        waiting = true;
        room = roomFor(m);
        catchUp(nowMs);
        if (waiting) result = 'held';
      }
      keepSelection();
      return result;
    },

    /**
     * Lets the wall clock reach `nowMs`: a glide moves on (and ends), and a waiting layout goes on screen if it may, or
     * the room waiting to be made.
     * A focused planet that is gliding is followed. The strip's focus is followed to the place the glide ends at too,
     * with nothing allocated: it is re-aimed every frame of a glide.
     */
    update(nowMs: number): void {
      if (!Number.isFinite(nowMs)) return;
      const gliding = glide !== null;
      if (glide !== null) {
        const t = (nowMs - glide.startMs) / (SCENE.rerankGlideSec * 1000);
        if (t >= 1 || reduced) glide = null;
        else glide.k = easeInOut(t);
      }
      catchUp(nowMs);
      if (focusOn !== null && centred) {
        if (gliding || glide !== null) centre(focusOn);
        return;
      }
      const p = focusOn === null ? undefined : planetOf(focusOn);
      if (p !== undefined && glide !== null) focus(p);
    },

    /** The model on screen: the newest content at the places of the layout applied. Null before any model. */
    shown(): SkyModel | null {
      return model;
    },

    /** The glide under way: from the newest content at the old places, to the model on screen, `k` of the way. */
    glide(): { from: SkyModel; to: SkyModel; k: number } | null {
      return glide === null || model === null ? null : { from: glide.model, to: model, k: glide.k };
    },

    /** What is drawn now, for picking and the tooltip: the model on screen, or mid-glide its planets on their way. */
    drawn(): SkyModel | null {
      return drawnModel();
    },

    /** Mid-glide, where a planet's dot is on the compass now; null when it is not gliding (or not there). */
    azNow(id: string): number | null {
      if (glide === null || layout === null) return null;
      const from = glide.places.get(id);
      const to = layout.get(id);
      if (from === undefined || to === undefined) return null;
      return blendInto(scratch, from, to, glide.k).az;
    },

    select,
    stepBack,

    /**
     * A press at (x, y). With `turnR` (SkyView gives it for a press in the selected planet's turn area, the long radius
     * of its outermost orbit in css px) the press turns that planet's system rather than the sky, when it has moons or
     * pieces.
     */
    dragStart(x: number, y: number, o?: { turnR: number }): void {
      settle();
      dragging = false;
      const turnR = o !== undefined && Number.isFinite(o.turnR) && o.turnR > 0 && turnable() ? o.turnR : null;
      press = vp !== null && finite(x, y) ? { x, y, lastX: x, lastY: y, turnR } : null;
      carry = { az: 0, tilt: 0 };
    },

    /**
     * A sideways move turns the azimuth only, an up or down move the tilt only, each by the angle a pixel spans at the
     * centre of the screen at this zoom: there the grabbed direction stays under the pointer, and a sideways drag
     * anywhere never tilts the sky. The tilt limit stops it vertically.
     */
    dragMove(x: number, y: number): void {
      settle();
      if (press === null || vp === null || !finite(x, y)) return;
      if (press.turnR !== null) {
        // A turn of the held planet: only the sideways movement counts, by -dx / turnR radians; the camera stays.
        if (!dragging) {
          if (Math.hypot(x - press.x, y - press.y) < SCENE.clickPx) return;
          dragging = true;
          turned = true;
        }
        stances.turnBy(-(x - press.lastX) / press.turnR);
        press.lastX = x;
        press.lastY = y;
        return;
      }
      if (!dragging) {
        if (Math.hypot(x - press.x, y - press.y) < SCENE.clickPx) return;
        dragging = true;
        // The focus is let go; how far in the view is zoomed is kept (close-up round, 3).
        focusOn = null;
        zooming = false;
      }
      const perPx = DEG / (SCENE.focalRef * vp.scale * camera.zoom);
      const c = clampCamera({ az: camera.az - (x - press.lastX) * perPx, tilt: camera.tilt + (y - press.lastY) * perPx, zoom: camera.zoom }, cameraTiltLimit());
      press.lastX = x;
      press.lastY = y;
      if (!finite(perPx)) return;
      carry = { az: turnDelta(camera.az, c.az), tilt: c.tilt - camera.tilt };
      moved = true;
      camera = c;
      target = { ...c };
    },

    dragEnd(): void {
      settle();
      // A turn of the held planet stays where it was put: nothing is carried on.
      if (dragging && press !== null && press.turnR === null && !reduced) aim({ az: camera.az + carry.az * RELEASE_CARRY, tilt: camera.tilt + carry.tilt * RELEASE_CARRY, zoom: camera.zoom });
      dragging = false;
      press = null;
      carry = { az: 0, tilt: 0 };
    },

    key(k: ControllerKey): void {
      settle();
      if (k === '[' || k === ']') {
        // The held planet turns by turnKeyDeg a press: ] as a drag to the right turns it, [ as one to the left.
        if (!turnable()) return;
        stances.turnBy((k === '[' ? 1 : -1) * SCENE.turnKeyDeg * RAD);
        turned = true;
        return;
      }
      if (k === 'Escape') {
        // One level at a time: an open coin closes first, keeping its planet and the camera; then the company goes,
        // keeping a constellation it is a star of and the camera; then the constellation, or a launchpad.
        if (selection.coin !== null || held !== null) {
          selection = { ...selection, coin: null };
          held = null;
        } else if (selection.constellation !== null && (selection.planet ?? selection.star) !== null) {
          selection = { ...NOTHING, constellation: selection.constellation, hover: selection.hover };
        } else stepBack();
        return;
      }
      const z = Math.max(1, target.zoom);
      const turn = SCENE.keyTurnDeg / z;
      const tilt = SCENE.keyTiltDeg / z;
      const t = target;
      if (k === 'ArrowLeft') aim({ ...t, az: t.az - turn });
      else if (k === 'ArrowRight') aim({ ...t, az: t.az + turn });
      else if (k === 'ArrowUp') aim({ ...t, tilt: t.tilt + tilt });
      else if (k === 'ArrowDown') aim({ ...t, tilt: t.tilt - tilt });
    },

    /**
     * Zooms in (`factor` over 1) or out on the selected planet, between its selection view and selectZoomMax times it
     * (round-two design, 5; close-up round, 3). On its focus, about the planet; with the view moved off it (a sky drag,
     * an arrow key), where the view is: the target keeps its direction, at the selection view's zoom times `extra`.
     * A selected crowded constellation (more than tickerCrowd vertices) with no planet zooms where the view is, between
     * constellationZoom and crowdZoomMax times it. Nothing with neither selected or on the strip; a factor that is not a
     * finite positive number does nothing.
     */
    zoomBy(factor: number): void {
      settle();
      if (!(Number.isFinite(factor) && factor > 0)) return;
      if (!zoomable()) {
        // A selected crowded constellation: the target keeps its direction, at the constellation zoom times how far in
        // it is to be. How far in it is now is read from the target, so a turn, a drag or a new aim never leaves the
        // rule saying one zoom and the view another.
        if (!crowdZoomable() || (dragging && press !== null && press.turnR === null)) return;
        const now = crowdExtra();
        const to = Math.min(SCENE.crowdZoomMax, Math.max(1, now * factor));
        if (to === now && target.zoom === SCENE.constellationZoom * to) return;
        zooming = zooming || atTarget();
        target = clampCamera({ az: target.az, tilt: target.tilt, zoom: SCENE.constellationZoom * to }, tiltLimit());
        return;
      }
      const p = planetOf(selection.planet!);
      if (p === undefined) return;
      const next = Math.min(SCENE.selectZoomMax, Math.max(1, extra * factor));
      if (onFocus()) {
        extra = next;
        // A zoom begun with the camera at rest on the focus, or one already easing: not one made mid-turn to it.
        zooming = zooming || atTarget();
        focus(p);
        return;
      }
      // At either end of the range nothing changes; nor while a sky drag holds the camera where the pointer puts it.
      if (next === extra || (dragging && press !== null && press.turnR === null)) return;
      extra = next;
      const drawn = drawnPlanet(p);
      const view = focusTarget(drawn.place.dir, drawn.place.radius, vp ?? REFERENCE, 1).zoom;
      // Treated by the edge veil as a zoom on the focus is: begun at rest, or one already easing.
      zooming = zooming || atTarget();
      target = clampCamera({ az: target.az, tilt: target.tilt, zoom: view * extra });
    },

    /** Turns to an azimuth and an elevation (level when none is given, within the tilt limit), at the zoom it has. */
    turnTo(az: number, tilt = 0): void {
      aim({ az, tilt, zoom: target.zoom });
    },

    /**
     * Turns to a planet, centred, at the zoom it has (the strip never zooms in), and keeps it centred while it glides,
     * until something else moves the camera: a drag, a key, another turn. Not a planet on screen: nothing moves.
     */
    centreOn(id: string): void {
      if (planetOf(id) !== undefined) centre(id);
    },

    /**
     * While on, a selected coin that a model does not have is held rather than dropped, and ringed again by the first
     * model that has it (a replay moves back and forth across coins' lives). Turned off, the next model rings it or
     * lets it go, as live.
     */
    holdCoins(on: boolean): void {
      holding = on;
    },

    /**
     * While on (a replay), planets keep the places on screen: no room is made for a system that grew, and a model with
     * the planets, slots and sizes on screen does not wait to bring its own layout at the beat. A change of order or
     * size, or a planet coming or going, is applied as ever. Turned off, room for the newest systems is made at the next
     * update, under the usual holds.
     */
    holdPlaces(on: boolean): void {
      if (keepPlaces === on) return;
      keepPlaces = on;
      if (on || newest === null || layout === null) return;
      if (samePlaces(layout, newest)) return;
      // The newest model was seated at today's places: it waits again, for room at once and its own layout at the beat.
      waiting = true;
      room = roomFor(newest);
    },

    /** The selected coin held for a later model, if any. */
    heldCoin(): string | null {
      return held;
    },

    hover(h: Hit | null): void {
      if (sameHit(h, selection.hover)) return;
      selection = { ...selection, hover: h };
    },

    /**
     * Lets `dtSec` of time pass: the camera eases toward its target, or is there at once under reduced motion. The
     * scene clock is at `sceneSec` now: the held planet's own time stands still.
     */
    tick(dtSec: number, sceneSec: number): void {
      settle();
      if (Number.isFinite(sceneSec)) {
        sceneNow = sceneSec;
        stances.tick(sceneSec);
      }
      const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
      // A sky drag holds the camera where the pointer puts it; a turn of the held planet leaves it to ease on.
      if (dragging && !(press !== null && press.turnR !== null)) {
        // Held still: a release now carries nothing on.
        if (!moved) carry = { az: 0, tilt: 0 };
        moved = false;
        return;
      }
      camera = stepCamera(camera, target, dt, reduced, cameraTiltLimit());
      if (atTarget()) {
        camera = { ...target };
        zooming = false;
      }
    },

    /** Follows the reduced motion setting: from now on camera moves and glides cut. */
    setReducedMotion(on: boolean): void {
      reduced = on;
      if (on) glide = null;
    },
  };
}

export type Controller = ReturnType<typeof createController>;
