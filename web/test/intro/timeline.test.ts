import { describe, expect, it } from 'vitest';
import timing from '../../intro/timing.json';
import { at, FPS, padOnScreen, parseTimeline } from '../../intro/timeline.js';

/** The shipped timing with one shot changed. */
function withShot(i: number, change: Record<string, unknown>): unknown {
  return { shots: timing.shots.map((s, j) => (j === i ? { ...s, ...change } : s)) };
}

describe('the intro timeline', () => {
  it('the shipped timing is 810 frames in four shots with no gap, the climb going straight into the reveal', () => {
    const t = parseTimeline(timing);
    expect(FPS).toBe(30);
    expect(t.frames).toBe(810);
    expect(t.shots.map((s) => [s.id, s.start, s.end])).toEqual([['pads', 0, 9], ['columns', 9, 13], ['climb', 13, 20], ['reveal', 20, 27]]);
    expect(t.shots.every((s) => s.line.length > 0)).toBe(true);
    expect(t.shots[0]?.line).toBe('In a world\u2026 where anyone can launch a coin before breakfast\u2026');
    expect(t.shots[1]?.line).toBe('\u2026they leave the pad around the clock.');
    expect(t.shots[2]?.line).toBe('Almost none are heard from again. This one is still up there.');
    expect(t.shots[3]?.line).toBe('This is the story of where they went.');
  });

  it('knows no belt shot: a timing that still has one is refused', () => {
    const old = {
      shots: [
        ...timing.shots.slice(0, 2),
        { id: 'climb', start: 13, end: 19, line: 'Almost none are heard from again.' },
        { id: 'belt', start: 19, end: 23, line: 'This one is still up there.' },
        { id: 'reveal', start: 23, end: 27, line: 'This is the story of where they went.' },
      ],
    };
    expect(() => parseTimeline(old)).toThrow();
    expect(() => parseTimeline(withShot(2, { id: 'belt' }))).toThrow(/belt/);
  });

  it('finds the shot and how far through it a frame is', () => {
    const t = parseTimeline(timing);
    expect(at(t, 0)).toMatchObject({ shot: { id: 'pads' }, k: 0 });
    expect(at(t, 270).shot.id).toBe('columns');
    expect(at(t, 269).shot.id).toBe('pads');
    expect(at(t, 809).shot.id).toBe('reveal');
    expect(at(t, -5).shot.id).toBe('pads');
    expect(at(t, 99999).shot.id).toBe('reveal');
    expect(at(t, 809).k).toBeLessThanOrEqual(1);
    expect(at(t, 599).shot.id).toBe('climb');
    expect(at(t, 600)).toMatchObject({ shot: { id: 'reveal' }, k: 0 });
    expect(at(t, 390 + 105).k).toBeCloseTo(0.5);
  });

  it('refuses a gap, an overlap, an unknown shot, a missing line, or more than 27 seconds', () => {
    expect(() => parseTimeline(withShot(1, { start: 9.5 }))).toThrow(/gap/);
    expect(() => parseTimeline(withShot(1, { start: 8 }))).toThrow(/overlap/);
    expect(() => parseTimeline(withShot(2, { id: 'launch' }))).toThrow(/launch/);
    expect(() => parseTimeline(withShot(2, { line: undefined }))).toThrow(/line/);
    expect(() => parseTimeline(withShot(3, { end: 28 }))).toThrow(/27/);
  });

  it('refuses a shot out of order, twice, or with no length, and anything not a timing', () => {
    const swapped = { shots: [timing.shots[1], timing.shots[0], ...timing.shots.slice(2)] };
    expect(() => parseTimeline(swapped)).toThrow();
    expect(() => parseTimeline(withShot(1, { id: 'pads' }))).toThrow();
    expect(() => parseTimeline(withShot(3, { end: 20 }))).toThrow();
    expect(() => parseTimeline(null)).toThrow();
    expect(() => parseTimeline({ shots: 'pads' })).toThrow();
    expect(() => parseTimeline({ shots: timing.shots.slice(0, 3) })).toThrow();
  });

  it('shows each of the four pads for about a quarter of the first shot, in order', () => {
    expect([0, 0.24, 0.26, 0.51, 0.76, 1].map(padOnScreen)).toEqual([0, 0, 1, 2, 3, 3]);
    expect([-1, 2].map(padOnScreen)).toEqual([0, 3]);
  });
});
