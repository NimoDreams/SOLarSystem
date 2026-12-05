import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NowProvider, useNow } from '../src/state/now.js';

function Clock() {
  return <output>{useNow()}</output>;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useNow', () => {
  it('gives Unix seconds and moves every 30 seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 4, 12, 0, 0));
    render(<Clock />);
    const start = Date.UTC(2026, 11, 4, 12, 0, 0) / 1000;
    expect(screen.getByRole('status').textContent).toBe(String(start));
    act(() => vi.advanceTimersByTime(29_000));
    expect(screen.getByRole('status').textContent).toBe(String(start));
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByRole('status').textContent).toBe(String(start + 30));
  });

  it('holds still under a NowProvider', () => {
    vi.useFakeTimers();
    render(
      <NowProvider value={1234}>
        <Clock />
      </NowProvider>,
    );
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole('status').textContent).toBe('1234');
  });
});
