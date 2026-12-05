import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react';

/** How often the page's clock moves: ages are shown to the minute. */
const TICK_MS = 30_000;

const seconds = (): number => Math.floor(Date.now() / 1000);

// A fixed time for tests; null in the page, where the clock ticks.
const FixedNow = createContext<number | null>(null);

/** Holds the time still for everything below it (tests). */
export function NowProvider({ value, children }: { value: number; children?: ReactNode }) {
  return createElement(FixedNow.Provider, { value }, children);
}

/** The current time in Unix seconds, the one clock components read; it moves every 30 seconds. */
export function useNow(): number {
  const fixed = useContext(FixedNow);
  const [now, setNow] = useState(seconds);
  useEffect(() => {
    if (fixed !== null) return;
    const id = setInterval(() => setNow(seconds()), TICK_MS);
    return () => clearInterval(id);
  }, [fixed]);
  return fixed ?? now;
}
