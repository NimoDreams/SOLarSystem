import { describe, expect, it } from 'vitest';
import { createController } from '../../src/scene/controller.js';
import { SCENE } from '../../src/scene/legend.js';
import { clampCamera, focusTarget } from '../../src/scene/sky/camera.js';
import { placesOf } from '../../src/scene/sky/glide.js';
import { layoutPlanets, relayout, systemBox } from '../../src/scene/sky/layout.js';
import { systemsOf } from '../../src/scene/sky/model.js';
import { moonBehindGlobe, moonPosition } from '../../src/scene/sky/moons.js';
import { planetOnScreen, project, unproject, viewportOf } from '../../src/scene/sky/project.js';
import { systemRadius } from '../../src/scene/pick.js';
import type { Camera, SkyModel, Viewport } from '../../src/scene/types.js';
import { constellation, model, moon, pieces, planet, star } from './sky-fixtures.js';

const vp = viewportOf(1600, 900)!;
const hot = planet('hot', { az: 40, el: 2 }, 30, {
  moons: [moon('moonA', 2.95, 0)],
  pieces: pieces([
    { mint: 'pieceA', t: 0.5, phase: 0 },
    { mint: 'pieceB', t: 0.2, phase: 1 },
  ]),
});
const cool = planet('cool', { az: -30, el: 4 }, 12);
const sky = model([hot, cool], [star('starA', { az: 100, el: 25 })]);

/** A model and a size from the data, as SkyView gives them: the size first, then the model, at time 0. */
function give(c: ReturnType<typeof createController>, m: SkyModel, size: Viewport): void {
  c.setSize(size);
  c.offerModel(m, 0);
}

function ready(reducedMotion = false) {
  const c = createController({ reducedMotion });
  give(c, sky, vp);
  return c;
}

const finiteCamera = (cam: Camera): boolean => [cam.az, cam.tilt, cam.zoom].every(Number.isFinite);

describe('createController', () => {
  it('starts at the landing view with nothing selected', () => {
    const s = ready().state();
    expect(s.camera).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(s.target).toEqual(s.camera);
    expect(s.selection).toEqual({ planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null });
    expect(s.dragging).toBe(false);
  });

  it('a press that moves 3 px is a click; at 5 px it is a drag', () => {
    const c = ready();
    c.dragStart(800, 450);
    c.dragMove(803, 450);
    expect(c.state().dragging).toBe(false);
    expect(c.state().camera).toEqual({ az: 0, tilt: 0, zoom: 1 });
    c.dragEnd();
    c.dragStart(800, 450);
    c.dragMove(805, 450);
    expect(c.state().dragging).toBe(true);
    expect(c.state().camera.az).not.toBe(0);
  });

  it('a sideways drag at the centre keeps the grabbed direction under the pointer', () => {
    const c = ready();
    c.select({ company: 'hot', coin: null }, { turn: true });
    for (let i = 0; i < 60; i++) c.tick(0.05, 0);
    const start = c.state().camera;
    const grab = unproject(800, 450, start, vp);
    c.dragStart(800, 450);
    for (const x of [810, 860, 700]) {
      c.dragMove(x, 450);
      const under = unproject(x, 450, c.state().camera, vp);
      expect(Math.abs(under.az - grab.az)).toBeLessThan(0.02);
      expect(c.state().camera.zoom).toBe(start.zoom);
    }
  });

  it('a sideways drag anywhere leaves the tilt exactly as it was; an up or down drag leaves the azimuth', () => {
    const c = ready();
    c.key('ArrowUp');
    for (let i = 0; i < 60; i++) c.tick(0.05, 0);
    const start = c.state().camera;
    c.dragStart(1200, 40);
    for (let x = 1190; x > 100; x -= 90) c.dragMove(x, 40);
    expect(c.state().camera.tilt).toBe(start.tilt);
    // 1090 px to the left at the landing zoom's degrees per pixel at the centre: the sky turns right.
    expect(c.state().camera.az - start.az).toBeCloseTo((1090 * 180) / Math.PI / 953, 6);
    c.dragEnd();
    const turned = c.state().camera;
    c.dragStart(400, 850);
    c.dragMove(400, 800);
    c.dragMove(400, 700);
    expect(c.state().camera.az).toBe(turned.az);
    expect(c.state().camera.tilt).toBeCloseTo(turned.tilt - (150 * 180) / Math.PI / 953, 6);
  });

  it('turns more slowly per pixel when zoomed in', () => {
    const c = ready(true);
    c.select({ company: 'cool', coin: null }, { turn: true });
    c.tick(0.016, 0);
    const start = c.state().camera;
    expect(start.zoom).toBe(3.4);
    c.dragStart(800, 450);
    c.dragMove(900, 450);
    expect(c.state().camera.az - start.az).toBeCloseTo((-100 * 180) / Math.PI / (953 * 3.4), 6);
  });

  it('stops the tilt at 30 degrees either way', () => {
    const c = ready();
    // Dragged down by 799 px: about 48 degrees of tilt asked for.
    c.dragStart(800, 100);
    c.dragMove(800, 899);
    expect(c.state().camera.tilt).toBe(30);
    c.dragMove(800, 0);
    c.dragMove(800, -2000);
    expect(c.state().camera.tilt).toBe(-30);
    c.dragEnd();
    for (let i = 0; i < 20; i++) c.key('ArrowDown');
    expect(c.state().target.tilt).toBe(-30);
    for (let i = 0; i < 40; i++) c.key('ArrowUp');
    expect(c.state().target.tilt).toBe(30);
  });

  it('eases out after a release, and carries nothing when the pointer was held still', () => {
    const c = ready();
    c.dragStart(800, 450);
    c.dragMove(820, 450);
    c.dragMove(840, 450);
    const at = c.state().camera.az;
    c.dragEnd();
    // Dragged right: the sky turned left, and keeps going a little.
    expect(c.state().target.az).toBeLessThan(at);
    c.tick(0.016, 0);
    expect(c.state().camera.az).toBeLessThan(at);

    const d = ready();
    d.dragStart(800, 450);
    d.dragMove(840, 450);
    d.tick(0.016, 0);
    d.tick(0.016, 0);
    const held = d.state().camera;
    d.dragEnd();
    expect(d.state().target).toEqual(held);
  });

  it('turns by 6 and tilts by 3 degrees per key, slower when zoomed in', () => {
    const c = ready();
    c.key('ArrowRight');
    expect(c.state().target.az).toBeCloseTo(6, 9);
    c.key('ArrowLeft');
    c.key('ArrowLeft');
    expect(c.state().target.az).toBeCloseTo(-6, 9);
    c.key('ArrowUp');
    expect(c.state().target.tilt).toBeCloseTo(3, 9);

    c.select({ company: 'cool', coin: null }, { turn: true });
    const t = c.state().target;
    expect(t.zoom).toBe(3.4);
    c.key('ArrowRight');
    expect(c.state().target.az - t.az).toBeCloseTo(6 / 3.4, 9);
    c.key('ArrowDown');
    expect(c.state().target.tilt - t.tilt).toBeCloseTo(-3 / 3.4, 9);
  });

  it('turns to an azimuth and levels the tilt', () => {
    const c = ready();
    c.key('ArrowUp');
    c.turnTo(90);
    expect(c.state().target).toEqual({ az: 90, tilt: 0, zoom: 1 });
  });

  it('selecting a planet focuses it; Esc steps back to the landing zoom facing the same way', () => {
    const c = ready();
    c.select({ company: 'hot', coin: null }, { turn: true });
    expect(c.state().selection).toEqual({ planet: 'hot', coin: null, star: null, constellation: null, launchpad: null, hover: null });
    expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp)));
    for (let i = 0; i < 100; i++) c.tick(0.05, 0);
    const there = c.state().camera;
    expect(there).toEqual(c.state().target);
    c.key('Escape');
    expect(c.state().selection.planet).toBeNull();
    expect(c.state().target).toEqual({ az: there.az, tilt: there.tilt, zoom: 1 });
  });

  it('lands and steps back at landingZoom', () => {
    const c = createController({ reducedMotion: false, landingZoom: SCENE.stripZoom });
    give(c, sky, vp);
    const land = { az: 0, tilt: 0, zoom: SCENE.stripZoom };
    expect(c.state().camera).toEqual(land);
    expect(c.state().target).toEqual(land);
    // A star with no constellation is turned to at the landing zoom.
    c.select({ company: 'starA', coin: null }, { turn: true });
    expect(c.state().target).toEqual({ az: 100, tilt: 25, zoom: SCENE.stripZoom });
    c.select({ company: 'hot', coin: null }, { turn: true });
    for (let i = 0; i < 100; i++) c.tick(0.05, 0);
    const there = c.state().camera;
    c.key('Escape');
    expect(c.state().target).toEqual({ az: there.az, tilt: there.tilt, zoom: SCENE.stripZoom });
    // Nothing, or a company the sky does not have: the landing zoom too.
    c.select({ company: 'nobody', coin: null }, { turn: true });
    expect(c.state().target.zoom).toBe(SCENE.stripZoom);
  });

  it('turns to an azimuth and an elevation given with it, at the zoom it has, the tilt clamped', () => {
    const c = createController({ reducedMotion: false, landingZoom: SCENE.stripZoom });
    give(c, sky, vp);
    c.turnTo(100, 25);
    expect(c.state().target).toEqual({ az: 100, tilt: 25, zoom: SCENE.stripZoom });
    c.turnTo(-40, 50);
    expect(c.state().target).toEqual({ az: -40, tilt: SCENE.tiltLimitDeg, zoom: SCENE.stripZoom });
    c.turnTo(10);
    expect(c.state().target).toEqual({ az: 10, tilt: 0, zoom: SCENE.stripZoom });
  });

  it('Esc steps back one level: an open coin first, keeping the planet and the camera; then the planet', () => {
    const c = ready();
    c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
    const focused = c.state().target;
    c.key('Escape');
    expect(c.state().selection).toMatchObject({ planet: 'hot', coin: null });
    expect(c.state().target).toEqual(focused);
    c.key('Escape');
    expect(c.state().selection).toMatchObject({ planet: null, coin: null });
    expect(c.state().target.zoom).toBe(1);
  });

  it('select with turn: false leaves the target camera alone', () => {
    const c = ready();
    c.key('ArrowRight');
    const before = c.state().target;
    c.select({ company: 'hot', coin: 'moonA' }, { turn: false });
    expect(c.state().target).toEqual(before);
    expect(c.state().selection).toMatchObject({ planet: 'hot', coin: 'moonA' });
    c.select({ company: 'starA', coin: null }, { turn: false });
    expect(c.state().target).toEqual(before);
    expect(c.state().selection).toMatchObject({ planet: null, coin: null, star: 'starA' });
  });

  it('a selection from outside turns to it, a star included', () => {
    const c = ready();
    c.select({ company: 'starA', coin: null }, { turn: true });
    expect(c.state().target).toEqual({ az: 100, tilt: 25, zoom: 1 });
    c.select({ company: 'hot', coin: 'pieceB' }, { turn: true });
    expect(c.state().selection).toMatchObject({ planet: 'hot', coin: 'pieceB', star: null });
    expect(c.state().target.zoom).toBeGreaterThan(1);
    // A coin that is not one of the planet's bodies (a faded coin from the tables): the planet, nothing ringed.
    c.select({ company: 'hot', coin: 'faded' }, { turn: true });
    expect(c.state().selection).toMatchObject({ planet: 'hot', coin: null });
    // Nothing, or a company the sky does not have: back to the landing zoom.
    c.select({ company: 'nobody', coin: null }, { turn: true });
    expect(c.state().selection).toMatchObject({ planet: null, coin: null, star: null });
    expect(c.state().target.zoom).toBe(1);
  });

  it('reaches the target in one tick under reduced motion, and follows the setting live', () => {
    const c = ready(true);
    c.select({ company: 'hot', coin: null }, { turn: true });
    c.tick(0.016, 0);
    expect(c.state().camera).toEqual(c.state().target);
    // No glide after a drag either.
    c.dragStart(800, 450);
    c.dragMove(850, 450);
    const at = c.state().camera;
    c.dragEnd();
    expect(c.state().target).toEqual(at);

    const d = ready(false);
    d.select({ company: 'hot', coin: null }, { turn: true });
    d.tick(0.016, 0);
    expect(d.state().camera).not.toEqual(d.state().target);
    d.setReducedMotion(true);
    d.tick(0.016, 0);
    expect(d.state().camera).toEqual(d.state().target);
  });

  describe('when the model changes under a selection (Review Focus 3)', () => {
    it('keeps a planet or star that is still there', () => {
      const c = ready();
      c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
      give(c, model([{ ...hot }, cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ planet: 'hot', coin: 'moonA' });
      c.select({ company: 'starA', coin: null }, { turn: false });
      give(c, model([cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ star: 'starA' });
    });

    it('clears a coin that is no longer one of the planet\'s bodies or moons, and keeps one demoted to the belt', () => {
      const c = ready();
      c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
      // The moon demoted: now a belt piece. Still the planet's: still selected.
      const demoted = { ...hot, moons: [], pieces: pieces([{ mint: 'moonA', t: 0.9, phase: 0 }, { mint: 'pieceA', t: 0.5, phase: 0 }]) };
      give(c, model([demoted, cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ planet: 'hot', coin: 'moonA' });
      // Gone from the planet altogether.
      give(c, model([{ ...hot, moons: [], pieces: pieces([]) }, cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ planet: 'hot', coin: null });
      expect(c.state().target.zoom).toBeGreaterThan(1);
    });

    it('steps back when the selected company is gone', () => {
      const c = ready();
      c.select({ company: 'hot', coin: 'pieceA' }, { turn: true });
      for (let i = 0; i < 100; i++) c.tick(0.05, 0);
      const there = c.state().camera;
      give(c, model([cool], sky.stars), vp);
      expect(c.state().selection).toEqual({ planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null });
      expect(c.state().target).toEqual({ az: there.az, tilt: there.tilt, zoom: 1 });
      c.select({ company: 'starA', coin: null }, { turn: true });
      give(c, model([cool]), vp);
      expect(c.state().selection.star).toBeNull();
    });

    it('re-aims a focus that the viewer has not moved away from when the size changes', () => {
      const c = ready();
      c.select({ company: 'hot', coin: null }, { turn: true });
      const narrow = viewportOf(1000, 900)!;
      give(c, sky, narrow);
      expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, narrow)));
      c.key('ArrowLeft');
      const moved = c.state().target;
      give(c, sky, vp);
      expect(c.state().target).toEqual(moved);
    });
  });

  it('holds a hover until it changes; a new model keeps it while the hovered thing is still there, and drops it when gone', () => {
    const c = ready();
    c.hover({ kind: 'planet', id: 'cool' });
    const s = c.state().selection;
    c.hover({ kind: 'planet', id: 'cool' });
    expect(c.state().selection).toBe(s);
    c.hover({ kind: 'star', id: 'starA' });
    expect(c.state().selection.hover).toEqual({ kind: 'star', id: 'starA' });
    give(c, sky, vp);
    expect(c.state().selection.hover).toEqual({ kind: 'star', id: 'starA' });
    give(c, model([hot, cool]), vp);
    expect(c.state().selection.hover).toBeNull();
  });

  it('keeps the hover over each new model while a planet is selected, as a replay offers ten a second', () => {
    const c = ready();
    c.select({ company: 'hot', coin: null }, { turn: true });
    c.hover({ kind: 'body', companyId: 'hot', mint: 'pieceA' });
    for (let i = 0; i < 10; i++) give(c, model([{ ...hot }, cool], sky.stars), vp);
    expect(c.state().selection).toMatchObject({ planet: 'hot', hover: { kind: 'body', companyId: 'hot', mint: 'pieceA' } });
    c.hover({ kind: 'moon', companyId: 'hot', mint: 'moonA' });
    give(c, model([{ ...hot, moons: [] }, cool], sky.stars), vp);
    expect(c.state().selection).toMatchObject({ planet: 'hot', hover: null });
  });

  it('while holding coins, a selected coin a model does not have is held, and ringed again by the first model that has it', () => {
    const c = ready();
    const without = model([{ ...hot, moons: [], pieces: pieces([{ mint: 'pieceB', t: 0.2, phase: 1 }]) }, cool], sky.stars);
    c.select({ company: 'hot', coin: 'pieceA' }, { turn: true });
    c.holdCoins(true);
    give(c, without, vp);
    expect(c.state().selection).toMatchObject({ planet: 'hot', coin: null });
    expect(c.heldCoin()).toBe('pieceA');
    give(c, without, vp);
    expect(c.heldCoin()).toBe('pieceA');
    give(c, sky, vp);
    expect(c.state().selection).toMatchObject({ planet: 'hot', coin: 'pieceA' });
    expect(c.heldCoin()).toBeNull();
    // A coin selected while it is not there is held too; back to live (holding off) the next model rings it or lets it go.
    give(c, without, vp);
    c.holdCoins(false);
    give(c, sky, vp);
    expect(c.state().selection.coin).toBe('pieceA');
    c.holdCoins(true);
    c.select({ company: 'hot', coin: 'pieceA' }, { turn: false });
    give(c, without, vp);
    c.holdCoins(false);
    give(c, without, vp);
    expect(c.state().selection.coin).toBeNull();
    expect(c.heldCoin()).toBeNull();
    give(c, sky, vp);
    expect(c.state().selection.coin).toBeNull();
    // Another selection, or Esc, lets a held coin go.
    c.holdCoins(true);
    c.select({ company: 'hot', coin: 'pieceA' }, { turn: false });
    give(c, without, vp);
    c.key('Escape');
    expect(c.heldCoin()).toBeNull();
    expect(c.state().selection).toMatchObject({ planet: 'hot', coin: null });
    give(c, sky, vp);
    expect(c.state().selection.coin).toBeNull();
  });

  it('never holds a camera that is not a number, whatever it is given', () => {
    const c = createController({ reducedMotion: false });
    // No model and no size yet: a drag does nothing.
    c.dragStart(10, 10);
    c.dragMove(500, 500);
    c.dragEnd();
    c.select({ company: 'hot', coin: null }, { turn: true });
    for (const dt of [0, Number.NaN, -1, Infinity, 0.016]) c.tick(dt, 0);
    expect(finiteCamera(c.state().camera)).toBe(true);

    give(c, sky, { w: 0, h: 0, scale: 0 });
    c.dragStart(10, 10);
    c.dragMove(500, 500);
    c.dragEnd();
    give(c, sky, vp);
    c.dragStart(Number.NaN, 10);
    c.dragMove(Number.NaN, Infinity);
    c.dragEnd();
    c.dragStart(800, 450);
    c.dragMove(1e9, -1e9);
    c.dragEnd();
    c.turnTo(Number.NaN);
    c.select({ company: 'hot', coin: null }, { turn: true });
    give(c, model([planet('odd', { az: Number.NaN, el: Number.NaN }, 0)]), vp);
    c.select({ company: 'odd', coin: null }, { turn: true });
    for (const dt of [0, Number.NaN, -1, 0.016, 5]) c.tick(dt, 0);
    for (const s of [c.state().camera, c.state().target]) expect(finiteCamera(s)).toBe(true);
  });
});

