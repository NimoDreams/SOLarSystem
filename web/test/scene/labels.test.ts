import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { placeMoonNames, placeTickers, planetLabel, sceneLabel, visibleLabels, type Box } from '../../src/scene/sky/labels.js';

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

  it('takes the labels in `first` before the rest, so a bigger label gives way to one of them; `always` still wins', () => {
    const boxes = [box('small', 40, 9), box('big', 0, 40), box('apart', 300, 7)];
    expect(visibleLabels(boxes, new Set(), new Set(['small']))).toEqual(new Set(['small', 'apart']));
    // A map's keys serve as well as a set (the highlight's counts).
    expect(visibleLabels(boxes, new Set(), new Map([['small', 2]]))).toEqual(new Set(['small', 'apart']));
    expect(visibleLabels(boxes, new Set(['big']), new Set(['small']))).toEqual(new Set(['big', 'apart']));
    expect(visibleLabels(boxes, new Set(), null)).toEqual(visibleLabels(boxes, new Set()));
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

describe('placeTickers (polish design, goal 4)', () => {
  const o = { gap: 15, h: 12 };
  type P = { x: number; y: number };
  const seg = (a: P, b: P): readonly [P, P] => [a, b];
  const inside = (b: Box, p: P): boolean => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;
  const apart = (a: Box, b: Box): boolean => !(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);

  it('puts a lone ticker to the right of its star', () => {
    const out = placeTickers([{ x: 100, y: 100, w: 28 }], [{ x: 100, y: 100 }], [], o);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({ x: 115, y: 100, align: 'left', box: { x: 115, y: 94, w: 28, h: 12 } });
  });

  it('moves it left when a line runs right from the star', () => {
    const lines = [seg({ x: 100, y: 100 }, { x: 200, y: 100 })];
    const out = placeTickers([{ x: 100, y: 100, w: 28 }], [{ x: 100, y: 100 }, { x: 200, y: 100 }], lines, o);
    expect(out[0]).toEqual({ x: 85, y: 100, align: 'right', box: { x: 57, y: 94, w: 28, h: 12 } });
  });

  it('moves it above when lines run both ways, and below when one also runs up', () => {
    const star = { x: 100, y: 100 };
    const right = { x: 200, y: 100 };
    const left = { x: 0, y: 100 };
    const up = { x: 100, y: 0 };
    const both = placeTickers([{ ...star, w: 28 }], [star, right, left], [seg(star, right), seg(left, star)], o);
    expect(both[0]).toEqual({ x: 100, y: 79, align: 'center', box: { x: 86, y: 73, w: 28, h: 12 } });
    const three = placeTickers([{ ...star, w: 28 }], [star, right, left, up], [seg(star, right), seg(left, star), seg(star, up)], o);
    expect(three[0]).toEqual({ x: 100, y: 121, align: 'center', box: { x: 86, y: 115, w: 28, h: 12 } });
  });

  it('hides it when no side is free', () => {
    const star = { x: 100, y: 100 };
    const ends = [{ x: 200, y: 100 }, { x: 0, y: 100 }, { x: 100, y: 0 }, { x: 100, y: 200 }];
    expect(placeTickers([{ ...star, w: 28 }], [star, ...ends], ends.map((e) => seg(star, e)), o)).toEqual([null]);
    // A neighbour's point blocks a side as a line does: stars right, left, above and below, 20 px away.
    const near = [{ x: 120, y: 100 }, { x: 80, y: 100 }, { x: 100, y: 80 }, { x: 100, y: 120 }];
    expect(placeTickers([{ ...star, w: 28 }], [star, ...near], [], o)).toEqual([null]);
  });

  it('keeps two tickers apart: a neighbour 20 px to the right sends the first ticker left', () => {
    const pts = [{ x: 100, y: 100 }, { x: 120, y: 100 }];
    const out = placeTickers([{ ...pts[0]!, w: 28 }, { ...pts[1]!, w: 28 }], pts, [], o);
    expect(out[0]).toMatchObject({ x: 85, y: 100, align: 'right' });
    expect(out[1]).toMatchObject({ x: 135, y: 100, align: 'left' });
    // Two stars 8 px apart in height: the second ticker's right box would overlap the first's, so it goes left.
    const stacked = [{ x: 100, y: 100 }, { x: 100, y: 108 }];
    const two = placeTickers(stacked.map((p) => ({ ...p, w: 28 })), stacked, [], o);
    expect(two[0]).toMatchObject({ x: 115, y: 100, align: 'left' });
    expect(two[1]).toMatchObject({ x: 85, y: 108, align: 'right' });
  });

  it('never returns two boxes that overlap, for 24 points on a 6 by 4 grid 30 px apart with every neighbour joined', () => {
    const pts: P[] = [];
    for (let row = 0; row < 4; row++) for (let col = 0; col < 6; col++) pts.push({ x: 100 + 30 * col, y: 100 + 30 * row });
    const lines: Array<readonly [P, P]> = [];
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 6; col++) {
        const p = pts[row * 6 + col]!;
        if (col < 5) lines.push(seg(p, pts[row * 6 + col + 1]!));
        if (row < 3) lines.push(seg(p, pts[(row + 1) * 6 + col]!));
      }
    const out = placeTickers(pts.map((p) => ({ ...p, w: 28 })), pts, lines, o);
    expect(out).toHaveLength(24);
    const boxes = out.flatMap((t) => (t === null ? [] : [t.box]));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(apart(boxes[i]!, boxes[j]!), `${i} and ${j}`).toBe(true);
    // No placed box holds another star, or a point of any line.
    out.forEach((t, i) => {
      if (t === null) return;
      for (const p of pts) if (p !== pts[i]) expect(inside(t.box, p)).toBe(false);
      for (const [a, b] of lines) for (let k = 0; k <= 30; k++) expect(inside(t.box, { x: a.x + ((b.x - a.x) * k) / 30, y: a.y + ((b.y - a.y) * k) / 30 })).toBe(false);
    });
    // Every star inside the grid has lines on all four sides and is hidden; every star on the edge finds a side:
    // the right column right, the left column left, the top row above and the bottom row below.
    const sides = out.map((t) => t?.align ?? null);
    expect(sides).toEqual([
      'right', 'center', 'center', 'center', 'center', 'left',
      'right', null, null, null, null, 'left',
      'right', null, null, null, null, 'left',
      'right', 'center', 'center', 'center', 'center', 'left',
    ]);
    expect(out[1]!.y).toBe(79);
    expect(out[19]!.y).toBe(211);
  });

  it('treats a fixed box as already taken: one on the right sends the ticker left', () => {
    const star = { x: 100, y: 100 };
    const fixed = [{ x: 115, y: 94, w: 40, h: 12 }];
    const out = placeTickers([{ ...star, w: 28 }], [star], [], o, fixed);
    expect(out[0]).toEqual({ x: 85, y: 100, align: 'right', box: { x: 57, y: 94, w: 28, h: 12 } });
    // A fixed box that only touches the right side's box leaves it free.
    expect(placeTickers([{ ...star, w: 28 }], [star], [], o, [{ x: 143, y: 94, w: 40, h: 12 }])[0]).toMatchObject({ align: 'left' });
  });

  it('gives null for an item whose x, y or width is not a number, and places the rest', () => {
    const items = [
      { x: Number.NaN, y: 100, w: 28 },
      { x: 100, y: Number.POSITIVE_INFINITY, w: 28 },
      { x: 100, y: 100, w: Number.NaN },
      { x: 300, y: 100, w: 28 },
    ];
    const out = placeTickers(items, [{ x: 300, y: 100 }], [], o);
    expect(out.slice(0, 3)).toEqual([null, null, null]);
    expect(out[3]).toMatchObject({ x: 315, y: 100, align: 'left' });
  });

  it('places nothing and throws nothing for no items', () => {
    expect(placeTickers([], [], [], o)).toEqual([]);
    expect(placeTickers([], [{ x: 1, y: 1 }], [seg({ x: 0, y: 0 }, { x: 9, y: 9 })], o)).toEqual([]);
  });
});

describe('placeMoonNames (polish design, goal 5)', () => {
  const o = { gap: 5, h: 12 };
  const apart = (a: Box, b: Box): boolean => !(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);

  it('names a moon to its right when nothing is there', () => {
    const out = placeMoonNames([{ x: 200, y: 100, r: 6, w: 70 }], [], o);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({ x: 211, align: 'left', box: { x: 211, y: 94, w: 70, h: 12 } });
  });

  it('names it to its left when a fixed box is on its right', () => {
    const out = placeMoonNames([{ x: 200, y: 100, r: 6, w: 70 }], [{ x: 215, y: 95, w: 60, h: 12 }], o);
    expect(out[0]).toEqual({ x: 189, align: 'right', box: { x: 119, y: 94, w: 70, h: 12 } });
    // A fixed box that only touches the right side's box leaves it free.
    expect(placeMoonNames([{ x: 200, y: 100, r: 6, w: 70 }], [{ x: 281, y: 94, w: 60, h: 12 }], o)[0]).toMatchObject({ x: 211, align: 'left' });
  });

  it('leaves it unnamed when both sides are taken', () => {
    const fixed = [
      { x: 215, y: 95, w: 60, h: 12 },
      { x: 150, y: 90, w: 30, h: 8 },
    ];
    expect(placeMoonNames([{ x: 200, y: 100, r: 6, w: 70 }], fixed, o)).toEqual([null]);
    // A moon whose place or width is not a number is not named, and the others still are.
    const out = placeMoonNames(
      [
        { x: Number.NaN, y: 100, r: 6, w: 70 },
        { x: 400, y: 100, r: 6, w: 70 },
      ],
      [],
      o,
    );
    expect(out[0]).toBeNull();
    expect(out[1]).toMatchObject({ x: 411, align: 'left' });
    expect(placeMoonNames([], fixed, o)).toEqual([]);
  });

  it('keeps two moon names off each other', () => {
    const out = placeMoonNames(
      [
        { x: 200, y: 100, r: 6, w: 70 },
        { x: 220, y: 100, r: 6, w: 70 },
      ],
      [],
      o,
    );
    // The first takes its right; the second's right would overlap it, so the second is named on its left.
    expect(out[0]).toMatchObject({ x: 211, align: 'left' });
    expect(out[1]).toMatchObject({ x: 209, align: 'right' });
    expect(apart(out[0]!.box, out[1]!.box)).toBe(true);
    // A third between them, on the same line, has neither side free and goes unnamed.
    const three = placeMoonNames(
      [
        { x: 200, y: 100, r: 6, w: 70 },
        { x: 220, y: 100, r: 6, w: 70 },
        { x: 210, y: 104, r: 6, w: 70 },
      ],
      [],
      o,
    );
    expect(three[2]).toBeNull();
    const boxes = three.flatMap((t) => (t === null ? [] : [t.box]));
    expect(boxes).toHaveLength(2);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(apart(boxes[i]!, boxes[j]!)).toBe(true);
    // Further apart, the second is named on its right, clear of the first.
    const far = placeMoonNames(
      [
        { x: 200, y: 100, r: 6, w: 70 },
        { x: 300, y: 100, r: 6, w: 70 },
      ],
      [],
      o,
    );
    expect(far.map((t) => t?.align)).toEqual(['left', 'left']);
    expect(apart(far[0]!.box, far[1]!.box)).toBe(true);
  });
});
