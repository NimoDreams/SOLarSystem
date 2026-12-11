import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { insideSystem, pick } from '../../src/scene/pick.js';
import { launchpadSize } from '../../src/scene/sky/launchpadIcon.js';
import { piecePosition } from '../../src/scene/sky/belt.js';
import { moonBehindGlobe, moonPosition } from '../../src/scene/sky/moons.js';
import { planetOnScreen, project, unproject, viewportOf } from '../../src/scene/sky/project.js';
import { AT_REST } from '../../src/scene/sky/stance.js';
import type { Camera, NameTarget, SkyPlanet } from '../../src/scene/types.js';
import { constellation, model, moon, pieces, planet, star } from './sky-fixtures.js';

const vp = viewportOf(1600, 900)!;
const cam: Camera = { az: 0, tilt: 0, zoom: 1 };

/** Where a planet's moon or piece is on screen at `t`, as the renderer draws it. */
function moonAt(p: SkyPlanet, i: number, t: number, c: Camera = cam) {
  const at = planetOnScreen(p.place.dir, c, vp)!;
  const o = moonPosition(p.belt, p.moons[i]!, t);
  return { x: at.x + o.x * p.place.radius * at.px, y: at.y + o.y * p.place.radius * at.px };
}
function pieceAt(p: SkyPlanet, i: number, t: number, c: Camera = cam) {
  const at = planetOnScreen(p.place.dir, c, vp)!;
  const o = piecePosition(p.belt, p.pieces, i, t);
  return { x: at.x + o.x * p.place.radius * at.px, y: at.y + o.y * p.place.radius * at.px };
}

// A big planet straight ahead with one moon and three belt pieces on the near half, right of the planet and clear of
// its rings; the first two are under 5 px apart.
const big = planet('big', { az: 0, el: 0 }, 40, {
  moons: [moon('moon1', 2.95, Math.PI / 2)],
  pieces: pieces([
    { mint: 'piece1', t: 0.5, phase: 0.3 },
    { mint: 'piece2', t: 0.52, phase: 0.33 },
    { mint: 'piece3', t: 0.5, phase: 0.7 },
  ]),
});
// A small planet whose rings sit on the big one's belt, and a star beside it.
const small = planet('small', { az: 4, el: 0.5 }, 10);
const sky = model([big, small], [star('star1', { az: -10, el: 8 })]);