describe('a selected constellation (visual direction 5.7, call 6)', () => {
  // Two of its vertices hold stars a and b; a planet and a star elsewhere are not its.
  const solana = constellation('solana', { az: 10, el: 23 }, [{ az: -4, el: 3 }, { az: 4, el: -3 }, { az: 0, el: 0 }], [[0, 1], [1, 2]], ['a', 'b', null]);
  const atVertex = (id: string, k: number) => ({ ...star(id, solana.vertices[k]!.dir), vertex: true });
  const modelWith = (...cs: (typeof solana)[]): SkyModel => model([hot, cool], [atVertex('a', 0), atVertex('b', 1), star('starA', { az: 100, el: 25 })], cs);
  function withSolana() {
    const c = createController({ reducedMotion: false });
    c.setSize(vp);
    c.offerModel(modelWith(solana), 0);
    return c;
  }

  it('turns to a selected constellation and zooms to constellationZoom', () => {
    const c = withSolana();
    c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
    expect(c.state().target).toMatchObject({ az: solana.centre.az, zoom: SCENE.constellationZoom });
    expect(c.state().target.tilt).toBe(solana.centre.el);
    expect(c.state().selection.constellation).toBe('solana');
    expect(c.state().selection).toMatchObject({ planet: null, coin: null, star: null });
  });

  it('clamps the tilt to the limit for a constellation centred higher than it', () => {
    const high = constellation('solana', { az: 10, el: 50 }, [{ az: 0, el: 0 }, { az: 1, el: 1 }], [[0, 1]], [null, null]);
    const c = createController({ reducedMotion: false });
    c.setSize(vp);
    c.offerModel(modelWith(high), 0);
    c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
    expect(c.state().target.tilt).toBe(SCENE.tiltLimitDeg);
  });

  it('keeps the constellation lit and the camera still when one of its stars is selected', () => {
    const c = withSolana();
    c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
    const there = c.state().target;
    c.select({ company: 'a', coin: null, constellation: 'solana' }, { turn: true });
    expect(c.state().selection).toMatchObject({ star: 'a', constellation: 'solana' });
    expect(c.state().target).toEqual(there);
    expect(c.state().target.zoom).toBe(SCENE.constellationZoom);
  });

  it('turns to the constellation for a link that names one of its stars with it', () => {
    const c = withSolana();
    c.select({ company: 'b', coin: null, constellation: 'solana' }, { turn: true });
    expect(c.state().selection).toMatchObject({ star: 'b', constellation: 'solana' });
    expect(c.state().target).toMatchObject({ az: solana.centre.az, zoom: SCENE.constellationZoom });
  });

  it('clears it when a planet is selected, or a star that is not one of its own', () => {
    const c = withSolana();
    c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
    c.select({ company: 'hot', coin: null }, { turn: true });
    expect(c.state().selection).toMatchObject({ planet: 'hot', constellation: null });
    c.select({ company: 'starA', coin: null, constellation: 'solana' }, { turn: true });
    expect(c.state().selection).toMatchObject({ star: 'starA', constellation: null });
    c.select({ company: 'hot', coin: null, constellation: 'solana' }, { turn: true });
    expect(c.state().selection).toMatchObject({ planet: 'hot', constellation: null });
  });

  describe('a crowd: a constellation of more than tickerCrowd vertices', () => {
    // Its top row is 3 degrees above its centre, above the sky's tilt limit; its first vertex holds the star m.
    const offsets = Array.from({ length: SCENE.tickerCrowd + 1 }, (_, k) => ({ az: (k % 7) * 0.5, el: Math.floor(k / 7) * 0.5 }));
    const crowd = constellation('crowd', { az: 180, el: 29 }, offsets, [], offsets.map((_, k) => (k === 0 ? 'm' : null)));
    const top = crowd.centre.el + 3;
    function withCrowd() {
      const c = createController({ reducedMotion: false });
      c.setSize(vp);
      const stars = [atVertex('a', 0), atVertex('b', 1), { ...star('m', crowd.vertices[0]!.dir), vertex: true }, star('starA', { az: 100, el: 25 })];
      c.offerModel(model([hot, cool], stars, [solana, crowd]), 0);
      return c;
    }
    const rest = (c: ReturnType<typeof withCrowd>): void => {
      for (let i = 0; i < 400; i++) c.tick(0.05, 5);
    };
    /** The rule and the view agree: how far in the rule says is how far in the target is. */
    const agrees = (c: ReturnType<typeof withCrowd>): void => {
      const s = c.state();
      expect(s.zoom!.extra).toBeCloseTo(s.target.zoom / SCENE.constellationZoom, 9);
    };

    it('zooms while selected, from the view selecting it gives up to crowdZoomMax times it, and reports it', () => {
      const c = withCrowd();
      expect(c.state().zoom).toBeNull();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      expect(c.state().zoom).toEqual({ extra: 1, max: SCENE.crowdZoomMax });
      c.zoomBy(2);
      expect(c.state().zoom).toEqual({ extra: 2, max: SCENE.crowdZoomMax });
      expect(c.state().target).toMatchObject({ az: crowd.centre.az, tilt: crowd.centre.el, zoom: SCENE.constellationZoom * 2 });
      c.zoomBy(100);
      expect(c.state().target.zoom).toBe(SCENE.constellationZoom * SCENE.crowdZoomMax);
      c.zoomBy(0.001);
      expect(c.state().zoom).toEqual({ extra: 1, max: SCENE.crowdZoomMax });
      expect(c.state().target.zoom).toBe(SCENE.constellationZoom);
      c.zoomBy(Number.NaN);
      c.zoomBy(-1);
      expect(c.state().target.zoom).toBe(SCENE.constellationZoom);
    });

    it('zooms where the view is once the sky has been turned, keeping its direction', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.turnTo(170, 28);
      c.zoomBy(2);
      expect(c.state().target).toMatchObject({ az: 170, tilt: 28, zoom: SCENE.constellationZoom * 2 });
    });

    it('starts again from the selection view when the constellation is let go and selected again', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.zoomBy(3);
      c.select({ company: null, coin: null, constellation: null }, { turn: true });
      expect(c.state().zoom).toBeNull();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      expect(c.state().zoom).toEqual({ extra: 1, max: SCENE.crowdZoomMax });
      expect(c.state().target.zoom).toBe(SCENE.constellationZoom);
    });

    it('keeps the view and the zoom when one of its stars is selected and let go again (review, 1)', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.zoomBy(100);
      rest(c);
      c.turnTo(181, 30);
      const before = c.state().target;
      c.select({ company: 'm', coin: null, constellation: 'crowd' }, { turn: true });
      expect(c.state().selection).toMatchObject({ star: 'm', constellation: 'crowd' });
      // The card is closed: the constellation alone again, as the page asks for it.
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      expect(c.state().target).toEqual(before);
      expect(c.state().zoom).toEqual({ extra: SCENE.crowdZoomMax, max: SCENE.crowdZoomMax });
      agrees(c);
      // Out is out and in is in, from where the rule stands.
      c.zoomBy(0.8);
      expect(c.state().target.zoom).toBeCloseTo(SCENE.constellationZoom * SCENE.crowdZoomMax * 0.8, 9);
      agrees(c);
    });

    it('starts from the selection view when it is selected again after another, with no frame between (review, 1)', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.zoomBy(3);
      c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      expect(c.state().zoom).toEqual({ extra: 1, max: SCENE.crowdZoomMax });
      agrees(c);
    });

    it('a drag begun while a zoom is easing leaves the rule where the view is (review, 3)', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      rest(c);
      c.zoomBy(100);
      c.tick(0.016, 5);
      c.dragStart(800, 450);
      c.dragMove(820, 450);
      c.dragEnd();
      const s = c.state();
      expect(s.zoom!.extra).toBeLessThan(SCENE.crowdZoomMax);
      agrees(c);
      rest(c);
      agrees(c);
    });

    it('tilts up to its top while selected, past the sky\'s limit, and comes back down when let go (review, 2)', () => {
      expect(top).toBeGreaterThan(SCENE.tiltLimitDeg);
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.zoomBy(100);
      c.turnTo(180, 80);
      expect(c.state().target.tilt).toBe(top);
      rest(c);
      expect(c.state().camera.tilt).toBeCloseTo(top, 6);
      // A drag upward stops there too.
      c.dragStart(800, 450);
      c.dragMove(800, 900);
      c.dragEnd();
      expect(c.state().camera.tilt).toBeLessThanOrEqual(top);
      // Let go, the limit is the sky's again.
      c.select({ company: null, coin: null, constellation: null }, { turn: true });
      expect(c.state().target.tilt).toBeLessThanOrEqual(SCENE.tiltLimitDeg);
      rest(c);
      expect(c.state().camera.tilt).toBeLessThanOrEqual(SCENE.tiltLimitDeg);
      // Selecting a planet from it brings a high target down too.
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.turnTo(180, 80);
      c.select({ company: 'hot', coin: null, constellation: null }, { turn: false });
      expect(c.state().target.tilt).toBeLessThanOrEqual(SCENE.tiltLimitDeg);
    });

    it('let go while the view is above the sky\'s limit, the camera eases down to it and is not cut there (second review, 1)', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.zoomBy(100);
      c.turnTo(180, 80);
      rest(c);
      expect(c.state().camera.tilt).toBeCloseTo(top, 6);
      c.select({ company: null, coin: null, constellation: null }, { turn: true });
      expect(c.state().target.tilt).toBe(SCENE.tiltLimitDeg);
      c.tick(0.016, 6);
      const first = c.state().camera.tilt;
      expect(first).toBeGreaterThan(SCENE.tiltLimitDeg);
      expect(first).toBeLessThan(top);
      c.tick(0.016, 6.016);
      expect(c.state().camera.tilt).toBeLessThan(first);
      expect(c.state().camera.tilt).toBeGreaterThan(SCENE.tiltLimitDeg);
      rest(c);
      expect(c.state().camera.tilt).toBeCloseTo(SCENE.tiltLimitDeg, 6);
      // The same from a planet selected out of it.
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.turnTo(180, 80);
      rest(c);
      c.select({ company: 'hot', coin: null, constellation: null }, { turn: true });
      c.tick(0.016, 30);
      expect(c.state().camera.tilt).toBeGreaterThan(SCENE.tiltLimitDeg);
      rest(c);
      expect(c.state().camera.tilt).toBeLessThanOrEqual(SCENE.tiltLimitDeg);
    });

    it('tilts no further down than the rest of the sky does (second review, 2)', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      c.turnTo(180, -80);
      expect(c.state().target.tilt).toBe(-SCENE.tiltLimitDeg);
      rest(c);
      expect(c.state().camera).toEqual(c.state().target);
    });

    it('selected again while turned out of view, it is turned to as any constellation is (second review, 3)', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      rest(c);
      c.zoomBy(2);
      c.turnTo(0, 0);
      rest(c);
      c.select({ company: null, coin: null, constellation: 'crowd' }, { turn: true });
      expect(c.state().target).toMatchObject({ az: crowd.centre.az, tilt: crowd.centre.el, zoom: SCENE.constellationZoom });
      agrees(c);
    });

    it('a small constellation keeps the sky\'s tilt limit', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
      c.turnTo(10, 80);
      expect(c.state().target.tilt).toBe(SCENE.tiltLimitDeg);
    });

    it('a constellation that is not a crowd does not zoom', () => {
      const c = withCrowd();
      c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
      expect(c.state().zoom).toBeNull();
      c.zoomBy(2);
      expect(c.state().target.zoom).toBe(SCENE.constellationZoom);
    });

    it('a selected planet keeps its own zoom', () => {
      const c = withCrowd();
      c.select({ company: 'hot', coin: null, constellation: null }, { turn: true });
      expect(c.state().zoom).toEqual({ extra: 1, max: SCENE.selectZoomMax });
    });
  });

  it('steps back for a constellation the sky does not have', () => {
    const c = withSolana();
    c.select({ company: null, coin: null, constellation: 'nope' }, { turn: true });
    expect(c.state().selection).toMatchObject({ planet: null, star: null, constellation: null });
    expect(c.state().target.zoom).toBe(1);
  });

  it('Esc steps back from a member star to the constellation, then to nothing', () => {
    const c = withSolana();
    c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
    c.select({ company: 'a', coin: null, constellation: 'solana' }, { turn: false });
    c.key('Escape');
    expect(c.state().selection).toMatchObject({ star: null, constellation: 'solana' });
    expect(c.state().target.zoom).toBe(SCENE.constellationZoom);
    c.key('Escape');
    expect(c.state().selection).toMatchObject({ star: null, constellation: null });
    expect(c.state().target.zoom).toBe(1);
  });

  it('a hover on a constellation lasts while the model has it', () => {
    const c = withSolana();
    c.hover({ kind: 'constellation', id: 'solana' });
    c.offerModel(modelWith(solana), 0);
    expect(c.state().selection.hover).toEqual({ kind: 'constellation', id: 'solana' });
    c.offerModel(modelWith(), 0);
    expect(c.state().selection.hover).toBeNull();
  });

  it('keeps a selected constellation over a new model, and drops it when the model has it no more', () => {
    const c = withSolana();
    c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
    c.offerModel(modelWith(solana), 0);
    expect(c.state().selection.constellation).toBe('solana');
    c.offerModel(modelWith(), 0);
    expect(c.state().selection.constellation).toBeNull();
  });

  it('when a member star leaves the data the constellation stays selected; when it is no longer a member the star stays and the constellation goes', () => {
    const c = withSolana();
    c.select({ company: 'a', coin: null, constellation: 'solana' }, { turn: true });
    c.offerModel(model([hot, cool], [atVertex('b', 1)], [solana]), 0);
    expect(c.state().selection).toMatchObject({ star: null, constellation: 'solana' });
    c.select({ company: 'b', coin: null, constellation: 'solana' }, { turn: false });
    // b is still a star but a reserve took its vertex: the company wins (call 6).
    const reseated = { ...solana, vertices: solana.vertices.map((v, k) => (k === 1 ? { ...v, star: 'r', ticker: 'R' } : v)) };
    c.offerModel(model([hot, cool], [star('b', { az: 60, el: 5 }), atVertex('r', 1)], [reseated]), 0);
    expect(c.state().selection).toMatchObject({ star: 'b', constellation: null });
  });
});

