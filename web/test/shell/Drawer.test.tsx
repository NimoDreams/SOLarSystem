import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Drawer } from '../../src/shell/Drawer.js';
import { useView } from '../../src/state/useView.js';
import { TablesPage } from '../../src/table/TablesPage.js';
import { at, dataFrom, fakeStore, renderWith } from '../cards-helpers.js';
import { company } from '../data-fixtures.js';

const DATA = dataFrom({ companies: [company(), company({ id: 'tesla', symbol: 'tsla', name: 'Tesla' })] });

/** The drawer as the sky page holds it: open while the URL says view=tables. */
function Page() {
  const { view } = useView();
  return (
    <Drawer open={view.mode === 'tables'}>
      <TablesPage />
    </Drawer>
  );
}

const drawer = (): HTMLElement => document.querySelector<HTMLElement>('.drawer')!;

const back = async (): Promise<void> => {
  const popped = new Promise<void>((r) => window.addEventListener('popstate', () => r(), { once: true }));
  window.history.back();
  await act(async () => {
    await popped;
  });
};

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the tables drawer', () => {
  it('is inert while closed, so nothing in it can be reached, and reachable once open', () => {
    renderWith(fakeStore(DATA), <Page />);
    expect(drawer().hasAttribute('inert')).toBe(true);
    expect(drawer().className).toBe('drawer');
    at('?view=tables');
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(drawer().hasAttribute('inert')).toBe(false);
    expect(drawer().className).toBe('drawer drawer-open');
    const tab = screen.getByRole('tab', { name: 'Planets' });
    tab.focus();
    expect(document.activeElement).toBe(tab);
  });

  it('choosing a row selects it and closes the drawer in one history entry; Back reopens it where it was', async () => {
    at('?view=tables&sort=-ticker');
    renderWith(fakeStore(DATA), <Page />);
    const pushed = vi.spyOn(window.history, 'pushState');
    const row = [...drawer().querySelectorAll<HTMLElement>('tr[data-key]')].find((r) => r.textContent?.includes('Tesla'))!;
    fireEvent.click(row);
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?sort=-ticker&company=tesla');
    expect(drawer().hasAttribute('inert')).toBe(true);

    await back();
    expect(window.location.search).toBe('?view=tables&sort=-ticker');
    expect(drawer().hasAttribute('inert')).toBe(false);
    expect(screen.getByRole('columnheader', { name: /Ticker/ }).getAttribute('aria-sort')).toBe('descending');
  });

  it('Esc inside closes it, but not from a field', () => {
    at('?view=tables');
    renderWith(fakeStore(DATA), <Page />);
    fireEvent.keyDown(drawer().querySelector('input')!, { key: 'Escape' });
    expect(window.location.search).toBe('?view=tables');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Planets' }), { key: 'Escape' });
    expect(window.location.search).toBe('');
    expect(drawer().hasAttribute('inert')).toBe(true);
  });
});
