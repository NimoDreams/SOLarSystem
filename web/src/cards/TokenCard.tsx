// The token card (design 6, visual direction 7.3): one memecoin, every figure with its source and age, and
// its details where they are collected. No trade button, no price chart.
import { links, type MemecoinRow, type Tier, type TokenDetails } from '@solarsystem/shared';
import { useEffect, useId, useMemo, useState } from 'react';
import type { CoinView, CompanyView } from '../data/merge.js';
import { useData, useStore, type Data } from '../data/store.js';
import { age, coinLabel, count, money, NA, percent, shortAddress } from '../format.js';
import { useNow } from '../state/now.js';
import { useView } from '../state/useView.js';
import { planetLabel } from '../table/columns.js';
import { Figure, SOURCE } from './Figure.js';
import { CoinLinks, CopyAddress, ExternalLink } from './Links.js';
import { TierBadge } from './TierBadge.js';

const PUBLISHED = 'Published at this time; read from CoinGecko up to a minute or two earlier.';
const FROM_TABLE = 'From the full list, written at this time.';
const ZERO = 'A zero here can mean the listing gave no value.';
const TIER_WORD: Record<Tier, string> = { moon: 'Moon', asteroid: 'Asteroid', dust: 'Dust', faded: 'Faded token' };

/** The freshest row known at once: moons.json, then the merged table rows. */
function knownRow(d: Data, companyId: string, mint: string): CoinView | null {
  const match = (c: CoinView): boolean => c.companyId === companyId && c.mint === mint;
  return d.moons.find(match) ?? d.coins.find(match) ?? null;
}

/** A planet file's row as a card row. */
const fromPlanet = (r: MemecoinRow, companyId: string): CoinView => ({ ...r, companyId, live: false, nameFrom: 'planet' });

/** When a row's figures were read, and what to say about it. */
function figureTimes(row: CoinView, d: Data): { price: [number | null, string]; pool: [number | null, string] } {
  const published: [number | null, string] = [d.meta?.generatedAt ?? null, PUBLISHED];
  if (row.nameFrom !== 'tables') return { price: published, pool: published };
  const table: [number | null, string] = [d.tablesAsOf, FROM_TABLE];
  // A table row in this minute's bodies carries this minute's liquidity and volume.
  return { price: table, pool: row.live ? published : table };
}

const share = (n: number | null): string => (n === null || !Number.isFinite(n) ? NA : `${(Math.round(n * 100) / 100).toFixed(2)}%`);
const authority = (v: boolean | null, yes: string, no: string): string => (v === null ? NA : v ? yes : no);
const withZero = (n: number | null, note: string): string => (n === 0 ? `${note} ${ZERO}` : note);

/** Holders and authorities by the time they were read; locked liquidity by its own time. */
function Details({ tier, details }: { tier: Tier; details: TokenDetails | null }) {
  if (tier === 'dust' || tier === 'faded') return <p className="panel-note">Details are not collected for dust or faded tokens.</p>;
  if (details === null) return <p className="panel-note">Details not collected yet.</p>;
  const info = details.detailsFetchedAt;
  return (
    <>
      {info === null ? (
        <p className="panel-note">Details not collected yet.</p>
      ) : (
        <div className="figure-grid">
          <Figure label="Holders" value={count(details.holders)} source={SOURCE.tokenInfo} at={info} />
          <Figure label="Top 10 holders' share" value={share(details.top10Pct)} source={SOURCE.tokenInfo} at={info} />
          <Figure label="Mint authority" value={authority(details.mintAuthority, 'can still mint', 'cannot mint')} source={SOURCE.tokenInfo} at={info} />
          <Figure label="Freeze authority" value={authority(details.freezeAuthority, 'can freeze', 'cannot freeze')} source={SOURCE.tokenInfo} at={info} />
        </div>
      )}
      {details.lockedFetchedAt === null ? (
        <p className="panel-note">Locked liquidity not collected yet.</p>
      ) : (
        <div className="figure-grid">
          <Figure
            label="Locked liquidity"
            value={share(details.lockedLiquidityPct)}
            source={SOURCE.pools}
            at={details.lockedFetchedAt}
            note="The locked share of its deepest pool's liquidity."
          />
        </div>
      )}
    </>
  );
}

/** The stock token the coin is quoted in: its symbol when the company lists it, the address and its explorer link. */
function QuotedIn({ quoteMint, company }: { quoteMint: string | null; company: CompanyView }) {
  if (quoteMint === null) return <p className="card-line">Quoted in: {NA}</p>;
  const token = company.issuers.flatMap((i) => i.tokens).find((t) => t.mint === quoteMint);
  return (
    <p className="card-line">
      Quoted in {token?.symbol ?? 'a token with no symbol'} <span className="address">{shortAddress(quoteMint)}</span>{' '}
      <ExternalLink href={links.explorerToken(quoteMint)}>Solscan</ExternalLink>
    </p>
  );
}