describe('the re-rank beat and the glide (visual direction 2.4)', () => {
  const BEAT = SCENE.rerankEverySec * 1000;
  const GLIDE = SCENE.rerankGlideSec * 1000;
  /**
   * The same two planets, re-ranked: they swap sides, and `hot` grows. Content (a body count) changes too; their
   * systems (moons and belt pieces) do not, so no room is made at once.
   */
  const swapped = model([planet('hot', { az: -30, el: 4 }, 36, { bodies: 7, moons: hot.moons, pieces: hot.pieces }), planet('cool', { az: 40, el: 2 }, 12)], sky.stars);
  const placeOf = (m: SkyModel | null, id: string) => m!.planets.find((p) => p.id === id)!.place;

  function fresh(reducedMotion = false) {
    const c = createController({ reducedMotion });
    c.setSize(vp);
    return c;
  }

  it('applies the first model at once, and one whose layout is the one on screen just updates the content', () => {
    const c = fresh();
    expect(c.shown()).toBeNull();
    expect(c.offerModel(sky, 1000)).toBe('applied');
    expect(c.shown()).toBe(sky);
    const busier = model([{ ...hot, bodies: 9 }, cool], sky.stars);
    expect(c.offerModel(busier, 2000)).toBe('applied');
    expect(c.shown()).toBe(busier);
    // That did not restart the beat: a new layout one beat after the first model applies.
    expect(c.offerModel(swapped, 1000 + BEAT)).toBe('applied');
    expect(c.glide()).not.toBeNull();
  });

  it('holds a new layout inside the beat, while showing the newest content at the places on screen', () => {
    const c = fresh();
    c.offerModel(sky, 0);
    expect(c.offerModel(swapped, BEAT - 1)).toBe('held');
    const shown = c.shown()!;
    expect(placeOf(shown, 'hot')).toEqual(hot.place);
    expect(placeOf(shown, 'cool')).toEqual(cool.place);
    // The content is the newest: the body count, and the size it is drawn at is the old one.
    expect(shown.planets.find((p) => p.id === 'hot')!.bodies).toBe(7);
    expect(c.drawn()).toBe(shown);
    expect(c.glide()).toBeNull();
    // Still held at the next frame inside the beat; applied, gliding, at the first frame after it.
    c.update(BEAT - 1);
    expect(placeOf(c.shown(), 'hot')).toEqual(hot.place);
    c.update(BEAT);
    expect(c.shown()).toBe(swapped);
    expect(c.glide()!.k).toBe(0);
  });

  it('holds while the pointer is down, and applies once it is up', () => {
    const c = fresh();
    c.offerModel(sky, 0);
    c.dragStart(800, 450);
    expect(c.offerModel(swapped, 2 * BEAT)).toBe('held');
    c.update(3 * BEAT);
    expect(placeOf(c.shown(), 'hot')).toEqual(hot.place);
    c.dragEnd();
    c.update(3 * BEAT + 16);
    expect(c.shown()).toBe(swapped);
  });

  it('holds while a planet is selected (not a star), and applies when the viewer steps back', () => {
    const c = fresh();
    c.offerModel(sky, 0);
    c.select({ company: 'cool', coin: null }, { turn: true });
    expect(c.offerModel(swapped, 2 * BEAT)).toBe('held');
    c.update(3 * BEAT);
    expect(placeOf(c.shown(), 'cool')).toEqual(cool.place);
    // The focus is on the place the planet is drawn at.
    expect(c.state().target).toEqual(clampCamera(focusTarget(cool.place.dir, cool.place.radius, vp)));
    c.stepBack();
    c.update(3 * BEAT + 16);
    expect(c.shown()).toBe(swapped);

    const d = fresh();
    d.offerModel(sky, 0);
    d.select({ company: 'starA', coin: null }, { turn: false });
    expect(d.offerModel(swapped, BEAT)).toBe('applied');
  });

  it('applies the newest layout offered while it waited, never an older one', () => {
    const c = fresh();
    c.offerModel(sky, 0);
    const between = model([planet('hot', { az: 10, el: 0 }, 20), planet('cool', { az: 90, el: 0 }, 8)], sky.stars);
    expect(c.offerModel(between, 10)).toBe('held');
    expect(c.offerModel(swapped, 20)).toBe('held');
    c.update(BEAT);
    expect(c.shown()).toBe(swapped);
    c.update(BEAT + GLIDE);
    expect(c.glide()).toBeNull();
    expect(placeOf(c.drawn(), 'hot')).toEqual(placeOf(swapped, 'hot'));
  });

  it('glides each planet over the glide time, half-way at its middle the shorter way round, then rests', () => {
    const c = fresh();
    const a = model([planet('p', { az: 170, el: 10 }, 10), planet('q', { az: 0, el: 0 }, 20)]);
    const b = model([planet('p', { az: -170, el: -6 }, 30), planet('q', { az: 0, el: 0 }, 20)]);
    c.offerModel(a, 0);
    expect(c.offerModel(b, BEAT)).toBe('applied');
    c.update(BEAT + GLIDE / 2);
    const g = c.glide()!;
    expect(g.k).toBeCloseTo(0.5, 9);
    expect(g.to).toBe(b);
    // The model drawn now: the newest content at the old place, part of the way.
    const p = c.drawn()!.planets.find((x) => x.id === 'p')!;
    expect(Math.abs(p.place.dir.az)).toBeCloseTo(180, 9);
    expect(p.place.dir.el).toBeCloseTo(2, 9);
    expect(p.place.radius).toBeCloseTo(20, 9);
    // Its rings grow with it, in proportion to the picture it had.
    const from = g.from.planets.find((x) => x.id === 'p')!;
    expect(p.rings[0]!.radius).toBeCloseTo(from.rings[0]!.radius * 2, 9);
    expect(c.azNow('p')).toBeCloseTo(p.place.dir.az, 9);
    expect(c.azNow('q')).toBe(0);
    // Slow at the start: a tenth of the time is less than a tenth of the way.
    c.update(BEAT + GLIDE / 10);
    expect(c.glide()!.k).toBeLessThan(0.05);
    c.update(BEAT + GLIDE);
    expect(c.glide()).toBeNull();
    expect(c.drawn()).toBe(b);
    expect(c.azNow('p')).toBeNull();
  });

  it('centreOn (the strip) keeps a gliding planet centred at the zoom it has, to the end; a key stops it following', () => {
    const c = createController({ reducedMotion: false, landingZoom: SCENE.stripZoom });
    c.setSize(vp);
    const a = model([planet('p', { az: 170, el: 10 }, 10), planet('q', { az: 0, el: 0 }, 20)]);
    const b = model([planet('p', { az: -170, el: -6 }, 30), planet('q', { az: 0, el: 0 }, 20)]);
    c.offerModel(a, 0);
    c.offerModel(b, BEAT);
    c.update(BEAT + GLIDE / 2);
    c.centreOn('p');
    const at = (): { az: number; el: number } => c.drawn()!.planets.find((x) => x.id === 'p')!.place.dir;
    expect(c.state().target).toEqual({ az: at().az, tilt: at().el, zoom: SCENE.stripZoom });
    c.update(BEAT + (GLIDE * 3) / 4);
    expect(c.state().target).toEqual({ az: at().az, tilt: at().el, zoom: SCENE.stripZoom });
    // The glide's last frame: where it ends.
    c.update(BEAT + GLIDE);
    expect(c.glide()).toBeNull();
    expect(c.state().target).toEqual({ az: -170, tilt: -6, zoom: SCENE.stripZoom });
    // A planet not on screen moves nothing.
    c.centreOn('gone');
    expect(c.state().target).toEqual({ az: -170, tilt: -6, zoom: SCENE.stripZoom });

    // A key during a glide wins: the target stays where the key put it.
    const d = createController({ reducedMotion: false, landingZoom: SCENE.stripZoom });
    d.setSize(vp);
    d.offerModel(a, 0);
    d.offerModel(b, BEAT);
    d.update(BEAT + GLIDE / 2);
    d.centreOn('p');
    d.key('ArrowRight');
    const keyed = d.state().target;
    d.update(BEAT + GLIDE);
    expect(d.state().target).toEqual(keyed);
  });

  it('a planet new to the data appears at its place and one that left goes, neither gliding', () => {
    const c = fresh();
    c.offerModel(sky, 0);
    const next = model([planet('hot', { az: 50, el: 2 }, 30), planet('born', { az: 120, el: 0 }, 10)], sky.stars);
    // The planets changed, so the layout goes on screen at once, inside the beat.
    expect(c.offerModel(next, 1)).toBe('applied');
    expect(c.shown()).toBe(next);
    expect(placeOf(c.drawn(), 'born')).toEqual({ dir: { az: 120, el: 0 }, radius: 10, slot: 0 });
    c.update(1 + GLIDE / 2);
    expect(placeOf(c.drawn(), 'born')).toEqual({ dir: { az: 120, el: 0 }, radius: 10, slot: 0 });
    expect(c.drawn()!.planets.map((p) => p.id).sort()).toEqual(['born', 'hot']);
    expect(placeOf(c.drawn(), 'hot').dir.az).toBeCloseTo(45, 9);
  });

  it('applies at once, without the beat, when a planet comes or goes; still never with the pointer down or a planet selected', () => {
    const born = model([planet('hot', { az: 50, el: 2 }, 30), cool, planet('born', { az: 120, el: 0 }, 10)], sky.stars);
    const gone = model([planet('hot', { az: 0, el: 0 }, 24)], sky.stars);

    const c = fresh();
    c.offerModel(sky, 0);
    expect(c.offerModel(born, 10)).toBe('applied');
    expect(c.shown()).toBe(born);
    // A planet leaving also applies at once, even straight after the last apply.
    expect(c.offerModel(gone, 20)).toBe('applied');
    expect(c.shown()).toBe(gone);
    // The same planets in new places wait for the beat again.
    expect(c.offerModel(model([planet('hot', { az: 30, el: 0 }, 24)], sky.stars), 30)).toBe('held');

    const d = fresh();
    d.offerModel(sky, 0);
    d.dragStart(800, 450);
    expect(d.offerModel(born, 10)).toBe('held');
    d.update(20);
    expect(d.shown()!.planets.map((p) => p.id).sort()).toEqual(['born', 'cool', 'hot']);
    expect(placeOf(d.shown(), 'hot')).toEqual(hot.place);
    d.dragEnd();
    d.update(30);
    expect(d.shown()).toBe(born);

    const e = fresh();
    e.offerModel(sky, 0);
    e.select({ company: 'cool', coin: null }, { turn: true });
    expect(e.offerModel(born, 10)).toBe('held');
    e.update(20);
    expect(e.shown()).not.toBe(born);
    e.stepBack();
    e.update(30);
    expect(e.shown()).toBe(born);
  });

  it('keeps a glide going with the newest content when data arrives mid-glide; starts one from the newest content', () => {
    const c = fresh();
    c.offerModel(sky, 0);
    c.offerModel(model([{ ...hot, bodies: 3 }, cool], sky.stars), 1);
    // Applied as it is offered, the beat being over: the glide starts from the newest content.
    expect(c.offerModel(swapped, BEAT)).toBe('applied');
    expect(c.glide()!.from.planets.find((p) => p.id === 'hot')!.bodies).toBe(7);
    c.update(BEAT + GLIDE / 2);
    const busier = model([planet('hot', { az: -30, el: 4 }, 36, { bodies: 11 }), planet('cool', { az: 40, el: 2 }, 12)], sky.stars);
    expect(c.offerModel(busier, BEAT + GLIDE / 2)).toBe('applied');
    const g = c.glide()!;
    expect(g.to).toBe(busier);
    expect(g.k).toBeCloseTo(0.5, 9);
    expect(g.from.planets.find((p) => p.id === 'hot')!.bodies).toBe(11);
    expect(placeOf(g.from, 'hot')).toEqual(hot.place);
  });

  it('cuts instead of gliding under reduced motion, and stops a glide when the setting comes on', () => {
    const c = fresh(true);
    c.offerModel(sky, 0);
    c.offerModel(swapped, BEAT);
    expect(c.glide()).toBeNull();
    expect(c.drawn()).toBe(swapped);

    const d = fresh();
    d.offerModel(sky, 0);
    d.offerModel(swapped, BEAT);
    expect(d.glide()).not.toBeNull();
    d.setReducedMotion(true);
    expect(d.glide()).toBeNull();
    expect(d.drawn()).toBe(swapped);
  });
});

