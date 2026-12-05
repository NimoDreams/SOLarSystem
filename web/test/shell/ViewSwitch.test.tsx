import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ViewSwitch } from '../../src/shell/ViewSwitch.js';

beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the view switch', () => {
  it('has two segments, Sky and Tables, and marks the one shown', () => {
    render(<ViewSwitch />);
    const group = screen.getByRole('group', { name: 'View' });
    const [sky, tables] = within(group).getAllByRole('button');
    expect([sky!.textContent, tables!.textContent]).toEqual(['Sky', 'Tables']);
    expect(sky!.getAttribute('aria-pressed')).toBe('true');
    expect(tables!.getAttribute('aria-pressed')).toBe('false');
  });

  it('Tables opens the drawer in a new history entry, keeping the tab and its sort; Sky closes it', () => {
    window.history.replaceState(null, '', '/?tab=moons&sort=-liquidity');
    const pushed = vi.spyOn(window.history, 'pushState');
    render(<ViewSwitch />);
    fireEvent.click(screen.getByRole('button', { name: 'Tables' }));
    expect(window.location.search).toBe('?view=tables&tab=moons&sort=-liquidity');
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Tables' }).getAttribute('aria-pressed')).toBe('true');
    // Pressing the shown one again changes nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Tables' }));
    expect(pushed).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Sky' }));
    expect(window.location.search).toBe('?tab=moons&sort=-liquidity');
  });
});
