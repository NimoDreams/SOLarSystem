// The one open popover of the page (a figure's source, a tier's reason, an event's reason). Opening one closes
// any other. A popover opened by hover is "loose": anything replaces it, and leaving closes it. One opened by a
// click, a tap or the keyboard is "pinned": only another pinned open, Esc or a press outside closes it.
// The button and the popover of a disclosure carry `data-disclosure="<id>"`, so a press on anything else closes it.
import { useCallback, useEffect, useSyncExternalStore } from 'react';

export type DisclosureState = 'closed' | 'loose' | 'pinned';

let openId: string | null = null;
let pinned = false;
const listeners = new Set<() => void>();

function onPointerDown(e: Event): void {
  if (openId === null) return;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest('[data-disclosure]')?.getAttribute('data-disclosure') === openId) return;
  setOpen(null, false);
}

function setOpen(id: string | null, pin: boolean): void {
  if (id === openId && pin === pinned) return;
  const wasOpen = openId !== null;
  openId = id;
  pinned = id !== null && pin;
  if (typeof document !== 'undefined') {
    if (id !== null && !wasOpen) document.addEventListener('pointerdown', onPointerDown, true);
    if (id === null && wasOpen) document.removeEventListener('pointerdown', onPointerDown, true);
  }
  for (const l of [...listeners]) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

const stateOf = (id: string): DisclosureState => (openId !== id ? 'closed' : pinned ? 'pinned' : 'loose');

/** Closes the open popover, if any; true when one was open (Esc closes it before anything else). */
export function closeOpenDisclosure(): boolean {
  if (openId === null) return false;
  setOpen(null, false);
  return true;
}

export interface Disclosure {
  open: boolean;
  state: DisclosureState;
  /** Opens it pinned: a click, a tap or the keyboard. */
  show(): void;
  /** Opens it loose, unless another popover is pinned open. */
  hover(): void;
  /** Closes it if it is loose (the pointer left). */
  unhover(): void;
  hide(): void;
  toggle(): void;
}

/** The state of the disclosure `id`. A component re-renders only when its own disclosure changes. */
export function useDisclosure(id: string): Disclosure {
  const snapshot = useCallback(() => stateOf(id), [id]);
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);
  const show = useCallback(() => setOpen(id, true), [id]);
  const hover = useCallback(() => {
    if (openId === null || !pinned) setOpen(id, openId === id && pinned);
  }, [id]);
  const unhover = useCallback(() => {
    if (openId === id && !pinned) setOpen(null, false);
  }, [id]);
  const hide = useCallback(() => {
    if (openId === id) setOpen(null, false);
  }, [id]);
  const toggle = useCallback(() => setOpen(openId === id && pinned ? null : id, true), [id]);
  // A popover whose owner leaves the page closes with it, so Esc and the page listener never serve a ghost.
  useEffect(
    () => () => {
      if (openId === id) setOpen(null, false);
    },
    [id],
  );
  return { open: state !== 'closed', state, show, hover, unhover, hide, toggle };
}
