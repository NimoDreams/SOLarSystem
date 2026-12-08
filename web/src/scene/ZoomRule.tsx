// The zoom on a selected planet (round-two design, 5): a small ruled line at the bottom left of the sky, a tick at
// each end (the selection's own view, and `max` times it) and a marker where the view is between them.
import type { JSX } from 'react';

/** A number to one decimal place, with no trailing zero. */
const oneDecimal = (n: number): string => String(Math.round(n * 10) / 10);

export function ZoomRule(p: { extra: number; max: number }): JSX.Element {
  const max = Number.isFinite(p.max) && p.max > 1 ? p.max : 1;
  const extra = Number.isFinite(p.extra) ? Math.min(max, Math.max(1, p.extra)) : 1;
  const share = max > 1 ? (extra - 1) / (max - 1) : 0;
  return (
    <div className="zoom-rule" role="img" aria-label={`Zoom ${oneDecimal(extra)} times; from 1 to ${oneDecimal(max)}`}>
      <span className="zoom-rule-line" />
      <span className="zoom-rule-tick zoom-rule-tick-start" />
      <span className="zoom-rule-tick zoom-rule-tick-end" />
      {/* Its place along the rule, from the zoom: set through the style object. */}
      <span className="zoom-rule-marker" style={{ left: `${share * 100}%` }} />
    </div>
  );
}
