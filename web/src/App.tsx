import { useData } from './data/store.js';
import { TablesPage } from './table/TablesPage.js';

/** The page shell: wordmark, freshness label, the ruled frame, the tables region and the attribution. */
export function App() {
  const { freshness } = useData();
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
      <main className="tables" aria-label="Tables">
        <TablesPage />
      </main>
      <footer className="colophon">
        <a className="colophon-link" href="?how=">
          How it works
        </a>
        <span className="attribution">Data by CoinGecko API</span>
      </footer>
    </div>
  );
}
