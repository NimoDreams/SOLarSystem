// The page's one replay history, shared by the scrubber's bars and the replayed sky. It is built again only when the
// tables' version, the state file or the fade rule changes, never per component and never per poll: building it scans
// every memecoin. Lives in the sky's chunk with history.ts.
import { useData, useStore, type Store } from '../data/store.js';
import { buildHistory, type History } from './history.js';

/** The history held for each data store (the page has one), with what it was built from. */
const held = new WeakMap<Store, { key: string; history: History }>();

/** The history for the loaded tables and state file, or null until the tables are loaded. */
export function useReplayHistory(): History | null {
  const store = useStore();
  const { tablesAsOf, coins, replay, rules } = useData();
  if (tablesAsOf === null) return null;
  const state = replay.state;
  const fadeAfterDays = rules.fadeAfterDays.value;
  const key = `${tablesAsOf}|${state?.builtAt ?? 'none'}|${fadeAfterDays}`;
  const got = held.get(store);
  if (got?.key === key) return got.history;
  const history = buildHistory({ coins, state, fadeAfterDays });
  held.set(store, { key, history });
  return history;
}
