// The token card (design 6, visual direction 7.3): one memecoin, every figure with its source and age, and
// its details where they are collected. No trade button, no price chart.
import type { MemecoinRow, Tier, TokenDetails } from '@solarsystem/shared';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CoinView, CompanyView } from '../data/merge.js';
import { useData, useStore, type Data, type LoadedPlanet } from '../data/store.js';
import { age, coinLabel, count, money, NA, shortAddress } from '../format.js';
import { capFigure } from './cap.js';
import { HowLink } from '../how/HowLink.js';
import { useReplayDispatch, useReplayLife, useReplaying } from '../replay/store.js';
import { useNow } from '../state/now.js';
import { useView } from '../state/useView.js';
import { planetLabel, signed } from '../table/columns.js';
import { Figure, SOURCE } from './Figure.js';
import { LaunchpadName } from './LaunchpadName.js';
import { CoinLinks, CopyAddress, ExplorerIcon } from './Links.js';
import { TierBadge } from './TierBadge.js';

// The publish time only: a quiet token is read by the sweeps alone, hours apart, so the reading can be older.
const PUBLISHED = (
  <>
    Published at this time. The reading behind it can be older; see <HowLink to="sources">Where the data comes from</HowLink>.
  </>
);
const FROM_TABLE = 'From the full list, written at this time.';
const ZERO = 'A zero here can mean the listing gave no value.';
const TIER_WORD: Record<Tier, string> = { moon: 'Moon', asteroid: 'Asteroid', dust: 'Dust', faded: 'Faded token' };

/** A row and the publish time of the file it came from. */
interface Shown {
  row: CoinView;
  publishedAt: number | null;
}

/** The freshest row known at once: moons.json, then the merged table rows. */
function knownRow(d: Data, companyId: string, mint: string): CoinView | null {
  const match = (c: CoinView): boolean => c.companyId === companyId && c.mint === mint;
  return d.moons.find(match) ?? d.coins.find(match) ?? null;
}

/** A planet file's row as a card row. */
const fromPlanet = (r: MemecoinRow, companyId: string): CoinView => ({ ...r, companyId, live: false, nameFrom: 'planet', fromSystem: [] });

type Time = [number | null, ReactNode];

/**
 * When a row's figures were published, and what to say about it. A planet file's row is as old as the file
 * (`fileAt`). Otherwise price and the rest come from moons.json or the table chunks, each with its own time,
 * and liquidity and volume from system.json when the row is in its bodies (live); a row known only from a
 * body has system.json's time throughout.
 */
function figureTimes(row: CoinView, fileAt: number | null, d: Data): { price: Time; pool: Time } {
  if (row.nameFrom === 'planet') return { price: [fileAt, PUBLISHED], pool: [fileAt, PUBLISHED] };
  const system: Time = [d.publishedAt.system, PUBLISHED];
  const own: Time = row.nameFrom === 'moons' ? [d.publishedAt.moons, PUBLISHED] : row.nameFrom === 'tables' ? [d.tablesAsOf, FROM_TABLE] : system;
  return { price: own, pool: row.live ? system : own };
}

/** A known row's publish time, to weigh against a planet file's: that of the file its price came from. */
const knownAt = (row: CoinView, d: Data): number | null => figureTimes(row, null, d).price[0];

const share = (n: number | null): string => (n === null || !Number.isFinite(n) ? NA : `${(Math.round(n * 100) / 100).toFixed(2)}%`);
const authority = (v: boolean | null, yes: string, no: string): string => (v === null ? NA : v ? yes : no);
const withZero = (n: number | null, note: ReactNode): ReactNode =>
  n === 0 ? (
    <>
      {note} {ZERO}
    </>
  ) : (
    note
  );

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

/** The stock token the coin is quoted in: its symbol when the company lists it, the address and its explorer icon. */
function QuotedIn({ quoteMint, company }: { quoteMint: string | null; company: CompanyView }) {
  if (quoteMint === null) return <p className="card-line">Quoted in: {NA}</p>;
  const token = company.issuers.flatMap((i) => i.tokens).find((t) => t.mint === quoteMint);
  return (
    <p className="card-line">
      Quoted in {token?.symbol ?? 'a token with no symbol'} <span className="address">{shortAddress(quoteMint)}</span>{' '}
      <ExplorerIcon address={quoteMint} />
    </p>
  );
}

