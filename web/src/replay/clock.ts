// The replay clock: live, or replaying a moment of the ruler, paused or playing. A pure reducer: the data's time
// and the wall clock come in as actions, so the same actions always give the same clock.
import { REPLAY } from './config.js';

const DAY = 86400;
const RULER_SEC = REPLAY.rulerDays * DAY;

export type Speed = 'fast' | 'slow';

export interface ReplayClock {
  /** null: live. */
  t: number | null;
  playing: boolean;
  speed: Speed;
  /** The ruler: `to` is the data's time when replay began (or now, while live). */
  from: number;
  to: number;
  /** Set while one coin's life is on the ruler. */
  life: { companyId: string; mint: string } | null;
  /**
   * A life started before the launch record was in: held at its launch, not playing, until the scrubber plays it
   * when the record arrives. Any move of the visitor's (pause, seek, step, play, live) ends the wait.
   */
  waiting: boolean;
  /** Under reduced motion: seconds of play not yet spent on a whole day. */
  heldSec: number;
}

export type ClockAction =
  | { type: 'now'; at: number } // the data's time moved on
  | { type: 'seek'; t: number }
  | { type: 'step'; bySec: number } // arrow keys
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'live' }
  | { type: 'speed'; speed: Speed }
  | { type: 'tick'; dtSec: number; reducedMotion: boolean }
  /** `wait`: the launch record is not in yet; the life holds at its launch until played. */
  | { type: 'life'; companyId: string; mint: string; launchedAt: number; wait?: boolean };

const fin = Number.isFinite;

/** The live clock at the data's time `nowSec`, on the 30-day ruler. */
export function liveClock(nowSec: number): ReplayClock {
  return { t: null, playing: false, speed: 'fast', from: nowSec - RULER_SEC, to: nowSec, life: null, heldSec: 0, waiting: false };
}

/** Back to live: the ruler keeps its end and is 30 days long again; the next `now` moves it on. */
const toLive = (c: ReplayClock): ReplayClock => ({ ...liveClock(c.to), speed: c.speed });

/** `t` clamped to the ruler, or live at or past the snap point. Playing is kept. */
function seek(c: ReplayClock, t: number): ReplayClock {
  if (!fin(t)) return c;
  if (t >= c.to - REPLAY.snapShare * (c.to - c.from)) return toLive(c);
  return { ...c, t: Math.max(c.from, t), heldSec: 0, waiting: false };
}

/** Moves a playing replay on by `sec` of data; reaching the ruler's end is live. */
function advance(c: ReplayClock, sec: number): ReplayClock {
  const t = (c.t as number) + sec;
  return t >= c.to ? toLive(c) : { ...c, t };
}

export function reduceClock(c: ReplayClock, a: ClockAction): ReplayClock {
  switch (a.type) {
    case 'now':
      // While replaying the ruler is frozen under the pointer (Review Focus 6).
      if (c.t !== null || !fin(a.at)) return c;
      return { ...liveClock(a.at), speed: c.speed };
    case 'seek':
      return seek(c, a.t);
    case 'step': {
      // Exactly `bySec`, with no snap zone (that belongs to the pointer's seek): an hour's step beside live moves
      // an hour. Clamped at the ruler's start; reaching its end is live.
      if (!fin(a.bySec) || (c.t === null && a.bySec >= 0)) return c;
      const t = (c.t ?? c.to) + a.bySec;
      return t >= c.to ? toLive(c) : { ...c, t: Math.max(c.from, t), heldSec: 0, waiting: false };
    }
    case 'play':
      if (c.t === null) return { ...c, t: c.from, playing: true, heldSec: 0, waiting: false };
      return c.playing ? c : { ...c, playing: true, waiting: false };
    case 'pause':
      return c.playing || c.waiting ? { ...c, playing: false, waiting: false } : c;
    case 'live':
      return toLive(c);
    case 'speed':
      return c.speed === a.speed ? c : { ...c, speed: a.speed };
    case 'tick': {
      if (!c.playing || c.t === null || !(fin(a.dtSec) && a.dtSec > 0)) return c;
      // After a hidden spell or a sleep, one tick adds at most a quarter second of play (Review Focus 5).
      const dt = Math.min(a.dtSec, REPLAY.maxTickSec);
      if (a.reducedMotion) {
        const held = c.heldSec + dt;
        const days = Math.floor(held);
        if (days === 0) return { ...c, heldSec: held };
        return advance({ ...c, heldSec: held - days }, days * DAY);
      }
      return advance(c, c.speed === 'fast' ? (dt * (c.to - c.from)) / REPLAY.playSec : dt * REPLAY.slowRate);
    }
    case 'life': {
      if (!fin(a.launchedAt)) return c;
      const from = Math.min(a.launchedAt, c.to - REPLAY.lifeMinSec);
      const wait = a.wait === true;
      return { ...c, t: from, from, playing: !wait, waiting: wait, speed: 'fast', life: { companyId: a.companyId, mint: a.mint }, heldSec: 0 };
    }
  }
}
