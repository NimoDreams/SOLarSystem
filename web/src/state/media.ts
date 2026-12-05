import { useSyncExternalStore } from 'react';

/** The page is at least this wide: the feed is a column beside the tables. */
export const WIDE = '(min-width: 1200px)';
/** The page is narrower than this: an open panel covers the tables. */
export const NARROW = '(max-width: 899.98px)';

// Always called through the window, never stored unbound: a browser refuses matchMedia without its `this`.
const query = (q: string): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(q) : null);

/** True while the media query matches; `fallback` where it cannot be asked (no layout, as in tests). */
export function useMediaQuery(q: string, fallback: boolean): boolean {
  return useSyncExternalStore(
    (fn) => {
      const m = query(q);
      if (m === null) return () => {};
      m.addEventListener('change', fn);
      return () => m.removeEventListener('change', fn);
    },
    () => query(q)?.matches ?? fallback,
    () => fallback,
  );
}
