import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReplayStore } from '../src/replay/store.js';
import { SearchBox } from '../src/search/SearchBox.js';
import { at, dataFrom, fakeStore, renderWith } from './cards-helpers.js';
import { addr, chunk, company, row, T0 } from './data-fixtures.js';
import { fakeFrames } from './replay/frames.js';

const { planet: _none, ...TESLA } = company({ id: 'tesla', symbol: 'tsla', name: 'Tesla', kind: 'star' });
const COMPANIES = [company(), TESLA];
const DOG = addr('dog');
const ROWS = [row({ mint: DOG, name: 'Nvidia Dog', symbol: 'NDOG', tier: 'moon' }), row({ mint: addr('htm'), name: '<b>x</b>', symbol: 'HTM' })];

const READY = dataFrom({ companies: COMPANIES, chunks: [chunk(ROWS)] });
const LOADING = dataFrom({ companies: COMPANIES, tablesState: 'loading' });
const UNAVAILABLE = dataFrom({ companies: COMPANIES, tablesState: 'unavailable' });

const box = (): HTMLInputElement => screen.getByRole('combobox', { name: 'Search' });
const options = (): HTMLElement[] => screen.queryAllByRole('option');
const status = (): string => document.querySelector('.search [role="status"]')!.textContent ?? '';
const type = (text: string): void => {
  fireEvent.focus(box());
  fireEvent.change(box(), { target: { value: text } });
};
const key = (k: string): void => void fireEvent.keyDown(box(), { key: k });

beforeEach(() => at(''));
afterEach(() => cleanup());

