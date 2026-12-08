import { describe, expect, it } from 'vitest';
import { halfViewDeg, planetScale, project, unproject, viewportOf } from '../../src/scene/sky/project.js';

const vp = viewportOf(1600, 900)!;
const cam = { az: 0, tilt: 0, zoom: 1 };

describe('project', () => {
  it('puts the direction the camera faces at the centre', () => {
    expect(project({ az: 25, el: 10 }, { az: 25, tilt: 10, zoom: 1 }, vp)).toEqual({ x: 800, y: 450, z: expect.closeTo(1, 6) });
  });
  it('puts up at the top and returns null behind the viewer', () => {
    expect(project({ az: 0, el: 10 }, { az: 0, tilt: 0, zoom: 1 }, vp)!.y).toBeLessThan(450);
    expect(project({ az: 180, el: 0 }, { az: 0, tilt: 0, zoom: 1 }, vp)).toBeNull();
  });
  it('unproject undoes project', () => {
    const cam = { az: -100, tilt: -12, zoom: 1.7 };
    const p = project({ az: -80, el: 5 }, cam, vp)!;
    const d = unproject(p.x, p.y, cam, vp);
    expect(d.az).toBeCloseTo(-80, 6);
    expect(d.el).toBeCloseTo(5, 6);
  });
  it('places a point 40 degrees off centre stereographically', () => {
    expect(project({ az: 40, el: 0 }, cam, vp)!.x).toBeCloseTo(800 + 953 * 2 * Math.tan((20 * Math.PI) / 180), 6); // 1493.73
  });
  it('keeps the centre where it was', () => {
    const p = project({ az: 0, el: 0 }, cam, vp)!;
    expect([p.x, p.y, p.z]).toEqual([800, 450, 1]);
  });
  it('is about 91 degrees wide', () => expect(2 * halfViewDeg(cam, vp)).toBeCloseTo(91.08, 1));
  it('unproject undoes project at the corners', () => {
    for (const [x, y] of [[0, 0], [1600, 0], [0, 900], [1600, 900]] as const) {
      for (const c of [cam, { az: 123, tilt: 20, zoom: 1.7 }]) {
        const p = project(unproject(x, y, c, vp), c, vp)!;
        expect(p.x).toBeCloseTo(x, 6);
        expect(p.y).toBeCloseTo(y, 6);
      }
    }
  });
  it('still gives nothing at depth 0.05 or behind', () => expect(project({ az: 180, el: 0 }, cam, vp)).toBeNull());
  it('scales a planet by the same factor', () => expect(planetScale(2, 0.5)).toBeCloseTo(2 * (0.55 + (0.45 * 2) / 1.5), 12));
  it('refuses a viewport with no size', () => {
    for (const [w, h] of [[0, 900], [1600, 0], [1, 1], [NaN, 900], [Infinity, 900]]) expect(viewportOf(w!, h!)).toBeNull();
    expect(viewportOf(800, 900)!.scale).toBe(0.5);
  });
});
