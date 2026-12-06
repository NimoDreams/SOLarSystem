// The right-hand column: the selected company's panel and, under it, the selected memecoin's card; with no company,
// the selected constellation's panel. Esc closes an open popover first, then the How it works page, then the card,
// then the company's panel, then the constellation's. Focus moves to a heading
// when it opens and goes back to where it was when it closes.
import { useEffect, useId, useRef, type RefObject } from 'react';
import { useData } from '../data/store.js';
import { useView } from '../state/useView.js';
import { ConstellationPanel } from './ConstellationPanel.js';
import { closeOpenDisclosure } from './disclosure.js';
import { PlanetPanel } from './PlanetPanel.js';
import { StarCard } from './StarCard.js';
import { TokenCard } from './TokenCard.js';
import './cards.css';

/** Whether the focus can go back to an element: still in the page, and not inside an inert or hidden part of it. */
const canTakeFocus = (el: HTMLElement): boolean => el.isConnected && el.closest('[inert], [hidden]') === null;

/**
 * Focuses the heading `selector` finds inside `root` while `key` is set; gives the focus back when it is cleared or
 * changes. An element marked `data-keeps-focus` (the sky) keeps it: a planet clicked in the sky opens its panel and
 * the arrow keys still turn the sky. When the element the focus came from can no longer take it (a row of the tables'
 * drawer, closed by that very choice), the focus goes to the sky, where the selection was shown.
 */
function useFocusOnOpen(root: RefObject<HTMLElement | null>, selector: string, key: string | null): void {
  useEffect(() => {
    if (key === null) return;
    const before = document.activeElement;
    if (before instanceof HTMLElement && before.dataset['keepsFocus'] !== undefined) return;
    const heading = root.current?.querySelector(selector);
    if (heading instanceof HTMLElement) heading.focus();
    return () => {
      if (!(before instanceof HTMLElement) || before === document.body) return;
      if (canTakeFocus(before)) {
        before.focus();
        return;
      }
      // A table row left the window or the list meanwhile: the same row if it is back, else the table's current row.
      const key = before.matches('tr[data-key]') ? before.getAttribute('data-key') : null;
      if (key !== null) {
        const rows = [...document.querySelectorAll<HTMLElement>('.table-scroll tr[data-key]')].filter(canTakeFocus);
        const row = rows.find((r) => r.getAttribute('data-key') === key) ?? rows.find((r) => r.tabIndex === 0);
        if (row !== undefined) {
          row.focus();
          return;
        }
      }
      // Nothing to go back to: the sky, if the page has one.
      document.querySelector<HTMLElement>('[data-keeps-focus]')?.focus();
    };
  }, [root, selector, key]);
}

/** `lifeReplay`: the page has the replay scrubber (the sky page, with replay on); a token card can then replay a coin's life. */
export function SidePanel({ lifeReplay = false }: { lifeReplay?: boolean }) {
  const { view, set } = useView();
  const { meta, companies } = useData();
  const root = useRef<HTMLElement>(null);
  const notFoundId = useId();
  const latest = useRef(view);
  useEffect(() => {
    latest.current = view;
  }, [view]);

  // One listener for the page: a popover, then the How it works page (it covers the rest), then the card, then the panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (closeOpenDisclosure()) return;
      if (latest.current.how !== null) {
        set({ how: null });
        return;
      }
      // Esc in a field belongs to the field: it never closes the card or the panel.
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;
      const v = latest.current;
      if (v.coin !== null) set({ coin: null });
      else if (v.company !== null) set({ company: null });
      else if (v.constellation !== null) set({ constellation: null });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [set]);

  const loaded = meta !== null;
  const company = view.company === null ? undefined : companies.find((c) => c.id === view.company);
  const panelKey = !loaded ? null : view.company ?? (view.constellation === null ? null : `constellation:${view.constellation}`);
  const cardKey = panelKey === null || view.coin === null || company === undefined ? null : `${view.company}|${view.coin}`;
  useFocusOnOpen(root, '.panel-card:first-child .card-title', panelKey);
  useFocusOnOpen(root, '.token-card .card-title', cardKey);

  if (view.company === null) {
    if (view.constellation === null) return null;
    return (
      <aside className="side-panel" ref={root} aria-label="Selection">
        {loaded ? (
          <ConstellationPanel id={view.constellation} />
        ) : (
          <section className="panel-card">
            <p className="panel-note">Loading the latest data.</p>
          </section>
        )}
      </aside>
    );
  }
  const close = (): void => set({ company: null, coin: null });
  return (
    <aside className="side-panel" ref={root} aria-label="Selection">
      {!loaded ? (
        <section className="panel-card">
          <p className="panel-note">Loading the latest data.</p>
        </section>
      ) : company === undefined ? (
        <section className="panel-card" aria-labelledby={notFoundId}>
          <div className="card-title-row">
            <h2 id={notFoundId} className="card-title" tabIndex={-1}>
              Not found: {view.company}
            </h2>
            <button type="button" className="text-button card-close" onClick={close}>
              Close
            </button>
          </div>
        </section>
      ) : company.kind === 'star' ? (
        <StarCard company={company} />
      ) : (
        <PlanetPanel company={company} />
      )}
      {company !== undefined && view.coin !== null && <TokenCard key={cardKey} company={company} mint={view.coin} lifeReplay={lifeReplay} />}
    </aside>
  );
}
