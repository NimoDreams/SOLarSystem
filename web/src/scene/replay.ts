// The replay switch, for looking at events in `vite dev` only. `/?replaySample=1` replays the sample's own launches,
// one every few seconds, each re-timed to the moment it is replayed: the first of each launchpad first, then the rest,
// newest first. `=burst` replays the newest BURST of them at once, again and again. `=glide` replays them one by one
// and turns the heat ranks by one every few seconds, with a short beat, so planets glide. In every mode the sample's
// hottest planet is drawn surging (a fresh capture has none) and the page says so. Nothing is invented: every launch
// is a real one from the sample. Every use is behind `import.meta.env.DEV`, so a production build leaves this file out.
import type { ArrivalEvent } from '@solarsystem/shared';
import type { CompanyView } from '../data/merge.js';

export type ReplayMode = 'one' | 'burst' | 'glide';

/** Seconds between replayed launches, and between bursts. */
export const REPLAY_EVERY_SEC = 3;
export const BURST_EVERY_SEC = 12;
/** How many launches a burst replays at once. */
export const BURST = 40;
/** In `glide` mode: the beat, and how often the ranks turn. */
export const GLIDE_BEAT_SEC = 4;
export const TURN_EVERY_SEC = 10;

/** The mode `?replaySample=` asks for, or null when it asks for none. */
export function replayMode(search: string): ReplayMode | null {
  const raw = new URLSearchParams(search).get('replaySample');
  if (raw === '1') return 'one';
  if (raw === 'burst' || raw === 'glide') return raw;
  return null;
}

/** The line under the compass that says what is being shown. */
export function replayLabel(mode: ReplayMode): string {
  const what = mode === 'burst' ? `Sample launches replayed, ${BURST} at once` : 'Sample launches replayed';
  const turns = mode === 'glide' ? `; heat ranks turned by one every ${TURN_EVERY_SEC} seconds` : '';
  return `${what}; the hottest planet drawn surging${turns} (development only)`;
}

/** The sample's launches in the order they are replayed: the newest of each launchpad first, then the rest, newest first. */
export function replayOrder(events: ReadonlyArray<ArrivalEvent>): ArrivalEvent[] {
  const launches = events.filter((e) => e.kind === 'launch').sort((a, b) => b.at - a.at);
  const first = new Map<string, ArrivalEvent>();
  for (const e of launches) if (!first.has(e.originDex ?? '')) first.set(e.originDex ?? '', e);
  const lead = new Set(first.values());
  return [...lead, ...launches.filter((e) => !lead.has(e))];
}

/** A real launch, re-timed to when it is replayed. */
export const retime = (e: ArrivalEvent, at: number): ArrivalEvent => ({ ...e, at });

/** The company the sample ranks hottest, or null. */
export const hottestOf = (companies: ReadonlyArray<CompanyView>): string | null => companies.find((c) => c.heatRank === 1)?.id ?? null;

/** The companies with that one drawn surging, and the heat ranks turned by `turns` (the last becomes the first). */
export function replayCompanies(companies: ReadonlyArray<CompanyView>, surging: string | null, turns: number): CompanyView[] {
  const ranked = companies.filter((c) => c.heatRank !== null).length;
  return companies.map((c) => {
    const heatRank = c.heatRank === null || ranked === 0 ? c.heatRank : ((c.heatRank - 1 + turns) % ranked) + 1;
    return c.id === surging || heatRank !== c.heatRank ? { ...c, heatRank, surging: c.surging || c.id === surging } : c;
  });
}