describe('room is made at once when a system grows (plan 10, task 3)', () => {
  const BEAT = SCENE.rerankEverySec * 1000;
  const GLIDE = SCENE.rerankGlideSec * 1000;
  const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  /**
   * Planets laid out as buildSky lays them out, two to a row with eight: ranked in the order of `ids` unless `ranks`
   * says otherwise, with `moons` moons each (none by default) of `moonSize`, and a belt with one piece where `belts`
   * says so (none by default).
   */
  function laid(
    o: { ids?: string[]; ranks?: Record<string, number>; moons?: Record<string, number>; weights?: Record<string, number>; moonSize?: number; belts?: Record<string, boolean> } = {},
  ): SkyModel {
    const ins = (o.ids ?? IDS).map((id, k) => ({
      id,
      heatRank: o.ranks?.[id] ?? k + 1,
      weight: o.weights?.[id] ?? 100 - k * 10,
      moons: o.moons?.[id] ?? 0,
      belt: o.belts?.[id] ?? false,
    }));
    const places = layoutPlanets(ins);
    return model(
      ins.map((p) => {
        const at = places.get(p.id)!;
        const moons = Array.from({ length: p.moons }, (_, j) => moon(`${p.id}-m${j}`, 3 + j * 0.3, j, { radius: o.moonSize ?? 4 }));
        const belt = pieces(p.belt ? [{ mint: `${p.id}-p0`, t: 0.5, phase: 0 }] : []);
        return planet(p.id, at.dir, at.radius, { heatRank: p.heatRank, place: at, moons, pieces: belt });
      }),
    );
  }

  const A = laid();
  /** `b` (slot 1, the upper row, with `f`) gains five moons; nothing else changes. */
  const B = laid({ moons: { b: 5 } });
  const rowOf = (slot: number): number => slot % SCENE.rowElevationsDeg.length;

  function fresh(reducedMotion = false) {
    const c = createController({ reducedMotion });
    c.setSize(vp);
    c.offerModel(A, 0);
    return c;
  }

  it('the fixtures: B makes room in the upper row only', () => {
    const room = relayout(systemsOf(B), placesOf(A))!;
    expect(room).toEqual(placesOf(B));
    for (const [id, at] of placesOf(A)) {
      const r = room.get(id)!;
      expect(r.slot).toBe(at.slot);
      expect(r.radius).toBe(at.radius);
      if (rowOf(at.slot) === 1) expect(r.dir.az).not.toBe(at.dir.az);
      else expect(r).toEqual(at);
    }
  });

  it('a system that grows makes room at once, with a glide, before the beat', () => {
    const c = fresh();
    expect(c.offerModel(B, 1000)).toBe('applied');
    expect(c.glide()).not.toBeNull();
    c.update(1000 + GLIDE);
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(relayout(systemsOf(B), placesOf(A)));
    expect(placesOf(c.drawn()!)).toEqual(placesOf(B));
  });

  it('a change of order still waits for the beat', () => {
    const C = laid({ ranks: { a: 2, b: 1 } });
    const c = fresh();
    expect(c.offerModel(C, 1000)).toBe('held');
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(placesOf(A));
    c.update(BEAT - 1);
    expect(placesOf(c.shown()!)).toEqual(placesOf(A));
    c.update(BEAT);
    expect(c.shown()).toBe(C);
  });

  it('growth during a waiting change of order: room at once in the order on screen, the new order at the beat', () => {
    const D = laid({ ranks: { a: 2, b: 1 }, moons: { b: 5 } });
    const c = fresh();
    expect(c.offerModel(D, 1000)).toBe('held');
    expect(c.glide()).not.toBeNull();
    c.update(1000 + GLIDE);
    const shown = placesOf(c.shown()!);
    expect(shown).toEqual(relayout(systemsOf(D), placesOf(A)));
    for (const [id, at] of placesOf(A)) {
      const s = shown.get(id)!;
      expect(s.slot).toBe(at.slot);
      expect(s.radius).toBe(at.radius);
      if (rowOf(at.slot) === 1) expect(s.dir.az).not.toBe(at.dir.az);
      else expect(s).toEqual(at);
    }
    // The beat still counts from the first model: the order waits for it, no longer.
    c.update(BEAT - 1);
    expect(placesOf(c.shown()!)).toEqual(shown);
    c.update(BEAT);
    expect(c.shown()).toBe(D);
  });

  it('nothing moves while a planet is selected or the pointer is down; room is made when the hold ends', () => {
    const room = relayout(systemsOf(B), placesOf(A));

    const c = fresh();
    c.select({ company: 'a', coin: null }, { turn: true });
    expect(c.offerModel(B, 1000)).toBe('held');
    expect(c.glide()).toBeNull();
    c.update(2000);
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(placesOf(A));
    c.stepBack();
    c.update(3000);
    expect(c.glide()).not.toBeNull();
    c.update(3000 + GLIDE);
    expect(placesOf(c.shown()!)).toEqual(room);

    const d = fresh();
    d.dragStart(800, 450);
    expect(d.offerModel(B, 1000)).toBe('held');
    d.update(2000);
    expect(d.glide()).toBeNull();
    expect(placesOf(d.shown()!)).toEqual(placesOf(A));
    d.dragEnd();
    d.update(3000);
    expect(d.glide()).not.toBeNull();
    d.update(3000 + GLIDE);
    expect(placesOf(d.shown()!)).toEqual(room);
  });

  it('growth during a glide ends at the new places without a jump', () => {
    /** `c` (slot 2, the lower row) gains five moons as well. */
    const B2 = laid({ moons: { b: 5, c: 5 } });
    const c = fresh();
    c.offerModel(B, 1000);
    const mid = 1000 + GLIDE / 2;
    c.update(mid);
    const before = placesOf(c.drawn()!);
    expect(c.offerModel(B2, mid)).toBe('applied');
    const after = placesOf(c.drawn()!);
    for (const [id, at] of before) {
      const now = after.get(id)!;
      expect(now.dir.az).toBeCloseTo(at.dir.az, 9);
      expect(now.dir.el).toBeCloseTo(at.dir.el, 9);
      expect(now.radius).toBeCloseTo(at.radius, 9);
    }
    c.update(mid + GLIDE);
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(relayout(systemsOf(B2), relayout(systemsOf(B), placesOf(A))!));
  });

  it('a planet arriving or leaving with a growth uses the new-planet path', () => {
    const E = laid({ ids: [...IDS, 'i'], moons: { b: 5 } });
    expect(relayout(systemsOf(E), placesOf(A))).toBeNull();
    const c = fresh();
    expect(c.offerModel(E, 1000)).toBe('applied');
    expect(c.shown()).toBe(E);

    const F = laid({ ids: IDS.slice(0, 7), moons: { b: 5 } });
    const d = fresh();
    expect(d.offerModel(F, 1000)).toBe('applied');
    expect(d.shown()).toBe(F);

    // Held, it is not taken for "nothing changed": the new planet goes on when the hold ends.
    const e = fresh();
    e.dragStart(800, 450);
    expect(e.offerModel(E, 1000)).toBe('held');
    e.update(2000);
    expect(e.glide()).toBeNull();
    for (const [id, at] of placesOf(A)) expect(placesOf(e.shown()!).get(id)).toEqual(at);
    e.dragEnd();
    e.update(3000);
    expect(e.shown()).toBe(E);
  });

  it('while replaying, moments with other moon counts move nothing, across a beat too; room is made when it ends', () => {
    const c = fresh();
    c.holdPlaces(true);
    const moments = [B, laid({ moons: { b: 2, c: 5 } }), laid({ moons: { d: 6 } })];
    moments.forEach((m, k) => {
      expect(c.offerModel(m, 1000 + k * 1000)).toBe('applied');
      expect(c.glide()).toBeNull();
      expect(placesOf(c.shown()!)).toEqual(placesOf(A));
    });
    c.update(2 * BEAT);
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(placesOf(A));
    // A real change of order during a replay still goes on at the beat, as ever.
    const C = laid({ ranks: { a: 2, b: 1 }, moons: { d: 6 } });
    expect(c.offerModel(C, 2 * BEAT + 1000)).toBe('applied');
    expect(c.shown()).toBe(C);

    // Back to live with a grown system: room at once, under the usual holds.
    const d = fresh();
    d.holdPlaces(true);
    d.offerModel(B, 1000);
    d.dragStart(800, 450);
    d.holdPlaces(false);
    d.update(2000);
    expect(d.glide()).toBeNull();
    expect(placesOf(d.shown()!)).toEqual(placesOf(A));
    d.dragEnd();
    d.update(3000);
    expect(d.glide()).not.toBeNull();
    d.update(3000 + GLIDE);
    expect(placesOf(d.shown()!)).toEqual(relayout(systemsOf(B), placesOf(A)));
    // The beat was not restarted by the replay or the room: B is its own layout, nothing waits.
    expect(d.shown()).toBe(B);

    // The live model offered as the replay ends makes room at once too.
    const e = fresh();
    e.holdPlaces(true);
    e.offerModel(laid({ moons: { d: 6 } }), 1000);
    e.holdPlaces(false);
    expect(e.offerModel(B, 2000)).toBe('applied');
    expect(e.glide()).not.toBeNull();
  });

  it('the fixtures: a belt on `b` with no moons widens its box; with five moons its moons already reach further', () => {
    const r = placesOf(A).get('b')!.radius;
    expect(systemBox('b', r, 0, true).halfWidth).toBeGreaterThan(systemBox('b', r, 0, false).halfWidth);
    expect(systemBox('b', r, 5, true)).toEqual(systemBox('b', r, 5, false));
  });

  it('a belt gaining its first piece makes room at once, with a glide, before the beat', () => {
    /** `b` (slot 1, the upper row) with the same moons (none) and its belt's first piece. */
    const G = laid({ belts: { b: true } });
    const room = relayout(systemsOf(G), placesOf(A))!;
    for (const [id, at] of placesOf(A)) {
      if (rowOf(at.slot) === 1) expect(room.get(id)!.dir.az).not.toBe(at.dir.az);
      else expect(room.get(id)).toEqual(at);
    }
    const c = fresh();
    expect(c.offerModel(G, 1000)).toBe('applied');
    expect(c.glide()).not.toBeNull();
    c.update(1000 + GLIDE);
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(room);
  });

  it('a belt emptying gives the room back at once, with a glide, before the beat', () => {
    const G = laid({ belts: { b: true } });
    const c = createController({ reducedMotion: false });
    c.setSize(vp);
    c.offerModel(G, 0);
    const room = relayout(systemsOf(A), placesOf(G))!;
    expect(room).not.toEqual(placesOf(G));
    expect(room).toEqual(placesOf(A));
    expect(c.offerModel(A, 1000)).toBe('applied');
    expect(c.glide()).not.toBeNull();
    c.update(1000 + GLIDE);
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(room);
  });

  it('a belt appearing or emptying where the moons reach further moves nothing', () => {
    const K = laid({ moons: { b: 5 } });
    const KB = laid({ moons: { b: 5 }, belts: { b: true } });
    expect(relayout(systemsOf(KB), placesOf(K))).toEqual(placesOf(K));
    expect(relayout(systemsOf(K), placesOf(KB))).toEqual(placesOf(KB));
    const c = createController({ reducedMotion: false });
    c.setSize(vp);
    c.offerModel(K, 0);
    const on = placesOf(c.shown()!);
    expect(c.offerModel(KB, 1000)).toBe('applied');
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(on);
    expect(c.offerModel(K, 2000)).toBe('applied');
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(on);
  });

  it('reduced motion: room is made at once with no glide', () => {
    const c = fresh(true);
    expect(c.offerModel(B, 1000)).toBe('applied');
    expect(c.glide()).toBeNull();
    expect(placesOf(c.drawn()!)).toEqual(relayout(systemsOf(B), placesOf(A)));
  });

  it('a moon’s size or a planet’s weight changing alone moves nothing before the beat', () => {
    const c = createController({ reducedMotion: false });
    c.setSize(vp);
    c.offerModel(laid({ moons: { b: 2 } }), 0);
    const on = placesOf(c.shown()!);
    expect(c.offerModel(laid({ moons: { b: 2 }, moonSize: 7 }), 1000)).toBe('applied');
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(on);

    const W = laid({ moons: { b: 2 }, weights: { a: 40 } });
    expect(c.offerModel(W, 2000)).toBe('held');
    c.update(3000);
    expect(c.glide()).toBeNull();
    expect(placesOf(c.shown()!)).toEqual(on);
    c.update(BEAT);
    expect(c.shown()).toBe(W);
  });
});

