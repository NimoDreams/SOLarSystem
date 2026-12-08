import { keys } from '@solarsystem/shared';
import { describe, expect, it, vi } from 'vitest';
import type { Fetcher } from '../../src/data/fetch.js';
import { createStore, type Data } from '../../src/data/store.js';
import { buildHistory, companiesAt, moonRowsAt, tierChangesBetween } from '../../src/replay/history.js';
import { buildSky } from '../../src/scene/sky/model.js';
import { sampleFiles } from '../data-fixtures.js';
import { coinOf, createEffects, emptyCoin, landingOf, MAX_MOVES, MAX_SHOTS, mayFly, startMove, wasOf, type CoinNow, type EffectsScene, type PlanetNow } from '../../src/scene/render/effects.js';
import { SCENE } from '../../src/scene/legend.js';
import { ORBIT_STYLE } from '../../src/scene/render/overlay.js';
import { PALETTE } from '../../src/scene/palette.js';
import { pieceSpeed, piecePoint } from '../../src/scene/sky/belt.js';
import { hash01 } from '../../src/scene/sky/hash.js';
import { moonPosition } from '../../src/scene/sky/moons.js';
import { planetScale, projectTo } from '../../src/scene/sky/project.js';
import type { BeltShape, Camera, Dir, SceneEvent, SkyModel, SkyMoon, SkyPlanet, Viewport } from '../../src/scene/types.js';

const VP: Viewport = { w: 1600, h: 900, scale: 1 };
const CAM: Camera = { az: 0, tilt: 0, zoom: 1 };
const BELT: BeltShape = { inner: 1.5, outer: 2.5, squash: 1, tilt: 0 };
/** A belt of next to no size: the landing point is the planet's centre, so every point drawn is a projected direction. */
const DOT: BeltShape = { inner: 1e-9, outer: 1e-9, squash: 1, tilt: 0 };
const RAD = Math.PI / 180;

/** Every call, to the projection and to the context, in the order made: a point drawn can be traced to its direction. */
const LOG: Array<{ op: string; args: number[]; ok?: boolean; fill?: string; stroke?: string; alpha?: number; comp?: string }> = [];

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
  const calls: Array<{ op: string; args: number[]; fill: string; stroke: string; alpha: number; comp: string }> = [];
  const log =
    (op: string) =>
    (...args: unknown[]) => {
      const c = { op, args: args.filter((a): a is number => typeof a === 'number'), fill: ctx.fillStyle, stroke: ctx.strokeStyle, alpha: ctx.globalAlpha, comp: ctx.globalCompositeOperation };
      calls.push(c);
      LOG.push(c);
    };
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    setLineDash: () => undefined,
    beginPath: () => undefined,
    stroke: log('stroke'),
    fill: log('fill'),
    moveTo: log('moveTo'),
    lineTo: log('lineTo'),
    arc: log('arc'),
    ellipse: log('ellipse'),
    drawImage: log('drawImage'),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, of: (op: string) => calls.filter((c) => c.op === op) };
}

const GLOW = () => ({}) as CanvasImageSource;

