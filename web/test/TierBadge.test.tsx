import { ALL_RULES, buildRules, type TierFacts } from '@solarsystem/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { TierBadge } from '../src/cards/TierBadge.js';
import { when } from '../src/format.js';
import { readMeta, readRulesInForce } from '../src/data/validate.js';
import { meta, T0 } from './data-fixtures.js';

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
    render(<TierBadge facts={facts()} rules={RULES} now={T0} inForce={ALL_RULES} />);
    const badge = screen.getByRole('button', { name: /moon/i });
    expect(badge.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(badge);
    expect(badge.getAttribute('aria-expanded')).toBe('true');
    const reason = reasonOf(badge);
    expect(reason).not.toBeNull();
    expect(reason.textContent).toContain(
      `Moon since ${when(T0 - 86400)}: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $61,200, 24 hour volume $9,000.`,
    );
    const link = within(reason).getByRole('link', { name: 'How this works' });
    expect(link.getAttribute('href')).toBe('?how=rule-moonLiquidityUsd');
    fireEvent.keyDown(badge, { key: 'Escape' });
    expect(badge.getAttribute('aria-expanded')).toBe('false');
  });

  it('a moon under the demotion bar shows the pending line', () => {
    render(<TierBadge facts={facts({ liquidityUsd: 12900, lowSince: T0 - 3600 })} rules={RULES} now={T0} inForce={ALL_RULES} />);
    fireEvent.click(screen.getByRole('button', { name: /moon/i }));
    const reason = reasonOf(screen.getByRole('button', { name: /moon/i }));
    expect(reason.textContent).toContain(`Liquidity has been under $15,000 since ${when(T0 - 3600)}`);
  });

  it('a different bar in meta.rules changes the badge text', () => {
    render(<TierBadge facts={facts({ liquidityUsd: 80000 })} rules={buildRules({ moonLiquidityUsd: 75000 })} now={T0} inForce={ALL_RULES} />);
    fireEvent.click(screen.getByRole('button', { name: /moon/i }));
    const reason = reasonOf(screen.getByRole('button', { name: /moon/i }));
    expect(reason.textContent).toContain('$75,000');
    expect(reason.textContent).not.toContain('$25,000');
  });

  it('says no time when the tier start is not known', () => {
    render(<TierBadge facts={facts({ tierSince: null })} rules={RULES} now={T0} inForce={ALL_RULES} />);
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
              <TierBadge facts={facts()} rules={RULES} now={T0} inForce={ALL_RULES} />
            </td>
            <td>
              <TierBadge facts={facts({ tier: 'dust', liquidityUsd: 10, volume24hUsd: 0 })} rules={RULES} now={T0} inForce={ALL_RULES} />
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

  describe('says only what the rules in force say', () => {
    // Recorder-v5 data, built from the fixture meta: twelve rules, a moon bar of $50,000, no volume bar, no silence limit.
    const raw = JSON.parse(JSON.stringify(meta()));
    delete raw.rules.moonVolumeUsd;
    delete raw.rules.moonSilentDays;
    const v5 = { rules: buildRules(readMeta(raw)!.rules, readRulesInForce(raw)), inForce: readRulesInForce(raw) };
    const v6raw = JSON.parse(JSON.stringify(meta()));
    const v6 = { rules: buildRules(readMeta(v6raw)!.rules, readRulesInForce(v6raw)), inForce: readRulesInForce(v6raw) };
    // Traded a minute ago, and silent for two days.
    const trading = facts({ liquidityUsd: 61200, volume24hUsd: 420 });
    const silent = facts({ liquidityUsd: 61200, volume24hUsd: 0, lastActiveAt: T0 - 2 * 86400 });

    it('a recorder-v5 moon badge names the liquidity bar only, and no silence limit', () => {
      expect(v5.inForce.size).toBe(12);
      for (const f of [trading, silent]) {
        cleanup();
        closeOpenDisclosure();
        render(<TierBadge facts={f} rules={v5.rules} now={T0} inForce={v5.inForce} />);
        const badge = screen.getByRole('button', { name: /moon/i });
        fireEvent.click(badge);
        const text = reasonOf(badge).textContent!;
        expect(text).toContain(`Moon since ${when(T0 - 86400)}: it had at least $50,000 of liquidity. Now: liquidity $61,200, 24 hour volume $`);
        expect(text).not.toContain('$5,000');
        expect(text).not.toMatch(/of 24 hour volume/);
        expect(text).not.toMatch(/7 days|without trading|No trading/);
      }
    });

    it('a moon badge prints the entry rule with both values and the current figures', () => {
      expect(v6.inForce.size).toBe(14);
      render(<TierBadge facts={trading} rules={v6.rules} now={T0} inForce={v6.inForce} />);
      const badge = screen.getByRole('button', { name: /moon/i });
      fireEvent.click(badge);
      expect(reasonOf(badge).textContent).toContain(
        `Moon since ${when(T0 - 86400)}: it had at least $50,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $61,200, 24 hour volume $420.`,
      );
    });

    it('a moon silent for two days shows the silence line', () => {
      render(<TierBadge facts={silent} rules={v6.rules} now={T0} inForce={v6.inForce} />);
      const badge = screen.getByRole('button', { name: /moon/i });
      fireEvent.click(badge);
      expect(reasonOf(badge).textContent).toContain(`No trading since ${when(T0 - 2 * 86400)}; it loses the title after 7 days without trading.`);
    });
  });
});