describe('clampCamera', () => {
  it('gives a field that is not a finite number its landing value', () => {
    expect(clampCamera({ az: Number.NaN, tilt: Number.NaN, zoom: Number.NaN })).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(clampCamera({ az: Infinity, tilt: -Infinity, zoom: Infinity })).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(clampCamera({ az: 30, tilt: Number.NaN, zoom: 2 })).toEqual({ az: 30, tilt: 0, zoom: 2 });
  });
});

describe('a launchpad selected (round-two design, 4)', () => {
  const padSky: SkyModel = { ...sky, factories: [{ dex: 'pump-fun', name: 'pump.fun', dir: { az: 6, el: -15 } }] };
  function withPads() {
    const c = createController({ reducedMotion: true });
    give(c, padSky, vp);
    return c;
  }

  it('selects a launchpad, closing a planet and its coin, a star and a constellation; the camera stays', () => {
    const c = withPads();
    c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
    c.tick(1, 0);
    const before = c.state().camera;
    c.select({ company: null, coin: null, launchpad: 'pump-fun' }, { turn: true });
    expect(c.state().selection).toEqual({ planet: null, coin: null, star: null, constellation: null, launchpad: 'pump-fun', hover: null });
    c.tick(1, 0);
    expect(c.state().camera.az).toBeCloseTo(before.az, 6);
    c.select({ company: 'starA', coin: null }, { turn: false });
    expect(c.state().selection).toMatchObject({ star: 'starA', launchpad: null });
  });

  it('a launchpad that is not in the sky selects nothing', () => {
    const c = withPads();
    c.select({ company: null, coin: null, launchpad: 'evil' }, { turn: false });
    expect(c.state().selection.launchpad).toBeNull();
  });

  it('Escape closes it as a constellation with nothing in it', () => {
    const c = withPads();
    c.select({ company: null, coin: null, launchpad: 'pump-fun' }, { turn: false });
    c.key('Escape');
    expect(c.state().selection).toEqual({ planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null });
  });

  describe('opened from a planet zoomed in on (final review, issue 1)', () => {
    /** The camera at rest on `hot` zoomed to the most, then the launchpad opened. Returns the camera before it. */
    function zoomedThenPad() {
      const c = createController({ reducedMotion: false });
      give(c, padSky, vp);
      c.tick(0.016, 5);
      c.select({ company: 'hot', coin: null }, { turn: true });
      c.zoomBy(SCENE.selectZoomMax);
      for (let i = 0; i < 400; i++) c.tick(0.05, 5);
      const before = c.state().camera;
      expect(before.zoom).toBeGreaterThan(2);
      c.select({ company: null, coin: null, launchpad: 'pump-fun' }, { turn: true });
      return { c, before };
    }

    it('the zoom ends: the camera keeps its direction and goes back to the landing zoom', () => {
      const { c, before } = zoomedThenPad();
      expect(c.state().target).toEqual(clampCamera({ az: before.az, tilt: before.tilt, zoom: 1 }));
      expect(c.state().zoom).toBeNull();
      for (let i = 0; i < 400; i++) c.tick(0.05, 5);
      expect(c.state().camera.zoom).toBeCloseTo(1, 6);
      expect(c.state().camera.az).toBeCloseTo(before.az, 6);
    });

    it('a new size leaves the camera where it is', () => {
      const { c } = zoomedThenPad();
      const target = c.state().target;
      c.setSize(viewportOf(1280, 720)!);
      expect(c.state().target).toEqual(target);
    });

    it('a re-rank does not turn the camera after the planet that was selected', () => {
      const { c } = zoomedThenPad();
      const target = c.state().target;
      const beat = SCENE.rerankEverySec * 1000;
      const moved: SkyModel = { ...model([planet('hot', { az: -30, el: 4 }, 36), planet('cool', { az: 40, el: 2 }, 12)], sky.stars), factories: padSky.factories };
      expect(c.offerModel(moved, beat + 1)).toBe('applied');
      for (const t of [beat + 500, beat + 1500, beat + 60_000]) {
        c.update(t);
        expect(c.state().target, String(t)).toEqual(target);
      }
    });
  });

  it('stays selected, and hovered, through a new model', () => {
    const c = withPads();
    c.select({ company: null, coin: null, launchpad: 'pump-fun' }, { turn: false });
    c.hover({ kind: 'launchpad', dex: 'pump-fun' });
    c.offerModel({ ...padSky, stars: [] }, 1);
    expect(c.state().selection).toMatchObject({ launchpad: 'pump-fun', hover: { kind: 'launchpad', dex: 'pump-fun' } });
    c.offerModel({ ...padSky, factories: [] }, 2);
    expect(c.state().selection).toMatchObject({ launchpad: null, hover: null });
  });
});