function scene(
  ctx: CanvasRenderingContext2D,
  clockSec: number,
  planets: Record<string, { at: Dir; belt?: BeltShape; lag?: number; turn?: number }>,
  cam: Camera = CAM,
  o: { timeSec?: number; coins?: Record<string, Partial<CoinNow> & { as: 'piece' | 'moon' }>; hints?: number[] } = {},
): EffectsScene {
  return {
    ctx,
    cam,
    vp: VP,
    timeSec: o.timeSec ?? 0,
    clockSec,
    coin: (_id: string, mint: string, out: CoinNow, hint: number) => {
      o.hints?.push(hint);
      const c = o.coins?.[mint];
      if (c === undefined) return null;
      Object.assign(out, c);
      return c.as;
    },
    planet: (id: string, out: PlanetNow) => {
      const p = planets[id];
      if (p === undefined) return false;
      out.az = p.at.az;
      out.el = p.at.el;
      out.radius = 20;
      out.belt = p.belt ?? BELT;
      out.lag = p.lag ?? 0;
      out.turn = p.turn ?? 0;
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

  it('on a held and turned planet the ring lands where its belt is drawn: at its own time, turned (round-two design, 5)', () => {
    const centre = { x: 0, y: 0, z: 0 };
    projectTo(centre, 0, 0, CAM, VP);
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.launch({ companyId: 'p', from: null, landing: { phase: 1.25, t: 0.5 }, mint: 'b', belt: BELT }, 0);
    const r = recorder();
    fx.draw(scene(r.ctx, 0.5, { p: { at: { az: 0, el: 0 }, lag: 30, turn: 0.4 } }, CAM, { timeSec: 40 }));
    const [x, y] = r.of('arc')[0]!.args as [number, number];
    const want = 1.25 + pieceSpeed(BELT, 0.5) * (40 - 30) + 0.4;
    const got = Math.atan2(y - centre.y, x - centre.x);
    expect(Math.cos(got)).toBeCloseTo(Math.cos(want), 6);
    expect(Math.sin(got)).toBeCloseTo(Math.sin(want), 6);
  });

  it('on a held and turned planet a promotion ends on the moon where the overlay draws it (round-two design, 5)', () => {
    const moon: SkyMoon = { mint: 'm', name: null, orbit: 3, radius: 4, share: 0, speed: 0.1, phase: 0.7 };
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    const from = emptyCoin();
    from.phase = 2;
    from.t = 0.5;
    fx.move({ kind: 'promoted', companyId: 'p', mint: 'm', from }, 0);
    const r = recorder();
    fx.draw(scene(r.ctx, SCENE.promoteSec * 0.99, { p: { at: { az: 0, el: 0 }, belt: { ...BELT, squash: 0.4, tilt: 0.2 }, lag: 25, turn: -0.6 } }, CAM, {
      timeSec: 60,
      coins: { m: { as: 'moon', phase: moon.phase, speed: moon.speed, orbit: moon.orbit, radius: moon.radius, index: 0 } },
    }));
    const centre = { x: 0, y: 0, z: 0 };
    projectTo(centre, 0, 0, CAM, VP);
    const px = VP.scale * planetScale(CAM.zoom, centre.z);
    const at = moonPosition({ ...BELT, squash: 0.4, tilt: 0.2 }, moon, 60 - 25, -0.6);
    const mx = centre.x + at.x * 20 * px;
    const my = centre.y + at.y * 20 * px;
    // The moon's disc is drawn there.
    expect(r.of('arc').some((c) => Math.hypot(c.args[0]! - mx, c.args[1]! - my) < 1e-6)).toBe(true);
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

describe('promotions and demotions', () => {
  const AT = { az: 0, el: 0 };
  /** The belt piece the coin was, and the moon it is now (orbit in planet radii, radius in css px). */
  const PIECE = { phase: 0.4, t: 0.5 };
  const MOON: SkyMoon = { mint: 'm', name: null, orbit: 3, radius: 5, share: 0.5, speed: 0.1, phase: 2.2 };
  const asMoon = { as: 'moon' as const, phase: MOON.phase, speed: MOON.speed, orbit: MOON.orbit, radius: MOON.radius, index: 0 };
  const asPiece = { as: 'piece' as const, ...PIECE, index: 7 };
  const promoted = (mint = 'm', companyId = 'p') => ({ kind: 'promoted' as const, companyId, mint, from: { ...PIECE, orbit: 0, speed: 0, radius: 0, index: 7 } });
  const demoted = (mint = 'm') => ({ kind: 'demoted' as const, companyId: 'p', mint, from: { phase: MOON.phase, t: 0, orbit: MOON.orbit, speed: MOON.speed, radius: MOON.radius, index: 0 } });

  /** Where the scene draws a point given in planet radii from the centre of a planet of radius 20 at AT. */
  function onScreen(at: { x: number; y: number }): { x: number; y: number } {
    const c = { x: 0, y: 0, z: 0 };
    projectTo(c, AT.az, AT.el, CAM, VP);
    const unit = 20 * VP.scale * planetScale(CAM.zoom, c.z);
    return { x: c.x + at.x * unit, y: c.y + at.y * unit };
  }

  it(`a promotion draws for promoteSec (${SCENE.promoteSec} s), in gold, and then nothing`, () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.move(promoted(), 0);
    expect(fx.moving(0)).toBe(1);
    for (const clock of [0.05, SCENE.promoteSec / 2, SCENE.promoteSec - 0.01]) {
      const r = recorder();
      fx.draw(scene(r.ctx, clock, { p: { at: AT } }, CAM, { coins: { m: asMoon } }));
      expect(r.of('drawImage')).toHaveLength(1);
      expect(r.of('arc').some((c) => c.fill === PALETTE['--gold-glow'])).toBe(true);
    }
    expect(fx.busy()).toBe(true);
    const after = recorder();
    fx.draw(scene(after.ctx, SCENE.promoteSec + 0.01, { p: { at: AT } }, CAM, { coins: { m: asMoon } }));
    expect(after.calls).toEqual([]);
    expect(fx.moving(SCENE.promoteSec + 0.01)).toBe(0);
    // One more frame clears the last of it; then nothing is to be drawn.
    fx.draw(scene(recorder().ctx, SCENE.promoteSec + 0.02, { p: { at: AT } }));
    expect(fx.busy()).toBe(false);
  });

  it("starts at the belt piece and ends at the moon's position at that time, where a thin gold ring closes on it", () => {
    const timeSec = 37;
    const draw = (clock: number) => {
      const fx = createEffects({ reducedMotion: false, glow: GLOW });
      fx.move(promoted(), 0);
      const r = recorder();
      fx.draw(scene(r.ctx, clock, { p: { at: AT } }, CAM, { timeSec, coins: { m: asMoon } }));
      return r;
    };
    // The point is the gold disc of the point's own radius; its glow is centred on it.
    const point = (r: ReturnType<typeof recorder>) => {
      const [x, y, rr] = r.of('arc').find((c) => c.fill === PALETTE['--gold-glow'])!.args as [number, number, number];
      return { x, y, r: rr };
    };
    const piece = onScreen(piecePoint(BELT, PIECE.t, PIECE.phase + pieceSpeed(BELT, PIECE.t) * timeSec));
    const moon = onScreen(moonPosition(BELT, MOON, timeSec));
    const first = point(draw(1e-6));
    expect(first.x).toBeCloseTo(piece.x, 3);
    expect(first.y).toBeCloseTo(piece.y, 3);
    const last = draw(SCENE.promoteSec * (1 - 1e-4));
    expect(point(last).x).toBeCloseTo(moon.x, 3);
    expect(point(last).y).toBeCloseTo(moon.y, 3);
    // The ring, gold and stroked, is centred on the moon and lies just outside its disc.
    // (The arc a gold stroke draws.)
    const ring = last.calls.find((c, i) => c.op === 'arc' && last.calls[i + 1]?.op === 'stroke' && last.calls[i + 1]?.stroke === PALETTE['--gold']);
    expect(ring).toBeDefined();
    const [rx, ry, rr] = ring!.args as [number, number, number];
    expect(rx).toBeCloseTo(moon.x, 6);
    expect(ry).toBeCloseTo(moon.y, 6);
    const c = { x: 0, y: 0, z: 0 };
    projectTo(c, AT.az, AT.el, CAM, VP);
    const disc = MOON.radius * VP.scale * planetScale(CAM.zoom, c.z);
    expect(rr).toBeGreaterThan(disc);
    expect(rr).toBeLessThan(disc + 4);
  });

  it('under reduced motion draws nothing', () => {
    const fx = createEffects({ reducedMotion: true, glow: GLOW });
    fx.move(promoted(), 0);
    fx.move(demoted('d'), 0);
    expect(fx.moving(0)).toBe(0);
    const r = recorder();
    fx.draw(scene(r.ctx, 0.5, { p: { at: AT } }, CAM, { coins: { m: asMoon, d: asPiece } }));
    expect(r.calls).toEqual([]);
  });

  it(`runs at most ${MAX_MOVES} at once, across steps: a seventh draws nothing`, () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    const coins: Record<string, typeof asMoon> = {};
    // Three in one step, four in the next while the first three still run.
    for (let i = 0; i < 3; i++) fx.move(promoted(`a${i}`), 0);
    for (let i = 0; i < 4; i++) fx.move(promoted(`b${i}`), 0.5);
    for (let i = 0; i < 3; i++) coins[`a${i}`] = asMoon;
    for (let i = 0; i < 4; i++) coins[`b${i}`] = asMoon;
    expect(fx.moving(0.5)).toBe(MAX_MOVES);
    const r = recorder();
    fx.draw(scene(r.ctx, 0.6, { p: { at: AT } }, CAM, { coins }));
    expect(r.of('drawImage')).toHaveLength(MAX_MOVES);
    // Once those are over, a new one runs.
    fx.move(promoted('c'), 0.5 + SCENE.promoteSec);
    expect(fx.moving(0.5 + SCENE.promoteSec)).toBe(1);
  });

  it('a demotion runs the other way in ink, with no glow and no ring', () => {
    const timeSec = 11;
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.move(demoted(), 0);
    const r = recorder();
    fx.draw(scene(r.ctx, 1e-6, { p: { at: AT } }, CAM, { timeSec, coins: { m: asPiece } }));
    expect(r.of('drawImage')).toEqual([]);
    for (const c of r.of('arc')) {
      expect(c.fill).not.toBe(PALETTE['--gold-glow']);
      expect(c.stroke).not.toBe(PALETTE['--gold']);
    }
    // It starts at the moon, as a point in ink over the moon's disc at its full size.
    const moon = onScreen(moonPosition(BELT, MOON, timeSec));
    const inks = r.of('arc').filter((c) => c.fill === PALETTE['--ink']);
    expect(inks.length).toBeGreaterThan(0);
    for (const c of inks) {
      expect(c.args[0]).toBeCloseTo(moon.x, 3);
      expect(c.args[1]).toBeCloseTo(moon.y, 3);
    }
    // And ends at the belt piece it is now.
    const late = recorder();
    fx.draw(scene(late.ctx, SCENE.promoteSec * (1 - 1e-4), { p: { at: AT } }, CAM, { timeSec, coins: { m: asPiece } }));
    const piece = onScreen(piecePoint(BELT, PIECE.t, PIECE.phase + pieceSpeed(BELT, PIECE.t) * timeSec));
    const p = late.of('arc').filter((c) => c.fill === PALETTE['--ink']).at(-1)!;
    expect(p.args[0]).toBeCloseTo(piece.x, 3);
    expect(p.args[1]).toBeCloseTo(piece.y, 3);
  });

  it('draws nothing while the coin is not drawn where it goes, and nothing for a planet behind the viewer', () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.move(promoted(), 0);
    const r = recorder();
    // The model has no moon for it (yet): no position is invented.
    fx.draw(scene(r.ctx, 0.2, { p: { at: AT } }, CAM, { coins: { m: asPiece } }));
    expect(r.calls).toEqual([]);
    expect(fx.moving(0.2)).toBe(1);

    const behind = createEffects({ reducedMotion: false, glow: GLOW });
    behind.move(promoted(), 0);
    const rb = recorder();
    behind.draw(scene(rb.ctx, 0.2, { p: { at: { az: 180, el: 0 } } }, CAM, { coins: { m: asMoon } }));
    expect(rb.calls).toEqual([]);
    // Behind the viewer when it starts, it is not shown at all: turning to it later shows nothing.
    expect(behind.moving(0.2)).toBe(0);
    const again = recorder();
    behind.draw(scene(again.ctx, 0.3, { p: { at: AT } }, CAM, { coins: { m: asMoon } }));
    expect(again.calls).toEqual([]);
  });

  it("coinOf finds a coin as its planet has it now: a belt piece, a moon, or neither", () => {
    const planet = {
      pieces: { mints: ['x', 'y'], phase: new Float32Array([0.5, 1.5]), t: new Float32Array([0.25, 0.75]) },
      moons: [MOON],
    } as unknown as SkyPlanet;
    const out: CoinNow = emptyCoin();
    expect(coinOf(planet, 'y', out)).toBe('piece');
    expect(out).toMatchObject({ phase: 1.5, t: 0.75, index: 1 });
    expect(coinOf(planet, 'm', out)).toBe('moon');
    expect(out).toMatchObject({ phase: MOON.phase, orbit: MOON.orbit, speed: MOON.speed, radius: MOON.radius, index: 0 });
    expect(coinOf(planet, 'zzz', out)).toBeNull();
    // A hint that still names the coin is taken; a stale one (the belt changed) falls back to the search.
    expect(coinOf(planet, 'x', out, 0)).toBe('piece');
    expect(out.index).toBe(0);
    expect(coinOf(planet, 'y', out, 0)).toBe('piece');
    expect(out.index).toBe(1);
    expect(coinOf(planet, 'm', out, 1)).toBe('moon');
    expect(coinOf(planet, 'zzz', out, 0)).toBeNull();
  });

  /** The orbit strokes a move draws (not the clear): [centre x, centre y, a, b, tilt, start, end], with their opacity. */
  const orbits = (r: ReturnType<typeof recorder>) =>
    r.calls.filter((c, i) => c.op === 'ellipse' && c.comp === 'source-over' && r.calls.slice(i + 1).find((d) => d.op === 'stroke')?.stroke === ORBIT_STYLE);

  it('on a promotion the new orbit draws itself behind the point: its sweep grows with the share and is whole at the end', () => {
    const timeSec = 5;
    let last = -1;
    for (const share of [0.1, 0.3, 0.6, 0.9, 1 - 1e-4]) {
      const fx = createEffects({ reducedMotion: false, glow: GLOW });
      fx.move(promoted(), 0);
      const r = recorder();
      fx.draw(scene(r.ctx, share * SCENE.promoteSec, { p: { at: AT } }, CAM, { timeSec, coins: { m: asMoon } }));
      // The overlay's whole orbit is cleared first.
      const clear = r.of('ellipse').filter((c) => c.comp === 'destination-out');
      expect(clear).toHaveLength(1);
      expect(clear[0]!.args[6]! - clear[0]!.args[5]!).toBeCloseTo(2 * Math.PI, 9);
      const drawn = orbits(r);
      expect(drawn).toHaveLength(1);
      const [, , a, b, , start, end] = drawn[0]!.args as number[];
      const sweep = end! - start!;
      expect(sweep).toBeGreaterThan(last);
      last = sweep;
      // On the moon's own orbit, ending at the point.
      const c = { x: 0, y: 0, z: 0 };
      projectTo(c, AT.az, AT.el, CAM, VP);
      expect(a).toBeCloseTo(MOON.orbit * 20 * VP.scale * planetScale(CAM.zoom, c.z), 6);
      expect(b! / a!).toBeCloseTo(BELT.squash, 9);
    }
    expect(last).toBeCloseTo(2 * Math.PI, 3);
  });

  it('a promotion\u2019s clearing erases fully on every frame, whatever colours the overlay or the frame before left', () => {
    // The overlay draws on the same kept context first and leaves its own colours (an orbit line, a label's
    // translucent sub-line); destination-out erases by the source's alpha, so the clearing must set its own.
    const opaque = (c: string): boolean => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c);
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.move(promoted(), 0);
    const r = recorder();
    for (const share of [0.2, 0.5, 0.8]) {
      r.ctx.fillStyle = 'rgba(233, 223, 198, 0.62)';
      r.ctx.strokeStyle = ORBIT_STYLE;
      const from = r.calls.length;
      fx.draw(scene(r.ctx, share * SCENE.promoteSec, { p: { at: AT } }, CAM, { coins: { m: asMoon } }));
      const clears = r.calls.slice(from).filter((c) => c.comp === 'destination-out' && (c.op === 'fill' || c.op === 'stroke'));
      expect(clears.map((c) => c.op), `${share}`).toEqual(['stroke', 'fill']);
      for (const c of clears) expect(opaque(c.op === 'fill' ? c.fill : c.stroke), `${share} ${c.op}`).toBe(true);
    }
  });

  it('on a demotion the old orbit fades, whole, to nothing', () => {
    let last = 2;
    for (const share of [0.05, 0.4, 0.8, 1 - 1e-4]) {
      const fx = createEffects({ reducedMotion: false, glow: GLOW });
      fx.move(demoted(), 0);
      const r = recorder();
      fx.draw(scene(r.ctx, share * SCENE.promoteSec, { p: { at: AT } }, CAM, { coins: { m: asPiece } }));
      expect(r.of('ellipse').filter((c) => c.comp === 'destination-out')).toEqual([]);
      const drawn = orbits(r);
      expect(drawn).toHaveLength(1);
      expect(drawn[0]!.args[6]! - drawn[0]!.args[5]!).toBeCloseTo(2 * Math.PI, 9);
      expect(drawn[0]!.alpha).toBeLessThan(last);
      last = drawn[0]!.alpha;
    }
    expect(last).toBeLessThan(1e-3);
  });

  it('a promotion ends as the overlay draws the moon: the ring faded out, the disc whole and outlined in ink', () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.move(promoted(), 0);
    const r = recorder();
    fx.draw(scene(r.ctx, SCENE.promoteSec * (1 - 1e-4), { p: { at: AT } }, CAM, { coins: { m: asMoon } }));
    const ringStroke = r.calls.find((c) => c.op === 'stroke' && c.stroke === PALETTE['--gold'])!;
    expect(ringStroke.alpha).toBeLessThan(1e-3);
    const c = { x: 0, y: 0, z: 0 };
    projectTo(c, AT.az, AT.el, CAM, VP);
    const disc = MOON.radius * VP.scale * planetScale(CAM.zoom, c.z);
    const outline = r.calls.findIndex((x, i) => x.op === 'arc' && Math.abs(x.args[2]! - disc) < 1e-2 && r.calls[i + 1]?.op === 'stroke' && r.calls[i + 1]?.stroke === PALETTE['--ink']);
    expect(outline).toBeGreaterThan(-1);
  });

  it('looks the coin up where it was last found, frame after frame', () => {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    fx.move(promoted(), 0);
    const hints: number[] = [];
    for (const clock of [0.1, 0.2, 0.3]) fx.draw(scene(recorder().ctx, clock, { p: { at: AT } }, CAM, { coins: { m: asMoon }, hints }));
    expect(hints).toEqual([-1, asMoon.index, asMoon.index]);
  });
});

