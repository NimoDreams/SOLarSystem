import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { browserFetcher } from './data/fetch.js';
import { createStore, StoreProvider } from './data/store.js';
import './theme/fonts.css';
import './theme/tokens.css';
import './theme/base.css';

const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root element');

const store = createStore({
  fetcher: browserFetcher,
  base: import.meta.env.VITE_DATA_BASE,
  now: Date.now,
  sample: import.meta.env.VITE_SAMPLE === '1',
  setTimer: setTimeout,
  isHidden: () => document.hidden,
});
document.addEventListener('visibilitychange', () => store.visibilityChanged());
store.start();

createRoot(root).render(
  <StrictMode>
    <StoreProvider store={store}>
      <App />
    </StoreProvider>
  </StrictMode>,
);
