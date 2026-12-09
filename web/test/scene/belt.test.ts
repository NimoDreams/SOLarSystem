import type { Body } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { beltShape, buildPieces, piecePoint, piecePointInto, piecePosition, piecePositionInto, pieceSpeed, pieceT } from '../../src/scene/sky/belt.js';
import { hash01 } from '../../src/scene/sky/hash.js';

const MINT = 'So11111111111111111111111111111111111111112';
const H = 3600;
const DAY = 86400;
const NOW = 1_800_000_000;

describe('beltShape', () => {
  it('runs from 1.55 r to 2.45 r, or to 2.7 r for a planet over the big-belt radius', () => {
    expect(beltShape('a', SCENE.beltBigRadius)).toMatchObject({ inner: 1.55, outer: 2.45 });
    expect(beltShape('a', SCENE.beltBigRadius + 0.01)).toMatchObject({ inner: 1.55, outer: 2.7 });
  });
  it('takes its squash and tilt from the id', () => {
    for (const id of ['nvidia', 'tesla', 'x', '']) {
      const s = beltShape(id, 10);
      expect(s.squash).toBeCloseTo(0.34 + 0.08 * hash01(id, 'squash'), 12);
      expect(s.tilt).toBeCloseTo(0.35 * (2 * hash01(id, 'tilt') - 1), 12);
      expect(s.squash).toBeGreaterThanOrEqual(0.34);
      expect(s.squash).toBeLessThanOrEqual(0.42);
      expect(Math.abs(s.tilt)).toBeLessThanOrEqual(0.35);
    }
  });
});

describe('pieceT', () => {
  it('places a launch of this minute at the outer edge and a 12-hour-old one half-way through the fresh band', () => {
    expect(pieceT(1000, MINT, 1000)).toBe(1);
    expect(pieceT(1000 - 12 * 3600, MINT, 1000)).toBeCloseTo(0.93, 9);
  });
  it('clamps a body created in the future to the outer edge', () => {
    expect(pieceT(2000, MINT, 1000)).toBe(1);
  });
  it('keeps every fresh piece inside the outer 14% of the belt', () => {
    for (let s = 0; s < 24 * H; s += 977) {
      const t = pieceT(NOW - s, MINT, NOW);
      expect(t).toBeGreaterThan(0.86);
      expect(t).toBeLessThanOrEqual(1);
    }
  });
  it('maps age by logarithm from 1 day (0.86) to 180 days (0) for a piece off the ringlets', () => {
    const off = Array.from({ length: 200 }, (_, i) => `mint-${i}`).find((m) => hash01(m, 'ring') >= 0.7)!;
    expect(pieceT(NOW - DAY, off, NOW)).toBeCloseTo(0.86, 9);
    expect(pieceT(NOW - 180 * DAY, off, NOW)).toBeCloseTo(0, 9);
    expect(pieceT(NOW - 400 * DAY, off, NOW)).toBe(0);
    const u = Math.log(10) / Math.log(180);
    expect(pieceT(NOW - 10 * DAY, off, NOW)).toBeCloseTo(0.86 * (1 - u), 9);
  });
  it('treats a missing creation time as the oldest', () => {
    const off = Array.from({ length: 200 }, (_, i) => `mint-${i}`).find((m) => hash01(m, 'ring') >= 0.7)!;
    expect(pieceT(null, off, NOW)).toBe(0);
    const on = Array.from({ length: 200 }, (_, i) => `mint-${i}`).find((m) => hash01(m, 'ring') < 0.7)!;
    const t = pieceT(null, on, NOW);
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(0.12 + 0.05);
  });
  it('moves a ringlet piece to the nearest ringlet plus its spread', () => {
    const on = Array.from({ length: 200 }, (_, i) => `mint-${i}`).find((m) => hash01(m, 'ring') < 0.7)!;
    // 10 days old: 0.86 * (1 - ln 10 / ln 180) is about 0.48, nearest to 0.38 (0.6 is further).
    const raw = 0.86 * (1 - Math.log(10) / Math.log(180));
    const nearest = [0.12, 0.38, 0.6, 0.86].reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
    expect(pieceT(NOW - 10 * DAY, on, NOW)).toBeCloseTo(nearest + 0.05 * (2 * hash01(on, 'spread') - 1), 6);
  });
  it('keeps every older piece inside 0..0.86 and puts about 70% on the four ringlets', () => {
    const N = 2000;
    let onRinglet = 0;
    for (let i = 0; i < N; i++) {
      const mint = `synthetic-${i}`;
      const ageDays = 2 + (398 * i) / (N - 1);
      const t = pieceT(NOW - ageDays * DAY, mint, NOW);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(0.86);
      if (hash01(mint, 'ring') < 0.7) {
        onRinglet += 1;
        expect(Math.min(...[0.12, 0.38, 0.6, 0.86].map((r) => Math.abs(t - r)))).toBeLessThanOrEqual(0.05 + 1e-6);
      }
    }
    expect(onRinglet / N).toBeGreaterThan(0.65);
    expect(onRinglet / N).toBeLessThan(0.75);
  });
});

