// The tables' drawer (visual direction 7.7): with `view=tables` the tables rise from the bottom over the sky and cover
// its lower two-thirds, the sky still live above. Closed, the drawer is inert: nothing in it can be reached. It stays
// mounted, so Back reopens it where it was (tab, sort, filters and scroll).
import { createContext, useContext, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { closeOpenDisclosure } from '../cards/disclosure.js';
import type { View } from '../state/url.js';
import { useView } from '../state/useView.js';
import { TABLES_SWITCH_ID } from './ViewSwitch.js';
import './shell.css';

/** A company (and its coin), or a launchpad. */
type Choice = (Pick<View, 'company'> & Partial<Pick<View, 'coin'>>) | Pick<View, 'launchpad'>;

// What a table row's choice writes besides the selection: in the drawer, the sky again, in the same history entry.
const RowChoice = createContext<Partial<View>>({});

/** What a table or feed row calls when it is chosen: selects the company (and coin) or a launchpad, and over the sky also closes the drawer. */
export function useChooseRow(): (choice: Choice) => void {
  const extra = useContext(RowChoice);
  const { set } = useView();
  return (choice) => set({ ...choice, ...extra });
}

const SKY: Partial<View> = { mode: 'sky' };

/** Around what else selects over the sky (the arrivals feed): a choice there closes the drawer too, in the same entry. */
export function ChoicesCloseDrawer({ children }: { children: ReactNode }): JSX.Element {
  return <RowChoice.Provider value={SKY}>{children}</RowChoice.Provider>;
}

export function Drawer({ open, children }: { open: boolean; children: ReactNode }): JSX.Element {
  const { set } = useView();
  // Esc inside the drawer closes it, unless a popover is open (it closes first) or a field has the key.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;
    e.preventDefault();
    if (closeOpenDisclosure()) return;
    set({ mode: 'sky' });
    document.getElementById(TABLES_SWITCH_ID)?.focus();
  };
  return (
    <div className={open ? 'drawer drawer-open' : 'drawer'} inert={!open} onKeyDown={onKeyDown}>
      <RowChoice.Provider value={SKY}>{children}</RowChoice.Provider>
    </div>
  );
}
