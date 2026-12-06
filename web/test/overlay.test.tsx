import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { at, dataFrom, fakeStore, renderWith } from './cards-helpers.js';
import { arrival, company } from './data-fixtures.js';

// The tables page: these tests are about it, and jsdom has no WebGL to ask for.
const NO_WEBGL = (): boolean => false;

/** A matchMedia whose answers the test sets: `narrow` matches the under-900 px query only. */
function mockMedia(narrow: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('max-width: 899.98px') ? narrow : q.includes('min-width: 1200px') ? !narrow : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
  vi.unstubAllGlobals();
});

const app = () => renderWith(fakeStore(dataFrom({ companies: [company()] })), <App webgl={NO_WEBGL} />);
const tables = (): HTMLElement => screen.getByRole('main', { name: 'Tables' });
const feed = (): Element => document.querySelector('.feed')!;

describe('the panel over the tables on a narrow screen', () => {
  it('makes the feed and the tables inert while a panel covers them, and keeps the attribution', () => {
    mockMedia(true);
    at('?company=nvidia');
    app();
    expect(tables().hasAttribute('inert')).toBe(true);
    expect(feed().hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.side-panel')!.closest('[inert]')).toBeNull();
    expect(screen.getByText('Data by CoinGecko API').closest('[inert]')).toBeNull();
  });

  it('treats a constellation\'s panel as a panel: the tables make room, and on a narrow screen are inert behind it', () => {
    mockMedia(true);
    at('?constellation=solana');
    app();
    expect(document.querySelector('.workspace-panel')).not.toBeNull();
    expect(tables().hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.side-panel')!.closest('[inert]')).toBeNull();
  });

  it('closes an open popover when the panel starts to cover the app', () => {
    mockMedia(true);
    renderWith(fakeStore(dataFrom({ companies: [company()], arrivals: [arrival()] })), <App webgl={NO_WEBGL} />);
    const why = document.querySelector<HTMLButtonElement>('.feed-why')!;
    fireEvent.click(why);
    expect(why.getAttribute('aria-expanded')).toBe('true');
    act(() => {
      window.history.pushState(null, '', '/?company=nvidia');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(tables().hasAttribute('inert')).toBe(true);
    expect(why.getAttribute('aria-expanded')).toBe('false');
    expect(document.body.querySelector('.popover')).toBeNull();
  });

  it('leaves them alone with no panel open, or on a wide screen', () => {
    mockMedia(true);
    app();
    expect(tables().hasAttribute('inert')).toBe(false);
    expect(feed().hasAttribute('inert')).toBe(false);
    cleanup();
    mockMedia(false);
    at('?company=nvidia');
    app();
    expect(tables().hasAttribute('inert')).toBe(false);
    expect(feed().hasAttribute('inert')).toBe(false);
  });
});