describe('wasOf: where a promoted or demoted coin was, never invented', () => {
  const pieces = (mints: string[]) => ({ mints, phase: new Float32Array(mints.map((_, i) => 0.1 * (i + 1))), t: new Float32Array(mints.map(() => 0.5)) });
  const moon = (mint: string): SkyMoon => ({ mint, name: null, orbit: 3, radius: 4, share: 0, speed: 0.1, phase: 1 });
  const model = (p: { pieces: string[]; moons: string[] }) => ({ planets: [{ id: 'p', pieces: pieces(p.pieces), moons: p.moons.map(moon) } as unknown as SkyPlanet] });

  it('takes it from the model drawn now when that still has it in its old form', () => {
    const out = emptyCoin();
    expect(wasOf([model({ pieces: ['a', 'c'], moons: [] }), model({ pieces: ['c'], moons: [] })], 'p', 'c', 'piece', out)).toBe(true);
    expect(out.phase).toBeCloseTo(0.2, 6);
  });

  it('otherwise from the model before', () => {
    const out = emptyCoin();
    expect(wasOf([model({ pieces: [], moons: ['c'] }), model({ pieces: ['x', 'y', 'c'], moons: [] })], 'p', 'c', 'piece', out)).toBe(true);
    expect(out.phase).toBeCloseTo(0.3, 6);
    expect(wasOf([model({ pieces: ['c'], moons: [] }), model({ pieces: [], moons: ['c'] })], 'p', 'c', 'moon', out)).toBe(true);
    expect(out.orbit).toBe(3);
  });

  it('is false when neither model has it, or the company, or there is no model before', () => {
    const out = emptyCoin();
    expect(wasOf([model({ pieces: ['a'], moons: ['b'] }), model({ pieces: ['a'], moons: [] })], 'p', 'c', 'piece', out)).toBe(false);
    expect(wasOf([model({ pieces: ['c'], moons: [] }), null], 'q', 'c', 'piece', out)).toBe(false);
    expect(wasOf([model({ pieces: [], moons: ['c'] }), null], 'p', 'c', 'piece', out)).toBe(false);
  });

  it('is false when both have it only in its new form', () => {
    const out = emptyCoin();
    expect(wasOf([model({ pieces: [], moons: ['c'] }), model({ pieces: [], moons: ['c'] })], 'p', 'c', 'piece', out)).toBe(false);
    expect(wasOf([model({ pieces: ['c'], moons: [] }), model({ pieces: ['c'], moons: [] })], 'p', 'c', 'moon', out)).toBe(false);
  });
});

