import { keys } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import COLOURS from '../../src/content/planet-colours.json';
import { darkOf, hslOf, planetColours } from '../../src/scene/sky/colour.js';
import { readSystem } from '../../src/data/validate.js';
import { sampleFiles } from '../data-fixtures.js';

const HEX = /^#[0-9a-f]{6}$/;

describe('planet colours', () => {
  const entries = Object.entries(COLOURS as Record<string, string>);

  it('holds only #rrggbb values, muted to saturation 30 to 50% and lightness 42 to 58%', () => {
    expect(entries.length).toBeGreaterThan(0);
    for (const [id, hex] of entries) {
      expect(hex, id).toMatch(HEX);
      const { s, l } = hslOf(hex);
      expect(s, `${id} saturation`).toBeGreaterThanOrEqual(0.3);
      expect(s, `${id} saturation`).toBeLessThanOrEqual(0.5);
      expect(l, `${id} lightness`).toBeGreaterThanOrEqual(0.42);
      expect(l, `${id} lightness`).toBeLessThanOrEqual(0.58);
    }
  });

  it('names only planets of the sample snapshot, by their company id', () => {
    const system = readSystem(JSON.parse(sampleFiles().get(keys.system)!.toString('utf8')))!;
    const planets = new Set(system.companies.filter((c) => c.kind === 'planet').map((c) => c.id));
    for (const [id] of entries) expect(planets.has(id), id).toBe(true);
  });

  it('gives a listed company its colour and the dark companion', () => {
    const [id, hex] = entries[0]!;
    expect(planetColours(id)).toEqual({ body: hex, dark: darkOf(hex) });
  });

  it('gives a company not in the file grey', () => {
    expect(planetColours('no-such-company')).toEqual({ body: '#9aa0a8', dark: '#4a4f58' });
    expect(planetColours('__proto__')).toEqual({ body: '#9aa0a8', dark: '#4a4f58' });
    expect(planetColours('toString')).toEqual({ body: '#9aa0a8', dark: '#4a4f58' });
  });

  it('makes the dark companion at the same hue and saturation, at 25% lightness', () => {
    for (const hex of ['#7f9a52', '#b4553f', '#4f78a8', ...entries.map(([, h]) => h)]) {
      const a = hslOf(hex);
      const d = darkOf(hex);
      expect(d).toMatch(HEX);
      const b = hslOf(d);
      expect(b.l).toBeCloseTo(0.25, 2);
      expect(Math.abs(b.s - a.s)).toBeLessThan(0.02);
      const dh = Math.abs(b.h - a.h);
      expect(Math.min(dh, 360 - dh)).toBeLessThan(2);
    }
  });
});