describe('belt motion', () => {
  const shape = { inner: 1.55, outer: 2.45, squash: 0.4, tilt: 0.3 };
  it('drifts at 0.045 rad/s at the inner edge, falling off as the -1.5 power of radius', () => {
    expect(pieceSpeed(shape, 0)).toBeCloseTo(0.045, 12);
    expect(pieceSpeed(shape, 1)).toBeCloseTo(0.045 * (2.45 / 1.55) ** -1.5, 12);
    expect(pieceSpeed(shape, 1)).toBeLessThan(pieceSpeed(shape, 0.5));
  });
  it('gives the tilted ellipse point, near when sin a > 0', () => {
    const a = 1.1;
    const t = 0.5;
    const rho = 1.55 + 0.5 * 0.9;
    const x0 = rho * Math.cos(a);
    const y0 = rho * Math.sin(a) * 0.4;
    const p = piecePoint(shape, t, a);
    expect(p.x).toBeCloseTo(x0 * Math.cos(0.3) - y0 * Math.sin(0.3), 12);
    expect(p.y).toBeCloseTo(x0 * Math.sin(0.3) + y0 * Math.cos(0.3), 12);
    expect(p.near).toBe(true);
    expect(piecePoint(shape, t, -a).near).toBe(false);
    const flat = piecePoint({ ...shape, tilt: 0 }, 1, 0);
    expect(flat.x).toBeCloseTo(2.45, 12);
    expect(flat.y).toBeCloseTo(0, 12);
  });
});

const body = (mint: string, tier: 0 | 1 | 2, created: number | null, liq: number | null, vol: number | null): Body => [mint, tier, created, liq, vol];

