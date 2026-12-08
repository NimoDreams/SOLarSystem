import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ZoomRule } from '../../src/scene/ZoomRule.js';

afterEach(cleanup);

/** The marker's place along the rule, as a share of its length. */
const markerAt = (): number => Number.parseFloat((document.querySelector('.zoom-rule-marker') as HTMLElement).style.left) / 100;

describe('ZoomRule', () => {
  it('says how far in the view is, and between what', () => {
    const { rerender } = render(<ZoomRule extra={1} max={2} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Zoom 1 times; from 1 to 2');
    rerender(<ZoomRule extra={1.4} max={2} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Zoom 1.4 times; from 1 to 2');
    rerender(<ZoomRule extra={2} max={2} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Zoom 2 times; from 1 to 2');
    rerender(<ZoomRule extra={1.5625} max={2} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Zoom 1.6 times; from 1 to 2');
  });

  it('draws a ruled line with a tick at each end and a marker placed linearly between them', () => {
    const { container, rerender } = render(<ZoomRule extra={1} max={2} />);
    expect(container.querySelector('.zoom-rule-line')).not.toBeNull();
    expect(container.querySelectorAll('.zoom-rule-tick')).toHaveLength(2);
    expect(markerAt()).toBe(0);
    rerender(<ZoomRule extra={1.4} max={2} />);
    expect(markerAt()).toBeCloseTo(0.4, 9);
    rerender(<ZoomRule extra={1.5} max={2} />);
    expect(markerAt()).toBeCloseTo(0.5, 9);
    rerender(<ZoomRule extra={2} max={2} />);
    expect(markerAt()).toBe(1);
    rerender(<ZoomRule extra={2} max={3} />);
    expect(markerAt()).toBeCloseTo(0.5, 9);
  });

  it('keeps the marker on the rule for values outside it or not numbers', () => {
    const { rerender } = render(<ZoomRule extra={5} max={2} />);
    expect(markerAt()).toBe(1);
    rerender(<ZoomRule extra={0.5} max={2} />);
    expect(markerAt()).toBe(0);
    rerender(<ZoomRule extra={Number.NaN} max={2} />);
    expect(markerAt()).toBe(0);
    rerender(<ZoomRule extra={1.5} max={1} />);
    expect(markerAt()).toBe(0);
  });
});
