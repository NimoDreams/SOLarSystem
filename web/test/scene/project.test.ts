import { describe, expect, it } from 'vitest';
import { project, unproject, viewportOf } from '../../src/scene/sky/project.js';

const vp = viewportOf(1600, 900)!;

describe('project', () => {
  it('puts the direction the camera faces at the centre', () => {
    expect(project({ az: 25, el: 10 }, { az: 25, tilt: 10, zoom: 1 }, vp)).toEqual({ x: 800, y: 450, z: expect.closeTo(1, 6) });
  });
  it('shows 80 degrees across the reference frame', () => {
    expect(project({ az: 40, el: 0 }, { az: 0, tilt: 0, zoom: 1 }, vp)!.x).toBeCloseTo(800 + 953 * Math.tan((40 * Math.PI) / 180), 3);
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
  it('refuses a viewport with no size', () => {
    for (const [w, h] of [[0, 900], [1600, 0], [1, 1], [NaN, 900], [Infinity, 900]]) expect(viewportOf(w!, h!)).toBeNull();
    expect(viewportOf(800, 900)!.scale).toBe(0.5);
  });
});