describe('a replayed step of the sample: its promotion is shown', () => {
  /** The sample as the page holds it once the scrubber was reached for: tables and the state file loaded. */
  async function loaded(): Promise<Data> {
    const files = sampleFiles();
    const BASE = '/data/v1/';
    const fetcher: Fetcher = async (url) => {
      const bytes = files.get(url.slice(BASE.length));
      return bytes === undefined ? { ok: false, status: 404, bytes: new Uint8Array() } : { ok: true, status: 200, bytes: new Uint8Array(bytes) };
    };
    const polls: unknown[] = [];
    const setTimer = ((fn: unknown, ms: number) => (ms === 30_000 ? polls.push(fn) : 0)) as unknown as typeof setTimeout;
    const store = createStore({ fetcher, base: BASE, now: () => Date.UTC(2027, 0, 1), sample: true, setTimer, isHidden: () => false, warn: () => {} });
    store.start();
    await vi.waitFor(() => expect(polls).toHaveLength(1));
    store.needReplay();
    await vi.waitFor(() => expect(store.get().tablesState).toBe('ready'), { timeout: 5000 });
    await vi.waitFor(() => expect(store.get().replay.state).not.toBeNull(), { timeout: 5000 });
    store.stop();
    expect(files.has(keys.replayState)).toBe(true);
    return store.get();
  }

  /** Poop on Nvidia, a moon since 5 Dec 16:56 UTC: recorded in the 16:00 hour. */
  const POOP = '9CJitU1qjFAZwgELvKWnEqv6MYvhMnvtEtbEMvDzBPKw';
  const T0 = Date.UTC(2026, 11, 5, 15, 54) / 1000;
  const T1 = Date.UTC(2026, 11, 5, 16) / 1000;

  /** The step from T0 to T1 at the slow speed: the sky before and after, and what it plays, in the order played. */
  async function step() {
    const d = await loaded();
    const h = buildHistory({ coins: d.coins, state: d.replay.state, fadeAfterDays: d.rules.fadeAfterDays.value });
    const sky = (t: number): SkyModel => buildSky({ companies: companiesAt(d.companies, h, t), moons: moonRowsAt(h, t), nowSec: t });
    // As the replay hands them on: only for a coin the sky draws at T1.
    const drawn = new Set(companiesAt(d.companies, h, T1).flatMap((c) => (c.planet?.bodies ?? []).map((b) => `${b[0]}|${c.id}`)));
    const events = (tierChangesBetween(h, T0, T1) as Array<Extract<SceneEvent, { kind: 'promoted' | 'demoted' }>>).filter((e) => drawn.has(`${e.mint}|${e.companyId}`));
    return { before: sky(T0), after: sky(T1), events };
  }

  /** Plays the step's moves as the renderer does, with `selected` the selected planet, and draws once facing it. */
  function play(s: Awaited<ReturnType<typeof step>>, selected: string, shown: (companyId: string) => boolean, facing = selected) {
    const fx = createEffects({ reducedMotion: false, glow: GLOW });
    for (const e of s.events) startMove(fx, e, [s.after, s.before], { shown: shown(e.companyId), priority: e.companyId === selected }, 0);
    const target = s.after.planets.find((p) => p.id === facing)!;
    const cam: Camera = { az: target.place.dir.az, tilt: target.place.dir.el, zoom: 1 };
    const looked: string[] = [];
    const r = recorder();
    fx.draw({
      ctx: r.ctx,
      cam,
      vp: VP,
      timeSec: 0,
      clockSec: 0.4,
      planet: (id, out) => {
        const p = s.after.planets.find((q) => q.id === id);
        if (p === undefined) return false;
        out.az = p.place.dir.az;
        out.el = p.place.dir.el;
        out.radius = p.place.radius;
        out.belt = p.belt;
        return true;
      },
      coin: (id, mint, out, hint) => {
        const p = s.after.planets.find((q) => q.id === id);
        const as = p === undefined ? null : coinOf(p, mint, out, hint);
        if (as !== null) looked.push(mint);
        return as;
      },
    });
    return { fx, r, looked };
  }

  it('the step from 15:54 to 16:00 on 5 Dec holds more tier changes than the cap, the promotion of Poop after them', async () => {
    const s = await step();
    const at = s.events.findIndex((e) => e.mint === POOP);
    expect(s.events[at]).toEqual({ kind: 'promoted', companyId: 'nvidia', mint: POOP });
    // The cause of the move once missed: the cap was full of other planets' changes before it came.
    expect(at).toBeGreaterThanOrEqual(MAX_MOVES);
    // The sky before has it as a belt piece, the sky after as a moon.
    const nvidia = (m: SkyModel) => m.planets.find((p) => p.id === 'nvidia')!;
    expect(nvidia(s.before).pieces.mints).toContain(POOP);
    expect(nvidia(s.after).moons.map((m) => m.mint)).toContain(POOP);
  }, 20_000);

  it('with Nvidia selected, its promotion is drawn even when every other change of the step is in view', async () => {
    const s = await step();
    const { r, looked } = play(s, 'nvidia', () => true);
    expect(looked).toContain(POOP);
    expect(r.of('arc').some((c) => c.fill === PALETTE['--gold-glow'])).toBe(true);
  }, 20_000);

  it('with nothing selected, a change for a planet out of view takes no slot: Poop is drawn when only Nvidia is in view', async () => {
    const s = await step();
    expect(play(s, 'none', (id) => id === 'nvidia', 'nvidia').looked).toEqual([POOP]);
  }, 20_000);

  it('a recorded demotion of the same step is drawn for its selected planet, in ink, from the moon it was', async () => {
    const s = await step();
    // Tesla's, in a step with more other changes than the cap.
    const demoted = s.events.find((e) => e.kind === 'demoted' && e.companyId === 'tesla')!;
    expect(s.events.filter((e) => e !== demoted).length).toBeGreaterThanOrEqual(MAX_MOVES);
    expect(s.before.planets.find((p) => p.id === 'tesla')!.moons.map((m) => m.mint)).toContain(demoted.mint);
    expect(s.after.planets.find((p) => p.id === 'tesla')!.pieces.mints).toContain(demoted.mint);
    const { r, looked } = play(s, demoted.companyId, () => true);
    expect(looked).toContain(demoted.mint);
    expect(r.of('arc').some((c) => c.fill === PALETTE['--ink'])).toBe(true);
  }, 20_000);
});
