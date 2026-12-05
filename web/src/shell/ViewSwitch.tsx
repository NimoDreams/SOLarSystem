// The view switch (visual direction 7.1): "Sky" and "Tables" at the top centre, the active one filled with ink.
import type { JSX } from 'react';
import type { Mode } from '../state/url.js';
import { useView } from '../state/useView.js';
import './shell.css';

/** The id of the "Tables" segment: the focus goes back to it when the drawer closes from inside. */
export const TABLES_SWITCH_ID = 'view-switch-tables';

const SEGMENTS: ReadonlyArray<{ mode: Mode; label: string; id?: string }> = [
  { mode: 'sky', label: 'Sky' },
  { mode: 'tables', label: 'Tables', id: TABLES_SWITCH_ID },
];

export function ViewSwitch(): JSX.Element {
  const { view, set } = useView();
  return (
    <div className="view-switch" role="group" aria-label="View">
      {SEGMENTS.map((s) => (
        <button key={s.mode} id={s.id} type="button" className="view-switch-segment" aria-pressed={view.mode === s.mode} onClick={() => set({ mode: s.mode })}>
          {s.label}
        </button>
      ))}
    </div>
  );
}
