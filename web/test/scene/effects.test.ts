import { describe, expect, it, vi } from 'vitest';
import { createEffects, landingOf, MAX_SHOTS, mayFly, type EffectsScene, type PlanetNow } from '../../src/scene/render/effects.js';
import { SCENE } from '../../src/scene/legend.js';
import { hash01 } from '../../src/scene/sky/hash.js';
import { projectTo } from '../../src/scene/sky/project.js';
import type { BeltShape, Camera, Dir, Viewport } from '../../src/scene/types.js';

const VP: Viewport = { w: 1600, h: 900, scale: 1 };
const CAM: Camera = { az: 0, tilt: 0, zoom: 1 };
const BELT: BeltShape = { inner: 1.5, outer: 2.5, squash: 1, tilt: 0 };
/** A belt of next to no size: the landing point is the planet's centre, so every point drawn is a projected direction. */
const DOT: BeltShape = { inner: 1e-9, outer: 1e-9, squash: 1, tilt: 0 };
const RAD = Math.PI / 180;

/** Every call, to the projection and to the context, in the order made: a point drawn can be traced to its direction. */
const LOG: Array<{ op: string; args: number[]; ok?: boolean }> = [];

vi.mock('../../src/scene/sky/project.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/scene/sky/project.js')>();
  return {
    ...real,
    projectTo: (out: { x: number; y: number; z: number }, az: number, el: number, cam: Camera, vp: Viewport) => {
      const ok = real.projectTo(out, az, el, cam, vp);
      LOG.push({ op: 'project', args: [az, el, out.x, out.y], ok });
      return ok;
    },
  };
});

/** A 2D context that records the calls the effects make and ignores the rest. */
function recorder() {
  const calls: Array<{ op: string; args: number[] }> = [];
  const log =
    (op: string) =>
    (...args: unknown[]) => {
      const c = { op, args: args.filter((a): a is number => typeof a === 'number') };
      calls.push(c);
      LOG.push(c);
    };
  const ctx = {
    globalAlpha: 1,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    setLineDash: () => undefined,
    beginPath: () => undefined,
    stroke: () => undefined,
    fill: () => undefined,
    moveTo: log('moveTo'),
    lineTo: log('lineTo'),
    arc: log('arc'),
    drawImage: log('drawImage'),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, of: (op: string) => calls.filter((c) => c.op === op) };
}

const GLOW = () => ({}) as CanvasImageSource;

function scene(
  ctx: CanvasRenderingContext2D,
  clockSec: number,
  planets: Record<string, { at: Dir; belt?: BeltShape }>,
  cam: Camera = CAM,
): EffectsScene {
  return {
    ctx,
    cam,
    vp: VP,
    timeSec: 0,
    clockSec,
    planet: (id: string, out: PlanetNow) => {
      const p = planets[id];
      if (p === undefined) return false;
      out.az = p.at.az;
      out.el = p.at.el;
      out.radius = 20;
      out.belt = p.belt ?? BELT;
      return true;
    },
  };
}

const shot = (companyId: string, from: Dir | null, mint = companyId, belt = BELT) => ({ companyId, from, landing: null, mint, belt });

describe('mayFly', () => {
  it('needs a known factory, motion allowed and a free slot', () => {
    expect(mayFly('pump-fun', true, false, 0)).toBe(true);
    expect(mayFly('pump-fun', true, false, SCENE.maxFlights - 1)).toBe(true);
    expect(mayFly('pump-fun', true, false, SCENE.maxFlights)).toBe(false);
    expect(mayFly(null, true, false, 0)).toBe(false);
    expect(mayFly('pump-fun', false, false, 0)).toBe(false);
    expect(mayFly('pump-fun', true, true, 0)).toBe(false);
  });
});

