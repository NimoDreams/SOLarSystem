import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { SidePanel } from './cards/SidePanel.js';
import { browserFetcher } from './data/fetch.js';
import { createStore, StoreProvider } from './data/store.js';
import './theme/fonts.css';
import './theme/tokens.css';
import './theme/base.css';

const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root element');

const store = createStore({
  // Every injected function is a wrapper that calls the global: a global passed by reference is
  // called by the store without its own `this`, which browsers refuse ("Illegal invocation").
  fetcher: (url) => browserFetcher(url),
  base: import.meta.env.VITE_DATA_BASE,
  now: () => Date.now(),
  sample: import.meta.env.VITE_SAMPLE === '1',
  setTimer: ((fn: () => void, ms?: number) => setTimeout(fn, ms)) as typeof setTimeout,
  isHidden: () => document.hidden,
});
document.addEventListener('visibilitychange', () => store.visibilityChanged());
store.start();

/** Draws the page: the app, or in a dev build what stands in for it. */
function render(page: ReactNode): void {
  createRoot(root!).render(
    <StrictMode>
      <StoreProvider store={store}>{page}</StoreProvider>
    </StrictMode>,
  );
}

// The sky is not the page yet (plan 4, task 5 makes it so): only a dev build shows it, with the selection's panel, at `/?scene=1`.
// The condition starts with the build flag so that a production build drops the branch, and the scene with it.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('scene') === '1') {
  void import('./scene/SkyView.js').then(({ SkyView }) =>
    render(
      <div className="sky-page">
        <SkyView />
        <div className="sky-page-panel">
          <SidePanel />
        </div>
        <span className="sky-page-attribution">Data by CoinGecko API</span>
      </div>,
    ),
  );
} else {
  render(<App />);
}
