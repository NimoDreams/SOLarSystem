// What the sky is looking at and what is selected (visual direction 6, 6.1, 6.2): turning by drag and keys, the
// camera's target and its easing, the selection and the hover. No React, no drawing: SkyView feeds it the pointer,
// the keys, the model and the clock, and reads its state each frame.
import { SCENE } from './legend.js';
import { clampCamera, focusTarget, LANDING, stepCamera, turnDelta } from './sky/camera.js';
import { unproject } from './sky/project.js';
import type { Camera, Dir, Hit, Selection, SkyModel, SkyPlanet, Viewport } from './types.js';

export interface ControllerState {
  camera: Camera;
  target: Camera;
  selection: Selection;
  dragging: boolean;
}

export type ControllerKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Escape';

const NOTHING: Selection = { planet: null, coin: null, star: null, hover: null };
/** A release carries the last move on for this many moves' worth, easing out. */
const RELEASE_CARRY = 4;
/** Closer than this to the target in every field, the camera is there. */
const ARRIVED = 1e-4;
/** The drag solves for the camera that keeps the grabbed direction under the pointer in a few refinements. */
const DRAG_STEPS = 4;
/** The size focus targets are worked out for before the sky has a size of its own. */
const REFERENCE: Viewport = { w: 1600, h: 900, scale: 1 };

const sameHit = (a: Hit | null, b: Hit | null): boolean => JSON.stringify(a) === JSON.stringify(b);
const finite = (...v: number[]): boolean => v.every(Number.isFinite);
const isCoinOf = (p: SkyPlanet, mint: string): boolean => p.moons.some((m) => m.mint === mint) || p.pieces.mints.includes(mint);