describe('createEffects', () => {
  it(`keeps at most ${SCENE.maxFlights} in the air across polls; the rest land with the ring alone`, () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    const from = { az: -20, el: -10 };
    const planets = { p: { at: { az: 10, el: 5 } } };
    // Twenty launches over two polls, each played as the renderer does: flying only while a slot is free.
    let flew = 0;
    for (const [clock, n] of [
      [0, 10],
      [0.5, 10],
    ] as const) {
      for (let i = 0; i < n; i++) {
        const fly = mayFly('pump-fun', true, false, fx.flying(clock));
        if (fly) flew += 1;
        fx.launch(shot('p', fly ? from : null, `m${clock}-${i}`), clock);
        expect(fx.flying(clock)).toBeLessThanOrEqual(SCENE.maxFlights);
      }
    }
    expect(flew).toBe(SCENE.maxFlights);
    expect(mayFly('pump-fun', true, false, fx.flying(0.5))).toBe(false);
    // Drawn mid-flight: twelve glowing points, and the eight that did not fly already ringing.
    const r = recorder();
    fx.draw(scene(r.ctx, 1, planets));
    expect(r.of('drawImage')).toHaveLength(SCENE.maxFlights);
    expect(r.of('arc')).toHaveLength(SCENE.maxFlights + 8);
    // Once they land, the slots are free again.
    expect(fx.flying(0.5 + SCENE.flightSec)).toBe(0);
  });

  it('under reduced motion never flies: no trace and no glow, only the ring', () => {
    const fx = createEffects({ reducedMotion: true, glow: GLOW });
    fx.launch(shot('p', { az: -20, el: -10 }), 0);
    expect(fx.flying(0)).toBe(0);
    const r = recorder();
    fx.draw(scene(r.ctx, 0.5, { p: { at: { az: 10, el: 5 } } }));
    expect(r.of('lineTo')).toEqual([]);
    expect(r.of('drawImage')).toEqual([]);
    expect(r.of('arc')).toHaveLength(1);
  });

  it("lands at the piece's own angle when the belt has it, otherwise at one fixed by the mint", () => {
    const pieces = { mints: ['a', 'b'], phase: new Float32Array([0.5, 1.25]), t: new Float32Array([0.2, 0.9]) };
    expect(landingOf(pieces, 'b')).toEqual({ phase: 1.25, t: 0.8999999761581421 });
    expect(landingOf(pieces, 'zzz')).toBeNull();

    // The ring is centred on the belt's outer edge at that angle (no tilt, no squash, scene time 0).
    const centre = { x: 0, y: 0, z: 0 };
    projectTo(centre, 0, 0, CAM, VP);
    const ringAt = (landing: { phase: number; t: number } | null, mint: string) => {
      const fx = createEffects({ reducedMotion: false, glow: GLOW });
      fx.launch({ companyId: 'p', from: null, landing, mint, belt: BELT }, 0);
      const r = recorder();
      fx.draw(scene(r.ctx, 0.5, { p: { at: { az: 0, el: 0 } } }));
      const [x, y] = r.of('arc')[0]!.args as [number, number];
      return Math.atan2(y - centre.y, x - centre.x);
    };
    expect(ringAt({ phase: 1.25, t: 0.9 }, 'b')).toBeCloseTo(1.25, 6);
    const hashed = 2 * Math.PI * hash01('fresh-mint', 'landing');
    expect(Math.cos(ringAt(null, 'fresh-mint'))).toBeCloseTo(Math.cos(hashed), 6);
    expect(Math.sin(ringAt(null, 'fresh-mint'))).toBeCloseTo(Math.sin(hashed), 6);
  });

  it('drops a launch whose planet left the model, in the air or ringing', () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.launch(shot('gone', { az: -20, el: -10 }), 0);
    fx.launch(shot('gone', null, 'ring'), 0);
    expect(fx.flying(0.1)).toBe(1);
    const r = recorder();
    fx.draw(scene(r.ctx, 0.5, {}));
    expect(r.calls).toEqual([]);
    expect(fx.flying(0.5)).toBe(0);
    // It does not come back when the planet does.
    const again = recorder();
    fx.draw(scene(again.ctx, 0.6, { gone: { at: { az: 0, el: 0 } } }));
    expect(again.calls).toEqual([]);
  });

  /** Whether a direction is in front of a level camera, worked out here rather than by the projection. */
  const inFront = (az: number, el: number): boolean => Math.cos(el * RAD) * Math.cos((az - CAM.az) * RAD) > 0;

  for (const [name, from, to] of [
    ['a factory behind the viewer', { az: 180, el: -5 }, { az: 15, el: 4 }],
    ['a planet behind the viewer', { az: -10, el: -12 }, { az: 175, el: 6 }],
  ] as const) {
    it(`with ${name}, every point drawn is finite and comes from a direction in front: no line crosses from behind`, () => {
      const fx = createEffects({ reducedMotion: false, glow: GLOW });
      fx.launch(shot('p', from, 'p', DOT), 0);
      let drawn = 0;
      for (const clock of [0.2, 0.6, 1.2, 2.4, 3]) {
        LOG.length = 0;
        const r = recorder();
        fx.draw(scene(r.ctx, clock, { p: { at: to, belt: DOT } }));
        for (const c of r.calls) for (const v of c.args) expect(Number.isFinite(v)).toBe(true);
        // Each point of the trace is the projection made just before it, which succeeded, of a direction in front.
        for (let i = 0; i < LOG.length; i++) {
          const c = LOG[i]!;
          if (c.op !== 'moveTo' && c.op !== 'lineTo') continue;
          drawn += 1;
          const p = LOG.slice(0, i).reverse().find((x) => x.op === 'project')!;
          expect(p.ok).toBe(true);
          expect(inFront(p.args[0]!, p.args[1]!)).toBe(true);
          expect(Math.hypot(c.args[0]! - p.args[2]!, c.args[1]! - p.args[3]!)).toBeLessThan(1e-3);
        }
        // A line piece only ever joins two such points in a row: a failed projection breaks the line.
        let open = false;
        for (const c of LOG) {
          if (c.op === 'project' && c.ok === false) open = false;
          else if (c.op === 'moveTo') open = true;
          else if (c.op === 'lineTo') expect(open).toBe(true);
        }
      }
      // Part of the way is in front, so something was drawn; and the planet behind gets no ring.
      expect(drawn).toBeGreaterThan(0);
    });
  }

  it(`keeps at most ${MAX_SHOTS} launches waiting while no frame draws, dropping the oldest, and forgets those already over`, () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    for (let i = 0; i < 300; i++) fx.launch(shot('p', null, `r${i}`), 0);
    const r = recorder();
    fx.draw(scene(r.ctx, 0.1, { p: { at: { az: 0, el: 0 } } }));
    expect(r.of('arc')).toHaveLength(MAX_SHOTS);
    // Launches played long after the last frame do not bring back the ones that were over by then.
    const later = createEffects({ reducedMotion: false, glow: GLOW });
    for (let i = 0; i < 10; i++) later.launch(shot('p', null, `a${i}`), 0);
    later.launch(shot('p', null, 'b'), 100);
    const r2 = recorder();
    later.draw(scene(r2.ctx, 100.1, { p: { at: { az: 0, el: 0 } } }));
    expect(r2.of('arc')).toHaveLength(1);
    // The cap drops a ringing launch before one in the air.
    const mixed = createEffects({ reducedMotion: false, glow: GLOW });
    mixed.launch(shot('p', { az: -20, el: 0 }, 'flying'), 0);
    for (let i = 0; i < MAX_SHOTS + 5; i++) mixed.launch(shot('p', null, `x${i}`), 0);
    expect(mixed.flying(0.1)).toBe(1);
  });
});
