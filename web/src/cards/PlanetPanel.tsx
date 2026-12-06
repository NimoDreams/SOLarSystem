// The planet panel (design 6, visual direction 7.2): the stock, its issuers and tokens, its figures and its moons.
import { explainHeat } from '@solarsystem/shared';
import { useId, useMemo, type MouseEvent } from 'react';
import type { CompanyView } from '../data/merge.js';
import { useData } from '../data/store.js';
import { useNow } from '../state/now.js';
import { coinLabel, count, money } from '../format.js';
import { HowLink, ruleSection } from '../how/HowLink.js';
import { SURGING_WORD } from '../scene/legend.js';
import { useView } from '../state/useView.js';
import { planetLabel } from '../table/columns.js';
import { CompanyHeader, MarketCap, SolanaFigures } from './CompanyParts.js';
import { useDisclosure } from './disclosure.js';
import { Figure, SOURCE, sourceLine } from './Figure.js';
import { IssuerTokens } from './IssuerChip.js';
import { disclosureButton, Popover } from './Popover.js';

export const UNLISTED = "Unlisted: this quote token is not in CoinGecko's tokenized-asset list, so only on-chain figures exist.";

/** "Heat rank N of M", opening how the heat was worked out; a gold "surging" beside it when it is. */
function HeatRank({ company, of }: { company: CompanyView; of: number }) {
  const { rules } = useData();
  const id = useId();
  const d = useDisclosure(id);
  const p = company.planet;
  if (company.heatRank === null || p === undefined) return null;
  const h = explainHeat(p, rules);
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    d.toggle();
  };
  return (
    <p className="card-sub heat">
      <button {...disclosureButton(id, d)} className="text-button heat-rank" onClick={onClick}>
        Heat rank {company.heatRank} of {of}
      </button>
      {company.surging && <span className="surging"> {SURGING_WORD}</span>}
      <Popover id={id} open={d.open} hide={d.hide}>
        <span className="popover-text">{h.text}</span>
        {h.ruleIds[0] !== undefined && (
          <HowLink className="popover-link" to={ruleSection(h.ruleIds[0])}>
            How this works
          </HowLink>
        )}
      </Popover>
    </p>
  );
}

/** The planet's moons from moons.json, deepest first; each opens its card. It ends with where they come from and when. */
function MoonList({ company, title }: { company: CompanyView; title: string }) {
  const { moons, publishedAt } = useData();
  const now = useNow();
  const { set } = useView();
  const mine = useMemo(
    () => moons.filter((m) => m.companyId === company.id).sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1) || (a.mint < b.mint ? -1 : 1)),
    [moons, company.id],
  );
  const expected = company.planet?.counts.moon ?? 0;
  if (mine.length === 0) {
    return <p className="panel-note">{expected === 0 ? 'No moons yet.' : 'The list of its moons is not available yet.'}</p>;
  }
  return (
    <>
      <table className="mini-table">
        <caption>Moons of {title}</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col" className="num">
              Liquidity
            </th>
            <th scope="col" className="num">
              24h volume
            </th>
          </tr>
        </thead>
        <tbody>
          {mine.map((m) => (
            <tr key={m.mint}>
              <td>
                <button type="button" className="text-button" onClick={() => set({ company: company.id, coin: m.mint })}>
                  {coinLabel(m)}
                </button>
              </td>
              <td className="num">{money(m.liquidityUsd)}</td>
              <td className="num">{money(m.volume24hUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="panel-note">{sourceLine(SOURCE.pools, publishedAt.moons, now)}</p>
    </>
  );
}

export function PlanetPanel({ company }: { company: CompanyView }) {
  const { companies, publishedAt } = useData();
  const { set } = useView();
  const ranked = useMemo(() => companies.filter((c) => c.heatRank !== null).length, [companies]);
  const p = company.planet;
  const title = planetLabel(company);
  // Counts and launches come from system.json: as old as that file.
  const recorded = publishedAt.system;
  const counts = p?.counts ?? null;
  const headingId = useId();
  const n = (k: keyof NonNullable<typeof counts>): string => count(counts === null ? null : counts[k]);
  return (
    <section className="panel-card planet-panel" aria-labelledby={headingId}>
      <CompanyHeader company={company} kind="a planet" headingId={headingId} onClose={() => set({ company: null, coin: null })} />
      {company.unlisted ? <p className="panel-note">{UNLISTED}</p> : <HeatRank company={company} of={ranked} />}
      <IssuerTokens issuers={company.issuers} />
      <div className="figure-grid">
        <SolanaFigures company={company} />
        <MarketCap company={company} />
      </div>
      <h3 className="card-section">Paired memecoins</h3>
      <div className="figure-grid">
        <Figure label="Moons" value={n('moon')} source={SOURCE.recorded} at={recorded} />
        <Figure label="Asteroids" value={n('asteroid')} source={SOURCE.recorded} at={recorded} />
        <Figure label="Dust" value={n('dust')} source={SOURCE.recorded} at={recorded} />
        <Figure label="Faded" value={n('faded')} source={SOURCE.recorded} at={recorded} />
        <Figure
          label="Combined 24h volume"
          value={money(p?.volume24hUsd ?? null)}
          source={SOURCE.recorded}
          at={recorded}
          note="The sum of its memecoins' 24 hour volume, from CoinGecko on-chain pools."
        />
        <Figure label="Launches in 24h" value={count(p?.launches24h ?? null)} source={SOURCE.recorded} at={recorded} />
      </div>
      <MoonList company={company} title={title} />
      <button type="button" className="text-button see-all" onClick={() => set({ mode: 'tables', tab: 'asteroids', planet: company.id, company: null, coin: null })}>
        See all in table
      </button>
    </section>
  );
}
