import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { planetLabel, sceneLabel, visibleLabels } from '../../src/scene/sky/labels.js';

describe('sceneLabel', () => {
  it('draws a hostile name as short plain text', () => {
    expect(sceneLabel('\u202Egnp.exe' + 'A'.repeat(300))).toBe('gnp.exe' + 'A'.repeat(16) + '\u2026');
    expect(sceneLabel('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=aler\u2026');
    expect(sceneLabel(null)).toBe('');
  });

  it('never returns more characters than the cap, and cuts only what is longer', () => {
    const exact = 'B'.repeat(SCENE.labelMaxChars);
    expect(sceneLabel(exact)).toBe(exact);
    expect([...sceneLabel(exact + 'C')]).toHaveLength(SCENE.labelMaxChars);
    expect(sceneLabel('NVDA')).toBe('NVDA');
    expect(sceneLabel('abcdefghij', 5)).toBe('abcd\u2026');
    // An astral character counts as one, and is never cut in half.
    expect(sceneLabel('\u{1F680}'.repeat(8), 4)).toBe('\u{1F680}'.repeat(3) + '\u2026');
  });

  it('gives nothing for text that is only invisible characters, and no space before the ellipsis', () => {
    expect(sceneLabel('\u200B\u202E\u2066')).toBe('');
    expect(sceneLabel('')).toBe('');
    expect(sceneLabel('abc defgh', 5)).toBe('abc\u2026');
  });
});

describe('planetLabel', () => {
  it('caps the label after upper-casing, which can lengthen text', () => {
    // U+00DF becomes "SS" and U+FB03 becomes "FFI" in upper case: the cap counts what is drawn.
    const sharp = planetLabel('\u00DF'.repeat(30), null);
    expect(sharp).toBe('S'.repeat(SCENE.labelMaxChars - 1) + '\u2026');
    const ligature = planetLabel('\uFB03'.repeat(23), null);
    expect([...ligature].length).toBeLessThanOrEqual(SCENE.labelMaxChars);
    expect(ligature).toBe('FFI'.repeat(7) + 'FF\u2026');
    expect(planetLabel('\u202E' + '\u00DF'.repeat(300), null)).toBe(sharp);
    for (const hostile of ['\u00DF'.repeat(12), 'x' + '\uFB03'.repeat(8), '\u0149'.repeat(24)]) {
      expect([...planetLabel(hostile, null)].length, hostile).toBeLessThanOrEqual(SCENE.labelMaxChars);
      expect([...planetLabel(null, hostile)].length, hostile).toBeLessThanOrEqual(SCENE.labelMaxChars);
    }
  });

  it('is the ticker in capitals, and the name when the ticker has nothing to show', () => {
    expect(planetLabel('nvda', 'NVIDIA')).toBe('NVDA');
    expect(planetLabel(null, 'Anduril')).toBe('ANDURIL');
    // A ticker of invisible characters only is no ticker.
    expect(planetLabel('\u200B\u202E', 'Anduril')).toBe('ANDURIL');
    expect(planetLabel('  ', 'A'.repeat(40))).toBe('A'.repeat(SCENE.labelMaxChars - 1) + '\u2026');
    expect(planetLabel('\u200B', '\u2066')).toBe('');
    expect(planetLabel(null, null)).toBe('');
  });
});

describe('visibleLabels', () => {
  const box = (id: string, x: number, radius: number) => ({ id, x, y: 100, w: 60, h: 30, radius });

  it('hides the smaller of two overlapping labels, never the hovered or selected one', () => {
    const boxes = [box('small', 40, 9), box('big', 0, 40), box('apart', 300, 7)];
    expect(visibleLabels(boxes, new Set())).toEqual(new Set(['big', 'apart']));
    // The hovered or selected planet keeps its label; the bigger one that would cover it gives way.
    expect(visibleLabels(boxes, new Set(['small']))).toEqual(new Set(['small', 'apart']));
  });

  it('judges a label only against labels that are shown', () => {
    // b overlaps a and c; a and c are apart. b is hidden by a, so c shows.
    const boxes = [box('a', 0, 30), box('b', 50, 20), box('c', 100, 10)];
    expect(visibleLabels(boxes, new Set())).toEqual(new Set(['a', 'c']));
  });

  it('does not count boxes that only touch, and breaks a tie of radius by id', () => {
    expect(visibleLabels([box('a', 0, 10), box('b', 60, 5)], new Set())).toEqual(new Set(['a', 'b']));
    expect(visibleLabels([box('z', 0, 10), box('y', 10, 10)], new Set())).toEqual(new Set(['y']));
  });

  it('shows nothing for nothing, and ignores a box that is not a number', () => {
    expect(visibleLabels([], new Set())).toEqual(new Set());
    expect(visibleLabels([{ id: 'bad', x: Number.NaN, y: 0, w: 10, h: 10, radius: 5 }, box('ok', 0, 4)], new Set())).toEqual(new Set(['ok']));
  });
});
