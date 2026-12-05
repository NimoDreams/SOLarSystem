// A link to the How it works page or one of its sections. Its href is the real URL (?how=<section>), so it opens
// in a new tab as a link does; a plain left click opens the page in place, without loading a page.
import type { MouseEvent, ReactNode } from 'react';
import type { RuleId } from '@solarsystem/shared';
import { closeOpenDisclosure } from '../cards/disclosure.js';
import { useView } from '../state/useView.js';

/** The section of a rule. */
export const ruleSection = (id: RuleId): string => `rule-${id}`;

export function HowLink(p: { to: string; className?: string; go?: (to: string) => void; children: ReactNode }) {
  const { set } = useView();
  const onClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    // A modified or middle click is the browser's: a new tab or window.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // The popover the link sat in closes: the page covers it, and Esc should close the page first.
    closeOpenDisclosure();
    if (p.go) p.go(p.to);
    else set({ how: p.to });
  };
  return (
    <a className={p.className} href={`?how=${p.to}`} onClick={onClick}>
      {p.children}
    </a>
  );
}
