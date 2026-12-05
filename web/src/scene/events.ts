// From the arrivals feed's list to the things the sky shows happening (visual direction 5.5, 5.8; design 5): each
// arrival seen for the first time while the page is open becomes one event. Pure: the list and the time come in.
import { FACTORIES, type ArrivalEvent } from '@solarsystem/shared';
import { SCENE } from './legend.js';
import type { SceneEvent } from './types.js';

const FACTORY_DEX: ReadonlySet<string> = new Set(FACTORIES.map((f) => f.dex));

/** One arrival, as the feed tells them apart: kind, mint, company and time. */
const keyOf = (e: ArrivalEvent): string => JSON.stringify([e.kind, e.mint, e.companyId, e.at]);

const newestFirst = (a: ArrivalEvent, b: ArrivalEvent): number => b.at - a.at || (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0);

/**
 * Watches the arrivals list. The first list it is given is what was there before: it gives nothing. After that, each
 * call gives one event for every arrival it has not seen, no older than `launchMaxAgeSec` at `nowSec` (the data's
 * own time), newest first; a list that has not changed gives nothing. Of the launches of one call, the newest
 * `maxFlights` from a factory may fly; the rest land with the ring alone. It remembers only the arrivals of the last
 * list (the list is bounded), so its memory never grows.
 */
export function createArrivalWatcher(): (events: ReadonlyArray<ArrivalEvent>, nowSec: number) => SceneEvent[] {
  let seen: Set<string> | null = null;
  return (events, nowSec) => {
    const keys = new Set(events.map(keyOf));
    const before = seen;
    seen = keys;
    if (before === null) return [];
    const fresh = new Map<string, ArrivalEvent>();
    for (const e of events) {
      const k = keyOf(e);
      if (before.has(k) || fresh.has(k)) continue;
      if (!Number.isFinite(e.at) || !(nowSec - e.at <= SCENE.launchMaxAgeSec)) continue;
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