function CloseCard() {
  const { set } = useView();
  return (
    <button type="button" className="text-button card-close" onClick={() => set({ coin: null })}>
      Close card
    </button>
  );
}

/** A launch time a life can start from: a finite time after 1970, in seconds. */
const launchTime = (t: number | null): number | null => (typeof t === 'number' && Number.isFinite(t) && t > 0 ? t : null);

/**
 * Replays the coin's life on the scrubber's ruler, from its launch, or stops it while it is on the ruler. Shown only on
 * the sky page, where the scrubber is. Before the launch record is in, the life waits at its launch (the sky would
 * not show it playing): the scrubber plays it once the record is there.
 */
function LifeButton({ companyId, mint, launchedAt }: { companyId: string; mint: string; launchedAt: number }) {
  const store = useStore();
  const { tablesAsOf } = useData();
  const { set } = useView();
  const life = useReplayLife();
  const dispatch = useReplayDispatch();
  const on = life !== null && life.companyId === companyId && life.mint === mint;
  const start = (): void => {
    store.needReplay();
    dispatch({ type: 'life', companyId, mint, launchedAt, wait: tablesAsOf === null });
    set({ company: companyId, coin: mint });
  };
  return (
    <p className="card-line life-line">
      <button type="button" className="text-button card-life" onClick={on ? () => dispatch({ type: 'live' }) : start}>
        {on ? 'Stop the replay' : "Replay this coin's life"}
      </button>
    </p>
  );
}

function CoinCard({ shown, company, headingId, lifeReplay }: { shown: Shown; company: CompanyView; headingId: string; lifeReplay: boolean }) {
  const data = useData();
  const now = useNow();
  const { row } = shown;
  const times = figureTimes(row, shown.publishedAt, data);
  const [priceAt, priceNote] = times.price;
  const [poolAt, poolNote] = times.pool;
  const launchedAt = launchTime(row.firstPoolCreatedAt);
  // The history holds no market cap, and today's is not shown as a past moment's.
  const replaying = useReplaying();
  const cap = replaying ? { label: 'Market cap', value: null, note: null } : capFigure(row);
  return (
    <>
      <header className="card-header">
        <div className="card-title-row">
          <h2 id={headingId} className="card-title coin-title" tabIndex={-1}>
            {coinLabel(row)}
          </h2>
          <CloseCard />
        </div>
        {row.name !== null && row.symbol !== null && <p className="card-name">{row.symbol}</p>}
        <p className="card-sub">
          {TIER_WORD[row.tier]} of {planetLabel(company)} <TierBadge facts={row} rules={data.rules} now={now} inForce={data.rulesInForce} />
        </p>
        <p className="card-sub">
          {row.originDex === null ? (
            `Origin ${NA}`
          ) : (
            <>
              launched on <LaunchpadName dex={row.originDex} />
            </>
          )}
        </p>
      </header>
      <div className="figure-grid">
        <Figure label="Price" value={money(row.priceUsd)} source={SOURCE.pools} at={priceAt} note={priceNote} />
        <Figure label="Liquidity" value={money(row.liquidityUsd)} source={SOURCE.pools} at={poolAt} note={withZero(row.liquidityUsd, poolNote)} />
        <Figure label="24h volume" value={money(row.volume24hUsd)} source={SOURCE.pools} at={poolAt} note={withZero(row.volume24hUsd, poolNote)} />
        <Figure label={cap.label} value={money(cap.value)} source={SOURCE.pools} at={null} note={cap.note ?? undefined} />
        <Figure label="24h change" value={signed(row.change24hPct)} source={SOURCE.pools} at={null} note="The deepest pool's last reading." />
        <Figure
          label="Age"
          value={age(row.firstPoolCreatedAt, now)}
          source={SOURCE.pools}
          at={row.firstPoolCreatedAt}
          note="Counted from the time its first pool was created."
        />
        <Figure label="Current DEXes" value={row.dexes.length === 0 ? NA : row.dexes.join(', ')} source={SOURCE.pools} at={priceAt} note={priceNote} />
      </div>
      {lifeReplay && launchedAt !== null && <LifeButton companyId={company.id} mint={row.mint} launchedAt={launchedAt} />}
      <QuotedIn quoteMint={row.quoteMint} company={company} />
      <h3 className="card-section">Token details</h3>
      <Details tier={row.tier} details={row.details} />
      <p className="card-line address-line">
        <span className="address">{shortAddress(row.mint)}</span>
        <CopyAddress address={row.mint} />
      </p>
      <p className="card-line coin-links-line">
        <CoinLinks mint={row.mint} topPool={row.topPool} dexIds={[row.originDex, ...row.dexes]} />
      </p>
    </>
  );
}

