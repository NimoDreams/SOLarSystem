// The revealed part of a disclosure: a real element in the document, placed beside its button. It is fixed to
// the viewport so a table cell or a scrolling panel never clips it; its place is the one computed geometry here.
import { useLayoutEffect, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import './cards.css';

const GAP = 6;
const MARGIN = 8;

/** Where the popover goes: under its button, or over it when there is no room below; never past the sides. */
function place(button: HTMLElement, pop: HTMLElement): CSSProperties {
  const b = button.getBoundingClientRect();
  const width = pop.offsetWidth;
  const height = pop.offsetHeight;
  const left = Math.max(MARGIN, Math.min(b.left, window.innerWidth - width - MARGIN));
  const below = b.bottom + GAP;
  const top = below + height > window.innerHeight - MARGIN && b.top - GAP - height >= MARGIN ? b.top - GAP - height : below;
  return { top: Math.round(top), left: Math.round(left) };
}

/** Clicks and keys inside a disclosure never reach a table row around it. */
const keep = (e: MouseEvent | KeyboardEvent): void => e.stopPropagation();

/** Props for the button that opens a disclosure: its state, what it controls, and the keys it answers. */
export function disclosureButton(id: string, d: { open: boolean; hide(): void }) {
  return {
    type: 'button' as const,
    'aria-expanded': d.open,
    'aria-controls': id,
    'data-disclosure': id,
    onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
      if (e.key === 'Escape' && d.open) {
        d.hide();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
    },
  };
}

export function Popover(p: { id: string; open: boolean; hide(): void; children: ReactNode }) {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  const { id, open } = p;

  useLayoutEffect(() => {
    if (!open) return;
    const pop = document.getElementById(id);
    const button = document.querySelector(`button[data-disclosure="${id}"]`);
    if (!(pop instanceof HTMLElement) || !(button instanceof HTMLElement)) return;
    const update = (): void => setStyle(place(button, pop));
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [id, open]);

  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>): void => {
    e.stopPropagation();
    if (e.key !== 'Escape') return;
    p.hide();
    const button = document.querySelector(`button[data-disclosure="${id}"]`);
    if (button instanceof HTMLElement) button.focus();
  };

  return (
    // A span, so a popover may sit inside a line of text; cards.css makes it a block.
    <span id={id} className="popover" data-disclosure={id} hidden={!open} style={open ? style : undefined} onClick={keep} onKeyDown={onKeyDown}>
      {p.children}
    </span>
  );
}