describe('pick', () => {
  it('finds a moon of the selected planet first, then its belt piece, then a planet, then a star', () => {
    const m = moonAt(big, 0, 0);
    expect(pick(sky, cam, vp, m.x, m.y, 'big', 0)).toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
    const p = pieceAt(big, 0, 0);
    expect(pick(sky, cam, vp, p.x, p.y, 'big', 0)).toEqual({ kind: 'body', companyId: 'big', mint: 'piece1' });
    const centre = planetOnScreen(big.place.dir, cam, vp)!;
    expect(pick(sky, cam, vp, centre.x, centre.y, 'big', 0)).toEqual({ kind: 'planet', id: 'big' });
    const s = planetOnScreen(sky.stars[0]!.dir, cam, vp)!;
    expect(pick(sky, cam, vp, s.x + 6, s.y, null, 0)).toEqual({ kind: 'star', id: 'star1' });
    expect(pick(sky, cam, vp, s.x + 12, s.y, null, 0)).toBeNull();
  });

  it('prefers a selected moon over a piece and a planet under the same point, and a piece over a planet', () => {
    // A moon put exactly on piece1, and a bigger planet (drawn on top) centred there too.
    const at = pieceAt(big, 0, 0);
    const centre = planetOnScreen(big.place.dir, cam, vp)!;
    const unit = big.place.radius * centre.px;
    const dx = (at.x - centre.x) / unit;
    const dy = (at.y - centre.y) / unit;
    // On a flat belt of squash 0.4 a point (dx, dy) is at orbit rho and angle a with dx = rho cos a, dy = 0.4 rho sin a.
    const angle = Math.atan2(dy / 0.4, dx);
    const overlapping = planet('big', big.place.dir, 40, { pieces: big.pieces, moons: [moon('moon1', dx / Math.cos(angle), angle)] });
    const m = moonAt(overlapping, 0, 0);
    expect(Math.hypot(m.x - at.x, m.y - at.y)).toBeLessThan(0.01);
    const cover = planet('cover', unproject(at.x, at.y, cam, vp), 60);
    const s = model([overlapping, cover]);
    expect(pick(s, cam, vp, at.x, at.y, 'big', 0)).toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
    expect(pick(s, cam, vp, at.x, at.y, null, 0)).toEqual({ kind: 'planet', id: 'cover' });
    const p3 = pieceAt(big, 2, 0);
    expect(Math.hypot(p3.x - m.x, p3.y - m.y)).toBeGreaterThan(overlapping.moons[0]!.radius + 4);
    expect(Math.hypot(p3.x - at.x, p3.y - at.y)).toBeLessThan(60);
    expect(pick(s, cam, vp, p3.x, p3.y, 'big', 0)).toEqual({ kind: 'body', companyId: 'big', mint: 'piece3' });
    expect(pick(s, cam, vp, p3.x, p3.y, null, 0)).toEqual({ kind: 'planet', id: 'cover' });
  });

  it('takes the nearest of two pieces within 5 px', () => {
    const a = pieceAt(big, 0, 0);
    const b = pieceAt(big, 1, 0);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(5);
    expect(pick(sky, cam, vp, b.x + 0.2, b.y, 'big', 0)).toEqual({ kind: 'body', companyId: 'big', mint: 'piece2' });
    expect(pick(sky, cam, vp, a.x - 0.2, a.y, 'big', 0)).toEqual({ kind: 'body', companyId: 'big', mint: 'piece1' });
  });

  it('never picks the belt or the moons of a planet that is not selected', () => {
    const m = moonAt(big, 0, 0);
    const p = pieceAt(big, 0, 0);
    expect(pick(sky, cam, vp, m.x, m.y, null, 0)).toBeNull();
    expect(pick(sky, cam, vp, p.x, p.y, null, 0)).toBeNull();
    expect(pick(sky, cam, vp, p.x, p.y, 'small', 0)).toBeNull();
  });

  it('finds a moving moon and piece where the same scene time draws them', () => {
    const t = 7.5;
    const m0 = moonAt(big, 0, 0);
    const m1 = moonAt(big, 0, t);
    expect(Math.hypot(m1.x - m0.x, m1.y - m0.y)).toBeGreaterThan(20);
    expect(pick(sky, cam, vp, m1.x, m1.y, 'big', t)).toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
    expect(pick(sky, cam, vp, m0.x, m0.y, 'big', t)).not.toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
    const p1 = pieceAt(big, 0, 40);
    expect(pick(sky, cam, vp, p1.x, p1.y, 'big', 40)?.kind).toBe('body');
  });

  it('places with the zoom and the planet scale the renderer uses', () => {
    const zoomed: Camera = { az: 2, tilt: 5, zoom: 3 };
    const m = moonAt(big, 0, 3, zoomed);
    expect(pick(sky, zoomed, vp, m.x, m.y, 'big', 3)).toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
    const p = pieceAt(big, 1, 3, zoomed);
    expect(pick(sky, zoomed, vp, p.x, p.y, 'big', 3)).toEqual({ kind: 'body', companyId: 'big', mint: 'piece2' });
  });

  it('picks a planet only inside its outermost ring', () => {
    const at = planetOnScreen(small.place.dir, cam, vp)!;
    const ring = (small.rings[0]!.radius + small.rings[0]!.width) * at.px;
    expect(pick(sky, cam, vp, at.x, at.y - ring + 0.5, null, 0)).toEqual({ kind: 'planet', id: 'small' });
    expect(pick(sky, cam, vp, at.x, at.y - ring - 1.5, null, 0)).toBeNull();
  });

  it('answers nothing for a point that is not a number', () => {
    expect(pick(sky, cam, vp, Number.NaN, 400, 'big', 0)).toBeNull();
    expect(pick(sky, cam, vp, 800, 450, 'big', Number.NaN)).toEqual({ kind: 'planet', id: 'big' });
  });

  describe('constellations (Review Focus 4)', () => {
    // One horizontal line 6 degrees long, 10 degrees up, clear of every planet and star of `sky`.
    const shape = constellation('solana', { az: 30, el: 10 }, [{ az: -3, el: 0 }, { az: 3, el: 0 }], [[0, 1]], [null, null]);
    const ends = shape.vertices.map((v) => project(v.dir, cam, vp)!);
    const mid = { x: (ends[0]!.x + ends[1]!.x) / 2, y: (ends[0]!.y + ends[1]!.y) / 2 };

    it('picks a constellation within pickLinePx of one of its lines, and not beyond', () => {
      const m = model([], [], [shape]);
      expect(pick(m, cam, vp, mid.x, mid.y + 4, null, 0)).toEqual({ kind: 'constellation', id: 'solana' });
      expect(pick(m, cam, vp, mid.x, mid.y - 4, null, 0)).toEqual({ kind: 'constellation', id: 'solana' });
      expect(pick(m, cam, vp, mid.x, mid.y + 9, null, 0)).toBeNull();
      // Past the end of the segment the line is not there, however near its own continuation.
      expect(pick(m, cam, vp, ends[1]!.x + 9, ends[1]!.y, null, 0)).toBeNull();
    });

    it('picks a crowd, which has no lines, anywhere in the box round its vertices, and a small shape only by its lines', () => {
      const offsets = Array.from({ length: SCENE.tickerCrowd + 1 }, (_, k) => ({ az: (k % 7) - 3, el: Math.floor(k / 7) - 3 }));
      const crowd = constellation('crowd', { az: 30, el: 10 }, offsets, [], offsets.map(() => null));
      const m = model([], [], [crowd]);
      const at = (az: number, el: number) => project({ az, el }, cam, vp)!;
      // Between its vertices, well away from any of them.
      const inside = at(30.5, 9.5);
      expect(pick(m, cam, vp, inside.x, inside.y, null, 0)).toEqual({ kind: 'constellation', id: 'crowd' });
      const outside = at(36, 10);
      expect(pick(m, cam, vp, outside.x, outside.y, null, 0)).toBeNull();
      // The same vertices one short of a crowd are not picked by their box.
      const few = constellation('few', { az: 30, el: 10 }, offsets.slice(1), [], offsets.slice(1).map(() => null));
      expect(pick(model([], [], [few]), cam, vp, inside.x, inside.y, null, 0)).toBeNull();
    });

    it('scales the reach with the viewport', () => {
      const half = viewportOf(800, 450)!;
      const m = model([], [], [shape]);
      const e = shape.vertices.map((v) => project(v.dir, cam, half)!);
      const c = { x: (e[0]!.x + e[1]!.x) / 2, y: (e[0]!.y + e[1]!.y) / 2 };
      expect(pick(m, cam, half, c.x, c.y + 2.5, null, 0)).toEqual({ kind: 'constellation', id: 'solana' });
      expect(pick(m, cam, half, c.x, c.y + 4, null, 0)).toBeNull();
    });

    it('prefers a planet, then a star, over a line through the same point', () => {
      const at = unproject(mid.x, mid.y, cam, vp);
      const p = planet('over', at, 10);
      const s = star('under', at);
      expect(pick(model([p], [s], [shape]), cam, vp, mid.x, mid.y, null, 0)).toEqual({ kind: 'planet', id: 'over' });
      expect(pick(model([], [s], [shape]), cam, vp, mid.x, mid.y, null, 0)).toEqual({ kind: 'star', id: 'under' });
      expect(pick(model([], [], [shape]), cam, vp, mid.x, mid.y, null, 0)).toEqual({ kind: 'constellation', id: 'solana' });
    });

    it('does not pick a line with an end behind the viewer', () => {
      // Turned 180 degrees from the centre: one end is 30 degrees to the side, the other behind.
      const turned: Camera = { az: 210, tilt: 0, zoom: 1 };
      const wide = constellation('solana', { az: 30, el: 0 }, [{ az: 150, el: 0 }, { az: 0, el: 0 }], [[0, 1]], [null, null]);
      const seen = project(wide.vertices[0]!.dir, turned, vp)!;
      expect(project(wide.vertices[1]!.dir, turned, vp)).toBeNull();
      const m = model([], [], [wide]);
      expect(pick(m, turned, vp, seen.x, seen.y, null, 0)).toBeNull();
      expect(pick(m, turned, vp, seen.x - 3, seen.y, null, 0)).toBeNull();
    });
  });
});

