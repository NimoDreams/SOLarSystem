// The one open popover of the page (a figure's source, a tier's reason, an event's reason). Opening one closes
// any other. The button and the popover of a disclosure carry `data-disclosure="<id>"`, so a pointer press on
// anything else closes it.
import { useCallback, useSyncExternalStore } from 'react';

let openId: string | null = null;
const listeners = new Set<() => void>();

function onPointerDown(e: Event): void {
  if (openId === null) return;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest('[data-disclosure]')?.getAttribute('data-disclosure') === openId) return;
  setOpen(null);
}

function setOpen(id: string | null): void {
  if (id === openId) return;
  const wasOpen = openId !== null;
  openId = id;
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

const snapshot = (): string | null => openId;

/** Closes the open popover, if any; true when one was open (Esc closes it before anything else). */
export function closeOpenDisclosure(): boolean {
  if (openId === null) return false;
  setOpen(null);
  return true;
}

/** Whether the disclosure `id` is the open one, and how to open or close it. */
export function useDisclosure(id: string): { open: boolean; show(): void; hide(): void; toggle(): void } {
  const open = useSyncExternalStore(subscribe, snapshot, snapshot) === id;
  const show = useCallback(() => setOpen(id), [id]);
  const hide = useCallback(() => {
    if (openId === id) setOpen(null);
  }, [id]);
  const toggle = useCallback(() => setOpen(openId === id ? null : id), [id]);
  return { open, show, hide, toggle };
}
