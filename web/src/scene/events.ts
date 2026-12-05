// From the arrivals feed's list to the things the sky shows happening (visual direction 5.5, 5.8; design 5): each
// arrival seen for the first time while the page is open becomes one event. Pure: the list and the time come in.
import { FACTORIES, type ArrivalEvent } from '@solarsystem/shared';
import { SCENE } from './legend.js';
import type { SceneEvent } from './types.js';

const FACTORY_DEX: ReadonlySet<string> = new Set(FACTORIES.map((f) => f.dex));

/** One arrival, as the feed tells them apart: kind, mint, company and time. */
const keyOf = (e: ArrivalEvent): string => JSON.stringify([e.kind, e.mint, e.companyId, e.at]);

const newestFirst = (a: ArrivalEvent, b: ArrivalEvent): number => b.at - a.at || (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0);

const FRESH_SEC = SCENE.freshHours * 3600;

/**
 * Watches the arrivals list. The first list it is given is what was there before: it gives nothing. After that, each
 * call gives one event for every arrival that was not in the list before it, newest first, so long as that list was
 * seen no more than `arrivalGapSec` earlier on the data's own clock (`nowSec`). After a longer gap (a hidden spell,
 * a stalled feed) the list counts as a first list again: it gives nothing and becomes what was there before. A launch
 * is shown only while it is still fresh (less than `freshHours` old at `nowSec`), so one published late still flies;
 * promotions, demotions and new planets need only the gap rule. A list that has not changed gives nothing. Of the
 * launches of one call, the newest `maxFlights` from a factory may fly; the rest land with the ring alone. It
 * remembers only the arrivals of the last list (the list is bounded), so its memory never grows.
 */
export function createArrivalWatcher(): (events: ReadonlyArray<ArrivalEvent>, nowSec: number) => SceneEvent[] {
  let seen: Set<string> | null = null;
  let seenSec = Number.NaN;
  return (events, nowSec) => {
    const keys = new Set(events.map(keyOf));
    const before = seen;
    const gap = nowSec - seenSec;
    seen = keys;
    seenSec = nowSec;
    if (before === null || !(gap >= 0 && gap <= SCENE.arrivalGapSec)) return [];
    const fresh = new Map<string, ArrivalEvent>();
    for (const e of events) {
      const k = keyOf(e);
      if (before.has(k) || fresh.has(k)) continue;
      if (e.kind === 'launch' && !(Number.isFinite(e.at) && nowSec - e.at < FRESH_SEC)) continue;
      fresh.set(k, e);
    }
    let flights = 0;
    const out: SceneEvent[] = [];
    for (const e of [...fresh.values()].sort(newestFirst)) {
      if (e.kind === 'launch') {
        const factory = e.originDex !== null && FACTORY_DEX.has(e.originDex) ? e.originDex : null;
        const flight = factory !== null && flights < SCENE.maxFlights;
        if (flight) flights += 1;
        out.push({ kind: 'launch', companyId: e.companyId, mint: e.mint, factory, flight });
      } else if (e.kind === 'promoted' || e.kind === 'demoted') {
        out.push({ kind: e.kind, companyId: e.companyId, mint: e.mint });
      } else if (e.kind === 'star_to_planet') {
        out.push({ kind: 'newPlanet', companyId: e.companyId });
      }
    }
    return out;
  };
}
