import { describe, expect, it } from 'vitest';
import { createController } from '../../src/scene/controller.js';
import { clampCamera, focusTarget } from '../../src/scene/sky/camera.js';
import { unproject, viewportOf } from '../../src/scene/sky/project.js';
import type { Camera } from '../../src/scene/types.js';
import { model, moon, pieces, planet, star } from './sky-fixtures.js';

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

function ready(reducedMotion = false) {
  const c = createController({ reducedMotion });
  c.setModel(sky, vp);
  return c;
}

const finiteCamera = (cam: Camera): boolean => [cam.az, cam.tilt, cam.zoom].every(Number.isFinite);

describe('createController', () => {
  it('starts at the landing view with nothing selected', () => {
    const s = ready().state();
    expect(s.camera).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(s.target).toEqual(s.camera);
    expect(s.selection).toEqual({ planet: null, coin: null, star: null, hover: null });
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
    for (let i = 0; i < 60; i++) c.tick(0.05);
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
    for (let i = 0; i < 60; i++) c.tick(0.05);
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
    c.tick(0.016);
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
    c.tick(0.016);
    expect(c.state().camera.az).toBeLessThan(at);

    const d = ready();
    d.dragStart(800, 450);
    d.dragMove(840, 450);
    d.tick(0.016);
    d.tick(0.016);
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
    expect(c.state().selection).toEqual({ planet: 'hot', coin: null, star: null, hover: null });
    expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, vp)));
    for (let i = 0; i < 100; i++) c.tick(0.05);
    const there = c.state().camera;
    expect(there).toEqual(c.state().target);
    c.key('Escape');
    expect(c.state().selection.planet).toBeNull();
    expect(c.state().target).toEqual({ az: there.az, tilt: there.tilt, zoom: 1 });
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
    c.tick(0.016);
    expect(c.state().camera).toEqual(c.state().target);
    // No glide after a drag either.
    c.dragStart(800, 450);
    c.dragMove(850, 450);
    const at = c.state().camera;
    c.dragEnd();
    expect(c.state().target).toEqual(at);

    const d = ready(false);
    d.select({ company: 'hot', coin: null }, { turn: true });
    d.tick(0.016);
    expect(d.state().camera).not.toEqual(d.state().target);
    d.setReducedMotion(true);
    d.tick(0.016);
    expect(d.state().camera).toEqual(d.state().target);
  });

  describe('when the model changes under a selection (Review Focus 3)', () => {
    it('keeps a planet or star that is still there', () => {
      const c = ready();
      c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
      c.setModel(model([{ ...hot }, cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ planet: 'hot', coin: 'moonA' });
      c.select({ company: 'starA', coin: null }, { turn: false });
      c.setModel(model([cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ star: 'starA' });
    });

    it('clears a coin that is no longer one of the planet\'s bodies or moons, and keeps one demoted to the belt', () => {
      const c = ready();
      c.select({ company: 'hot', coin: 'moonA' }, { turn: true });
      // The moon demoted: now a belt piece. Still the planet's: still selected.
      const demoted = { ...hot, moons: [], pieces: pieces([{ mint: 'moonA', t: 0.9, phase: 0 }, { mint: 'pieceA', t: 0.5, phase: 0 }]) };
      c.setModel(model([demoted, cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ planet: 'hot', coin: 'moonA' });
      // Gone from the planet altogether.
      c.setModel(model([{ ...hot, moons: [], pieces: pieces([]) }, cool], sky.stars), vp);
      expect(c.state().selection).toMatchObject({ planet: 'hot', coin: null });
      expect(c.state().target.zoom).toBeGreaterThan(1);
    });

    it('steps back when the selected company is gone', () => {
      const c = ready();
      c.select({ company: 'hot', coin: 'pieceA' }, { turn: true });
      for (let i = 0; i < 100; i++) c.tick(0.05);
      const there = c.state().camera;
      c.setModel(model([cool], sky.stars), vp);
      expect(c.state().selection).toEqual({ planet: null, coin: null, star: null, hover: null });
      expect(c.state().target).toEqual({ az: there.az, tilt: there.tilt, zoom: 1 });
      c.select({ company: 'starA', coin: null }, { turn: true });
      c.setModel(model([cool]), vp);
      expect(c.state().selection.star).toBeNull();
    });

    it('re-aims a focus that the viewer has not moved away from when the size changes', () => {
      const c = ready();
      c.select({ company: 'hot', coin: null }, { turn: true });
      const narrow = viewportOf(1000, 900)!;
      c.setModel(sky, narrow);
      expect(c.state().target).toEqual(clampCamera(focusTarget(hot.place.dir, hot.place.radius, narrow)));
      c.key('ArrowLeft');
      const moved = c.state().target;
      c.setModel(sky, vp);
      expect(c.state().target).toEqual(moved);
    });
  });

  it('holds a hover until it changes, and drops it with a new model', () => {
    const c = ready();
    c.hover({ kind: 'planet', id: 'cool' });
    const s = c.state().selection;
    c.hover({ kind: 'planet', id: 'cool' });
    expect(c.state().selection).toBe(s);
    c.hover({ kind: 'star', id: 'starA' });
    expect(c.state().selection.hover).toEqual({ kind: 'star', id: 'starA' });
    c.setModel(sky, vp);
    expect(c.state().selection.hover).toBeNull();
  });

  it('never holds a camera that is not a number, whatever it is given', () => {
    const c = createController({ reducedMotion: false });
    // No model and no size yet: a drag does nothing.
    c.dragStart(10, 10);
    c.dragMove(500, 500);
    c.dragEnd();
    c.select({ company: 'hot', coin: null }, { turn: true });
    for (const dt of [0, Number.NaN, -1, Infinity, 0.016]) c.tick(dt);
    expect(finiteCamera(c.state().camera)).toBe(true);

    c.setModel(sky, { w: 0, h: 0, scale: 0 });
    c.dragStart(10, 10);
    c.dragMove(500, 500);
    c.dragEnd();
    c.setModel(sky, vp);
    c.dragStart(Number.NaN, 10);
    c.dragMove(Number.NaN, Infinity);
    c.dragEnd();
    c.dragStart(800, 450);
    c.dragMove(1e9, -1e9);
    c.dragEnd();
    c.turnTo(Number.NaN);
    c.select({ company: 'hot', coin: null }, { turn: true });
    c.setModel(model([planet('odd', { az: Number.NaN, el: Number.NaN }, 0)]), vp);
    c.select({ company: 'odd', coin: null }, { turn: true });
    for (const dt of [0, Number.NaN, -1, 0.016, 5]) c.tick(dt);
    for (const s of [c.state().camera, c.state().target]) expect(finiteCamera(s)).toBe(true);
  });
});

describe('clampCamera', () => {
  it('gives a field that is not a finite number its landing value', () => {
    expect(clampCamera({ az: Number.NaN, tilt: Number.NaN, zoom: Number.NaN })).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(clampCamera({ az: Infinity, tilt: -Infinity, zoom: Infinity })).toEqual({ az: 0, tilt: 0, zoom: 1 });
    expect(clampCamera({ az: 30, tilt: Number.NaN, zoom: 2 })).toEqual({ az: 30, tilt: 0, zoom: 2 });
  });
});
