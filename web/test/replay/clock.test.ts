import { describe, expect, it } from 'vitest';
import { liveClock, reduceClock, type ClockAction, type ReplayClock } from '../../src/replay/clock.js';
import { REPLAY } from '../../src/replay/config.js';

const DAY = 86400;
const NOW = 1_796_500_000;

const run = (c: ReplayClock, ...actions: ClockAction[]): ReplayClock => actions.reduce(reduceClock, c);
const ticks = (c: ReplayClock, n: number, dtSec: number, reducedMotion = false): ReplayClock => {
  for (let i = 0; i < n; i++) c = reduceClock(c, { type: 'tick', dtSec, reducedMotion });
  return c;
};
/** Every number a clock holds is finite (Review Focus 4: no NaN leaves the reducer). */
const allFinite = (c: ReplayClock): boolean =>
  Object.values(c).every((v) => typeof v !== 'number' || Number.isFinite(v)) && (c.t === null || Number.isFinite(c.t));

describe('reduceClock', () => {
  it('live follows the data time with a 30-day ruler', () => {
    const c = reduceClock(liveClock(NOW), { type: 'now', at: NOW + 60 });
    expect(c).toMatchObject({ t: null, playing: false, to: NOW + 60, from: NOW + 60 - 30 * DAY, life: null });
  });

  it('play from live starts at the ruler start; 12 s of ticks at the fast speed reach live', () => {
    let c = reduceClock(liveClock(NOW), { type: 'play' });
    expect(c.t).toBe(NOW - 30 * DAY);
    expect(c.playing).toBe(true);
    for (let i = 0; i < 12 * 60 + 2; i++) c = reduceClock(c, { type: 'tick', dtSec: 1 / 60, reducedMotion: false });
    expect(c.t).toBeNull();
    expect(c.playing).toBe(false);
  });

  it('the slow speed adds an hour of data per second', () => {
    const c0 = run(liveClock(NOW), { type: 'play' }, { type: 'speed', speed: 'slow' });
    const c1 = ticks(c0, 60, 1 / 60);
    expect(Math.abs(c1.t! - (c0.t! + 3600))).toBeLessThan(1);
    expect(c1.speed).toBe('slow');
  });

  it('a tick after a hidden spell adds at most a quarter second of play', () => {
    const c0 = reduceClock(reduceClock(liveClock(NOW), { type: 'play' }), { type: 'speed', speed: 'slow' });
    const c1 = reduceClock(c0, { type: 'tick', dtSec: 600, reducedMotion: false });
    expect(c1.t! - c0.t!).toBeCloseTo(0.25 * 3600, 5);
    // At the fast speed too: a quarter of a twelfth of the ruler, no more.
    const f0 = reduceClock(liveClock(NOW), { type: 'play' });
    const f1 = reduceClock(f0, { type: 'tick', dtSec: 1e9, reducedMotion: false });
    expect(f1.t! - f0.t!).toBeCloseTo((0.25 * 30 * DAY) / 12, 5);
  });

  it('a tick does nothing while paused or live, and ignores a negative or non-finite step', () => {
    const live = liveClock(NOW);
    expect(reduceClock(live, { type: 'tick', dtSec: 1, reducedMotion: false })).toEqual(live);
    const paused = run(live, { type: 'play' }, { type: 'pause' });
    expect(paused.playing).toBe(false);
    expect(reduceClock(paused, { type: 'tick', dtSec: 1, reducedMotion: false }).t).toBe(paused.t);
    const playing = reduceClock(live, { type: 'play' });
    for (const dtSec of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const c = reduceClock(playing, { type: 'tick', dtSec, reducedMotion: false });
      expect(c.t).toBe(playing.t);
      expect(allFinite(c)).toBe(true);
    }
  });

  it('seeking into the last 1.5% of the ruler is live; just before it is not', () => {
    const live = liveClock(NOW);
    const snap = NOW - REPLAY.snapShare * (30 * DAY);
    expect(reduceClock(live, { type: 'seek', t: snap })).toMatchObject({ t: null, playing: false });
    expect(reduceClock(live, { type: 'seek', t: snap - 1 })).toMatchObject({ t: snap - 1, playing: false });
    // Clamped to the ruler: before its start is its start; past its end is live.
    expect(reduceClock(live, { type: 'seek', t: NOW - 90 * DAY }).t).toBe(NOW - 30 * DAY);
    expect(reduceClock(live, { type: 'seek', t: NOW + DAY }).t).toBeNull();
    // A seek keeps playing as it was.
    const playing = reduceClock(live, { type: 'play' });
    expect(reduceClock(playing, { type: 'seek', t: NOW - 10 * DAY })).toMatchObject({ t: NOW - 10 * DAY, playing: true });
  });

  it('new data during a replay moves nothing', () => {
    const c0 = run(liveClock(NOW), { type: 'seek', t: NOW - 5 * DAY });
    const c1 = reduceClock(c0, { type: 'now', at: NOW + 1800 });
    expect(c1).toEqual(c0);
    // Back to live, the ruler follows the newest data at the next `now`.
    const c2 = run(c1, { type: 'live' }, { type: 'now', at: NOW + 1800 });
    expect(c2).toMatchObject({ t: null, to: NOW + 1800, from: NOW + 1800 - 30 * DAY });
  });

  it('under reduced motion play moves one whole day a second', () => {
    for (const speed of ['fast', 'slow'] as const) {
      const c0 = run(liveClock(NOW), { type: 'play' }, { type: 'speed', speed });
      const half = ticks(c0, 30, 1 / 60, true);
      expect(half.t).toBe(c0.t);
      const one = ticks(half, 31, 1 / 60, true);
      expect(one.t).toBe(c0.t! + DAY);
      const two = ticks(one, 60, 1 / 60, true);
      expect(two.t).toBe(c0.t! + 2 * DAY);
      expect(allFinite(two)).toBe(true);
    }
  });

  it("a life sets the ruler to the coin's lifetime, plays from its launch, and ends live on the 30-day ruler", () => {
    const launchedAt = NOW - 3 * DAY;
    const c0 = run(liveClock(NOW), { type: 'speed', speed: 'slow' }, { type: 'life', companyId: 'nvidia', mint: 'm1', launchedAt });
    expect(c0).toMatchObject({ t: launchedAt, from: launchedAt, to: NOW, playing: true, speed: 'fast', life: { companyId: 'nvidia', mint: 'm1' } });
    // A coin older than the 30-day ruler: its whole life is on the ruler.
    const old = reduceClock(liveClock(NOW), { type: 'life', companyId: 'nvidia', mint: 'm2', launchedAt: NOW - 90 * DAY });
    expect(old).toMatchObject({ t: NOW - 90 * DAY, from: NOW - 90 * DAY });
    // The whole ruler plays in 12 s at the fast speed and ends live, with the life cleared.
    const end = ticks(c0, 12 * 60 + 2, 1 / 60);
    expect(end).toMatchObject({ t: null, playing: false, life: null, from: NOW - 30 * DAY, to: NOW });
    // `live` clears it too.
    expect(reduceClock(c0, { type: 'live' })).toMatchObject({ t: null, life: null, from: NOW - 30 * DAY, to: NOW });
  });

  it('a life that waits for the launch record holds at its launch until played; a pause, seek, step or stop ends the wait', () => {
    const launchedAt = NOW - 3 * DAY;
    const w = reduceClock(liveClock(NOW), { type: 'life', companyId: 'nvidia', mint: 'm1', launchedAt, wait: true });
    expect(w).toMatchObject({ t: launchedAt, from: launchedAt, playing: false, waiting: true, life: { companyId: 'nvidia', mint: 'm1' } });
    // Ticks and the data's time leave it waiting; play starts it and ends the wait.
    expect(ticks(w, 30, 1 / 60)).toEqual(w);
    expect(reduceClock(w, { type: 'now', at: NOW + 60 })).toEqual(w);
    expect(reduceClock(w, { type: 'play' })).toMatchObject({ t: launchedAt, playing: true, waiting: false });
    // The visitor's own moves end the wait, and are kept.
    expect(reduceClock(w, { type: 'pause' })).toMatchObject({ t: launchedAt, playing: false, waiting: false });
    expect(reduceClock(w, { type: 'seek', t: launchedAt + DAY })).toMatchObject({ t: launchedAt + DAY, playing: false, waiting: false });
    expect(reduceClock(w, { type: 'step', bySec: REPLAY.keyStepSec })).toMatchObject({ playing: false, waiting: false });
    expect(reduceClock(w, { type: 'live' })).toMatchObject({ t: null, life: null, waiting: false });
    // A life that need not wait does not.
    expect(reduceClock(liveClock(NOW), { type: 'life', companyId: 'nvidia', mint: 'm1', launchedAt })).toMatchObject({ playing: true, waiting: false });
  });

  it('a life shorter than an hour gets an hour of ruler; NaN seeks are ignored; stepping forward when live does nothing', () => {
    const c = reduceClock(liveClock(NOW), { type: 'life', companyId: 'nvidia', mint: 'm1', launchedAt: NOW - 60 });
    expect(c).toMatchObject({ t: NOW - REPLAY.lifeMinSec, from: NOW - REPLAY.lifeMinSec, to: NOW });
    expect(reduceClock(c, { type: 'seek', t: Number.NaN })).toEqual(c);
    expect(reduceClock(c, { type: 'seek', t: Number.POSITIVE_INFINITY })).toEqual(c);
    const live = liveClock(NOW);
    expect(reduceClock(live, { type: 'now', at: Number.NaN })).toEqual(live);
    expect(reduceClock(live, { type: 'step', bySec: REPLAY.keyStepSec })).toEqual(live);
    expect(reduceClock(live, { type: 'life', companyId: 'x', mint: 'y', launchedAt: Number.NaN })).toEqual(live);
  });

  it('stepping back from live starts from the ruler end; steps move by their size and snap to live at the end', () => {
    const back = reduceClock(liveClock(NOW), { type: 'step', bySec: -REPLAY.keyBigStepSec });
    expect(back).toMatchObject({ t: NOW - DAY, playing: false });
    expect(reduceClock(back, { type: 'step', bySec: -REPLAY.keyStepSec }).t).toBe(NOW - DAY - 3600);
    expect(reduceClock(back, { type: 'step', bySec: REPLAY.keyBigStepSec }).t).toBeNull();
  });

  it('an hour step leaves live and comes back; beside live it moves exactly an hour each way', () => {
    const back = reduceClock(liveClock(NOW), { type: 'step', bySec: -REPLAY.keyStepSec });
    expect(back).toMatchObject({ t: NOW - 3600, playing: false });
    expect(reduceClock(back, { type: 'step', bySec: REPLAY.keyStepSec })).toMatchObject({ t: null, playing: false });
    // Inside the snap zone (the last 10.8 hours) steps are not snapped.
    const near = reduceClock(back, { type: 'step', bySec: -REPLAY.keyStepSec });
    expect(near.t).toBe(NOW - 2 * 3600);
    expect(reduceClock(near, { type: 'step', bySec: REPLAY.keyStepSec }).t).toBe(NOW - 3600);
    // A one-day step from live still gives to - 1 day.
    expect(reduceClock(liveClock(NOW), { type: 'step', bySec: -REPLAY.keyBigStepSec }).t).toBe(NOW - DAY);
  });

  it('a step back past the ruler start stops at it; a step keeps playing', () => {
    const c0 = run(liveClock(NOW), { type: 'seek', t: NOW - 30 * DAY + 600 }, { type: 'play' });
    const c1 = reduceClock(c0, { type: 'step', bySec: -REPLAY.keyStepSec });
    expect(c1).toMatchObject({ t: NOW - 30 * DAY, playing: true });
  });

  it('speed and pause do only what they say', () => {
    const c0 = run(liveClock(NOW), { type: 'seek', t: NOW - 5 * DAY }, { type: 'play' });
    expect(reduceClock(c0, { type: 'speed', speed: 'slow' })).toEqual({ ...c0, speed: 'slow' });
    expect(reduceClock(c0, { type: 'pause' })).toEqual({ ...c0, playing: false });
    expect(reduceClock(c0, { type: 'play' })).toEqual(c0);
  });
});
