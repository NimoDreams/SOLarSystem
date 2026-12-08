import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useView } from '../src/state/useView.js';

const MINT = 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8';

function Probe({ id }: { id: string }) {
  const { view, set } = useView();
  return (
    <div data-testid={id}>
      <output>{JSON.stringify(view)}</output>
      <button onClick={() => set({ company: 'nvidia' })}>open</button>
      <button onClick={() => set({ company: null, coin: null })}>close</button>
      <button onClick={() => set({ q: 'abc' })}>type</button>
      <button onClick={() => set({ q: 'abcd' })}>type more</button>
      <button onClick={() => set({ tab: 'moons' })}>moons</button>
      <button onClick={() => set({ sort: { col: 'liquidity', desc: true }, q: 'x', tiers: ['dust'], planet: 'p' })}>filter</button>
      <button onClick={() => set({ tab: 'stars' })}>stars</button>
      <button onClick={() => set({ q: 'forced' }, { push: true })}>push q</button>
      <button onClick={() => set({ company: 'nvidia' }, { push: false })}>replace open</button>
      <button onClick={() => set({ company: 'nvidia', coin: MINT })}>coin</button>
      <button onClick={() => set({ mode: 'tables' })}>drawer</button>
      <button onClick={() => set({ launchpad: 'pump-fun' })}>launchpad</button>
    </div>
  );
}

const shown = (id = 'a') => JSON.parse(screen.getByTestId(id).querySelector('output')!.textContent!) as Record<string, unknown>;

const back = async () => {
  const popped = new Promise<void>((r) => window.addEventListener('popstate', () => r(), { once: true }));
  history.back();
  await act(async () => {
    await popped;
  });
};

const click = (name: string, id = 'a'): void => {
  const button = within(screen.getByTestId(id)).getByRole('button', { name });
  fireEvent.click(button);
};