/**
 * The card of one memecoin of a company. It shows the row it already has at once, then the planet file's row
 * when that arrives; an answer for a card that has closed or changed meanwhile is dropped. `lifeReplay`: the page
 * has the replay scrubber (the sky page, with replay on), so the card can replay the coin's life.
 */
export function TokenCard({ company, mint, lifeReplay = false }: { company: CompanyView; mint: string; lifeReplay?: boolean }) {
  const data = useData();
  const store = useStore();
  const headingId = useId();
  const known = useMemo(() => knownRow(data, company.id, mint), [data, company.id, mint]);
  const [fromFile, setFromFile] = useState<Shown | null>(null);
  // Whether the planet file has answered (with or without this coin).
  const [planetAnswered, setPlanetAnswered] = useState(false);

  // The planet file is asked for again when meta names a new one, so an open card follows the data.
  const planetHash = data.meta !== null && Object.hasOwn(data.meta.files.planets, company.id) ? data.meta.files.planets[company.id]! : null;
  // While no planet file row is held, it is asked for again on each new meta (a cached file costs nothing): a
  // stale or failed answer is retried, and a coin new since the file is found once the file has it.
  const generatedAt = data.meta?.generatedAt ?? null;
  const [askedFor, setAskedFor] = useState(generatedAt);
  if (fromFile === null && askedFor !== generatedAt) setAskedFor(generatedAt);

  useEffect(() => {
    let current = true;
    const settle = (loaded: LoadedPlanet | null): void => {
      const r = loaded?.file.memecoins.find((m) => m.mint === mint);
      if (!current) return;
      // Its time is the file's own, from the store: when the first meta named the file it actually returned.
      if (r !== undefined && loaded !== null) setFromFile({ row: fromPlanet(r, company.id), publishedAt: loaded.publishedAt });
      setPlanetAnswered(true);
    };
    store.loadPlanet(company.id).then(settle, () => settle(null));
    return () => {
      current = false;
    };
  }, [store, company.id, mint, planetHash, askedFor]);

  // Of the planet file's row and the row known at once, the one from the newer publish. A row known only from a
  // system.json body has no price, DEXes, details or links: it never replaces a planet file's row.
  const shown = useMemo((): Shown | null => {
    const k = known === null ? null : { row: known, publishedAt: knownAt(known, data) };
    if (fromFile === null) return k;
    if (k === null || k.publishedAt === null || k.row.nameFrom === 'arrivals' || k.row.nameFrom === null) return fromFile;
    return fromFile.publishedAt !== null && fromFile.publishedAt >= k.publishedAt ? fromFile : k;
  }, [fromFile, known, data]);
  const row = shown?.row ?? null;
  const tablesSettled = data.tablesState === 'ready' || data.tablesState === 'unavailable';
  const searching = row === null && !(planetAnswered && tablesSettled);
  useEffect(() => {
    // A faded coin is in no planet file and not in moons.json: only the full list has it. It is asked for only
    // once the planet file has answered without the coin, as the list is the largest download of the site.
    if (row === null && planetAnswered && data.tablesState === 'idle') store.needTables();
  }, [row, planetAnswered, data.tablesState, store]);

  // The heading is a new element once a searched coin is found: the focus moves to it instead of to the page.
  const wasMissing = useRef(row === null);
  useLayoutEffect(() => {
    const found = row !== null;
    if (found && wasMissing.current && (document.activeElement === null || document.activeElement === document.body)) {
      document.getElementById(headingId)?.focus();
    }
    wasMissing.current = !found;
  }, [row, headingId]);

  return (
    <section className="panel-card token-card" aria-labelledby={headingId}>
      {row !== null ? (
        <CoinCard shown={shown!} company={company} headingId={headingId} lifeReplay={lifeReplay} />
      ) : (
        <>
          <div className="card-title-row">
            <h2 id={headingId} className="card-title coin-title" tabIndex={-1}>
              {searching ? shortAddress(mint) : `Not found: ${shortAddress(mint)}`}
            </h2>
            {!searching && <CloseCard />}
          </div>
          {searching && <p className="panel-note">Looking for this token in the full list.</p>}
        </>
      )}
    </section>
  );
}
