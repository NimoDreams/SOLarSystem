import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { flushSync } from 'react-dom';
import { ArrivalsFeed } from './cards/ArrivalsFeed.js';
import { closeOpenDisclosure } from './cards/disclosure.js';
import { SidePanel } from './cards/SidePanel.js';
import { useData } from './data/store.js';
import { HowItWorks } from './how/HowItWorks.js';
import { HowLink } from './how/HowLink.js';
import { SearchBox } from './search/SearchBox.js';
import { ChoicesCloseDrawer, Drawer } from './shell/Drawer.js';
import { ViewSwitch } from './shell/ViewSwitch.js';
import { NARROW, useMediaQuery } from './state/media.js';
import { FEATURES, hasWebGL, pageMode, type Features } from './state/scene.js';
import { useView } from './state/useView.js';
import { TablesPage } from './table/TablesPage.js';
import './shell/shell.css';

const TABLES_ID = 'tables';

/** The sky as the page mounts it; `onContextLost` hands the page back to the tables. */
export type SkyComponent = ComponentType<{ onContextLost?: () => void }>;

/**
 * The sky, fetched only when it is shown: it and three.js are in chunks of their own, so the page around it and the
 * tables never wait for them, and a browser that cannot draw the sky never downloads it.
 */
const loadSkyView = (): Promise<SkyComponent> => import('./scene/SkyView.js').then((m) => m.SkyView);

/** The first stop of the keyboard: past the feed, straight to the tables. In place: the URL gains no hash. */
function SkipLink({ onSkip }: { onSkip?: () => void }) {
  return (
    <a
      className="skip-link"
      href={`#${TABLES_ID}`}
      onClick={(e) => {
        e.preventDefault();
        onSkip?.();
        document.getElementById(TABLES_ID)?.focus();
      }}
    >
      Skip to the tables
    </a>
  );
}

/** The wordmark and the freshness label; on the tables page the search box too, at the right. */
function Masthead({ className, search = false }: { className: string; search?: boolean }) {
  const { freshness } = useData();
  return (
    <header className={className}>
      <h1 className="wordmark">
        <span className="wordmark-sol">SOL</span>arSystem
      </h1>
      <span className="freshness" aria-live="polite" title={freshness.detail}>
        {freshness.label}
      </span>
      {search && (
        <div className="masthead-search">
          <SearchBox />
        </div>
      )}
    </header>
  );
}

function Colophon({ className }: { className: string }) {
  return (
    <footer className={className}>
      <HowLink className="colophon-link" to="">
        How it works
      </HowLink>
      <span className="attribution">Data by CoinGecko API</span>
    </footer>
  );
}

/**
 * The tables page, exactly as it was before the sky: wordmark, freshness label, the ruled frame, the feed, the
 * tables, the panel and the attribution. `notice` says why the sky is not shown, when there is a reason to say.
 */
function TablesOnly({ notice }: { notice: string | null }) {
  const { view } = useView();
  // A company's panel or a constellation's is open.
  const panel = view.company !== null || view.constellation !== null;
  // Under 900 px an open panel covers the feed and the tables: they are inert behind it.
  const covered = useMediaQuery(NARROW, false) && panel;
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
        <Masthead className="masthead" search />
        {notice !== null && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <div className={panel ? 'workspace workspace-panel' : 'workspace'}>
          <ArrivalsFeed inert={covered} />
          <main id={TABLES_ID} className="tables" aria-label="Tables" tabIndex={-1} inert={covered}>
            <TablesPage />
          </main>
          <SidePanel settlesConstellation />
        </div>
        <Colophon className="colophon" />
      </div>
      <HowItWorks />
    </>
  );
}

/**
 * The sky as the page (visual direction 7.1): the sky fills the window; over it the wordmark and freshness label,
 * the view switch, the search box, the arrivals feed, the selection's panel and card, the tables' drawer, the compass strip (drawn
 * with the sky) and the attribution. The page around the sky is drawn at once; the sky joins it when its chunk is in.
 */
function SkyPage({ loadSky, onLost, replay }: { loadSky: () => Promise<SkyComponent>; onLost: () => void; replay: boolean }) {
  const { view, set } = useView();
  const howOpen = view.how !== null;
  const [Sky, setSky] = useState<SkyComponent | null>(null);
  useEffect(() => {
    let current = true;
    loadSky().then(
      (component) => {
        if (current) setSky(() => component);
      },
      // The chunk could not be fetched: the tables hold the same data.
      () => {
        if (current) onLost();
      },
    );
    return () => {
      current = false;
    };
  }, [loadSky, onLost]);
  return (
    <>
      <div className="sky-page" inert={howOpen}>
        {/* The drawer opens first, so the tables are in place (and not inert) when the focus moves to them. */}
        <SkipLink onSkip={() => flushSync(() => set({ mode: 'tables' }))} />
        <div className="sky-left">
          <Masthead className="masthead sky-masthead" />
          <ChoicesCloseDrawer>
            <ArrivalsFeed fold={false} />
          </ChoicesCloseDrawer>
        </div>
        <ViewSwitch />
        {/* Top right, above the selection's panel (design, "Where the visual direction is silent"). */}
        <div className="sky-search">
          <SearchBox />
        </div>
        <Drawer open={view.mode === 'tables'}>
          <main id={TABLES_ID} className="tables" aria-label="Tables" tabIndex={-1}>
            <TablesPage />
          </main>
        </Drawer>
        {Sky !== null && <Sky onContextLost={onLost} />}
        <div className="sky-side">
          {/* A coin's life is replayed from its card only here, once the sky (and with it the scrubber, whose unmount
              ends a replay) has mounted: a life pressed before then could outlive a sky that never arrives. */}
          <SidePanel lifeReplay={replay && Sky !== null} />
        </div>
        <Colophon className="colophon sky-colophon" />
      </div>
      <HowItWorks />
    </>
  );
}

/**
 * The page: the sky with the tables in a drawer, or the tables alone (under 900 px wide, without WebGL, and after the
 * sky lost its WebGL context, until a reload). WebGL is asked about once, before the sky's chunk is requested.
 * `webgl` and `loadSky` are this browser's by default; tests give their own.
 */
export function App(p: { features?: Features; webgl?: () => boolean; loadSky?: () => Promise<SkyComponent> } = {}) {
  const features = p.features ?? FEATURES;
  const narrow = useMediaQuery(NARROW, false);
  const [lost, setLost] = useState(false);
  const webgl = useRef<boolean | null>(null);
  if (features.sky && !narrow && webgl.current === null) webgl.current = (p.webgl ?? hasWebGL)();
  const page = pageMode(features, webgl.current ?? false, narrow, lost);
  const onLost = useCallback(() => setLost(true), []);
  if (page.mode === 'sky') return <SkyPage loadSky={p.loadSky ?? loadSkyView} onLost={onLost} replay={features.replay} />;
  return <TablesOnly notice={page.notice} />;
}
