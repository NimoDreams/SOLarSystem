// The right-hand column: the selected company's panel and, under it (beside it, over a wide sky), the selected
// memecoin's card; with no company,
// the selected constellation's panel, or the open launchpad's card. Esc closes an open popover first, then the How it
// works page, then the card, then the company's panel, then the constellation's or the launchpad's. Focus moves to a heading
// when it opens and goes back to where it was when it closes.
import { useEffect, useId, useRef, type RefObject } from 'react';
import { CONSTELLATIONS } from '../constellations/defs.js';
import type { CompanyView } from '../data/merge.js';
import { memberIds, seatConstellations } from '../scene/sky/constellations.js';
import { useData } from '../data/store.js';
import { useView } from '../state/useView.js';
import { useReplaying } from '../replay/store.js';
import { ConstellationPanel } from './ConstellationPanel.js';
import { closeOpenDisclosure } from './disclosure.js';
import { LaunchpadPanel } from './LaunchpadPanel.js';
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

/**
 * Whether the URL's constellation must go because its company is not one of its stars (call 6: the company wins). Only
 * a company the data has decides: one not loaded yet, or not found, leaves the constellation alone.
 */
export function constellationLetGo(companies: ReadonlyArray<CompanyView>, company: string | null, constellation: string | null): boolean {
  if (company === null || constellation === null || !companies.some((c) => c.id === company)) return false;
  const stars = companies.filter((c) => c.kind === 'star').map((c) => ({ id: c.id, symbol: c.symbol }));
  const seated = seatConstellations(CONSTELLATIONS, stars).find((c) => c.id === constellation);
  return seated === undefined || !memberIds(seated).includes(company);
}

/**
 * `lifeReplay`: the page has the replay scrubber (the sky page, with replay on); a token card can then replay a coin's
 * life. `settlesConstellation`: this panel clears a constellation whose company is not one of its stars, replacing the
 * entry; on the tables-only page only, since on the sky page the sky decides it (one place per page).
 */
export function SidePanel({ lifeReplay = false, settlesConstellation = false }: { lifeReplay?: boolean; settlesConstellation?: boolean }) {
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
      else if (v.launchpad !== null) set({ launchpad: null });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [set]);

  // A table row, a moon row or a link can name a company with a constellation that it is not a star of.
  const letGo = settlesConstellation && meta !== null && constellationLetGo(companies, view.company, view.constellation);
  useEffect(() => {
    if (letGo) set({ constellation: null }, { push: false });
  }, [letGo, set]);

  // A launchpad's figures are of the sky now, which a replayed moment would contradict: none is open during a replay
  // (round-two design, "Settled details"), and one in the address when a replay starts goes, replacing the entry.
  const replaying = useReplaying();
  const dropLaunchpad = replaying && view.launchpad !== null;
  useEffect(() => {
    if (dropLaunchpad) set({ launchpad: null }, { push: false });
  }, [dropLaunchpad, set]);

  const loaded = meta !== null;
  const company = view.company === null ? undefined : companies.find((c) => c.id === view.company);
  const panelKey = !loaded
    ? null
    : (view.company ??
      (view.constellation !== null ? `constellation:${view.constellation}` : view.launchpad !== null && !replaying ? `launchpad:${view.launchpad}` : null));
  const cardKey = panelKey === null || view.coin === null || company === undefined ? null : `${view.company}|${view.coin}`;
  useFocusOnOpen(root, '.panel-card:first-child .card-title', panelKey);
  useFocusOnOpen(root, '.token-card .card-title', cardKey);

  if (view.company === null && view.constellation === null) {
    if (view.launchpad === null || replaying) return null;
    return (
      <aside className="side-panel" ref={root} aria-label="Selection">
        <LaunchpadPanel dex={view.launchpad} />
      </aside>
    );
  }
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
  // A planet's memecoin card: over the wide sky, at sideBySideMinWidth and wider, it stands left of the planet card
  // (close-up round, 7; shell.css). In the page it still comes after it, so reading and tab order are unchanged.
  const two = company !== undefined && company.kind !== 'star' && view.coin !== null;
  return (
    <aside className={two ? 'side-panel side-panel-two' : 'side-panel'} ref={root} aria-label="Selection">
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
