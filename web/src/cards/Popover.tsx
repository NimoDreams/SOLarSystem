// The revealed part of a disclosure, placed beside its button. It is rendered into document.body, so no
// ancestor (a scrolling panel, a table cell, a transformed card) can clip it or become the box its fixed
// position is measured from; its place is the one computed geometry here. In the React tree it stays with its
// button, so its clicks and keys still stop before a table row around it.
import { useLayoutEffect, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { disclosureState } from './disclosure.js';
import './cards.css';

const GAP = 6;
const MARGIN = 8;

/**
 * Where the popover goes, in viewport pixels: under its button, or over it when there is no room below; with
 * room for neither, as near under it as fits. Clamped inside the viewport on both axes, MARGIN from each edge;
 * a box larger than the viewport less the margins sits at the top or left margin.
 */
export function place(
  button: { top: number; bottom: number; left: number },
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
): { top: number; left: number } {
  // Between the margins when the box fits; at the first margin when it does not.
  const clamp = (v: number, max: number): number => Math.max(MARGIN, Math.min(v, max));
  const left = clamp(button.left, viewportWidth - width - MARGIN);
  const below = button.bottom + GAP;
  const above = button.top - GAP - height;
  // A button scrolled out of view still gets a box on screen: whichever side is chosen, it is clamped.
  const top = clamp(below + height <= viewportHeight - MARGIN || above < MARGIN ? below : above, viewportHeight - height - MARGIN);
  return { top: Math.round(top), left: Math.round(left) };
}

/** What can take the focus inside a popover, in order. */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const focusables = (pop: HTMLElement | null): HTMLElement[] => (pop === null ? [] : [...pop.querySelectorAll<HTMLElement>(FOCUSABLE)]);
const buttonOf = (id: string): HTMLElement | null => {
  const b = document.querySelector(`button[data-disclosure="${id}"]`);
  return b instanceof HTMLElement ? b : null;
};

/** Clicks and keys inside a disclosure never reach a table row around it. */
const keep = (e: MouseEvent | KeyboardEvent): void => e.stopPropagation();

/**
 * Props for the button that opens a disclosure: its state, what it controls, and the keys it answers. The
 * popover sits at the end of the page, so Tab from the open button moves into it, as if it followed the button.
 */
export function disclosureButton(id: string, d: { open: boolean; hide(): void }) {
  return {
    type: 'button' as const,
    id: `${id}-button`,
    'aria-expanded': d.open,
    'aria-controls': id,
    'data-disclosure': id,
    onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
      if (e.key === 'Escape' && d.open) {
        d.hide();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Tab' && !e.shiftKey && d.open) {
        const first = focusables(document.getElementById(id))[0];
        if (first !== undefined) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
    },
  };
}

/** `labelledBy`: the ids that name the popover; by default its button (disclosureButton gives it its id). */
export function Popover(p: { id: string; open: boolean; hide(): void; labelledBy?: string; children: ReactNode }) {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  const { id, open } = p;

  useLayoutEffect(() => {
    if (!open) return;
    const pop = document.getElementById(id);
    const button = buttonOf(id);
    if (!(pop instanceof HTMLElement) || button === null) return;
    const update = (): void => setStyle(place(button.getBoundingClientRect(), pop.offsetWidth, pop.offsetHeight, window.innerWidth, window.innerHeight));
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      // The next opening measures the box unplaced, as the first did.
      setStyle(undefined);
    };
  }, [id, open]);

  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>): void => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      p.hide();
      buttonOf(id)?.focus();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = focusables(document.getElementById(id));
    const button = buttonOf(id);
    if (button === null || items.length === 0) return;
    if (e.shiftKey && e.target === items[0]) {
      // Back from the first item: to the button, which comes before the popover.
      e.preventDefault();
      button.focus();
    } else if (!e.shiftKey && e.target === items[items.length - 1]) {
      // On from the last item: whatever follows the button. The focus goes back to the button and the browser
      // carries on from there. A popover opened by hover closes; a pinned one stays.
      if (disclosureState(id) !== 'pinned') p.hide();
      button.focus();
    }
  };

  // Only while open: a closed disclosure adds nothing to the body (the windowed table and the feed mount many).
  // Its button's aria-controls then names an id that is absent, which is allowed while it is collapsed.
  if (!open) return null;
  return createPortal(
    // A span, as it always was; cards.css makes it a block.
    <span
      id={id}
      role="group"
      aria-labelledby={p.labelledBy ?? `${id}-button`}
      className="popover"
      data-disclosure={id}
      style={style}
      onClick={keep}
      onKeyDown={onKeyDown}
    >
      {p.children}
    </span>,
    document.body,
  );
}
