// A coin's launchpad where it is named (a token card, the arrivals feed, the tables' Origin column): the one way the
// phone reaches a launchpad's card (round-two design, 4). The name is untrusted text, compared with FACTORIES only.
import { launchpadNamed } from '@solarsystem/shared';
import type { KeyboardEvent, MouseEvent } from 'react';
import { useReplaying } from '../replay/store.js';
import { useChooseRow } from '../shell/Drawer.js';

/**
 * A coin's origin as written in the data: a control that opens the launchpad's card when the
 * dex is one of the five, else plain text. Plain text during a replay too, when no launchpad can be opened. Inside a
 * table row or a feed row the control is its own: its click and keys do not open the row.
 */
export function LaunchpadName({ dex }: { dex: string }) {
  const choose = useChooseRow();
  const replaying = useReplaying();
  const pad = launchpadNamed(dex);
  if (pad === null || replaying) return <>{dex}</>;
  const open = (e: MouseEvent): void => {
    e.stopPropagation();
    choose({ launchpad: pad.dex });
  };
  const keep = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  };
  return (
    <button type="button" className="text-button launchpad-name" onClick={open} onKeyDown={keep}>
      {dex}
    </button>
  );
}
