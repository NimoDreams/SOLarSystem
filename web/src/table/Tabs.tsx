import { useRef, type KeyboardEvent } from 'react';
import type { Tab } from '../state/url.js';

export const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'planets', label: 'Planets' },
  { id: 'moons', label: 'Moons' },
  { id: 'asteroids', label: 'Asteroids' },
  { id: 'stars', label: 'Stars' },
];

export const tabId = (t: Tab): string => `tab-${t}`;
export const PANEL_ID = 'table-panel';

/** The four tab names; arrow keys move between them. */
export function Tabs({ active, onSelect }: { active: Tab; onSelect: (t: Tab) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === active);
    const next = TABS[(i + step + TABS.length) % TABS.length]!;
    onSelect(next.id);
    list.current?.querySelector<HTMLElement>(`#${tabId(next.id)}`)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label="Tables" ref={list} onKeyDown={onKeyDown}>
      {TABS.map((t) => (
        <button
          key={t.id}
          id={tabId(t.id)}
          type="button"
          role="tab"
          className="tab"
          aria-selected={t.id === active}
          aria-controls={PANEL_ID}
          tabIndex={t.id === active ? 0 : -1}
          onClick={() => onSelect(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