describe('pick: a launchpad (round-two design, 4)', () => {
  const pad = { dex: 'pump-fun', name: 'pump.fun', dir: { az: 20, el: -15 } };
  const withPad = { ...model([], []), factories: [pad] };

  it('a point on its centre, or anywhere in its drawn box and the star reach round it, gives the launchpad', () => {
    for (const c of [cam, { az: 15, tilt: -10, zoom: 2.5 }]) {
      const at = planetOnScreen(pad.dir, c, vp)!;
      const half = launchpadSize(at.px) / 2 + SCENE.pickStarPx * vp.scale;
      expect(pick(withPad, c, vp, at.x, at.y, null, 0)).toEqual({ kind: 'launchpad', dex: 'pump-fun' });
      expect(pick(withPad, c, vp, at.x + half - 0.5, at.y - half + 0.5, null, 0)).toEqual({ kind: 'launchpad', dex: 'pump-fun' });
      expect(pick(withPad, c, vp, at.x + half + 1, at.y, null, 0)).toBeNull();
      expect(pick(withPad, c, vp, at.x, at.y + half + 1, null, 0)).toBeNull();
    }
  });

  it('a planet drawn over it wins; it wins over a star', () => {
    const over = planet('over', pad.dir, 30);
    const s = star('under', pad.dir);
    const at = planetOnScreen(pad.dir, cam, vp)!;
    expect(pick({ ...model([over], [s]), factories: [pad] }, cam, vp, at.x, at.y, null, 0)).toEqual({ kind: 'planet', id: 'over' });
    expect(pick({ ...model([], [s]), factories: [pad] }, cam, vp, at.x, at.y, null, 0)).toEqual({ kind: 'launchpad', dex: 'pump-fun' });
  });

  it('one behind the viewer is not picked', () => {
    const behind = { ...pad, dir: { az: 180, el: -15 } };
    expect(pick({ ...model([], []), factories: [behind] }, cam, vp, vp.w / 2, vp.h / 2, null, 0)).toBeNull();
  });
});