beforeEach(() => {
  history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useView', () => {
  it('reads the view from the URL', () => {
    history.replaceState(null, '', '/?tab=moons&q=hi');
    render(<Probe id="a" />);
    expect(shown()).toMatchObject({ tab: 'moons', q: 'hi' });
  });

  it('opening a card pushes history and Back closes it', async () => {
    render(<Probe id="a" />);
    const start = history.length;
    click('open');
    expect(window.location.search).toBe('?company=nvidia');
    expect(window.location.pathname).toBe('/');
    expect(history.length).toBe(start + 1);
    expect(shown().company).toBe('nvidia');
    await back();
    expect(window.location.search).toBe('');
    expect(shown().company).toBeNull();
  });

  it('typing in the filter replaces the entry instead of pushing', async () => {
    render(<Probe id="a" />);
    const start = history.length;
    click('type');
    click('type more');
    expect(window.location.search).toBe('?q=abcd');
    expect(history.length).toBe(start);
    expect(shown().q).toBe('abcd');
  });

  it('does not push a duplicate entry when nothing changed', async () => {
    render(<Probe id="a" />);
    click('open');
    const n = history.length;
    click('open');
    expect(history.length).toBe(n);
  });

  it('an explicit push option wins either way', async () => {
    render(<Probe id="a" />);
    const start = history.length;
    click('push q');
    expect(history.length).toBe(start + 1);
    click('replace open');
    expect(history.length).toBe(start + 1);
    expect(window.location.search).toBe('?q=forced&company=nvidia');
  });

  it('selecting another tab pushes and clears sort, text and filters but keeps company, coin and how', async () => {
    history.replaceState(null, '', `/?tab=planets&sort=-volume&q=a&tier=dust&planet=p&origin=o&age=1-2&liq=5&company=nvidia&coin=${MINT}&how=x`);
    render(<Probe id="a" />);
    const start = history.length;
    click('moons');
    expect(window.location.search).toBe(`?tab=moons&company=nvidia&coin=${MINT}&how=x`);
    expect(history.length).toBe(start + 1);
    click('filter');
    expect(shown()).toMatchObject({ sort: { col: 'liquidity', desc: true }, q: 'x', tiers: ['dust'], planet: 'p' });
    click('stars');
    expect(shown()).toMatchObject({ tab: 'stars', sort: null, q: '', tiers: null, planet: null, company: 'nvidia', how: 'x' });
  });

  it('shares one state between every component that uses it', async () => {
    render(
      <>
        <Probe id="a" />
        <Probe id="b" />
      </>,
    );
    click('type', 'a');
    expect(shown('b').q).toBe('abc');
    click('open', 'b');
    expect(shown('a').company).toBe('nvidia');
    await back();
    expect(shown('a').company).toBeNull();
    expect(shown('b').company).toBeNull();
  });

  it('still updates the view and every subscriber when the browser refuses to write the URL', async () => {
    render(
      <>
        <Probe id="a" />
        <Probe id="b" />
      </>,
    );
    const refuse = (): never => {
      throw new DOMException('too many calls', 'SecurityError');
    };
    const push = vi.spyOn(history, 'pushState').mockImplementation(refuse);
    const replace = vi.spyOn(history, 'replaceState').mockImplementation(refuse);
    expect(() => click('open')).not.toThrow();
    expect(push).toHaveBeenCalled();
    expect(window.location.search).toBe('');
    expect(shown('a').company).toBe('nvidia');
    expect(shown('b').company).toBe('nvidia');
    expect(() => click('type')).not.toThrow();
    expect(replace).toHaveBeenCalled();
    expect(shown('b')).toMatchObject({ company: 'nvidia', q: 'abc' });
    // Once the browser writes again, the URL catches up with the view.
    push.mockRestore();
    replace.mockRestore();
    click('type more');
    expect(window.location.search).toBe('?q=abcd&company=nvidia');
    expect(shown('a')).toMatchObject({ company: 'nvidia', q: 'abcd' });
  });

  it('after a refused write, Back shows the URL the browser holds', async () => {
    render(<Probe id="a" />);
    click('open');
    vi.spyOn(history, 'pushState').mockImplementation(() => {
      throw new DOMException('too many calls', 'SecurityError');
    });
    click('moons');
    expect(shown()).toMatchObject({ tab: 'moons', company: 'nvidia' });
    vi.restoreAllMocks();
    await back();
    expect(shown()).toMatchObject({ tab: 'planets', company: null });
  });

  it('opens on defaults from a mangled URL without throwing', () => {
    history.replaceState(null, '', '/?tab=nope&coin=zzz&q=' + 'a'.repeat(5000));
    render(<Probe id="a" />);
    expect(shown()).toMatchObject({ tab: 'planets', coin: null });
    expect((shown().q as string).length).toBe(64);
  });

  it('keeps the same view object while the URL does not change', () => {
    history.replaceState(null, '', '/?q=hi');
    const seen: unknown[] = [];
    function Spy() {
      seen.push(useView().view);
      return null;
    }
    const { rerender } = render(<Spy />);
    rerender(<Spy />);
    expect(seen[1]).toBe(seen[0]);
  });

  it('opening the drawer pushes history and Back closes it', async () => {
    render(<Probe id="a" />);
    const pushed = vi.spyOn(history, 'pushState');
    click('drawer');
    expect(window.location.search).toBe('?view=tables');
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(shown()).toMatchObject({ mode: 'tables' });
    await back();
    expect(shown()).toMatchObject({ mode: 'sky' });
  });

  it('a launchpad and a selection are exclusive: opening one closes the other, each a new entry', async () => {
    history.replaceState(null, '', `/?company=nvidia&coin=${MINT}&constellation=solana`);
    render(<Probe id="a" />);
    click('launchpad');
    expect(window.location.search).toBe('?launchpad=pump-fun');
    click('open');
    expect(window.location.search).toBe('?company=nvidia');
    expect(shown().launchpad).toBeNull();
    await back();
    expect(shown().launchpad).toBe('pump-fun');
    await back();
    expect(shown()).toMatchObject({ company: 'nvidia', coin: MINT, constellation: 'solana', launchpad: null });
  });
});
