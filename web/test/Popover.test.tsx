import { ALL_RULES, buildRules, type TierFacts } from '@solarsystem/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { closeOpenDisclosure, useDisclosure } from '../src/cards/disclosure.js';
import { disclosureButton, place, Popover } from '../src/cards/Popover.js';
import { TierBadge } from '../src/cards/TierBadge.js';
import { at, dataFrom, fakeStore, renderWith } from './cards-helpers.js';
import { company, T0 } from './data-fixtures.js';

// The tables page: these tests are about it, and jsdom has no WebGL to ask for.
const NO_WEBGL = (): boolean => false;

afterEach(() => {
  cleanup();
  closeOpenDisclosure();
  at('');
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
const badge = (f: TierFacts = facts()) => <TierBadge facts={f} rules={RULES} now={T0} inForce={ALL_RULES} />;
const controlled = (button: HTMLElement): HTMLElement => document.getElementById(button.getAttribute('aria-controls')!)!;

/** A disclosure with two links in its popover and a button after it, as a page would have. */
function Harness() {
  const d = useDisclosure('harness');
  return (
    <div data-testid="owner">
      <button {...disclosureButton('harness', d)} onClick={d.toggle} onMouseEnter={d.hover}>
        Why
      </button>
      <Popover id="harness" open={d.open} hide={d.hide}>
        <a href="#first">first</a>
        <a href="#last">last</a>
      </Popover>
      <button type="button">after</button>
    </div>
  );
}

describe('Popover', () => {
  it("the popover is a child of document.body, not of its button's container", () => {
    render(<div data-testid="owner">{badge()}</div>);
    const b = screen.getByRole('button', { name: /moon/i });
    fireEvent.click(b);
    const pop = controlled(b);
    expect(pop.parentElement).toBe(document.body);
    expect(screen.getByTestId('owner').contains(pop)).toBe(false);
  });

  it('its id matches aria-controls on the button, and it is a group named by its button', () => {
    render(badge());
    const b = screen.getByRole('button', { name: /moon/i });
    fireEvent.click(b);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    const pop = controlled(b);
    expect(pop.id).toBe(b.getAttribute('aria-controls'));
    expect(screen.getByRole('group', { name: 'moon' })).toBe(pop);
  });

  it('place() keeps the box inside a 320 px wide viewport and a 400 px high one', () => {
    const inside = (p: { top: number; left: number }, w: number, h: number): void => {
      expect(p.left).toBeGreaterThanOrEqual(8);
      expect(p.top).toBeGreaterThanOrEqual(8);
      expect(p.left + w).toBeLessThanOrEqual(320 - 8);
      expect(p.top + h).toBeLessThanOrEqual(400 - 8);
    };
    // Room below: under the button, at its left edge.
    expect(place({ top: 40, bottom: 60, left: 20 }, 200, 100, 320, 400)).toEqual({ top: 66, left: 20 });
    // At the right edge: pulled in. At the foot: over the button.
    const right = place({ top: 300, bottom: 320, left: 300 }, 280, 120, 320, 400);
    expect(right).toEqual({ top: 174, left: 32 });
    inside(right, 280, 120);
    // Room neither below nor above: clamped inside on both axes.
    const tall = place({ top: 180, bottom: 200, left: 10 }, 280, 300, 320, 400);
    inside(tall, 280, 300);
    // A button scrolled out of view above, or below: the box stays on screen.
    expect(place({ top: -120, bottom: -100, left: 20 }, 280, 120, 320, 900)).toEqual({ top: 8, left: 20 });
    expect(place({ top: 1000, bottom: 1020, left: 20 }, 280, 120, 320, 900)).toEqual({ top: 900 - 120 - 8, left: 20 });
    // A box that just fits the height sits at the top margin; one taller than the room too.
    expect(place({ top: 180, bottom: 200, left: 20 }, 280, 384, 320, 400).top).toBe(8);
    expect(place({ top: 180, bottom: 200, left: 20 }, 280, 390, 320, 400).top).toBe(8);
    // A button off to the left, or wider than the room: never past the left margin.
    expect(place({ top: 40, bottom: 60, left: -50 }, 100, 50, 320, 400).left).toBe(8);
    expect(place({ top: 40, bottom: 60, left: 100 }, 400, 50, 320, 400).left).toBe(8);
  });

  it('puts nothing in document.body until a popover opens, then exactly one', () => {
    const many = Array.from({ length: 43 }, (_, i) => <span key={i}>{badge()}</span>);
    render(<div>{many}</div>);
    const pops = (): number => document.body.querySelectorAll('.popover').length;
    expect(screen.getAllByRole('button', { name: /moon/i })).toHaveLength(43);
    expect(pops()).toBe(0);
    const b = screen.getAllByRole('button', { name: /moon/i })[20]!;
    fireEvent.click(b);
    expect(pops()).toBe(1);
    expect(controlled(b).parentElement).toBe(document.body);
    fireEvent.click(b);
    expect(pops()).toBe(0);
  });

  it('a click inside a portalled popover does not open the table row behind it, nor do Enter and Space', () => {
    const onRow = vi.fn();
    render(
      <table>
        <tbody>
          <tr onClick={onRow} onKeyDown={onRow}>
            <td>{badge()}</td>
          </tr>
        </tbody>
      </table>,
    );
    const b = screen.getByRole('button', { name: /moon/i });
    fireEvent.click(b);
    const pop = controlled(b);
    const link = pop.querySelector('a')!;
    fireEvent.click(pop);
    fireEvent.keyDown(link, { key: 'Enter' });
    fireEvent.keyDown(link, { key: ' ' });
    // The link is a How it works link: a click on it closes the popover, and still does not reach the row.
    fireEvent.click(link);
    expect(onRow).not.toHaveBeenCalled();
  });

  it('a press inside the portalled popover does not close it; a press outside does', () => {
    render(badge());
    const b = screen.getByRole('button', { name: /moon/i });
    fireEvent.click(b);
    fireEvent.pointerDown(controlled(b).querySelector('.popover-text')!);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    fireEvent.pointerDown(document.body);
    expect(b.getAttribute('aria-expanded')).toBe('false');
  });

  it('unmounting the owner removes the popover from document.body', () => {
    const { rerender } = render(<div>{badge()}</div>);
    const b = screen.getByRole('button', { name: /moon/i });
    fireEvent.click(b);
    const id = b.getAttribute('aria-controls')!;
    expect(document.getElementById(id)).not.toBeNull();
    rerender(<div />);
    expect(document.getElementById(id)).toBeNull();
    expect(closeOpenDisclosure()).toBe(false);
  });

  it('Tab from the open button enters the popover, Shift+Tab goes back, Tab from its last link leaves from the button', () => {
    render(<Harness />);
    const b = screen.getByRole('button', { name: 'Why' });
    fireEvent.click(b);
    b.focus();
    const first = screen.getByRole('link', { name: 'first' });
    const last = screen.getByRole('link', { name: 'last' });
    // Moved by the app: the browser's own move is cancelled.
    expect(fireEvent.keyDown(b, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(first);
    expect(fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(b);
    fireEvent.keyDown(b, { key: 'Tab' });
    // Between the popover's own links the browser moves the focus.
    expect(fireEvent.keyDown(first, { key: 'Tab' })).toBe(true);
    last.focus();
    // From the last: back on the button, and the browser carries on from there to what follows it.
    expect(fireEvent.keyDown(last, { key: 'Tab' })).toBe(true);
    expect(document.activeElement).toBe(b);
    // Opened by a click, it is pinned: it stays open.
    expect(b.getAttribute('aria-expanded')).toBe('true');
  });

  it('Tab out of a popover opened by hover closes it', () => {
    render(<Harness />);
    const b = screen.getByRole('button', { name: 'Why' });
    fireEvent.mouseEnter(b);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    b.focus();
    fireEvent.keyDown(b, { key: 'Tab' });
    const last = screen.getByRole('link', { name: 'last' });
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(b);
    expect(b.getAttribute('aria-expanded')).toBe('false');
  });

  it('Tab from a button whose popover is closed, or has nothing to focus, is left to the browser', () => {
    render(
      <>
        <Harness />
        {badge(facts({ tier: 'dust', liquidityUsd: 10, volume24hUsd: 0 }))}
      </>,
    );
    const b = screen.getByRole('button', { name: 'Why' });
    b.focus();
    expect(fireEvent.keyDown(b, { key: 'Tab' })).toBe(true);
    expect(document.activeElement).toBe(b);
  });

  it('a popover in the side panel sits in document.body, outside anything the app makes inert', () => {
    at('?company=nvidia');
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <App webgl={NO_WEBGL} />);
    const heat = document.querySelector<HTMLButtonElement>('.heat-rank')!;
    fireEvent.click(heat);
    const pop = controlled(heat);
    expect(pop.parentElement).toBe(document.body);
    expect(pop.closest('[inert]')).toBeNull();
    expect(document.querySelector('.side-panel')!.contains(pop)).toBe(false);
  });
});