describe('buildPieces', () => {
  it('never lets a moon be a belt piece, and never divides by a missing figure', () => {
    const bodies: Body[] = [
      body('moon', 0, NOW - 3 * DAY, 90_000, 20_000),
      body('a-null', 1, null, null, null),
      body('d-null', 2, null, null, null),
      body('a-zero', 1, NOW - 5 * DAY, 0, 0),
      body('fresh', 2, NOW - H, null, null),
      body('future', 1, NOW + DAY, 1000, 10),
    ];
    const p = buildPieces(bodies, NOW);
    expect(p.mints).toEqual(['a-null', 'd-null', 'a-zero', 'fresh', 'future']);
    for (const arr of [p.t, p.phase, p.size, p.alpha, p.kind, p.glow]) {
      expect(arr).toHaveLength(5);
      for (const v of arr) expect(Number.isFinite(v)).toBe(true);
    }
    expect(Array.from(p.kind)).toEqual([1, 0, 1, 2, 2]);
    expect(p.t[4]).toBe(1);
    expect(p.size[0]).toBeCloseTo(1.2, 6);
    expect(p.size[2]).toBeCloseTo(1.2, 6);
    expect(p.alpha[0]).toBeCloseTo(0.3, 6);
    expect(buildPieces([], NOW).mints).toEqual([]);
  });
  it('is fresh under 24 hours whatever its tier, else an asteroid for tier 1 and dust for tier 2', () => {
    const p = buildPieces(
      [body('a', 1, NOW - 23 * H, 1, 1), body('b', 2, NOW - 23 * H, 1, 1), body('c', 1, NOW - 25 * H, 1, 1), body('d', 2, NOW - 25 * H, 1, 1)],
      NOW,
    );
    expect(Array.from(p.kind)).toEqual([2, 2, 1, 0]);
  });
  it('sets brightness by volume on a log scale and size by liquidity, with dust fixed', () => {
    const p = buildPieces(
      [
        body('a1', 1, NOW - 5 * DAY, 500, 0),
        body('a2', 1, NOW - 5 * DAY, 25_000, 100_000),
        body('a3', 1, NOW - 5 * DAY, 1e9, 1e9),
        body('a4', 1, NOW - 5 * DAY, Math.sqrt(500 * 25_000), 999),
        body('d1', 2, NOW - 5 * DAY, 1e9, 1e9),
      ],
      NOW,
    );
    expect(p.alpha[0]).toBeCloseTo(0.3, 6);
    expect(p.alpha[1]).toBeCloseTo(1, 6);
    expect(p.alpha[2]).toBeCloseTo(1, 6);
    expect(p.alpha[3]).toBeCloseTo(0.3 + 0.7 * (Math.log10(1000) / Math.log10(100_001)), 6);
    expect(p.alpha[4]).toBeCloseTo(0.32, 6);
    expect(p.size[0]).toBeCloseTo(1.2, 6);
    expect(p.size[1]).toBeCloseTo(2.5, 6);
    expect(p.size[2]).toBeCloseTo(2.5, 6);
    expect(p.size[3]).toBeCloseTo(1.2 + 1.3 * 0.5, 5);
    expect(p.size[4]).toBeCloseTo(0.9, 6);
  });
  it('never draws an asteroid or a fresh piece as small as dust, whatever its liquidity', () => {
    expect(SCENE.sizeMin).toBeGreaterThan(SCENE.dustSize);
    const liquidities = [null, 0, -5, 1, 100, 499, 500, 930, 5000, 25_000, 1e12, Number.NaN];
    const bodies = liquidities.flatMap((l, i) => [
      body(`a${i}`, 1, NOW - 5 * DAY, l, 10),
      body(`f${i}`, 2, NOW - H, l, null),
      body(`d${i}`, 2, NOW - 5 * DAY, l, 10),
    ]);
    const p = buildPieces(bodies, NOW);
    const dust = p.mints.flatMap((_, i) => (p.kind[i] === 0 ? [p.size[i]!] : []));
    expect(dust.length).toBe(liquidities.length);
    for (let i = 0; i < p.mints.length; i++) {
      if (p.kind[i] !== 0) for (const d of dust) expect(p.size[i]!, p.mints[i]).toBeGreaterThan(d);
    }
  });
  it('lets a lone asteroid glow, even with no trading: the count of glowing asteroids is rounded up', () => {
    const p = buildPieces([body('only', 1, NOW - 5 * DAY, 100, 0), body('d', 2, NOW - 5 * DAY, 100, 0)], NOW);
    expect(Array.from(p.glow)).toEqual([1, 0]);
    // Six asteroids: a fifth is 1.2, rounded up to 2.
    const six = buildPieces(Array.from({ length: 6 }, (_, i) => body(`s${i}`, 1, NOW - 5 * DAY, 100, (i + 1) * 100)), NOW);
    expect(six.mints.filter((_, i) => six.glow[i] === 1)).toEqual(['s4', 's5']);
  });
  it('breaks a tie at the cut by mint, the same way every time', () => {
    const mints = ['m-e', 'm-b', 'm-f', 'm-a', 'm-d', 'm-c'];
    const tied = mints.map((m) => body(m, 1, NOW - 5 * DAY, 100, 50));
    for (const order of [tied, [...tied].reverse()]) {
      const p = buildPieces(order, NOW);
      expect(p.mints.filter((_, i) => p.glow[i] === 1).sort()).toEqual(['m-a', 'm-b']);
    }
    // A brighter asteroid comes before the tie; the one place left goes to the first mint of the tie.
    const p = buildPieces([...tied, body('z-bright', 1, NOW - 5 * DAY, 100, 5000)], NOW);
    expect(p.mints.filter((_, i) => p.glow[i] === 1).sort()).toEqual(['m-a', 'z-bright']);
  });
  it('marks the brightest fifth of asteroids and every fresh piece as glowing', () => {
    const asteroids = Array.from({ length: 10 }, (_, i) => body(`a${i}`, 1, NOW - 5 * DAY, 1000, [1, 3, 10, 30, 100, 300, 1000, 3000, 5000, 10_000][i]!));
    const fresh = [body('f1', 2, NOW - H, null, null), body('f2', 1, NOW - 2 * H, 5, 1)];
    const p = buildPieces([...fresh, body('d', 2, NOW - 5 * DAY, 1, 1e9), ...asteroids], NOW);
    const glowing = p.mints.filter((_, i) => p.glow[i] === 1);
    expect(glowing.sort()).toEqual(['a8', 'a9', 'f1', 'f2']);
  });
  it('takes each phase from the mint', () => {
    const p = buildPieces([body('x', 1, NOW - DAY * 3, 1, 1)], NOW);
    expect(p.phase[0]).toBeCloseTo(2 * Math.PI * hash01('x', 'phase'), 5);
  });
  it('handles a planet with 2,000 bodies', () => {
    const many = Array.from({ length: 2000 }, (_, i) => body(`m${i}`, ((i % 2) + 1) as 1 | 2, NOW - i * 3 * H, i, i % 7 === 0 ? null : i * 10));
    const p = buildPieces(many, NOW);
    expect(p.mints).toHaveLength(2000);
    for (const arr of [p.t, p.size, p.alpha]) for (const v of arr) expect(Number.isFinite(v)).toBe(true);
    expect(SCENE.ringlets).toHaveLength(4);
  });
});

