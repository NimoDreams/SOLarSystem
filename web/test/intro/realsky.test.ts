import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { FOLLOWED } from '../../intro/pads.js';
import { cameraAt, followedIsMoon } from '../../intro/realsky.js';
import { LANDING } from '../../src/scene/sky/camera.js';
import type { SkyModel } from '../../src/scene/types.js';
import { WEB } from '../helpers.js';

/** A model with one planet and the moons named, everything else empty. */
const modelWith = (planet: string, moons: string[]): SkyModel =>
  ({ planets: [{ id: planet, moons: moons.map((mint) => ({ mint })) }], stars: [], constellations: [], factories: [] }) as unknown as SkyModel;

describe('the intro\'s real sky', () => {
  it('the camera runs from the focus to the landing view and never leaves the range between them', () => {
    const focus = { az: 40, tilt: -10, zoom: 6 };
    expect(cameraAt(0, focus)).toEqual(focus);
    expect(cameraAt(1, focus)).toEqual(LANDING);
    for (const k of [0.1, 0.5, 0.9, -1, 2, NaN]) {
      const c = cameraAt(k, focus);
      expect(Number.isFinite(c.az + c.tilt + c.zoom)).toBe(true);
      expect(c.zoom).toBeGreaterThanOrEqual(1);
      expect(c.zoom).toBeLessThanOrEqual(6);
      expect(c.tilt).toBeGreaterThanOrEqual(-10);
      expect(c.tilt).toBeLessThanOrEqual(0);
      expect(c.az).toBeGreaterThanOrEqual(0);
      expect(c.az).toBeLessThanOrEqual(40);
    }
    // Eased: it leaves the focus slowly and arrives slowly.
    expect(cameraAt(0.05, focus).zoom).toBeGreaterThan(5.5);
    expect(cameraAt(0.95, focus).zoom).toBeLessThan(1.2);
    // The shorter way round in azimuth.
    expect(cameraAt(0.5, { az: -170, tilt: 0, zoom: 2 }).az).toBeLessThan(-80);
  });

  it('knows whether the followed coin is a moon of its planet in a model', () => {
    expect(followedIsMoon(modelWith('nvidia', ['other', FOLLOWED.mint]))).toBe(true);
    expect(followedIsMoon(modelWith('nvidia', ['other']))).toBe(false);
    expect(followedIsMoon(modelWith('amazon', [FOLLOWED.mint]))).toBe(false);
    expect(followedIsMoon({ planets: [], stars: [], constellations: [], factories: [] })).toBe(false);
  });

  it('the shipped sample has Super Inu as a moon of Nvidia', () => {
    const file = JSON.parse(gunzipSync(readFileSync(path.join(WEB, 'sample/data/v1/moons.json.gz'))).toString('utf8')) as {
      moons: Array<{ companyId: string; mint: string; tier: string }>;
    };
    const rows = file.moons.filter((m) => m.mint === FOLLOWED.mint);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ companyId: 'nvidia', tier: 'moon' });
  });

  it('the page\'s files are printable ASCII, and the real sky draws nothing by chance or by the clock', () => {
    for (const file of ['intro/realsky.ts', 'intro/main.ts', 'intro/index.html', 'intro/intro.css', 'scripts/intro-plugin.ts']) {
      expect(readFileSync(path.join(WEB, file), 'utf8'), file).not.toMatch(/[^\x20-\x7e\n]/);
    }
    expect(readFileSync(path.join(WEB, 'intro/realsky.ts'), 'utf8')).not.toMatch(/Math\.random|performance\.now|requestAnimationFrame/);
  });
});