describe('the search box', () => {
  it('is a combobox: typing lists results, the arrows move, Enter chooses', () => {
    renderWith(fakeStore(READY), <SearchBox />);
    const input = box();
    expect(input.getAttribute('type')).toBe('search');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('maxlength')).toBe('64');
    expect(input.getAttribute('placeholder')).toBe('company, ticker, memecoin or address');
    type('nv');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    const list = screen.getByRole('listbox');
    expect(input.getAttribute('aria-controls')).toBe(list.id);
    expect(options().map((o) => o.textContent)).toEqual(['NVIDIA NVDA · Planet', 'Nvidia Dog moon on NVDA']);
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    expect(options()[0]!.getAttribute('aria-selected')).toBe('true');
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[1]!.id);
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    key('ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[1]!.id);
    key('Enter');
    expect(window.location.search).toBe(`?company=nvidia&coin=${DOG}`);
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  it('chooses a row by pointer too', () => {
    renderWith(fakeStore(READY), <SearchBox />);
    type('tesla');
    fireEvent.click(options()[0]!);
    expect(window.location.search).toBe('?company=tesla');
  });

  it('asks for the tables on its first focus only', () => {
    const store = fakeStore(LOADING);
    renderWith(store, <SearchBox />);
    expect(store.needTables).not.toHaveBeenCalled();
    fireEvent.focus(box());
    fireEvent.blur(box());
    fireEvent.focus(box());
    expect(store.needTables).toHaveBeenCalledTimes(1);
  });

  it('says "Memecoins are loading." until the tables are in, and still lists companies', () => {
    const store = fakeStore(LOADING);
    renderWith(store, <SearchBox />);
    type('nv');
    expect(status()).toBe('Memecoins are loading.');
    expect(options().map((o) => o.textContent)).toEqual(['NVIDIA NVDA · Planet']);
    store.update(READY);
    expect(status()).toBe('');
    expect(options()).toHaveLength(2);
  });

  it('says "Memecoins could not be loaded; showing companies only." when the tables are unavailable', () => {
    renderWith(fakeStore(UNAVAILABLE), <SearchBox />);
    type('tsla');
    expect(status()).toBe('Memecoins could not be loaded; showing companies only.');
    expect(options().map((o) => o.textContent)).toEqual(['Tesla TSLA · Star']);
  });

  it('says "Nothing matches." for a query with no result', () => {
    renderWith(fakeStore(READY), <SearchBox />);
    type('zzzz');
    expect(status()).toBe('Nothing matches.');
    expect(options()).toEqual([]);
    expect(box().getAttribute('aria-expanded')).toBe('false');
    // Nothing is said with nothing typed.
    type('');
    expect(status()).toBe('');
  });

  it('choosing a company writes company, clears coin and constellation, shows the sky, and empties the box', () => {
    at(`?view=tables&company=tesla&coin=${DOG}&constellation=solana`);
    renderWith(fakeStore(READY), <SearchBox />);
    type('nvda');
    key('Enter');
    expect(window.location.search).toBe('?company=nvidia');
    expect(box().value).toBe('');
    expect(options()).toEqual([]);
  });

  it('choosing a coin writes its company and its mint', () => {
    renderWith(fakeStore(READY), <SearchBox />);
    type('ndog');
    key('Enter');
    expect(window.location.search).toBe(`?company=nvidia&coin=${DOG}`);
  });

  it('finds a coin by its pasted mint', () => {
    renderWith(fakeStore(READY), <SearchBox />);
    type(` ${DOG} `);
    expect(options().map((o) => o.textContent)).toEqual(['Nvidia Dog moon on NVDA']);
  });

  it('Esc empties and closes the box and does not reach the sky', () => {
    at('?company=nvidia');
    const page = vi.fn();
    document.addEventListener('keydown', page);
    try {
      renderWith(fakeStore(READY), <SearchBox />);
      type('nv');
      key('Escape');
      expect(box().value).toBe('');
      expect(box().getAttribute('aria-expanded')).toBe('false');
      expect(page).not.toHaveBeenCalled();
      expect(window.location.search).toBe('?company=nvidia');
    } finally {
      document.removeEventListener('keydown', page);
    }
  });

  it('"/" focuses it, but not from a text field, and not while How it works is open', () => {
    renderWith(
      fakeStore(READY),
      <>
        <input aria-label="Filter" />
        <SearchBox />
      </>,
    );
    const slash = (target: Element) => fireEvent.keyDown(target, { key: '/' });
    expect(slash(document.body)).toBe(false);
    expect(document.activeElement).toBe(box());
    box().blur();

    const filter = screen.getByRole('textbox', { name: 'Filter' });
    filter.focus();
    expect(slash(filter)).toBe(true);
    expect(document.activeElement).toBe(filter);
    filter.blur();

    // With a modifier it is someone else's key.
    fireEvent.keyDown(document.body, { key: '/', ctrlKey: true });
    expect(document.activeElement).not.toBe(box());

    at('?how=');
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(slash(document.body)).toBe(true);
    expect(document.activeElement).not.toBe(box());
  });

  it('shows names as text', () => {
    renderWith(fakeStore(READY), <SearchBox />);
    type('htm');
    const option = options()[0]!;
    expect(option.textContent).toBe('<b>x</b> asteroid on NVDA');
    expect(option.querySelector('b')).toBeNull();
  });

  it('choosing during a replay leaves the replay running', () => {
    const f = fakeFrames();
    const replay = createReplayStore({ nowSec: () => T0, raf: f.raf, caf: f.caf, reducedMotion: () => false });
    renderWith(fakeStore(READY), <SearchBox />, T0, replay);
    act(() => replay.dispatch({ type: 'play' }));
    act(() => f.frames(5));
    expect(replay.get().playing).toBe(true);
    type('nvda');
    key('Enter');
    expect(window.location.search).toBe('?company=nvidia');
    act(() => f.frames(5));
    expect(replay.get().t).not.toBeNull();
    expect(replay.get().playing).toBe(true);
  });

  it('labels each row with its title and, in italic, what it is', () => {
    renderWith(fakeStore(READY), <SearchBox />);
    type('nvda');
    const option = options()[0]!;
    expect(within(option).getByText('NVDA · Planet').tagName).toBe('I');
  });
});
