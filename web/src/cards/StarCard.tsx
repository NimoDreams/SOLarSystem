// The star card (visual direction 7.2): a stock with Solana tokens and no memecoin yet.
import { useId } from 'react';
import type { CompanyView } from '../data/merge.js';
import { useView } from '../state/useView.js';
import { CompanyHeader, MarketCap, SolanaPrice } from './CompanyParts.js';
import { IssuerTokens } from './IssuerChip.js';

/** True when CoinGecko's markets gave nothing for this stock. */
const noMarketData = (c: CompanyView): boolean => c.priceUsd === null && c.marketCapUsd === null && c.volumeUsd === null;

export function StarCard({ company }: { company: CompanyView }) {
  const { set } = useView();
  const empty = noMarketData(company);
  const headingId = useId();
  return (
    <section className="panel-card star-card" aria-labelledby={headingId}>
      <CompanyHeader company={company} kind="a star" headingId={headingId} onClose={() => set({ company: null, coin: null })} />
      <IssuerTokens issuers={company.issuers} />
      {empty && <p className="panel-note">CoinGecko has no market data for this stock yet.</p>}
      <div className="figure-grid">
        <SolanaPrice company={company} />
        {!empty && <MarketCap company={company} />}
      </div>
      <p className="card-line">Paired memecoins: 0</p>
      <p className="panel-note">It becomes a planet when its first memecoin is recorded.</p>
    </section>
  );
}
