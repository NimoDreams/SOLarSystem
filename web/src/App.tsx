import { ArrivalsFeed } from './cards/ArrivalsFeed.js';
import { SidePanel } from './cards/SidePanel.js';
import { useData } from './data/store.js';
import { NARROW, useMediaQuery } from './state/media.js';
import { useView } from './state/useView.js';
import { TablesPage } from './table/TablesPage.js';

/** The page shell: wordmark, freshness label, the ruled frame, the feed, the tables, the panel and the attribution. */
export function App() {
  const { freshness } = useData();
  const { view } = useView();
  // Under 900 px an open panel covers the feed and the tables: they are inert behind it.
  const covered = useMediaQuery(NARROW, false) && view.company !== null;
  return (
    <div className="frame">
      <header className="masthead">
        <h1 className="wordmark">
          <span className="wordmark-sol">SOL</span>arSystem
        </h1>
        <span className="freshness" aria-live="polite" title={freshness.detail}>
          {freshness.label}
        </span>
      </header>
      <div className={view.company === null ? 'workspace' : 'workspace workspace-panel'}>
        <ArrivalsFeed inert={covered} />
        <main className="tables" aria-label="Tables" inert={covered}>
          <TablesPage />
        </main>
        <SidePanel />
      </div>
      <footer className="colophon">
        <a className="colophon-link" href="?how=">
          How it works
        </a>
        <span className="attribution">Data by CoinGecko API</span>
      </footer>
    </div>
  );
}
