import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App.js';

afterEach(cleanup);

describe('the shell', () => {
  it('shows the wordmark, the attribution and the How it works link', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('SOLarSystem');
    expect(screen.getByText('SOL').className).toBe('wordmark-sol');
    expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('?how=');
  });

  it('has a freshness label that says Loading, and a main region for the tables', () => {
    const { container } = render(<App />);
    expect(container.querySelector('.freshness')?.textContent).toBe('Loading');
    expect(screen.getByRole('main')).toBeTruthy();
  });
});
