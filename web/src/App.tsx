import { useEffect } from 'react';
import { ArrivalsFeed } from './cards/ArrivalsFeed.js';
import { closeOpenDisclosure } from './cards/disclosure.js';
import { SidePanel } from './cards/SidePanel.js';
import { useData } from './data/store.js';
import { HowItWorks } from './how/HowItWorks.js';
import { HowLink } from './how/HowLink.js';
import { NARROW, useMediaQuery } from './state/media.js';
import { useView } from './state/useView.js';
import { TablesPage } from './table/TablesPage.js';

const TABLES_ID = 'tables';

/** The first stop of the keyboard: past the feed, straight to the tables. In place: the URL gains no hash. */
function SkipLink() {
  return (
    <a
      className="skip-link"
      href={`#${TABLES_ID}`}
      onClick={(e) => {
        e.preventDefault();
        document.getElementById(TABLES_ID)?.focus();
      }}
    >
      Skip to the tables
    </a>
  );
}

/** The page shell: wordmark, freshness label, the ruled frame, the feed, the tables, the panel and the attribution. */
export function App() {
  const { freshness } = useData();
  const { view } = useView();
  // Under 900 px an open panel covers the feed and the tables: they are inert behind it.
  const covered = useMediaQuery(NARROW, false) && view.company !== null;
  // The How it works page covers the whole app, which is inert behind it.
  const howOpen = view.how !== null;
  // A popover whose button is about to turn inert closes, as it does when How it works opens.
  useEffect(() => {
    if (covered) closeOpenDisclosure();
  }, [covered]);
  return (
    <>
      <div className="frame" inert={howOpen}>
        <SkipLink />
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
          <main id={TABLES_ID} className="tables" aria-label="Tables" tabIndex={-1} inert={covered}>
            <TablesPage />
          </main>
          <SidePanel />
        </div>
        <footer className="colophon">
          <HowLink className="colophon-link" to="">
            How it works
          </HowLink>
          <span className="attribution">Data by CoinGecko API</span>
        </footer>
      </div>
      <HowItWorks />
    </>
  );
}
