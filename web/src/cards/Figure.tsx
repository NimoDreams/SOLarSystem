// A number with its label, whose source and age open on hover, focus or tap.
import { useId, useRef, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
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

/** A file's time and its age: 2 Dec 14:00 UTC, 4 min ago. */
export const momentAndAge = (at: number, now: number): string => `${when(at)}, ${age(at, now)} ago`;

/** The time of a file and its age, or that the time is not recorded: said the same way wherever a source is named. */
export function asOf(at: number | null, now: number): string {
  return at === null ? 'Time not recorded.' : `As of ${momentAndAge(at, now)}.`;
}

/** What the popover says first: the source, then the time and age, or that the time is not recorded. The note follows. */
export function sourceLine(source: string, at: number | null, now: number): string {
  return `Source: ${source}. ${asOf(at, now)}`;
}

export function Figure(p: { label: string; value: ReactNode; source: string; at: number | null; note?: ReactNode }) {
  const id = useId();
  const d = useDisclosure(id);
  const now = useNow();
  // A hover opens it loose (disclosure.ts): leaving closes it, and it never replaces a pinned one. A focus or a
  // click pins it; one pinned by the focus closes when the focus leaves, one pinned by a click on a second click.
  const how = useRef<'focus' | 'click' | null>(null);
  const button = disclosureButton(id, d);

  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    if (d.state === 'pinned' && how.current === 'click') {
      d.hide();
      how.current = null;
      return;
    }
    d.show();
    how.current = 'click';
  };
  const onFocus = (): void => {
    if (d.state === 'pinned') return;
    d.show();
    how.current = 'focus';
  };
  const onBlur = (e: FocusEvent): void => {
    if (how.current !== 'focus') return;
    const next = e.relatedTarget;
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
        onMouseEnter={d.hover}
        onMouseLeave={d.unhover}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {p.value}
      </button>
      <Popover id={id} open={d.open} hide={d.hide} labelledBy={`${id}-label ${id}-value`}>
        {sourceLine(p.source, p.at, now)}
        {p.note ? <> {p.note}</> : null}
      </Popover>
    </div>
  );
}