describe('a selected planet held and turned (round-two design, 5)', () => {
  it('pick with a stance hits a moon and a piece where they are drawn with the same stance, and not where they would be without it', () => {
    const stance = { lag: 30, turn: 1.1 };
    const t = 50;
    const at = planetOnScreen(big.place.dir, cam, vp)!;
    const unit = big.place.radius * at.px;
    const m = moonPosition(big.belt, big.moons[0]!, t - stance.lag, stance.turn);
    expect(pick(sky, cam, vp, at.x + m.x * unit, at.y + m.y * unit, 'big', t, stance)).toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
    const unheld = moonPosition(big.belt, big.moons[0]!, t);
    expect(pick(sky, cam, vp, at.x + unheld.x * unit, at.y + unheld.y * unit, 'big', t, stance)).not.toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
    const p = piecePosition(big.belt, big.pieces, 2, t - stance.lag, stance.turn);
    expect(pick(sky, cam, vp, at.x + p.x * unit, at.y + p.y * unit, 'big', t, stance)).toEqual({ kind: 'body', companyId: 'big', mint: 'piece3' });
    // The default is AT_REST: the scene's own time, unturned.
    const m0 = moonAt(big, 0, t);
    expect(pick(sky, cam, vp, m0.x, m0.y, 'big', t)).toEqual(pick(sky, cam, vp, m0.x, m0.y, 'big', t, AT_REST));
  });

  describe('insideSystem', () => {
    const tilted = (o: Partial<SkyPlanet>): SkyPlanet => {
      const p = planet('sys', { az: 0, el: 0 }, 40, o);
      return { ...p, belt: { ...p.belt, tilt: 0.3, squash: 0.4 } };
    };
    const beltOnly = tilted({ pieces: pieces([{ mint: 'x', t: 0.5, phase: 0 }]) });
    const moonsOnly = tilted({ moons: [moon('m1', 2.95, 0), moon('m2', 3.43, 1)] });
    const both = tilted({ moons: [moon('m1', 2.95, 0)], pieces: pieces([{ mint: 'x', t: 0.5, phase: 0 }]) });

    it('is null for a planet with no moons and no pieces', () => {
      const bare = tilted({});
      const at = planetOnScreen(bare.place.dir, cam, vp)!;
      expect(insideSystem(bare, cam, vp, at.x, at.y)).toBeNull();
    });

    it('at the planet’s centre gives the long radius of its outermost orbit in css px', () => {
      const at = planetOnScreen(beltOnly.place.dir, cam, vp)!;
      const unit = 40 * at.px;
      expect(insideSystem(beltOnly, cam, vp, at.x, at.y)!.r).toBeCloseTo(beltOnly.belt.outer * unit, 9);
      expect(insideSystem(moonsOnly, cam, vp, at.x, at.y)!.r).toBeCloseTo(3.43 * unit, 9);
      // The moons' orbits lie outside the belt: with both, the outermost orbit is the outer moon's.
      expect(insideSystem(both, cam, vp, at.x, at.y)!.r).toBeCloseTo(Math.max(2.95, both.belt.outer) * unit, 9);
    });

    // The long axis along (cos, sin) of the tilt; the short axis turned with it.
    const along = (p: SkyPlanet, d: number) => {
      const at = planetOnScreen(p.place.dir, cam, vp)!;
      return [at.x + Math.cos(0.3) * d, at.y + Math.sin(0.3) * d] as const;
    };
    const across = (p: SkyPlanet, d: number) => {
      const at = planetOnScreen(p.place.dir, cam, vp)!;
      return [at.x - Math.sin(0.3) * d, at.y + Math.cos(0.3) * d] as const;
    };

    it('follows the tilted ellipse grown by the largest outer moon plus pickMoonPx (close-up round, 2)', () => {
      const at = planetOnScreen(moonsOnly.place.dir, cam, vp)!;
      const a = 3.43 * 40 * at.px;
      const b = a * 0.4;
      const margin = (4 + SCENE.pickMoonPx) * at.px;
      expect(margin).toBeGreaterThan(2);
      // Just outside the orbit's own ellipse, within the margin: inside, on both axes.
      expect(insideSystem(moonsOnly, cam, vp, ...across(moonsOnly, b + 1))).not.toBeNull();
      expect(insideSystem(moonsOnly, cam, vp, ...along(moonsOnly, a + 1))).not.toBeNull();
      expect(insideSystem(moonsOnly, cam, vp, ...across(moonsOnly, b + margin - 0.5))).not.toBeNull();
      expect(insideSystem(moonsOnly, cam, vp, ...along(moonsOnly, a + margin - 0.5))).not.toBeNull();
      // Further out than that: not.
      expect(b + margin + 1).toBeLessThan(a);
      expect(insideSystem(moonsOnly, cam, vp, ...across(moonsOnly, b + margin + 0.5))).toBeNull();
      expect(insideSystem(moonsOnly, cam, vp, ...along(moonsOnly, a + margin + 0.5))).toBeNull();
      // r is the orbit's own long radius, not grown.
      expect(insideSystem(moonsOnly, cam, vp, ...along(moonsOnly, a + 1))!.r).toBeCloseTo(a, 9);
    });

    it('grows by the largest moon on the outermost orbit, not by a bigger moon further in', () => {
      const p = tilted({ moons: [moon('in', 2.95, 0, { radius: 20 }), moon('o1', 3.43, 1, { radius: 3 }), moon('o2', 3.43, 2, { radius: 6 })] });
      const at = planetOnScreen(p.place.dir, cam, vp)!;
      const a = 3.43 * 40 * at.px;
      const margin = (6 + SCENE.pickMoonPx) * at.px;
      expect(insideSystem(p, cam, vp, ...along(p, a + margin - 0.5))).not.toBeNull();
      expect(insideSystem(p, cam, vp, ...along(p, a + margin + 0.5))).toBeNull();
    });

    it('with pieces and no moons, grows by pickPiecePx past the belt’s outer edge', () => {
      const at = planetOnScreen(beltOnly.place.dir, cam, vp)!;
      const a = beltOnly.belt.outer * 40 * at.px;
      const b = a * 0.4;
      const margin = SCENE.pickPiecePx * vp.scale;
      expect(insideSystem(beltOnly, cam, vp, ...along(beltOnly, a + margin - 0.5))).not.toBeNull();
      expect(insideSystem(beltOnly, cam, vp, ...across(beltOnly, b + margin - 0.5))).not.toBeNull();
      expect(insideSystem(beltOnly, cam, vp, ...along(beltOnly, a + margin + 0.5))).toBeNull();
      expect(insideSystem(beltOnly, cam, vp, ...across(beltOnly, b + margin + 0.5))).toBeNull();
      expect(insideSystem(beltOnly, cam, vp, ...along(beltOnly, a + 1))!.r).toBeCloseTo(a, 9);
    });

    it('with neither moons nor pieces is null even at the margin', () => {
      const bare = tilted({});
      expect(insideSystem(bare, cam, vp, ...along(bare, 1))).toBeNull();
    });

    it('is null for a planet behind the viewer', () => {
      const behind = { ...moonsOnly, place: { ...moonsOnly.place, dir: { az: 180, el: 0 } } };
      expect(insideSystem(behind, cam, vp, vp.w / 2, vp.h / 2)).toBeNull();
    });
  });
});