describe('a selected planet held and turned in the hand (round-two design, 5)', () => {
  /** Ready, with the camera at rest on the planet selected at scene time `at`. */
  function held(at = 5, reducedMotion = false) {
    const c = ready(reducedMotion);
    c.tick(0.016, at);
    c.select({ company: 'hot', coin: null }, { turn: true });
    for (let i = 0; i < 200; i++) c.tick(0.05, at);
    return c;
  }

  it('a planet selected at scene time 5 still stands at 5 at scene time 9', () => {
    const c = held(5);
    c.tick(0.016, 9);
    expect(9 - c.stance('hot').lag).toBe(5);
    // Let go, it runs on from 5.
    c.select({ company: 'cool', coin: null }, { turn: false });
    c.tick(0.016, 12);
    expect(12 - c.stance('hot').lag).toBe(8);
    expect(12 - c.stance('cool').lag).toBe(9);
  });

  it('stepping back lets it go, from where it stood', () => {
    const c = held(5);
    c.tick(0.016, 9);
    c.stepBack();
    expect(c.state().selection.planet).toBeNull();
    c.tick(0.016, 11);
    expect(11 - c.stance('hot').lag).toBe(7);
    c.tick(0.016, 12);
    expect(12 - c.stance('hot').lag).toBe(8);
  });

  it('a drag with turnR turns the held planet by -dx / turnR and leaves the camera alone; release carries nothing on', () => {
    const c = held();
    const before = c.state();
    expect(before.camera).toEqual(before.target);
    expect(before.turned).toBe(false);
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(850, 450);
    expect(c.state().camera).toEqual(before.camera);
    expect(c.stance('hot').turn).toBeCloseTo(-0.5, 12);
    expect(c.state().turned).toBe(true);
    expect(c.state().dragging).toBe(true);
    // Up and down count for nothing.
    c.dragMove(850, 300);
    expect(c.stance('hot').turn).toBeCloseTo(-0.5, 12);
    expect(c.state().camera).toEqual(before.camera);
    c.dragEnd();
    for (let i = 0; i < 20; i++) c.tick(0.05, 5);
    const after = c.state();
    expect(after.target).toEqual(after.camera);
    expect(after.camera).toEqual(before.camera);
    expect(c.stance('hot').turn).toBeCloseTo(-0.5, 12);
    expect(after.selection.planet).toBe('hot');
  });

  it('a moon on the near half of its orbit moves right on screen when the pointer drags right', () => {
    for (const belt of [hot.belt, { ...hot.belt, tilt: 0.2 }, { ...hot.belt, tilt: -0.2 }]) {
      const c = held(5);
      const m = hot.moons[0]!;
      const where = (): { x: number; near: boolean } => {
        const s = c.stance('hot');
        return moonPosition(belt, m, 5 - s.lag, s.turn);
      };
      c.tick(0.016, 5);
      const before = where();
      expect(before.near).toBe(true);
      c.dragStart(800, 450, { turnR: 100 });
      c.dragMove(820, 450);
      const after = where();
      expect(after.near).toBe(true);
      expect(after.x).toBeGreaterThan(before.x);
    }
  });

  it('a 3 px move turns nothing, and a release then is still a click', () => {
    const c = held();
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(803, 450);
    expect(c.stance('hot').turn).toBe(0);
    expect(c.state().turned).toBe(false);
    expect(c.state().dragging).toBe(false);
    c.dragEnd();
    expect(c.state().dragging).toBe(false);
  });

  it('the first move past clickPx is measured from the press, and turns by all of it', () => {
    const c = held();
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(803, 450);
    c.dragMove(800 + SCENE.clickPx + 1, 450);
    expect(c.stance('hot').turn).toBeCloseTo(-(SCENE.clickPx + 1) / 100, 12);
    expect(c.state().turned).toBe(true);
  });

  it('selecting another planet mid-drag: later moves turn nothing, turned is false, and the release carries nothing on', () => {
    const c = held();
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(850, 450);
    c.select({ company: 'cool', coin: null }, { turn: true });
    expect(c.state().turned).toBe(false);
    const target = c.state().target;
    c.dragMove(950, 450);
    expect(c.stance('hot').turn).toBeCloseTo(-0.5, 12);
    expect(c.stance('cool').turn).toBe(0);
    expect(c.state().turned).toBe(false);
    c.dragEnd();
    expect(c.state().target).toEqual(target);
  });

  it('the selection ending mid-turn ends the drag: the camera eases on before the release (final review, issue 4)', () => {
    const c = held();
    c.zoomBy(2);
    for (let i = 0; i < 400; i++) c.tick(0.05, 5);
    const zoomed = c.state().camera.zoom;
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(850, 450);
    expect(c.state().dragging).toBe(true);
    c.key('Escape');
    expect(c.state().selection.planet).toBeNull();
    expect(c.state().dragging).toBe(false);
    c.tick(0.05, 5);
    expect(c.state().camera.zoom).toBeLessThan(zoomed);
    // A later move turns nothing and the sky stays; the release carries nothing on.
    const target = c.state().target;
    c.dragMove(950, 450);
    expect(c.state().target).toEqual(target);
    c.dragEnd();
    expect(c.state().target).toEqual(target);
  });

  it('a selection changing mid-turn ends the drag too', () => {
    const c = held();
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(850, 450);
    c.select({ company: 'cool', coin: null }, { turn: true });
    expect(c.state().dragging).toBe(false);
    const before = c.state().camera;
    c.tick(0.05, 5);
    expect(c.state().camera).not.toEqual(before);
  });

  it('zooming reports itself while the camera eases to a zoom on its focus, and not for a turn to a selection or a drag (final review, issue 3)', () => {
    const c = held();
    expect(c.state().zooming).toBe(false);
    c.zoomBy(2);
    expect(c.state().zooming).toBe(true);
    c.tick(0.016, 5);
    expect(c.state().zooming).toBe(true);
    c.zoomBy(0.8);
    expect(c.state().zooming).toBe(true);
    for (let i = 0; i < 400; i++) c.tick(0.05, 5);
    expect(c.state().camera).toEqual(c.state().target);
    expect(c.state().zooming).toBe(false);
    // A turn to another planet is not a zoom, nor is a zoom made while that turn is under way.
    c.select({ company: 'cool', coin: null }, { turn: true });
    expect(c.state().zooming).toBe(false);
    c.tick(0.016, 5);
    c.zoomBy(1.5);
    expect(c.state().zooming).toBe(false);
    for (let i = 0; i < 400; i++) c.tick(0.05, 5);
    // A drag of the sky mid-zoom ends it.
    c.select({ company: 'hot', coin: null }, { turn: true });
    for (let i = 0; i < 400; i++) c.tick(0.05, 5);
    c.zoomBy(2);
    expect(c.state().zooming).toBe(true);
    c.dragStart(100, 100);
    c.dragMove(160, 100);
    expect(c.state().zooming).toBe(false);
    c.dragEnd();
    // Esc mid-zoom: the step back is not a zoom.
    c.select({ company: 'hot', coin: null }, { turn: true });
    for (let i = 0; i < 400; i++) c.tick(0.05, 5);
    c.zoomBy(2);
    c.key('Escape');
    expect(c.state().zooming).toBe(false);
  });

  it('turned is false again whenever the selected planet changes, and stays while it does not', () => {
    const c = held();
    c.key(']');
    expect(c.state().turned).toBe(true);
    c.select({ company: 'hot', coin: 'moonA' }, { turn: false });
    expect(c.state().turned).toBe(true);
    c.key('Escape');
    c.key('Escape');
    expect(c.state().selection.planet).toBeNull();
    expect(c.state().turned).toBe(false);
    c.select({ company: 'hot', coin: null }, { turn: false });
    expect(c.state().turned).toBe(false);
    // Its turn is kept: only the hint comes back.
    expect(c.stance('hot').turn).toBeCloseTo((-SCENE.turnKeyDeg * Math.PI) / 180, 12);
  });

  it('] and [ turn it by turnKeyDeg, ] the way a drag to the right turns it, and set turned', () => {
    const c = held();
    const step = (SCENE.turnKeyDeg * Math.PI) / 180;
    expect(SCENE.turnKeyDeg).toBe(15);
    c.key(']');
    expect(c.stance('hot').turn).toBeCloseTo(-step, 12);
    expect(c.state().turned).toBe(true);
    c.key('[');
    c.key('[');
    expect(c.stance('hot').turn).toBeCloseTo(step, 12);
    // The camera is not moved by them.
    expect(c.state().target).toEqual(c.state().camera);
  });

  it('[ and ] do nothing with no planet selected, or a planet with neither moons nor pieces', () => {
    const c = ready();
    c.key(']');
    expect(c.state().turned).toBe(false);
    c.select({ company: 'cool', coin: null }, { turn: false });
    c.key(']');
    expect(c.state().turned).toBe(false);
    expect(c.stance('cool').turn).toBe(0);
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(850, 450);
    expect(c.stance('cool').turn).toBe(0);
  });

  it('the open memecoin card and its marked row stay while its moon passes behind the planet and out again (close-up round, 5)', () => {
    // A belt squashed to 0.3: the moon's far half passes behind the globe.
    const deep = planet('deep', { az: 40, el: 2 }, 30, { belt: { ...hot.belt, squash: 0.3 }, moons: [moon('deepMoon', 2.95, Math.PI / 2)] });
    const c = createController({ reducedMotion: true });
    give(c, model([deep, cool]), vp);
    c.tick(0.016, 5);
    c.select({ company: 'deep', coin: 'deepMoon' }, { turn: true });
    for (let i = 0; i < 20; i++) c.tick(0.05, 5);
    const where = () => {
      const s = c.stance('deep');
      return moonPosition(deep.belt, deep.moons[0]!, 5 - s.lag, s.turn);
    };
    let wentBehind = false;
    let cameOut = false;
    // ] turns it a step at a time: a full turn takes it behind and brings it back out.
    for (let k = 0; k < Math.ceil(360 / SCENE.turnKeyDeg) + 1; k++) {
      c.key(']');
      c.tick(0.016, 5);
      const behind = moonBehindGlobe(deep, where());
      if (behind) wentBehind = true;
      else if (wentBehind) cameOut = true;
      expect(c.state().selection.planet, `step ${k}`).toBe('deep');
      expect(c.state().selection.coin, `step ${k}`).toBe('deepMoon');
    }
    expect(wentBehind).toBe(true);
    expect(cameOut).toBe(true);
  });

  it('under reduced motion a turn applies at once', () => {
    const c = held(5, true);
    c.dragStart(800, 450, { turnR: 50 });
    c.dragMove(825, 450);
    expect(c.stance('hot').turn).toBeCloseTo(-0.5, 12);
    c.key('[');
    expect(c.stance('hot').turn).toBeCloseTo(-0.5 + (SCENE.turnKeyDeg * Math.PI) / 180, 12);
  });

  it('zoom: SCENE holds its values', () => {
    expect(SCENE.selectZoomMax).toBe(2);
    expect(SCENE.wheelZoomRate).toBe(0.0015);
    expect(SCENE.keyZoomStep).toBe(1.25);
  });

  it('zoomBy changes nothing with nothing selected, and state().zoom is null', () => {
    const c = ready();
    for (let i = 0; i < 50; i++) c.tick(0.05, 0);
    const before = c.state();
    expect(before.zoom).toBeNull();
    c.zoomBy(1.5);
    expect(c.state().target).toEqual(before.target);
    expect(c.state().zoom).toBeNull();
  });

  it('zoomBy zooms a selected planet in from its selection view to at most selectZoomMax, never out past it', () => {
    const c = held();
    const base = c.state().target;
    expect(base).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp)));
    expect(c.state().zoom).toEqual({ extra: 1, max: SCENE.selectZoomMax });
    c.zoomBy(1.5);
    expect(c.state().zoom).toEqual({ extra: 1.5, max: 2 });
    expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp, 1.5)));
    c.zoomBy(4);
    expect(c.state().zoom!.extra).toBe(2);
    expect(c.state().target.zoom).toBeCloseTo(base.zoom * 2, 9);
    c.zoomBy(0.01);
    expect(c.state().zoom!.extra).toBe(1);
    expect(c.state().target).toEqual(base);
    for (const f of [NaN, Infinity, -Infinity, 0, -1.5]) {
      c.zoomBy(1.5);
      c.zoomBy(f);
      expect(c.state().zoom!.extra, String(f)).toBe(1.5);
      c.zoomBy(0.1);
    }
  });

  it('the camera eases to a zoom, and is there at once under reduced motion', () => {
    const eased = held();
    eased.zoomBy(2);
    eased.tick(0.016, 5);
    expect(eased.state().camera.zoom).toBeLessThan(eased.state().target.zoom);
    const still = held(5, true);
    still.zoomBy(2);
    still.tick(0.016, 5);
    expect(still.state().camera).toEqual(still.state().target);
  });

  it('extra returns to 1 when another planet is selected, and zoom is null once the selection ends', () => {
    const c = held();
    c.zoomBy(2);
    // A moon of the same planet keeps the zoom.
    c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
    expect(c.state().zoom!.extra).toBe(2);
    c.select({ company: 'cool', coin: null }, { turn: true });
    expect(c.state().zoom).toEqual({ extra: 1, max: 2 });
    expect(c.state().target).toEqual(clampCamera(focusTarget(cool.place.dir, cool.place.radius, vp)));
    c.zoomBy(2);
    c.select({ company: 'hot', coin: null }, { turn: true });
    expect(c.state().zoom!.extra).toBe(1);
    c.zoomBy(2);
    c.key('Escape');
    expect(c.state().zoom).toBeNull();
    c.select({ company: 'hot', coin: null }, { turn: true });
    expect(c.state().zoom!.extra).toBe(1);
    expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp)));
  });

  describe('zoom wherever the view is (close-up round, 3)', () => {
    const base = (): number => clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp)).zoom;
    /** `hot` selected, zoomed to 1.5 on its focus, the camera at rest there. */
    function zoomed(reducedMotion = false) {
      const c = held(5, reducedMotion);
      c.zoomBy(1.5);
      for (let i = 0; i < 400; i++) c.tick(0.05, 5);
      expect(c.state().camera.zoom).toBeCloseTo(base() * 1.5, 9);
      return c;
    }
    const rest = (c: ReturnType<typeof createController>): void => {
      for (let i = 0; i < 400; i++) c.tick(0.05, 5);
    };

    it('a sky drag keeps the zoom; zoomBy then zooms where the view is, keeping its direction', () => {
      const c = zoomed();
      c.dragStart(100, 100);
      c.dragMove(160, 130);
      expect(c.state().camera.zoom).toBeCloseTo(base() * 1.5, 9);
      c.dragEnd();
      rest(c);
      expect(c.state().camera.zoom).toBeCloseTo(base() * 1.5, 9);
      expect(c.state().zoom).toEqual({ extra: 1.5, max: SCENE.selectZoomMax });
      const before = c.state().target;
      c.zoomBy(1.2);
      const after = c.state().target;
      expect(after.zoom).toBeCloseTo(base() * 1.8, 9);
      expect(after.az).toBe(before.az);
      expect(after.tilt).toBe(before.tilt);
      expect(c.state().zoom!.extra).toBeCloseTo(1.8, 12);
      rest(c);
      expect(c.state().camera).toEqual(after);
      // It does not turn back to the planet.
      expect(after.az).not.toBeCloseTo(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp, 1.8)).az, 3);
    });

    it('an arrow key keeps the zoom; zoomBy then zooms where the view is', () => {
      const c = zoomed();
      c.key('ArrowLeft');
      c.key('ArrowUp');
      rest(c);
      expect(c.state().camera.zoom).toBeCloseTo(base() * 1.5, 9);
      expect(c.state().zoom).toEqual({ extra: 1.5, max: SCENE.selectZoomMax });
      const before = c.state().target;
      c.zoomBy(1.2);
      expect(c.state().target).toEqual({ az: before.az, tilt: before.tilt, zoom: expect.closeTo(base() * 1.8, 9) });
    });

    it('off the focus, zoomBy at either end of the range changes nothing and is never NaN', () => {
      const c = zoomed();
      c.key('ArrowRight');
      rest(c);
      c.zoomBy(0.5);
      c.zoomBy(0.5);
      rest(c);
      expect(c.state().zoom!.extra).toBe(1);
      const low = c.state().target;
      expect(low.zoom).toBeCloseTo(base(), 9);
      c.zoomBy(0.5);
      expect(c.state().target).toEqual(low);
      c.zoomBy(100);
      rest(c);
      expect(c.state().zoom!.extra).toBe(SCENE.selectZoomMax);
      const high = c.state().target;
      expect(high.zoom).toBeCloseTo(base() * SCENE.selectZoomMax, 9);
      c.zoomBy(1.5);
      expect(c.state().target).toEqual(high);
      for (const f of [NaN, Infinity, -Infinity, 0, -1.5]) {
        c.zoomBy(f);
        expect(c.state().target, String(f)).toEqual(high);
        expect(finiteCamera(c.state().target)).toBe(true);
      }
    });

    it('on the focus too, zoomBy at either end of the range changes nothing', () => {
      const c = held();
      const low = c.state().target;
      c.zoomBy(0.5);
      expect(c.state().target).toEqual(low);
      expect(c.state().zoom!.extra).toBe(1);
      c.zoomBy(100);
      const high = c.state().target;
      c.zoomBy(1.5);
      expect(c.state().target).toEqual(high);
      expect(c.state().zoom!.extra).toBe(SCENE.selectZoomMax);
      expect(finiteCamera(high)).toBe(true);
    });

    it('a planet with nothing to turn still zooms, on its focus and off it', () => {
      const c = ready();
      c.select({ company: 'cool', coin: null }, { turn: true });
      rest(c);
      const coolBase = clampCamera(focusTarget(cool.place.dir, cool.place.radius, vp)).zoom;
      c.zoomBy(1.5);
      expect(c.state().target.zoom).toBeCloseTo(coolBase * 1.5, 9);
      rest(c);
      c.dragStart(100, 100);
      c.dragMove(160, 100);
      c.dragEnd();
      rest(c);
      c.zoomBy(1.2);
      expect(c.state().target.zoom).toBeCloseTo(coolBase * 1.8, 9);
    });

    it('a zoom off the focus begun at rest is a zoom for the edge veil, as one on the focus is; a drag ends it', () => {
      const c = zoomed();
      c.key('ArrowLeft');
      rest(c);
      expect(c.state().zooming).toBe(false);
      c.zoomBy(1.2);
      expect(c.state().zooming).toBe(true);
      rest(c);
      expect(c.state().zooming).toBe(false);
      c.zoomBy(1.1);
      c.dragStart(100, 100);
      c.dragMove(160, 100);
      expect(c.state().zooming).toBe(false);
    });

    it('selecting the still-selected planet after a sky drag returns to its focus at the zoom the viewer set; another planet or the selection ending resets it (ruling R5)', () => {
      const c = zoomed();
      c.dragStart(100, 100);
      c.dragMove(160, 130);
      c.dragEnd();
      rest(c);
      const focus15 = clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp, 1.5));
      expect(c.state().target.az).not.toBeCloseTo(focus15.az, 3);
      c.select({ company: 'hot', coin: null }, { turn: true });
      expect(c.state().zoom).toEqual({ extra: 1.5, max: SCENE.selectZoomMax });
      expect(c.state().target).toEqual(focus15);
      rest(c);
      expect(c.state().camera.zoom).toBeCloseTo(base() * 1.5, 9);
      // Another planet: the zoom is reset, and stays so on coming back.
      c.select({ company: 'cool', coin: null }, { turn: true });
      expect(c.state().zoom!.extra).toBe(1);
      c.select({ company: 'hot', coin: null }, { turn: true });
      expect(c.state().zoom!.extra).toBe(1);
      expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp)));
      // The selection ends: the zoom is gone, and selecting the planet again starts from 1.
      c.zoomBy(1.5);
      c.key('Escape');
      expect(c.state().zoom).toBeNull();
      c.select({ company: 'hot', coin: null }, { turn: true });
      expect(c.state().zoom!.extra).toBe(1);
    });

    it('selecting another planet, Esc, or selecting it again after the selection ended, return to the usual view', () => {
      const c = zoomed();
      c.key('ArrowLeft');
      rest(c);
      c.select({ company: 'cool', coin: null }, { turn: true });
      expect(c.state().zoom).toEqual({ extra: 1, max: SCENE.selectZoomMax });
      expect(c.state().target).toEqual(clampCamera(focusTarget(cool.place.dir, cool.place.radius, vp)));
      c.zoomBy(1.5);
      c.dragStart(100, 100);
      c.dragMove(160, 100);
      c.dragEnd();
      rest(c);
      c.key('Escape');
      expect(c.state().zoom).toBeNull();
      expect(c.state().target.zoom).toBe(1);
      c.select({ company: 'hot', coin: null }, { turn: true });
      expect(c.state().zoom!.extra).toBe(1);
      expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp)));
    });

    it('while the sky is being dragged a zoom waits: the drag holds the camera where the pointer puts it', () => {
      const c = zoomed();
      c.dragStart(100, 100);
      c.dragMove(160, 100);
      const held = c.state();
      c.zoomBy(1.2);
      expect(c.state().zoom!.extra).toBe(1.5);
      c.dragMove(170, 100);
      expect(c.state().camera.zoom).toBeCloseTo(held.camera.zoom, 12);
      c.dragEnd();
      rest(c);
      c.zoomBy(1.2);
      expect(c.state().target.zoom).toBeCloseTo(base() * 1.8, 9);
    });

    it('the strip never zooms, after a drag too', () => {
      const c = createController({ reducedMotion: false, landingZoom: SCENE.stripZoom });
      give(c, sky, vp);
      c.select({ company: 'hot', coin: null }, { turn: false });
      c.centreOn('hot');
      rest(c);
      c.dragStart(100, 100);
      c.dragMove(160, 100);
      c.dragEnd();
      rest(c);
      expect(c.state().zoom).toBeNull();
      const target = c.state().target;
      c.zoomBy(2);
      expect(c.state().target).toEqual(target);
    });
  });

  it('a turn of the held planet keeps the zoom', () => {
    const c = held();
    c.zoomBy(2);
    c.dragStart(800, 450, { turnR: 100 });
    c.dragMove(850, 450);
    c.dragEnd();
    c.key(']');
    expect(c.state().zoom!.extra).toBe(2);
  });

  it('a new size or model re-aims the zoomed focus at the same extra', () => {
    const c = held();
    c.zoomBy(1.5);
    const small = viewportOf(1280, 720)!;
    c.setSize(small);
    expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, small, 1.5)));
    c.offerModel(sky, 1);
    expect(c.state().zoom!.extra).toBe(1.5);
  });

  it('the strip never zooms: zoom is null and zoomBy does nothing', () => {
    const c = createController({ reducedMotion: false, landingZoom: SCENE.stripZoom });
    give(c, sky, vp);
    c.select({ company: 'hot', coin: null }, { turn: false });
    c.centreOn('hot');
    for (let i = 0; i < 100; i++) c.tick(0.05, 0);
    expect(c.state().zoom).toBeNull();
    const target = c.state().target;
    c.zoomBy(2);
    expect(c.state().target).toEqual(target);
  });

  it('without turnR a drag turns the sky exactly as before', () => {
    const a = held();
    const b = held();
    a.dragStart(800, 450);
    b.dragStart(800, 450, undefined);
    for (const x of [810, 860, 700]) {
      a.dragMove(x, 470);
      b.dragMove(x, 470);
    }
    expect(a.state().camera).toEqual(b.state().camera);
    expect(a.state().camera).not.toEqual(held().state().camera);
    expect(a.stance('hot').turn).toBe(0);
    expect(a.state().turned).toBe(false);
  });
});

