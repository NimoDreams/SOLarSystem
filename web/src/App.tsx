import { ArrivalsFeed } from './cards/ArrivalsFeed.js';
import { SidePanel } from './cards/SidePanel.js';
import { useData } from './data/store.js';
import { useView } from './state/useView.js';
import { TablesPage } from './table/TablesPage.js';

/** The page shell: wordmark, freshness label, the ruled frame, the feed, the tables, the panel and the attribution. */
export function App() {
  const { freshness } = useData();
  const { view } = useView();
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
        <ArrivalsFeed />
        <main className="tables" aria-label="Tables">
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
