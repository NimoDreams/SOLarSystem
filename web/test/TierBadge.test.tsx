import { buildRules, type TierFacts } from '@solarsystem/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { TierBadge } from '../src/cards/TierBadge.js';
import { when } from '../src/format.js';
import { T0 } from './data-fixtures.js';

afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

const RULES = buildRules();
const facts = (o: Partial<TierFacts> = {}): TierFacts => ({
  tier: 'moon',
  tierSince: T0 - 86400,
  liquidityUsd: 61200,
  volume24hUsd: 9000,
  lastActiveAt: T0 - 60,
  lowSince: null,
  ...o,
});

const reasonOf = (badge: HTMLElement): HTMLElement => document.getElementById(badge.getAttribute('aria-controls')!)!;

describe('TierBadge', () => {
  it("a badge opens its reason with the token's own numbers and links to its rule", () => {
    render(<TierBadge facts={facts()} rules={RULES} now={T0} />);
    const badge = screen.getByRole('button', { name: /moon/i });
    expect(badge.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(badge);
    expect(badge.getAttribute('aria-expanded')).toBe('true');
    const reason = reasonOf(badge);
    expect(reason.hidden).toBe(false);
    expect(reason.textContent).toContain(
      `Moon since ${when(T0 - 86400)}: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $61,200, 24 hour volume $9,000.`,
    );
    const link = within(reason).getByRole('link', { name: 'How this works' });
    expect(link.getAttribute('href')).toBe('?how=rule-moonLiquidityUsd');
    fireEvent.keyDown(badge, { key: 'Escape' });
    expect(badge.getAttribute('aria-expanded')).toBe('false');
  });

  it('a moon under the demotion bar shows the pending line', () => {
    render(<TierBadge facts={facts({ liquidityUsd: 12900, lowSince: T0 - 3600 })} rules={RULES} now={T0} />);
    fireEvent.click(screen.getByRole('button', { name: /moon/i }));
    const reason = reasonOf(screen.getByRole('button', { name: /moon/i }));
    expect(reason.textContent).toContain(`Liquidity has been under $15,000 since ${when(T0 - 3600)}`);
  });

  it('a different bar in meta.rules changes the badge text', () => {
    render(<TierBadge facts={facts({ liquidityUsd: 80000 })} rules={buildRules({ moonLiquidityUsd: 75000 })} now={T0} />);
    fireEvent.click(screen.getByRole('button', { name: /moon/i }));
    const reason = reasonOf(screen.getByRole('button', { name: /moon/i }));
    expect(reason.textContent).toContain('$75,000');
    expect(reason.textContent).not.toContain('$25,000');
  });

  it('says no time when the tier start is not known', () => {
    render(<TierBadge facts={facts({ tierSince: null })} rules={RULES} now={T0} />);
    fireEvent.click(screen.getByRole('button', { name: /moon/i }));
    expect(reasonOf(screen.getByRole('button', { name: /moon/i })).textContent).toContain(
      'Moon: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $61,200, 24 hour volume $9,000.',
    );
  });

  it('one badge is open at a time, and opening one inside a table row does not open the row', () => {
    const onRow = vi.fn();
    render(
      <table>
        <tbody>
          <tr onClick={onRow} onKeyDown={onRow}>
            <td>
              <TierBadge facts={facts()} rules={RULES} now={T0} />
            </td>
            <td>
              <TierBadge facts={facts({ tier: 'dust', liquidityUsd: 10, volume24hUsd: 0 })} rules={RULES} now={T0} />
            </td>
          </tr>
        </tbody>
      </table>,
    );
    const moon = screen.getByRole('button', { name: /moon/i });
    const dust = screen.getByRole('button', { name: /dust/i });
    fireEvent.click(moon);
    fireEvent.keyDown(moon, { key: 'Enter' });
    fireEvent.click(reasonOf(moon));
    expect(onRow).not.toHaveBeenCalled();
    fireEvent.pointerDown(dust);
    fireEvent.click(dust);
    expect(moon.getAttribute('aria-expanded')).toBe('false');
    expect(dust.getAttribute('aria-expanded')).toBe('true');
    expect(reasonOf(dust).textContent).toContain('Dust: not a moon');
  });
});
