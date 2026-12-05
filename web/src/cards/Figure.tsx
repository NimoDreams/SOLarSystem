// A number with its label, whose source and age open on hover, focus or tap.
import { useId, useRef, type FocusEvent, type MouseEvent } from 'react';
import { age, when } from '../format.js';
import { useNow } from '../state/now.js';
import { useDisclosure } from './disclosure.js';
import { disclosureButton, Popover } from './Popover.js';

/** Where the figures come from: the only sources a Figure names. */
export const SOURCE = {
  pools: 'CoinGecko on-chain pools',
  tokenData: 'CoinGecko on-chain token data',
  tokenInfo: 'CoinGecko token info',
  markets: 'CoinGecko RWA markets (all chains)',
  recorded: 'Recorded by SOLarSystem',
} as const;

/** What the popover says: the source, then the time and age, or that the time is not recorded, then the note. */
export function sourceLine(source: string, at: number | null, now: number, note?: string): string {
  const time = at === null ? 'Time not recorded.' : `As of ${when(at)}, ${age(at, now)} ago.`;
  return `Source: ${source}. ${time}${note ? ` ${note}` : ''}`;
}

export function Figure(p: { label: string; value: string; source: string; at: number | null; note?: string }) {
  const id = useId();
  const d = useDisclosure(id);
  const now = useNow();
  // How it was opened: a hover or a focus closes with the pointer or the focus; a tap or a click pins it.
  const how = useRef<'hover' | 'focus' | 'pinned' | null>(null);
  const button = disclosureButton(id, d);

  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    if (d.open && how.current === 'pinned') {
      d.hide();
      how.current = null;
      return;
    }
    d.show();
    how.current = 'pinned';
  };
  const openBy = (kind: 'hover' | 'focus') => (): void => {
    if (d.open) return;
    d.show();
    how.current = kind;
  };
  const closeBy = (kind: 'hover' | 'focus') => (e?: FocusEvent): void => {
    if (how.current !== kind) return;
    const next = e?.relatedTarget;
    if (next instanceof Element && next.closest('[data-disclosure]')?.getAttribute('data-disclosure') === id) return;
    d.hide();
    how.current = null;
  };

  return (
    <div className="figure">
      <span className="figure-label" id={`${id}-label`}>
        {p.label}
      </span>
      <button
        {...button}
        id={`${id}-value`}
        className="figure-value"
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={onClick}
        onMouseEnter={openBy('hover')}
        onMouseLeave={() => closeBy('hover')()}
        onFocus={openBy('focus')}
        onBlur={closeBy('focus')}
      >
        {p.value}
      </button>
      <Popover id={id} open={d.open} hide={d.hide}>
        {sourceLine(p.source, p.at, now, p.note)}
      </Popover>
    </div>
  );
}
