import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Compass, dotRadius, halfViewDeg, type CompassPlanet, type FollowCamera } from '../../src/shell/Compass.js';
import type { Camera, Viewport } from '../../src/scene/types.js';

afterEach(cleanup);

const PLANETS: CompassPlanet[] = [
  { id: 'nvidia', az: 0, radius: 46, colour: '--issuer-xstocks', surging: true, label: 'NVDA' },
  { id: 'tesla', az: 12.5, radius: 20, colour: '--issuer-ondo', surging: false, label: 'TSLA' },
  { id: 'apple', az: -170, radius: 7, colour: '--issuer-unknown', surging: false, label: 'AAPL' },
];

/** A strip whose camera the test moves: `move` calls what the strip asked to be told, as the sky's frames do. */
function setup(o: { selected?: string | null } = {}) {
  const turnTo = vi.fn<(az: number) => void>();
  let told: ((c: Camera, vp: Viewport | null) => void) | null = null;
  const follow: FollowCamera = (fn) => {
    told = fn;
    return () => {
      told = null;
    };
  };
  const view = render(<Compass planets={PLANETS} selected={o.selected ?? null} turnTo={turnTo} follow={follow} />);
  const strip = screen.getByRole('group', { name: /^Compass/ });
  const move = (c: Camera, vp: Viewport | null): void => act(() => told?.(c, vp));
  return { turnTo, strip, move, view, isFollowing: () => told !== null };
}

/** The strip as 1,200 css px wide, from x = 100. */
function placeStrip(strip: Element): void {
  vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 0, width: 1200, height: 58, right: 1300, bottom: 58, x: 100, y: 0, toJSON: () => ({}) });
}

describe('the compass strip', () => {
  it('has one dot per planet, each named by its ticker, in its first issuer\'s colour, sized by its planet', () => {
    const { strip } = setup();
    const dots = within(strip).getAllByRole('listitem');
    expect(dots.map((d) => d.getAttribute('aria-label')).sort()).toEqual(['AAPL', 'NVDA', 'TSLA']);
    const nvda = within(strip).getByRole('listitem', { name: 'NVDA' });
    expect(nvda.getAttribute('class')).toBe('compass-dot compass-issuer-xstocks');
    expect(Number(nvda.getAttribute('r'))).toBeCloseTo(1.3 + 46 * 0.13);
    expect(dotRadius(7)).toBeCloseTo(2.21);
    // Azimuth 0 in the middle of the 1,200 px drawn before measuring; -170 near the left end.
    expect(Number(nvda.getAttribute('cx'))).toBe(600);
    expect(Number(within(strip).getByRole('listitem', { name: 'AAPL' }).getAttribute('cx'))).toBeCloseTo((10 / 360) * 1200);
  });

  it('says HOTTEST NOW in the middle and QUIET at both ends', () => {
    const { strip } = setup();
    const texts = [...strip.querySelectorAll('text')].map((t) => [t.textContent, t.getAttribute('class'), t.getAttribute('text-anchor')]);
    expect(texts).toEqual([
      ['HOTTEST NOW', 'compass-hot', 'middle'],
      ['QUIET', 'compass-quiet', 'start'],
      ['QUIET', 'compass-quiet', 'end'],
    ]);
  });

  it('ticks every 5 degrees, longer at 15 and longer still at 45', () => {
    const { strip } = setup();
    const d = strip.querySelector('.compass-ticks')!.getAttribute('d')!;
    const ticks = [...d.matchAll(/M([\d.]+) (\d+)V(\d+)/g)].map((m) => Number(m[3]) - Number(m[2]));
    expect(ticks).toHaveLength(73);
    // From -180: 45, 5, 5, 15, 5, 5, 15, 5, 5, 45 ...
    expect(ticks.slice(0, 10)).toEqual([9, 3, 3, 6, 3, 3, 6, 3, 3, 9]);
  });

  it('glows gold round a surging planet and rings the selected one in white', () => {
    const { strip } = setup({ selected: 'tesla' });
    expect(strip.querySelectorAll('.compass-surge')).toHaveLength(1);
    expect(strip.querySelector('.compass-surge')!.getAttribute('cx')).toBe('600');
    const ring = strip.querySelectorAll('.compass-selected');
    expect(ring).toHaveLength(1);
    expect(Number(ring[0]!.getAttribute('cx'))).toBeCloseTo(600 + (12.5 / 360) * 1200);
  });

  it('a click at 75% of its width turns to 90 degrees, and a click on a dot turns to that planet', () => {
    const { strip, turnTo } = setup();
    placeStrip(strip);
    fireEvent.click(strip, { clientX: 100 + 900 });
    expect(turnTo).toHaveBeenLastCalledWith(90);
    fireEvent.click(strip, { clientX: 100 });
    expect(turnTo).toHaveBeenLastCalledWith(-180);
    fireEvent.click(within(strip).getByRole('listitem', { name: 'TSLA' }), { clientX: 0 });
    expect(turnTo).toHaveBeenLastCalledWith(12.5);
  });

  it('brackets the current view from the camera, wrapping round the ends, and hides them when the sky has no size', () => {
    const { strip, move, view, isFollowing } = setup();
    const fills = strip.querySelectorAll('.compass-view-fill');
    const brackets = strip.querySelectorAll('.compass-bracket');
    expect(isFollowing()).toBe(true);
    const vp: Viewport = { w: 1600, h: 900, scale: 1 };
    const half = halfViewDeg({ az: 0, tilt: 0, zoom: 1 }, vp);
    expect(half).toBeCloseTo((Math.atan(800 / 953) * 180) / Math.PI);

    move({ az: 0, tilt: 0, zoom: 1 }, vp);
    expect(fills[0]!.getAttribute('visibility')).toBe('visible');
    expect(Number(fills[0]!.getAttribute('x'))).toBeCloseTo(600 - (half / 360) * 1200, 1);
    expect(Number(fills[0]!.getAttribute('width'))).toBeCloseTo(((2 * half) / 360) * 1200, 1);
    expect(fills[1]!.getAttribute('width')).toBe('0');
    expect(brackets[0]!.getAttribute('d')).toMatch(/^M[\d.]+ 18H[\d.]+V46H[\d.]+$/);

    // Facing behind: the view runs off the right end and on from the left.
    move({ az: 180, tilt: 0, zoom: 1 }, vp);
    expect(Number(fills[0]!.getAttribute('x')) + Number(fills[0]!.getAttribute('width'))).toBeCloseTo(1200, 1);
    expect(fills[1]!.getAttribute('x')).toBe('0');
    expect(Number(fills[1]!.getAttribute('width'))).toBeCloseTo((half / 360) * 1200, 1);

    // Zoomed in, the view is narrower.
    move({ az: 0, tilt: 0, zoom: 3 }, vp);
    expect(Number(fills[0]!.getAttribute('width'))).toBeLessThan(((2 * half) / 360) * 1200 / 2);

    move({ az: 0, tilt: 0, zoom: 1 }, null);
    for (const el of [...fills, ...brackets]) expect(el.getAttribute('visibility')).toBe('hidden');

    view.unmount();
    expect(isFollowing()).toBe(false);
  });
});
