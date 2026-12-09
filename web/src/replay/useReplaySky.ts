// What the sky draws: today's data while live, the replayed moment while replaying (plan 5, calls 3, 6 and 8), and the
// things to play since the last step. Planets, their places and the re-rank beat stay today's: only each planet's
// bodies and the moons follow the replay time (the scene controller's holdPlaces keeps the places while replaying). Lives in the sky's chunk with history.ts.
import { useEffect, useMemo, useRef } from 'react';
import type { CoinView, CompanyView } from '../data/merge.js';
import type { SceneEvent } from '../scene/types.js';
import { useMediaQuery } from '../state/media.js';
import { companiesAt, launchesBetween, moonRowsAt, tierChangesBetween } from './history.js';
import { useReplaySkyTime } from './store.js';
import { useReplayHistory } from './useHistory.js';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const NONE: ReadonlyArray<SceneEvent> = [];

/** The coin an event is about, as `mint|company`; null for an event about a whole company. */
const coinOf = (e: SceneEvent): string | null => ('mint' in e ? `${e.mint}|${e.companyId}` : null);

/**
 * What the sky should draw: today's data when live, the replayed moment otherwise; and the events to play since the
 * last step. `events` is empty unless the step came from play or from a one-hour key step forward.
 */
export function useReplaySky(i: { companies: ReadonlyArray<CompanyView>; moons: ReadonlyArray<CoinView>; nowSec: number | null }): {
  companies: ReadonlyArray<CompanyView>;
  moons: ReadonlyArray<CoinView>;
  nowSec: number | null;
  replaying: boolean;
  events: ReadonlyArray<SceneEvent>;
} {
  const sky = useReplaySkyTime();
  const history = useReplayHistory();
  const reduced = useMediaQuery(REDUCED_MOTION, false);
  // Before the launch record is loaded nothing is replayed: the sky stays today's.
  const t = history === null ? null : sky.t;

  const companies = useMemo(() => (t === null || history === null ? i.companies : companiesAt(i.companies, history, t)), [t, history, i.companies]);
  const moons = useMemo(() => (t === null || history === null ? i.moons : moonRowsAt(history, t)), [t, history, i.moons]);

  // The sky time of the last step committed: what a played step plays from. Read in render, written after commit,
  // so a render run twice (StrictMode) sees the same one.
  const before = useRef<number | null>(null);
  const events = useMemo((): ReadonlyArray<SceneEvent> => {
    const prev = before.current;
    if (t === null || history === null || prev === null || !(t > prev)) return NONE;
    if (sky.cause !== 'play' && sky.cause !== 'keyStep') return NONE;
    const found = [...launchesBetween(history, prev, t, { flights: !reduced }), ...tierChangesBetween(history, prev, t)];
    if (found.length === 0) return NONE;
    // The sky never rings or flies a coin it does not draw at `t` (one launched and faded within the step).
    const about = new Set(found.map((e) => e.companyId));
    const drawn = new Set<string>();
    for (const c of companies) if (about.has(c.id)) for (const b of c.planet?.bodies ?? []) drawn.add(`${b[0]}|${c.id}`);
    const shown = found.filter((e) => {
      const k = coinOf(e);
      return k === null || drawn.has(k);
    });
    return shown.length === 0 ? NONE : shown;
    // `sky` names the step: a new one, even at the same time, is another step. `companies` follows `t` and `history`.
  }, [sky, t, history, reduced, companies]);
  useEffect(() => {
    before.current = t;
  }, [t]);

  return { companies, moons, nowSec: t ?? i.nowSec, replaying: t !== null, events };
}