export function createController(o: { reducedMotion: boolean }) {
  let reduced = o.reducedMotion;
  let model: SkyModel | null = null;
  let vp: Viewport | null = null;
  let camera: Camera = { ...LANDING };
  let target: Camera = { ...LANDING };
  let selection: Selection = NOTHING;
  let dragging = false;
  /** The press being followed: where it went down and the direction it grabbed. */
  let press: { x: number; y: number; grab: Dir } | null = null;
  /** The last move of the drag, carried on after release; zeroed when a frame passes with no move. */
  let carry = { az: 0, tilt: 0 };
  let moved = false;
  /** The planet the target is the focus of, until something else moves the camera: a new size or model re-aims it. */
  let focusOn: string | null = null;

  const planetOf = (id: string): SkyPlanet | undefined => model?.planets.find((p) => p.id === id);
  const starOf = (id: string) => model?.stars.find((s) => s.id === id);

  function aim(c: Camera): void {
    target = clampCamera(c);
    focusOn = null;
  }

  function focus(p: SkyPlanet): void {
    target = clampCamera(focusTarget(p.place.dir, p.place.radius, vp ?? REFERENCE));
    focusOn = p.id;
  }

  function stepBack(): void {
    selection = selection.hover === null ? NOTHING : { ...NOTHING, hover: selection.hover };
    // The current direction, at the landing zoom.
    aim({ az: camera.az, tilt: camera.tilt, zoom: LANDING.zoom });
  }

  function select(what: { company: string | null; coin: string | null }, so: { turn: boolean }): void {
    if (what.company === null) {
      stepBack();
      return;
    }
    const planet = planetOf(what.company);
    if (planet !== undefined) {
      // A coin that is not one of the planet's bodies this minute (a faded coin from the tables) has nothing to ring.
      const coin = what.coin !== null && isCoinOf(planet, what.coin) ? what.coin : null;
      selection = { planet: planet.id, coin, star: null, hover: selection.hover };
      if (so.turn) focus(planet);
      return;
    }
    const star = starOf(what.company);
    if (star !== undefined) {
      selection = { planet: null, coin: null, star: star.id, hover: selection.hover };
      if (so.turn) aim({ az: star.dir.az, tilt: star.dir.el, zoom: LANDING.zoom });
      return;
    }
    stepBack();
  }

  return {
    state(): ControllerState {
      return { camera: { ...camera }, target: { ...target }, selection, dragging };
    },

    /** The model and the size the sky has now. Keeps what is selected while it is still there (Review Focus 3). */
    setModel(m: SkyModel, size: Viewport): void {
      model = m;
      if (finite(size.w, size.h, size.scale) && size.w > 0 && size.h > 0 && size.scale > 0) vp = size;
      const s = selection;
      const company = s.planet ?? s.star;
      if (company !== null) {
        const planet = planetOf(company);
        const star = starOf(company);
        if (planet !== undefined) {
          const coin = s.coin !== null && isCoinOf(planet, s.coin) ? s.coin : null;
          selection = { planet: planet.id, coin, star: null, hover: null };
          if (focusOn === planet.id) focus(planet);
        } else if (star !== undefined) {
          // The company is still there, now as a star: it stays selected, and its coin goes.
          selection = { planet: null, coin: null, star: star.id, hover: null };
        } else {
          selection = NOTHING;
          stepBack();
        }
      } else if (s.hover !== null) {
        selection = NOTHING;
      }
      if (focusOn !== null && planetOf(focusOn) === undefined) focusOn = null;
    },

    select,
    stepBack,

    dragStart(x: number, y: number): void {
      dragging = false;
      press = vp !== null && finite(x, y) ? { x, y, grab: unproject(x, y, camera, vp) } : null;
      carry = { az: 0, tilt: 0 };
      if (press !== null && !finite(press.grab.az, press.grab.el)) press = null;
    },

    dragMove(x: number, y: number): void {
      if (press === null || vp === null || !finite(x, y)) return;
      if (!dragging) {
        if (Math.hypot(x - press.x, y - press.y) < SCENE.clickPx) return;
        dragging = true;
        focusOn = null;
      }
      // The camera under which the grabbed direction is under the pointer: each step moves the camera by what the
      // pointer's direction misses by. The tilt limit can stop it short vertically.
      let c = camera;
      for (let k = 0; k < DRAG_STEPS; k++) {
        const d = unproject(x, y, c, vp);
        if (!finite(d.az, d.el)) break;
        c = clampCamera({ az: c.az + turnDelta(d.az, press.grab.az), tilt: c.tilt + (press.grab.el - d.el), zoom: c.zoom });
      }
      carry = { az: turnDelta(camera.az, c.az), tilt: c.tilt - camera.tilt };
      moved = true;
      camera = c;
      target = { ...c };
    },

    dragEnd(): void {
      if (dragging && !reduced) aim({ az: camera.az + carry.az * RELEASE_CARRY, tilt: camera.tilt + carry.tilt * RELEASE_CARRY, zoom: camera.zoom });
      dragging = false;
      press = null;
      carry = { az: 0, tilt: 0 };
    },

    key(k: ControllerKey): void {
      if (k === 'Escape') {
        stepBack();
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

    /** Turns to an azimuth and levels the tilt, at the zoom it has. */
    turnTo(az: number): void {
      aim({ az, tilt: 0, zoom: target.zoom });
    },

    hover(h: Hit | null): void {
      if (sameHit(h, selection.hover)) return;
      selection = { ...selection, hover: h };
    },

    /** Lets `dtSec` of time pass: the camera eases toward its target, or is there at once under reduced motion. */
    tick(dtSec: number): void {
      const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
      if (dragging) {
        // Held still: a release now carries nothing on.
        if (!moved) carry = { az: 0, tilt: 0 };
        moved = false;
        return;
      }
      const next = stepCamera(camera, target, dt, reduced);
      const there =
        Math.abs(turnDelta(next.az, target.az)) < ARRIVED && Math.abs(next.tilt - target.tilt) < ARRIVED && Math.abs(next.zoom - target.zoom) < ARRIVED;
      camera = there ? { ...target } : next;
    },

    /** Follows the reduced motion setting: from now on camera moves cut. */
    setReducedMotion(on: boolean): void {
      reduced = on;
    },
  };
}

export type Controller = ReturnType<typeof createController>;