describe('piecePosition with a turn (round-two design, 5)', () => {
  const shape = { inner: 1.55, outer: 2.45, squash: 0.4, tilt: -0.1 };
  const pieces = buildPieces([[MINT, 1, NOW - 3 * DAY, 10_000, 5_000], ['other', 2, NOW - DAY, 10, 1]], NOW);
  it('a turn of 0.3 puts the piece where a piece of phase 0.3 greater is', () => {
    // Float64, so the greater phase is not rounded to a float32.
    const turned = { ...pieces, phase: Float64Array.from(pieces.phase, (p) => p + 0.3) as unknown as Float32Array };
    for (const i of [0, 1]) {
      for (const t of [0, 9, 300]) {
        const a = piecePosition(shape, pieces, i, t, 0.3);
        const b = piecePosition(shape, turned, i, t);
        expect(a.x).toBeCloseTo(b.x, 9);
        expect(a.y).toBeCloseTo(b.y, 9);
        expect(a.near).toBe(b.near);
      }
    }
  });
  it('with no turn it is where it always was', () => {
    const t = pieces.t[0]!;
    expect(piecePosition(shape, pieces, 0, 50, 0)).toEqual(piecePosition(shape, pieces, 0, 50));
    expect(piecePosition(shape, pieces, 0, 50)).toEqual(piecePoint(shape, t, pieces.phase[0]! + pieceSpeed(shape, t) * 50));
  });
});

describe('piecePositionInto: piecePosition written into a kept point (close-up round, 4)', () => {
  const shape = { inner: 1.55, outer: 2.45, squash: 0.37, tilt: 0.21 };
  const pieces = buildPieces(
    [
      [MINT, 1, NOW - 3 * DAY, 10_000, 5_000],
      ['other', 2, NOW - DAY, 10, 1],
      ['fresh', 1, NOW - H, 100_000, 50_000],
    ],
    NOW,
  );
  it('gives the same numbers as piecePosition, at every time and turn, into the point it is given', () => {
    const out = { x: NaN, y: NaN, near: false };
    for (let i = 0; i < 3; i++) {
      for (const t of [0, 9, 300, 4321.5]) {
        for (const turn of [0, 0.3, -2, Math.PI]) {
          const got = piecePositionInto(shape, pieces, i, t, turn, out);
          expect(got).toBe(out);
          expect({ ...got }).toEqual(piecePosition(shape, pieces, i, t, turn));
        }
      }
    }
  });
  it('piecePointInto gives the same numbers as piecePoint, near and far', () => {
    const out = { x: 0, y: 0, near: true };
    for (const angle of [0.4, -0.4, 2, -2.5]) {
      const got = piecePointInto(shape, 0.5, angle, out);
      expect(got).toBe(out);
      expect({ ...got }).toEqual(piecePoint(shape, 0.5, angle));
    }
  });
});
