import { describe, expect, it } from 'vitest';
import { renderSheet } from '../scripts/constellation-sheet.mjs';

const candidate = (id: string, name: string, vertices: number, lines: number) => ({
  id,
  name,
  tribute: name,
  approved: false,
  centre: { az: 0, el: 23 },
  vertices: Array.from({ length: vertices }, (_, k) => ({ az: k - 3, el: (k % 3) - 1 })),
  lines: Array.from({ length: lines }, (_, k): [number, number] => [k, k + 1]),
  stars: Array.from({ length: vertices }, (_, k) => 's' + k),
  reserves: [],
});

const count = (s: string, needle: string): number => s.split(needle).length - 1;

describe('renderSheet', () => {
  const two = [candidate('first', 'First', 7, 6), candidate('second', 'Second', 5, 3)];

  it('draws one panel per candidate, one circle per vertex and one line per line', () => {
    const svg = renderSheet(two);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    expect(count(svg, '<g')).toBe(2);
    expect(count(svg, '<circle')).toBe(12);
    expect(count(svg, '<line')).toBe(9);
  });

  it('labels each panel with its id and vertex count, and draws the 12 by 9 degree box', () => {
    const svg = renderSheet(two);
    expect(svg).toContain('first');
    expect(svg).toContain('7 vertices');
    expect(svg).toContain('5 vertices');
    expect(count(svg, '<rect class="box"')).toBe(2);
    expect(svg).toContain('#0f1a2b');
    expect(svg).toContain('#d0a95c');
    expect(svg).toContain('#e9dfc6');
  });

  it('escapes ids and names', () => {
    const svg = renderSheet([candidate('a<b', 'x & "y"', 7, 1)]);
    expect(svg).toContain('a&lt;b');
    expect(svg).not.toContain('a<b');
    expect(svg).toContain('x &amp; &quot;y&quot;');
  });

  it('puts higher elevations higher on the sheet', () => {
    const c = candidate('up', 'Up', 2, 1);
    c.vertices = [
      { az: 0, el: -2 },
      { az: 0, el: 2 },
    ];
    const ys = [...renderSheet([c]).matchAll(/<circle cx="[^"]+" cy="([^"]+)"/g)].map((m) => Number(m[1]));
    expect(ys).toHaveLength(2);
    expect(ys[1]).toBeLessThan(ys[0] as number);
  });

  it('refuses a coordinate that is not a finite number', () => {
    const c = candidate('bad', 'Bad', 2, 1);
    c.vertices = [
      { az: 0, el: 0 },
      { az: Number.NaN, el: 1 },
    ];
    expect(() => renderSheet([c])).toThrow(TypeError);
  });
});