function CoinCard({ row, company, headingId }: { row: CoinView; company: CompanyView; headingId: string }) {
  const data = useData();
  const now = useNow();
  const { set } = useView();
  const times = figureTimes(row, data);
  const [priceAt, priceNote] = times.price;
  const [poolAt, poolNote] = times.pool;
  return (
    <>
      <header className="card-header">
        <div className="card-title-row">
          <h2 id={headingId} className="card-title coin-title" tabIndex={-1}>
            {coinLabel(row)}
          </h2>
          <button type="button" className="text-button card-close" onClick={() => set({ coin: null })}>
            Close card
          </button>
        </div>
        {row.name !== null && row.symbol !== null && <p className="card-name">{row.symbol}</p>}
        <p className="card-sub">
          {TIER_WORD[row.tier]} of {planetLabel(company)} <TierBadge facts={row} rules={data.rules} now={now} />
        </p>
        <p className="card-sub">{row.originDex === null ? `Origin ${NA}` : `launched on ${row.originDex}`}</p>
      </header>
      <div className="figure-grid">
        <Figure label="Price" value={money(row.priceUsd)} source={SOURCE.pools} at={priceAt} note={priceNote} />
        <Figure label="Liquidity" value={money(row.liquidityUsd)} source={SOURCE.pools} at={poolAt} note={withZero(row.liquidityUsd, poolNote)} />
        <Figure label="24h volume" value={money(row.volume24hUsd)} source={SOURCE.pools} at={poolAt} note={withZero(row.volume24hUsd, poolNote)} />
        <Figure label="24h change" value={percent(row.change24hPct)} source={SOURCE.pools} at={null} note="The deepest pool's last reading." />
        <Figure
          label="Age"
          value={age(row.firstPoolCreatedAt, now)}
          source={SOURCE.pools}
          at={row.firstPoolCreatedAt}
          note="Counted from the time its first pool was created."
        />
        <Figure label="Current DEXes" value={row.dexes.length === 0 ? NA : row.dexes.join(', ')} source={SOURCE.pools} at={priceAt} note={priceNote} />
      </div>
      <QuotedIn quoteMint={row.quoteMint} company={company} />
      <h3 className="card-section">Token details</h3>
      <Details tier={row.tier} details={row.details} />
      <p className="card-line address-line">
        <span className="address">{shortAddress(row.mint)}</span>
        <CopyAddress address={row.mint} />
      </p>
      <p className="card-line coin-links-line">
        <ExternalLink href={links.explorerToken(row.mint)}>Solscan</ExternalLink>
        <CoinLinks mint={row.mint} topPool={row.topPool} dexIds={[row.originDex, ...row.dexes]} />
      </p>
    </>
  );
}

/**
 * The card of one memecoin of a company. It shows the row it already has at once, then the planet file's row
 * when that arrives; an answer for a card that has closed or changed meanwhile is dropped.
 */
export function TokenCard({ company, mint }: { company: CompanyView; mint: string }) {
  const data = useData();
  const store = useStore();
  const headingId = useId();
  const known = useMemo(() => knownRow(data, company.id, mint), [data, company.id, mint]);
  const [fromFile, setFromFile] = useState<CoinView | null>(null);
  // Whether the planet file has answered (with or without this coin).
  const [planetAnswered, setPlanetAnswered] = useState(false);

  useEffect(() => {
    let current = true;
    const settle = (r: MemecoinRow | undefined): void => {
      if (!current) return;
      if (r !== undefined) setFromFile(fromPlanet(r, company.id));
      setPlanetAnswered(true);
    };
    store.loadPlanet(company.id).then(
      (file) => settle(file?.memecoins.find((m) => m.mint === mint)),
      () => settle(undefined),
    );
    return () => {
      current = false;
    };
  }, [store, company.id, mint]);

  const row = fromFile ?? known;
  const tablesSettled = data.tablesState === 'ready' || data.tablesState === 'unavailable';
  const searching = row === null && !(planetAnswered && tablesSettled);
  useEffect(() => {
    // A faded coin is in no planet file and not in moons.json: only the full list has it. It is asked for only
    // once the planet file has answered without the coin, as the list is the largest download of the site.
    if (row === null && planetAnswered && data.tablesState === 'idle') store.needTables();
  }, [row, planetAnswered, data.tablesState, store]);

  return (
    <section className="panel-card token-card" aria-labelledby={headingId}>
      {row !== null ? (
        <CoinCard row={row} company={company} headingId={headingId} />
      ) : (
        <>
          <h2 id={headingId} className="card-title coin-title" tabIndex={-1}>
            {searching ? shortAddress(mint) : `Not found: ${shortAddress(mint)}`}
          </h2>
          {searching && <p className="panel-note">Looking for this token in the full list.</p>}
        </>
      )}
    </section>
  );
}