describe('pick: the selected planet covers the moons behind it (close-up round, 5)', () => {
  // A flat belt squashed to 0.3: a moon on the 2.95 orbit straight behind the planet is 0.885 radii from its centre.
  // `behind` is there; `edge` is on the far half with its centre a little outside the globe and its disc over it.
  const flat = { ...big.belt, squash: 0.3 };
  const behind = moon('behind', 2.95, -Math.PI / 2, { radius: 8 });
  const edge = moon('edge', 2.95, -Math.PI / 2 + 0.2, { radius: 8 });
  const p = planet('big', { az: 0, el: 0 }, 40, { belt: flat, moons: [behind, edge] });
  const s = model([p]);
  const at = planetOnScreen(p.place.dir, cam, vp)!;
  const unit = p.place.radius * at.px;
  const screen = (o: { x: number; y: number }) => ({ x: at.x + o.x * unit, y: at.y + o.y * unit });

  it('the fixture: `behind` is behind the globe; `edge` is not, and its disc reaches over the globe', () => {
    const b = moonPosition(p.belt, behind, 0);
    expect(b.near).toBe(false);
    expect(moonBehindGlobe(p, b)).toBe(true);
    const e = moonPosition(p.belt, edge, 0);
    expect(e.near).toBe(false);
    expect(moonBehindGlobe(p, e)).toBe(false);
    expect(Math.hypot(e.x, e.y)).toBeGreaterThan(1);
    expect(Math.hypot(e.x, e.y) - (edge.radius * at.px) / unit).toBeLessThan(1);
  });

  it('a moon whose centre is behind the globe is not hit: the planet is', () => {
    const b = screen(moonPosition(p.belt, behind, 0));
    expect(pick(s, cam, vp, b.x, b.y, 'big', 0)).toEqual({ kind: 'planet', id: 'big' });
  });

  it('a far-half moon partly over the globe is hit only at points outside the globe\u2019s disc', () => {
    const o = moonPosition(p.belt, edge, 0);
    const d = Math.hypot(o.x, o.y);
    const centre = screen(o);
    expect(pick(s, cam, vp, centre.x, centre.y, 'big', 0)).toEqual({ kind: 'moon', companyId: 'big', mint: 'edge' });
    // A point of its disc just inside the globe, on the line to the planet's centre.
    const inside = screen({ x: (o.x / d) * 0.98, y: (o.y / d) * 0.98 });
    expect(Math.hypot(inside.x - centre.x, inside.y - centre.y)).toBeLessThan(edge.radius * at.px);
    expect(pick(s, cam, vp, inside.x, inside.y, 'big', 0)).toEqual({ kind: 'planet', id: 'big' });
    // And just outside it, the moon.
    const outside = screen({ x: (o.x / d) * 1.01, y: (o.y / d) * 1.01 });
    expect(pick(s, cam, vp, outside.x, outside.y, 'big', 0)).toEqual({ kind: 'moon', companyId: 'big', mint: 'edge' });
  });

  it('the same moons turned to the near half are hit as before, over the globe too', () => {
    // A turn of pi takes each to the mirror place on the near half.
    const stance = { lag: 0, turn: Math.PI };
    const b = moonPosition(p.belt, behind, 0, stance.turn);
    expect(b.near).toBe(true);
    const bs = screen(b);
    expect(pick(s, cam, vp, bs.x, bs.y, 'big', 0, stance)).toEqual({ kind: 'moon', companyId: 'big', mint: 'behind' });
    const o = moonPosition(p.belt, edge, 0, stance.turn);
    expect(o.near).toBe(true);
    const d = Math.hypot(o.x, o.y);
    const inside = screen({ x: (o.x / d) * 0.98, y: (o.y / d) * 0.98 });
    expect(pick(s, cam, vp, inside.x, inside.y, 'big', 0, stance)).toEqual({ kind: 'moon', companyId: 'big', mint: 'edge' });
  });

  it('a moon whose centre is exactly on the globe\u2019s edge is hit at its centre', () => {
    // On the 1 / 0.3 orbit straight behind: its centre is one planet radius from the planet's.
    const onEdge = moon('onEdge', 1 / 0.3, -Math.PI / 2, { radius: 8 });
    const q = planet('big', { az: 0, el: 0 }, 40, { belt: flat, moons: [onEdge] });
    const o = moonPosition(q.belt, onEdge, 0);
    expect(o.near).toBe(false);
    expect(moonBehindGlobe(q, o)).toBe(false);
    const c = screen(o);
    expect(pick(model([q]), cam, vp, c.x, c.y, 'big', 0)).toEqual({ kind: 'moon', companyId: 'big', mint: 'onEdge' });
    expect(pick(model([q]), cam, vp, c.x, c.y - 1, 'big', 0)).toEqual({ kind: 'moon', companyId: 'big', mint: 'onEdge' });
    // Its lower half is over the globe, which covers it there.
    expect(pick(model([q]), cam, vp, c.x, c.y + 1, 'big', 0)).toEqual({ kind: 'planet', id: 'big' });
  });
});

