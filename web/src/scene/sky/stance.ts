// How a planet's system is held (round-two design, 5): its own clock's lag behind the scene's, and how far it has been
// turned by hand. A selected planet is held: its lag grows with the scene's time, so its moons and belt stand still,
// and on release it keeps its stance and moves on from where it stood, with no jump. Everything that places a moon or
// a piece (the overlay, the belt shader, the effects, the picking) reads its planet's angle as
// phase + speed * (timeSec - lag) + turn.
import type { SkyPlanet } from '../types.js';

export interface Stance {
  /** Seconds the planet's own clock is behind the scene's. */
  lag: number;
  /** Radians its moons and belt are turned by, on top of their own motion. */
  turn: number;
}

/** A planet never held: on the scene's clock, unturned. */
export const AT_REST: Readonly<Stance> = Object.freeze({ lag: 0, turn: 0 });

export function createStances() {
  const stances = new Map<string, Stance>();
  /** The planet held, its lag when the hold began, and the scene time it began at. */
  let held: string | null = null;
  let heldStance: Stance | null = null;
  let baseLag = 0;
  let fromSec = 0;

  function tick(timeSec: number): void {
    if (heldStance === null || !Number.isFinite(timeSec)) return;
    // Not clamped: a scene clock started again (a new renderer) still finds the held planet where it stood.
    heldStance.lag = baseLag + (timeSec - fromSec);
  }

  return {
    /** Holds `id` from scene time `timeSec` (null: nothing held). The planet held before keeps its stance. */
    hold(id: string | null, timeSec: number): void {
      const t = Number.isFinite(timeSec) ? timeSec : fromSec;
      // The planet let go keeps the lag it has at this moment, so it moves on from where it stood.
      tick(t);
      held = id;
      if (id === null) {
        heldStance = null;
        return;
      }
      let s = stances.get(id);
      if (s === undefined) {
        s = { lag: 0, turn: 0 };
        stances.set(id, s);
      }
      heldStance = s;
      baseLag = s.lag;
      fromSec = t;
    },
    /** Call every frame: the held planet's lag grows so its own time stands still. */
    tick,
    /** Adds to the held planet's turn; nothing when none is held. */
    turnBy(rad: number): void {
      if (heldStance === null || !Number.isFinite(rad)) return;
      heldStance.turn += rad;
    },
    of(id: string): Readonly<Stance> {
      return stances.get(id) ?? AT_REST;
    },
    held(): string | null {
      return held;
    },
  };
}

export type Stances = ReturnType<typeof createStances>;

/**
 * The outermost orbit of a planet's system, in planet radii: what a drag inside turns, and where the turn hint sits.
 * The further of its belt's outer edge (when it has pieces) and its outermost moon's orbit (moons circle outside the
 * belt); 0 when it has neither, and then nothing turns.
 */
export function outermostOrbit(p: Pick<SkyPlanet, 'belt' | 'pieces' | 'moons'>): number {
  const belt = p.pieces.mints.length > 0 ? p.belt.outer : 0;
  const moon = p.moons.length > 0 ? p.moons[p.moons.length - 1]!.orbit : 0;
  return Math.max(belt, moon);
}
