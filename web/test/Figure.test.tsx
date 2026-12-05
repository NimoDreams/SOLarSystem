import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { Figure } from '../src/cards/Figure.js';
import { when } from '../src/format.js';
import { NowProvider } from '../src/state/now.js';
import { T0 } from './data-fixtures.js';

afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

const at = (ui: React.ReactNode) => render(<NowProvider value={T0}>{ui}</NowProvider>);

/** The element a disclosure button controls. */
const controlled = (button: HTMLElement): HTMLElement => document.getElementById(button.getAttribute('aria-controls')!)!;

describe('Figure', () => {
  it('a Figure names its source and age, and says so when the time is unknown', () => {
    at(
      <>
        <Figure label="Liquidity" value="$3,000" source="CoinGecko on-chain pools" at={T0 - 240} />
        <Figure label="24h change" value="+1.50%" source="CoinGecko on-chain pools" at={null} note="The deepest pool's last reading." />
      </>,
    );
    expect(screen.getByText('Liquidity')).toBeTruthy();
    const liq = screen.getByRole('button', { name: /Liquidity/ });
    expect(liq.textContent).toBe('$3,000');
    expect(liq.getAttribute('aria-expanded')).toBe('false');
    expect(controlled(liq).hidden).toBe(true);

    fireEvent.click(liq);
    expect(liq.getAttribute('aria-expanded')).toBe('true');
    expect(controlled(liq).hidden).toBe(false);
    expect(controlled(liq).textContent).toBe(`Source: CoinGecko on-chain pools. As of ${when(T0 - 240)}, 4 min ago.`);

    const change = screen.getByRole('button', { name: /24h change/ });
    fireEvent.click(change);
    expect(controlled(change).textContent).toBe("Source: CoinGecko on-chain pools. Time not recorded. The deepest pool's last reading.");
    // One open at a time.
    expect(liq.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens on hover and on focus, and closes on Esc and on a click outside', () => {
    at(<Figure label="Holders" value="1,204" source="CoinGecko token info" at={T0 - 7200} />);
    const b = screen.getByRole('button', { name: /Holders/ });
    fireEvent.mouseEnter(b);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    fireEvent.mouseLeave(b);
    expect(b.getAttribute('aria-expanded')).toBe('false');

    fireEvent.focus(b);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(b, { key: 'Escape' });
    expect(b.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(b);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    fireEvent.pointerDown(document.body);
    expect(b.getAttribute('aria-expanded')).toBe('false');
  });
});
