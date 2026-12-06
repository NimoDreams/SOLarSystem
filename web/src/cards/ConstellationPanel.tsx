// The constellation panel (visual direction 7.2): a tribute shape's name, what it is a tribute to, and the stars
// seated at its points, each a button to the star's own card. In the page's entry script: no renderer code.
import { useId, useMemo, type JSX } from 'react';
import { CONSTELLATIONS } from '../constellations/defs.js';
import { useData } from '../data/store.js';
import { money } from '../format.js';
import { memberIds, seatConstellations } from '../scene/sky/constellations.js';
import { useView } from '../state/useView.js';
import { planetLabel } from '../table/columns.js';
import { orderIssuers, otherIssuerOrder } from '../table/issuers.js';
import { issuerName } from './IssuerChip.js';

/** Null for an id that is not an approved constellation's. */
export function ConstellationPanel(p: { id: string }): JSX.Element | null {
  const { companies } = useData();
  const { set } = useView();
  const headingId = useId();
  // Seated as the sky seats it: a stock that is no longer a star gives its point to a reserve.
  const seated = useMemo(() => {
    const stars = companies.filter((c) => c.kind === 'star').map((c) => ({ id: c.id, symbol: c.symbol }));
    return seatConstellations(CONSTELLATIONS, stars).find((c) => c.id === p.id);
  }, [companies, p.id]);
  const others = useMemo(() => otherIssuerOrder(companies), [companies]);
  if (seated === undefined) return null;
  const byId = new Map(companies.map((c) => [c.id, c]));
  const members = memberIds(seated).flatMap((id) => {
    const c = byId.get(id);
    return c === undefined ? [] : [c];
  });
  return (
    <section className="panel-card constellation-card" aria-labelledby={headingId}>
      <header className="card-header">
        <div className="card-title-row">
          <h2 id={headingId} className="card-title panel-title constellation-title" tabIndex={-1}>
            {seated.name}
          </h2>
          <button type="button" className="text-button card-close" onClick={() => set({ constellation: null })}>
            Close
          </button>
        </div>
        <p className="card-sub">Constellation · a tribute to {seated.tribute}</p>
      </header>
      <p className="panel-note">Its stars are real tokenized stocks; which one sits where means nothing.</p>
      <table className="mini-table constellation-stars">
        <caption>Stars of {seated.name}</caption>
        <thead>
          <tr>
            <th scope="col">Ticker</th>
            <th scope="col">Issuer</th>
            <th scope="col" className="num">
              Solana price
            </th>
          </tr>
        </thead>
        <tbody>
          {members.map((c) => {
            const first = orderIssuers(c.issuers, others)[0];
            return (
              <tr key={c.id}>
                <td>
                  <button type="button" className="text-button" onClick={() => set({ company: c.id })}>
                    {planetLabel(c)}
                  </button>
                </td>
                <td>{first === undefined ? 'unknown issuer' : issuerName(first)}</td>
                <td className="num">{money(c.solana.priceUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
