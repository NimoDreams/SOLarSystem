import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { createStore, StoreProvider, type Data, type Store } from '../src/data/store.js';

// The tables page: these tests are about it, and jsdom has no WebGL to ask for.
const NO_WEBGL = (): boolean => false;

afterEach(cleanup);

/** A store that has fetched nothing: it never starts. */
const idle = (): Store =>
  createStore({
    fetcher: () => Promise.reject(new Error('no network in tests')),
    base: '/data/v1/',
    now: () => 0,
    sample: false,
    setTimer: (() => 0) as unknown as typeof setTimeout,
    isHidden: () => false,
  });

const renderApp = (store: Store = idle()) =>
  render(
    <StoreProvider store={store}>
      <App webgl={NO_WEBGL} />
    </StoreProvider>,
  );

describe('the shell', () => {
  it('shows the wordmark, the attribution and the How it works link', () => {
    renderApp();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('SOLarSystem');
    expect(screen.getByText('SOL').className).toBe('wordmark-sol');
    expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('?how=');
  });

  it('starts with a skip link to the tables, which moves the focus to the main region', () => {
    renderApp();
    const tabbable = [...document.body.querySelectorAll<HTMLElement>('a[href], button, input, select, [tabindex]')].filter((el) => el.tabIndex >= 0);
    const skip = tabbable[0]!;
    expect(skip.tagName).toBe('A');
    expect(skip.textContent).toBe('Skip to the tables');
    expect(skip.className).toBe('skip-link');
    const before = window.location.href;
    fireEvent.click(skip);
    const main = screen.getByRole('main');
    expect(document.activeElement).toBe(main);
    expect(main.tabIndex).toBe(-1);
    expect(skip.getAttribute('href')).toBe(`#${main.id}`);
    expect(window.location.href).toBe(before);
  });

  it('has a freshness label that says Loading, and a main region for the tables', () => {
    const { container } = renderApp();
    expect(container.querySelector('.freshness')?.textContent).toBe('Loading');
    expect(screen.getByRole('main')).toBeTruthy();
  });

  it("shows the store's freshness label, with its detail as the title, and follows it", () => {
    const store = idle();
    let data: Data = { ...store.get(), freshness: { label: 'LIVE', tone: 'live', detail: 'Data as of 5 Dec 2026, 00:20:00 UTC' } };
    const listeners = new Set<() => void>();
    const fake: Store = {
      ...store,
      get: () => data,
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
    const { container } = renderApp(fake);
    const label = container.querySelector('.freshness')!;
    expect(label.textContent).toBe('LIVE');
    expect(label.getAttribute('title')).toBe('Data as of 5 Dec 2026, 00:20:00 UTC');
    act(() => {
      data = { ...data, freshness: { label: 'Paused', tone: 'plain', detail: 'x' } };
      for (const fn of listeners) fn();
    });
    expect(label.textContent).toBe('Paused');
  });

  it('cannot render without a store', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => render(<App webgl={NO_WEBGL} />)).toThrow(/StoreProvider/);
    } finally {
      quiet.mockRestore();
    }
  });
});
