// The launchpad card (round-two design, 4): what one launchpad has in the sky now, summed in the browser from the
// table files (`launchpadSummary`). Opening it asks for those files; until they are in it says so and shows no figure.
// All text is React text: names and symbols from the published files are never markup.
import { LAUNCHPAD_SITES, launchpadNamed, lookup } from '@solarsystem/shared';
import { useEffect, useId, useMemo } from 'react';
import { useData, useStore } from '../data/store.js';
import { coinLabel, count, money } from '../format.js';
import { useNow } from '../state/now.js';
import { useView } from '../state/useView.js';
import { planetLabel } from '../table/columns.js';
import { Figure, SOURCE, sourceLine } from './Figure.js';
import { launchpadSummaryOf } from './launchpad.js';
import { ExternalLink, LinkIcons } from './Links.js';

/** What the card counts, said plainly: no figure on it reads as a lifetime total. */
export const LAUNCHPAD_COUNTS =
  'These count the coins from this launchpad that reference a stock and are in the sky now: moons, and the asteroids and dust of the belts. ' +
  'Not everything it has ever launched; faded coins and coins of stars are not counted.';

/** `sites`: the hand-kept list of launchpad sites (shared/src/sites.ts); a test may give its own. Null for a dex that is not one of the five. */
export function LaunchpadPanel({ dex, sites = LAUNCHPAD_SITES }: { dex: string; sites?: Readonly<Record<string, string>> }) {
  const { coins, companies, tablesState, tablesAsOf } = useData();
  const store = useStore();
  const { set } = useView();
  const now = useNow();
  const headingId = useId();
  const pad = launchpadNamed(dex);
  // The figures come from the table files, which the tables page loads too: asked for once, when not yet asked.
  useEffect(() => {
    if (pad !== null && tablesState === 'idle') store.needTables();
  }, [pad, tablesState, store]);
  const ready = tablesState === 'ready';
  const s = useMemo(() => (ready ? launchpadSummaryOf(dex, coins, companies) : null), [ready, dex, coins, companies]);
  if (pad === null) return null;
  const site = lookup(sites, pad.dex);
  const none = s !== null && s.moons + s.belt === 0;
  return (
    <section className="panel-card launchpad-card" aria-labelledby={headingId}>
      <header className="card-header">
        <div className="card-title-row">
          <h2 id={headingId} className="card-title panel-title" tabIndex={-1}>
            {pad.name}
          </h2>
          <button type="button" className="text-button card-close" onClick={() => set({ launchpad: null })}>
            Close
          </button>
        </div>
        <p className="card-sub">Launchpad · in the sky now</p>
      </header>
      <p className="panel-note">{LAUNCHPAD_COUNTS}</p>
      {s === null ? (
        <p className="panel-note" role="status">
          {tablesState === 'unavailable' ? 'The figures could not be loaded.' : 'Loading the figures.'}
        </p>
      ) : (
        <>
          <div className="figure-grid">
            <Figure label="Moons" value={count(s.moons)} source={SOURCE.recorded} at={tablesAsOf} />
            <Figure label="Belt asteroids" value={count(s.belt)} source={SOURCE.recorded} at={tablesAsOf} note="Asteroids and dust together." />
            <Figure
              label="Combined 24h volume"
              value={money(s.volume24hUsd)}
              source={SOURCE.pools}
              at={tablesAsOf}
              note="The sum of these coins' 24 hour volume; a coin with no figure counts as none."
            />
            <Figure
              label="Combined liquidity"
              value={money(s.liquidityUsd)}
              source={SOURCE.pools}
              at={tablesAsOf}
              note="The sum of these coins' liquidity; a coin with no figure counts as none."
            />
          </div>
          {none ? (
            <p className="panel-note">None of its coins are in the sky now.</p>
          ) : (
            <>
              <table className="mini-table launchpad-planets">
                <caption>Planets with the most of its coins</caption>
                <thead>
                  <tr>
                    <th scope="col">Planet</th>
                    <th scope="col" className="num">
                      Coins
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.planets.map((p) => (
                    <tr key={p.companyId}>
                      <td>
                        <button type="button" className="text-button" onClick={() => set({ company: p.companyId })}>
                          {planetLabel({ id: p.companyId, symbol: p.symbol, name: p.name })}
                        </button>
                      </td>
                      <td className="num">{count(p.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="mini-table launchpad-coins">
                <caption>Its biggest coins by 24h volume</caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col" className="num">
                      24h volume
                    </th>
                    <th scope="col">Links</th>
                  </tr>
                </thead>
                <tbody>
                  {s.coins.map((c) => (
                    <tr key={`${c.mint}|${c.companyId}`}>
                      <td>
                        <button type="button" className="text-button" onClick={() => set({ company: c.companyId, coin: c.mint })}>
                          {coinLabel(c)}
                        </button>
                      </td>
                      <td className="num">{money(c.volume24hUsd)}</td>
                      <td>
                        <LinkIcons mint={c.mint} topPool={c.topPool} small />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <p className="panel-note">{sourceLine(SOURCE.pools, tablesAsOf, now)}</p>
        </>
      )}
      {site !== null && (
        <p className="card-line">
          <ExternalLink href={site}>Its own site</ExternalLink>
        </p>
      )}
    </section>
  );
}