describe('pick: a constellation’s name and a star’s ticker are targets (close-up round, 6)', () => {
  const shape = constellation('solana', { az: 30, el: 10 }, [{ az: -3, el: 0 }, { az: 3, el: 0 }], [[0, 1]], [null, null]);
  const ends = shape.vertices.map((v) => project(v.dir, cam, vp)!);
  const mid = { x: (ends[0]!.x + ends[1]!.x) / 2, y: (ends[0]!.y + ends[1]!.y) / 2 };
  /** A box 60 by 16 css px round (x, y). */
  const boxAt = (kind: NameTarget['kind'], id: string, x: number, y: number): NameTarget => ({ kind, id, x: x - 30, y: y - 8, w: 60, h: 16 });
  const empty = model([], [], [shape]);
  /** A point clear of the line and of everything else. */
  const clear = { x: mid.x, y: mid.y - 60 };

  it('the fixture: nothing is under the clear point', () => {
    expect(pick(empty, cam, vp, clear.x, clear.y, null, 0)).toBeNull();
  });

  it('a point in a constellation’s name box gives the constellation; in a ticker’s box, the star; outside, nothing', () => {
    const name = boxAt('constellation', 'solana', clear.x, clear.y);
    expect(pick(empty, cam, vp, clear.x, clear.y, null, 0, AT_REST, [name])).toEqual({ kind: 'constellation', id: 'solana' });
    expect(pick(empty, cam, vp, clear.x + 29, clear.y + 7, null, 0, AT_REST, [name])).toEqual({ kind: 'constellation', id: 'solana' });
    expect(pick(empty, cam, vp, clear.x + 31, clear.y, null, 0, AT_REST, [name])).toBeNull();
    expect(pick(empty, cam, vp, clear.x, clear.y + 9, null, 0, AT_REST, [name])).toBeNull();
    const ticker = boxAt('star', 'aapl', clear.x, clear.y);
    expect(pick(empty, cam, vp, clear.x, clear.y, null, 0, AT_REST, [ticker])).toEqual({ kind: 'star', id: 'aapl' });
  });

  it('a planet, a launchpad or a star at the same point wins over a name', () => {
    const name = (x: number, y: number): NameTarget[] => [boxAt('constellation', 'solana', x, y)];
    const at = unproject(clear.x, clear.y, cam, vp);
    expect(pick(model([planet('over', at, 10)], [], [shape]), cam, vp, clear.x, clear.y, null, 0, AT_REST, name(clear.x, clear.y))).toEqual({ kind: 'planet', id: 'over' });
    const pad = { dex: 'pump-fun', name: 'pump.fun', dir: at };
    expect(pick({ ...empty, factories: [pad] }, cam, vp, clear.x, clear.y, null, 0, AT_REST, name(clear.x, clear.y))).toEqual({ kind: 'launchpad', dex: 'pump-fun' });
    expect(pick(model([], [star('under', at)], [shape]), cam, vp, clear.x, clear.y, null, 0, AT_REST, name(clear.x, clear.y))).toEqual({ kind: 'star', id: 'under' });
    // A selected planet's moon wins too.
    const sel = big;
    const m = moonAt(sel, 0, 0);
    expect(pick(sky, cam, vp, m.x, m.y, 'big', 0, AT_REST, name(m.x, m.y))).toEqual({ kind: 'moon', companyId: 'big', mint: 'moon1' });
  });

  it('a name box wins over a line through the same point', () => {
    expect(pick(empty, cam, vp, mid.x, mid.y, null, 0)).toEqual({ kind: 'constellation', id: 'solana' });
    expect(pick(empty, cam, vp, mid.x, mid.y, null, 0, AT_REST, [boxAt('star', 'aapl', mid.x, mid.y)])).toEqual({ kind: 'star', id: 'aapl' });
    expect(pick(empty, cam, vp, mid.x, mid.y, null, 0, AT_REST, [boxAt('constellation', 'other', mid.x, mid.y)])).toEqual({ kind: 'constellation', id: 'other' });
  });

  it('with no names, or an empty list, it answers as before; a box that is not a number is no target', () => {
    for (const names of [undefined, []]) {
      expect(pick(empty, cam, vp, clear.x, clear.y, null, 0, AT_REST, names)).toBeNull();
      expect(pick(empty, cam, vp, mid.x, mid.y, null, 0, AT_REST, names)).toEqual({ kind: 'constellation', id: 'solana' });
    }
    const bad: NameTarget = { kind: 'constellation', id: 'solana', x: Number.NaN, y: clear.y - 8, w: 60, h: 16 };
    expect(pick(empty, cam, vp, clear.x, clear.y, null, 0, AT_REST, [bad])).toBeNull();
  });
});
