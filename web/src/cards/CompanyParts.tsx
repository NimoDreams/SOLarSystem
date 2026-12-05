// What the planet panel and the star card share: the heading and the company's market figures.
import type { CompanyView } from '../data/merge.js';
import { money, percent } from '../format.js';
import { planetLabel } from '../table/columns.js';
import { Figure, SOURCE } from './Figure.js';

const ASSET: Record<string, string> = { stock: 'Tokenized stock', etf: 'Tokenized ETF', commodity: 'Tokenized commodity' };

/** "Tokenized stock", "Tokenized ETF" or "Tokenized commodity"; a stand-in is a quote token. */
export function assetLabel(c: CompanyView): string {
  if (c.unlisted) return 'Quote token';
  return (c.assetType !== null && Object.hasOwn(ASSET, c.assetType) ? ASSET[c.assetType] : undefined) ?? 'Tokenized asset';
}

/** The ticker as the title, then the name when it says something more, then what kind of body it is. */
export function CompanyHeader(p: { company: CompanyView; kind: string; headingId: string; onClose: () => void }) {
  const title = planetLabel(p.company);
  return (
    <header className="card-header">
      <div className="card-title-row">
        <h2 id={p.headingId} className="card-title panel-title" tabIndex={-1}>
          {title}
        </h2>
        <button type="button" className="text-button card-close" onClick={p.onClose}>
          Close
        </button>
      </div>
      {p.company.name !== null && p.company.name !== title && <p className="card-name">{p.company.name}</p>}
      <p className="card-sub">
        {assetLabel(p.company)}, {p.kind}
      </p>
    </header>
  );
}

/** The oldest reading among the tokens that gave this figure: a sum is only as fresh as its oldest part. */
function oldestReading(c: CompanyView, has: (t: CompanyView['issuers'][number]['tokens'][number]) => boolean): number | null {
  const times = c.issuers.flatMap((i) => i.tokens.filter(has).map((t) => t.fetchedAt)).filter((t): t is number => t !== null);
  return times.length === 0 ? null : Math.min(...times);
}

const FROM_TOP = 'From its Solana token with the most liquidity.';
const SUMMED = 'Summed over its Solana tokens; as of the oldest of their readings.';

export function SolanaPrice({ company }: { company: CompanyView }) {
  return <Figure label="Solana price" value={money(company.solana.priceUsd)} source={SOURCE.tokenData} at={company.solana.fetchedAt} note={FROM_TOP} />;
}

/** Solana price, 24h change, liquidity and volume, each saying where it comes from. */
export function SolanaFigures({ company }: { company: CompanyView }) {
  const s = company.solana;
  return (
    <>
      <SolanaPrice company={company} />
      <Figure
        label="Solana 24h change"
        value={percent(s.change24hPct)}
        source={SOURCE.tokenData}
        at={s.fetchedAt}
        note={`${FROM_TOP} Only shown when the stock token is its top pool's base token.`}
      />
      <Figure label="Solana liquidity" value={money(s.liquidityUsd)} source={SOURCE.tokenData} at={oldestReading(company, (t) => t.liquidityUsd !== null)} note={SUMMED} />
      <Figure label="Solana 24h volume" value={money(s.volume24hUsd)} source={SOURCE.tokenData} at={oldestReading(company, (t) => t.volume24hUsd !== null)} note={SUMMED} />
    </>
  );
}

export function MarketCap({ company }: { company: CompanyView }) {
  return (
    <Figure
      label="Market cap (all chains)"
      value={money(company.marketCapUsd)}
      source={SOURCE.markets}
      at={company.marketsUpdatedAt}
      note="Across every chain the stock is tokenized on, not Solana only."
    />
  );
}