describe('the view makes room for the memecoin card (close-up round, 8)', () => {
  // A window 1100 px wide: the memecoin card's left edge is 506, and `hot`'s system is wide enough to need moving.
  const small = viewportOf(1100, 700)!;
  const cardLeft = small.w - SCENE.sideEdge - SCENE.sideWidth - SCENE.sideGap - SCENE.coinCardWidth;
  const rest = (c: ReturnType<typeof createController>): void => {
    for (let i = 0; i < 400; i++) c.tick(0.05, 5);
  };
  function focused(reducedMotion = false) {
    const c = createController({ reducedMotion });
    give(c, sky, small);
    c.tick(0.016, 5);
    c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
    rest(c);
    return c;
  }
  /** Where `hot` is drawn with camera `cam`, and the right and left ends of its outermost orbit. */
  function ends(cam: Camera): { x: number; right: number; left: number } {
    const x = project(hot.place.dir, cam, small)!.x;
    // The belt is level in the fixture: the orbit reaches its long radius to each side.
    const r = systemRadius(hot, cam, small)!;
    return { x, right: x + r, left: x - r };
  }

  it('reports the card, and with none the planet sits 13% of the width left of centre as ever', () => {
    const c = focused();
    expect(cardLeft).toBe(506);
    expect(c.state().sideCard).toBeNull();
    expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, small)));
    // The system would reach past the card's edge: that is what the card would cover.
    expect(ends(c.state().target).right).toBeGreaterThan(cardLeft);
  });

  it('setSideCard re-aims a focus so the system ends 16 px short of the card, and null returns it', () => {
    const c = focused();
    const before = c.state().target;
    c.setSideCard(cardLeft);
    expect(c.state().sideCard).toBe(cardLeft);
    const after = c.state().target;
    expect(after.zoom).toBe(before.zoom);
    expect(after.tilt).toBe(before.tilt);
    const e = ends(after);
    expect(e.right).toBeCloseTo(cardLeft - SCENE.focusClearPx, 1);
    expect(e.left).toBeGreaterThanOrEqual(SCENE.focusClearPx);
    // The camera eases there.
    c.tick(0.016, 5);
    expect(c.state().camera).not.toEqual(after);
    rest(c);
    expect(c.state().camera).toEqual(after);
    c.setSideCard(null);
    expect(c.state().sideCard).toBeNull();
    expect(c.state().target).toEqual(before);
  });

  it('follows a zoom: the system reaches further, and still ends 16 px short of the card', () => {
    const c = focused();
    c.setSideCard(cardLeft);
    const one = c.state().target;
    c.zoomBy(1.05);
    const zoomed = c.state().target;
    expect(zoomed.zoom).toBeCloseTo(one.zoom * 1.05, 9);
    const e = ends(zoomed);
    expect(e.right - e.x).toBeGreaterThan(ends(one).right - ends(one).x);
    expect(e.right).toBeCloseTo(cardLeft - SCENE.focusClearPx, 1);
    expect(e.left).toBeGreaterThanOrEqual(SCENE.focusClearPx);
    expect(e.x).toBeLessThan(ends(one).x);
    c.setSideCard(null);
    expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, small, 1.05)));
  });

  it('a system wider than the sky left free is centred in it, 16 px in from the window and from the card', () => {
    const c = focused();
    c.setSideCard(cardLeft);
    c.zoomBy(1.3);
    const e = ends(c.state().target);
    // Too wide for both: the right end passes the line, and the room either side is equal.
    expect(e.right - e.left).toBeGreaterThan(cardLeft - 2 * SCENE.focusClearPx);
    expect(e.left - SCENE.focusClearPx).toBeCloseTo(cardLeft - SCENE.focusClearPx - e.right, 1);
  });

  it('a new size re-aims with the card in force', () => {
    const c = focused();
    c.setSideCard(cardLeft);
    const wide = viewportOf(1400, 800)!;
    c.setSize(wide);
    const t = c.state().target;
    const x = project(hot.place.dir, t, wide)!.x;
    const r = systemRadius(hot, t, wide)!;
    // The card's edge is still 506 (SkyView reports a new one): at this size the system is wider than the sky left
    // free left of it, so it is centred there, as much room on either side.
    expect(2 * r).toBeGreaterThan(cardLeft - 2 * SCENE.focusClearPx);
    expect(x - r - SCENE.focusClearPx).toBeCloseTo(cardLeft - SCENE.focusClearPx - (x + r), 1);
    // A card at the new size's own place: the system ends clear of it at 13% of the width, so it sits there.
    const wideCard = wide.w - SCENE.sideEdge - SCENE.sideWidth - SCENE.sideGap - SCENE.coinCardWidth;
    c.setSideCard(wideCard);
    const t2 = c.state().target;
    const x2 = project(hot.place.dir, t2, wide)!.x;
    const r2 = systemRadius(hot, t2, wide)!;
    expect(x2 + r2).toBeLessThan(wideCard - SCENE.focusClearPx);
    expect(t2).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, wide)));
  });

  it('after a sky drag setSideCard moves nothing; it is still reported', () => {
    const c = focused();
    c.dragStart(100, 100);
    c.dragMove(160, 130);
    c.dragEnd();
    rest(c);
    const before = c.state().target;
    c.setSideCard(cardLeft);
    expect(c.state().target).toEqual(before);
    expect(c.state().sideCard).toBe(cardLeft);
    c.setSideCard(null);
    expect(c.state().target).toEqual(before);
  });

  it('under reduced motion the camera is there at the next tick', () => {
    const c = focused(true);
    c.setSideCard(cardLeft);
    c.tick(0.016, 5);
    expect(c.state().camera).toEqual(c.state().target);
    expect(ends(c.state().camera).right).toBeCloseTo(cardLeft - SCENE.focusClearPx, 1);
  });

  it('treats an argument that is not a finite number as null', () => {
    const c = focused();
    const base = c.state().target;
    for (const v of [NaN, Infinity, -Infinity]) {
      c.setSideCard(cardLeft);
      c.setSideCard(v);
      expect(c.state().sideCard, String(v)).toBeNull();
      expect(c.state().target).toEqual(base);
    }
  });

  it('a planet with no moons and no pieces stays at 13%: its globe ends clear of the card', () => {
    const c = createController({ reducedMotion: false });
    give(c, sky, small);
    c.select({ company: 'cool', coin: null }, { turn: true });
    c.setSideCard(cardLeft);
    expect(c.state().target).toEqual(clampCamera(focusTarget(cool.place.dir, cool.place.radius, small)));
  });

  it('keeps a moonless planet\'s globe itself clear of the card: the reach is never less than its own radius', () => {
    const c = createController({ reducedMotion: false });
    give(c, sky, small);
    c.select({ company: 'cool', coin: null }, { turn: true });
    // A card nearer than the planet's usual place.
    c.setSideCard(400);
    const t = c.state().target;
    const at = planetOnScreen(cool.place.dir, t, small)!;
    expect(at.x + cool.place.radius * at.px).toBeCloseTo(400 - SCENE.focusClearPx, 1);
  });
});
