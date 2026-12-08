import { describe, expect, it } from 'vitest';
import { LAUNCHPAD_ICON, LAUNCHPAD_WINDOW, strokeLaunchpad } from '../../src/scene/sky/launchpadIcon.js';

type Seg = readonly ['M' | 'L' | 'C' | 'Z', ...number[]];

/** Every point a segment names (a curve's control points included), as [x, y] pairs. */
const pointsOf = (seg: Seg): Array<[number, number]> => {
  const n = seg.slice(1) as number[];
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i]!, n[i + 1]!]);
  return out;
};
const allPoints = (path: ReadonlyArray<Seg>): Array<[number, number]> => path.flatMap(pointsOf);
const has = (path: ReadonlyArray<Seg>, x: number, y: number): boolean => allPoints(path).some(([a, b]) => a === x && b === y);
const meanX = (path: ReadonlyArray<Seg>): number => {
  const p = allPoints(path);
  return p.reduce((s, [x]) => s + x, 0) / p.length;
};

/** A 2D context that records the path it is given, every stroke with its width, colour, caps and joins. */
function recorder() {
  const ops: Array<{ op: string; args: number[] }> = [];
  const strokes: Array<{ width: number; colour: string; cap: string; join: string }> = [];
  const state = { lineWidth: 1, strokeStyle: '', lineCap: 'butt', lineJoin: 'miter' };
  const saved: Array<typeof state> = [];
  const ctx = new Proxy(state as Record<string, unknown>, {
    get(target, key) {
      if (key === 'save') return () => saved.push({ ...state });
      if (key === 'restore') return () => Object.assign(state, saved.pop());
      if (key === 'stroke') return () => strokes.push({ width: state.lineWidth, colour: state.strokeStyle, cap: state.lineCap, join: state.lineJoin });
      if (key === 'fill') return () => ops.push({ op: 'fill', args: [] });
      if (['moveTo', 'lineTo', 'bezierCurveTo', 'arc', 'closePath', 'beginPath'].includes(key as string))
        return (...args: number[]) => ops.push({ op: key as string, args });
      if (key in target) return target[key as string];
      return () => undefined;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops, strokes, state };
}

describe('the launchpad drawing (round-two design, appendix)', () => {
  it('keeps every coordinate inside the 100 x 100 box, from x = 6 to x = 94', () => {
    const xs: number[] = [];
    for (const part of LAUNCHPAD_ICON) {
      for (const [x, y] of allPoints(part.path)) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
        xs.push(x);
      }
    }
    expect(Math.min(...xs)).toBe(6);
    expect(Math.max(...xs)).toBe(94);
  });

  it('has the rocket’s nose at (42, 12), the tower’s top from (64, 20) to (76, 20), and the rocket left of the tower', () => {
    const rocket = LAUNCHPAD_ICON.find((p) => has(p.path, 42, 12));
    const tower = LAUNCHPAD_ICON.find((p) => has(p.path, 64, 20) && has(p.path, 76, 20));
    expect(rocket).toBeDefined();
    expect(tower).toBeDefined();
    expect(meanX(rocket!.path)).toBeLessThan(meanX(tower!.path));
    // The nose curves up from both shoulders: two curves end or start at the point.
    expect(rocket!.path.filter((s) => s[0] === 'C')).toHaveLength(2);
  });

  it('has the ground, the platform and its three legs, the arms, the mast and its crossbar, both fins and the nozzle', () => {
    const segs = (a: [number, number], b: [number, number]): boolean =>
      LAUNCHPAD_ICON.some((p) => {
        const pts = allPoints(p.path);
        return pts.some((q, i) => i > 0 && ((pts[i - 1]![0] === a[0] && pts[i - 1]![1] === a[1] && q[0] === b[0] && q[1] === b[1]) || (pts[i - 1]![0] === b[0] && pts[i - 1]![1] === b[1] && q[0] === a[0] && q[1] === a[1])));
      });
    expect(segs([6, 94], [94, 94])).toBe(true);
    for (const x of [22, 50, 78]) expect(segs([x, 90], [x, 94]), `leg ${x}`).toBe(true);
    expect(segs([64, 40], [48, 40])).toBe(true);
    expect(segs([64, 62], [48, 62])).toBe(true);
    expect(segs([70, 20], [70, 9])).toBe(true);
    expect(segs([67, 13], [73, 13])).toBe(true);
    expect(segs([36, 60], [28, 80]) && segs([28, 80], [36, 76])).toBe(true);
    expect(segs([48, 60], [56, 80]) && segs([56, 80], [48, 76])).toBe(true);
    expect(segs([39, 76], [38, 82]) && segs([38, 82], [46, 82]) && segs([46, 82], [45, 76])).toBe(true);
    expect(LAUNCHPAD_WINDOW).toEqual({ x: 42, y: 48, r: 2.6 });
  });

  it('marks thin only the rungs, the zigzag brace and the band across the rocket', () => {
    const thin = LAUNCHPAD_ICON.filter((p) => p.thin).flatMap((p) => allPoints(p.path));
    for (const y of [36, 48, 60, 72]) expect(thin.some(([x, yy]) => x === 64 && yy === y) && thin.some(([x, yy]) => x === 76 && yy === y), `rung ${y}`).toBe(true);
    for (const [x, y] of [[76, 84], [64, 72], [76, 60], [64, 48], [76, 36], [64, 24]] as const) expect(thin.some(([a, b]) => a === x && b === y), `brace ${x},${y}`).toBe(true);
    expect(thin.some(([x, y]) => x === 36 && y === 34) && thin.some(([x, y]) => x === 48 && y === 34)).toBe(true);
    // Nothing else is thin: the ground, the uprights, the arms and the rocket's outline are not.
    expect(thin.some(([, y]) => y === 94)).toBe(false);
    expect(thin.some(([x, y]) => x === 42 && y === 12)).toBe(false);
    expect(thin.some(([x, y]) => (x === 64 || x === 48) && (y === 40 || y === 62))).toBe(false);
  });
});

describe('strokeLaunchpad', () => {
  it('draws the box `size` wide, centred on x and standing on y, in the colour given, with round caps and joins', () => {
    const r = recorder();
    strokeLaunchpad(r.ctx, 200, 300, 50, '#abcdef', 1.5);
    const pts: Array<[number, number]> = [];
    for (const o of r.ops) {
      if (o.op === 'moveTo' || o.op === 'lineTo') pts.push([o.args[0]!, o.args[1]!]);
      if (o.op === 'bezierCurveTo') pts.push([o.args[4]!, o.args[5]!]);
    }
    const xs = pts.map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(200 - 25 + 0.06 * 50, 9);
    expect(Math.max(...xs)).toBeCloseTo(200 + 25 - 0.06 * 50, 9);
    // The ground at 94 of the box's 100: 3 px above y at 50 px.
    expect(Math.max(...pts.map(([, y]) => y))).toBeCloseTo(300 - 0.06 * 50, 9);
    // The nose's point.
    expect(pts.some(([x, y]) => Math.abs(x - (175 + 21)) < 1e-9 && Math.abs(y - (250 + 6)) < 1e-9)).toBe(true);
    const arc = r.ops.find((o) => o.op === 'arc')!;
    expect(arc.args.slice(0, 3)).toEqual([175 + 21, 250 + 24, 1.3]);
    expect(r.strokes.length).toBeGreaterThan(0);
    for (const s of r.strokes) {
      expect(s.colour).toBe('#abcdef');
      expect(s.cap).toBe('round');
      expect(s.join).toBe('round');
    }
    const widths = [...new Set(r.strokes.map((s) => s.width))].sort((a, b) => a - b);
    expect(widths).toEqual([1, 1.5]);
    // Strokes only: nothing is filled.
    expect(r.ops.some((o) => o.op === 'fill')).toBe(false);
  });

  it('leaves the context as it found it', () => {
    const r = recorder();
    strokeLaunchpad(r.ctx, 0, 0, 34, '#000', 1);
    expect(r.state).toEqual({ lineWidth: 1, strokeStyle: '', lineCap: 'butt', lineJoin: 'miter' });
  });
});
