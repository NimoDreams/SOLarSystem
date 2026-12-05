import { useSyncExternalStore } from 'react';
import { DEFAULT_VIEW, parseView, toSearch, type View } from './url.js';

// One store for the whole page, so every component that calls useView sees the same view.
// The URL is the state: the snapshot is parsed from location.search and cached by that string.
let cachedSearch: string | null = null;
let cachedView: View = DEFAULT_VIEW;
const listeners = new Set<() => void>();

function getSnapshot(): View {
  const search = window.location.search;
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

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('popstate', notify);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('popstate', notify);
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
const PUSHING: readonly (keyof View)[] = ['tab', 'company', 'coin', 'how'];

function set(patch: Partial<View>, o: { push?: boolean } = {}): void {
  const current = getSnapshot();
  const tabChanged = patch.tab !== undefined && patch.tab !== current.tab;
  // The merge goes through the serializer, so the stored URL is always a canonical one.
  const next = parseView(toSearch({ ...current, ...(tabChanged ? TAB_BOUND : {}), ...patch }));
  const search = toSearch(next);
  if (search === toSearch(current)) return;
  const push = o.push ?? PUSHING.some((k) => JSON.stringify(next[k]) !== JSON.stringify(current[k]));
  const url = window.location.pathname + search;
  if (push) window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
  notify();
}

/** The view in the URL, shared by every caller, and a setter that merges a patch into it. */
export function useView(): { view: View; set(patch: Partial<View>, o?: { push?: boolean }): void } {
  const view = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { view, set };
}
