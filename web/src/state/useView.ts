import { useSyncExternalStore } from 'react';
import { DEFAULT_VIEW, parseView, toSearch, type View } from './url.js';

// One store for the whole page, so every component that calls useView sees the same view.
// The URL is the state: the snapshot is parsed from location.search and cached by that string.
let cachedSearch: string | null = null;
let cachedView: View = DEFAULT_VIEW;
// The view's query string when the browser refused to write it to the URL (browsers throttle or throw after
// many history calls); null while the URL holds the view. The next successful write or Back clears it.
let unwritten: string | null = null;
const listeners = new Set<() => void>();

// Counts moves to another place in the page: each pushed entry, and each Back or Forward. Writes that replace
// the entry (the filters) leave it alone, so a filter can tell its own writes from a move elsewhere.
let place = 0;

/** Changes whenever the page moves to another place (a push, Back or Forward); not on a replaced entry. */
export function viewPlace(): number {
  return place;
}

function getSnapshot(): View {
  const search = unwritten ?? window.location.search;
  if (search !== cachedSearch) {
    cachedSearch = search;
    cachedView = parseView(search);
  }
  return cachedView;
}

const getServerSnapshot = (): View => DEFAULT_VIEW;

function notify(): void {
  for (const l of [...listeners]) l();
}

/** Back and Forward: the URL the browser now holds is the view again. */
function popped(): void {
  unwritten = null;
  place += 1;
  notify();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('popstate', popped);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('popstate', popped);
  };
}

// Fields that belong to a tab: selecting another tab starts them afresh.
const TAB_BOUND = {
  sort: null,
  q: '',
  planet: null,
  tiers: null,
  origin: null,
  ageMinDays: null,
  ageMaxDays: null,
  minLiquidityUsd: null,
} satisfies Partial<View>;

// A change to one of these is a new place in the page, so it pushes a history entry.
const PUSHING: readonly (keyof View)[] = ['mode', 'tab', 'company', 'coin', 'constellation', 'launchpad', 'how'];

/**
 * A launchpad, a company (with its coin) and a constellation are exclusive (round-two design, 4): opening a launchpad
 * closes the others, and opening any of them closes the launchpad.
 */
function exclusive(patch: Partial<View>): Partial<View> {
  if (typeof patch.launchpad === 'string') return { ...patch, company: null, coin: null, constellation: null };
  const opens = (['company', 'coin', 'constellation'] as const).some((k) => typeof patch[k] === 'string');
  return opens ? { ...patch, launchpad: null } : patch;
}

function set(asked: Partial<View>, o: { push?: boolean } = {}): void {
  const current = getSnapshot();
  const patch = exclusive(asked);
  const tabChanged = patch.tab !== undefined && patch.tab !== current.tab;
  // The merge goes through the serializer, so the stored URL is always a canonical one.
  const next = parseView(toSearch({ ...current, ...(tabChanged ? TAB_BOUND : {}), ...patch }));
  const search = toSearch(next);
  if (search === toSearch(current)) return;
  const push = o.push ?? PUSHING.some((k) => JSON.stringify(next[k]) !== JSON.stringify(current[k]));
  const url = window.location.pathname + search;
  if (push) place += 1;
  try {
    if (push) window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
    unwritten = null;
  } catch {
    // The view still changes; only the URL (and so a shared link or a reload) lags behind it.
    unwritten = search;
  }
  notify();
}

/** The view in the URL, shared by every caller, and a setter that merges a patch into it. */
export function useView(): { view: View; set(patch: Partial<View>, o?: { push?: boolean }): void } {
  const view = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { view, set };
}
