import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ArrivalsFeed } from './cards/ArrivalsFeed.js';
import { closeOpenDisclosure } from './cards/disclosure.js';
import { SidePanel } from './cards/SidePanel.js';
import { useData } from './data/store.js';
import { testSceneNoteFor } from './scene/stress.js';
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

/** The sky as the page mounts it; `onContextLost` hands the page back to the tables; `compact` makes it the strip. */
export type SkyComponent = ComponentType<{ onContextLost?: () => void; compact?: boolean }>;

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
 * The sky's component, once its chunk is in; null until then. A chunk that cannot be fetched hands the page back to
 * the tables (`onLost`): they hold the same data.
 */
function useSkyComponent(loadSky: () => Promise<SkyComponent>, onLost: () => void): SkyComponent | null {
  const [Sky, setSky] = useState<SkyComponent | null>(null);
  useEffect(() => {
    let current = true;
    loadSky().then(
      (component) => {
        if (current) setSky(() => component);
      },
      () => {
        if (current) onLost();
      },
    );
    return () => {
      current = false;
    };
  }, [loadSky, onLost]);
  return Sky;
}

/**
 * The tables page, exactly as it was before the sky: wordmark, freshness label, the ruled frame, the feed, the
 * tables, the panel and the attribution. `notice` says why the sky is not shown, when there is a reason to say.
 * `strip` is the sky as a strip between the masthead and the workspace (under 900 px with WebGL, call 10).
 */
function TablesOnly({ notice, strip }: { notice: string | null; strip?: ReactNode }) {
  const { view } = useView();
  // A company's panel, a constellation's or a launchpad's is open.
  const panel = view.company !== null || view.constellation !== null || view.launchpad !== null;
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
      <div className={strip === undefined ? 'frame' : 'frame frame-strip'} inert={howOpen}>
        <SkipLink />
        <Masthead className="masthead" search />
        {notice !== null && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {strip !== undefined && (
          // An open panel covers the workspace only: the strip above it stays in view and takes input, so a tap there
          // changes the selection and the panel with it.
          <div className="sky-strip">{strip}</div>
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

/** The sky in the strip, once its chunk is in. */
function SkyStrip({ loadSky, onLost }: { loadSky: () => Promise<SkyComponent>; onLost: () => void }) {
  const Sky = useSkyComponent(loadSky, onLost);
  return Sky === null ? null : <Sky compact onContextLost={onLost} />;
}

/**
 * The page under 900 px with WebGL (call 10): the tables page, with the sky as a strip between the masthead and the
 * workspace. No feed, compass or scrubber over the sky; no coin's life replay.
 */
function StripPage({ loadSky, onLost }: { loadSky: () => Promise<SkyComponent>; onLost: () => void }) {
  // Dev only: the strip has no compass to say a test scene is on, so the page does, above the strip in normal flow.
  const note = import.meta.env.DEV ? testSceneNoteFor(window.location.search) : null;
  return <TablesOnly notice={note} strip={<SkyStrip loadSky={loadSky} onLost={onLost} />} />;
}

/**
 * The sky as the page (visual direction 7.1): the sky fills the window; over it the wordmark and freshness label,
 * the view switch, the search box, the arrivals feed, the selection's panel and card, the tables' drawer, the compass strip (drawn
 * with the sky) and the attribution. The page around the sky is drawn at once; the sky joins it when its chunk is in.
 */
function SkyPage({ loadSky, onLost, replay }: { loadSky: () => Promise<SkyComponent>; onLost: () => void; replay: boolean }) {
  const { view, set } = useView();
  const howOpen = view.how !== null;
  const Sky = useSkyComponent(loadSky, onLost);
  return (
    <>
      <div className="sky-page" inert={howOpen}>
        {/* The drawer opens first, so the tables are in place (and not inert) when the focus moves to them. */}
        <SkipLink onSkip={() => flushSync(() => set({ mode: 'tables' }))} />
        <div className="sky-left">
          <Masthead className="masthead sky-masthead" />
          <ChoicesCloseDrawer>
            <ArrivalsFeed fold="sky" />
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
 * The page: the sky with the tables in a drawer; under 900 px wide the tables with the sky as a strip above; or the
 * tables alone (without WebGL, and after the sky failed, until a reload). WebGL is asked about once, at any width,
 * before the sky's chunk is requested. Crossing 900 px swaps the strip and the sky: one sky is mounted at a time.
 * `webgl` and `loadSky` are this browser's by default; tests give their own.
 */
export function App(p: { features?: Features; webgl?: () => boolean; loadSky?: () => Promise<SkyComponent> } = {}) {
  const features = p.features ?? FEATURES;
  const narrow = useMediaQuery(NARROW, false);
  const [lost, setLost] = useState(false);
  const webgl = useRef<boolean | null>(null);
  if (features.sky && webgl.current === null) webgl.current = (p.webgl ?? hasWebGL)();
  const page = pageMode(features, webgl.current ?? false, narrow, lost);
  const onLost = useCallback(() => setLost(true), []);
  const loadSky = p.loadSky ?? loadSkyView;
  if (page.mode === 'sky') return <SkyPage loadSky={loadSky} onLost={onLost} replay={features.replay} />;
  if (page.mode === 'strip') return <StripPage loadSky={loadSky} onLost={onLost} />;
  return <TablesOnly notice={page.notice} />;
}
