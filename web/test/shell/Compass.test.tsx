import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { Compass, dotRadius, halfViewDeg, type AzNow, type CompassPing, type CompassPlanet, type FollowCamera } from '../../src/shell/Compass.js';
import type { Camera, Viewport } from '../../src/scene/types.js';

afterEach(cleanup);

const PLANETS: CompassPlanet[] = [
  { id: 'nvidia', az: 0, radius: 46, surging: true, label: 'NVDA' },
  { id: 'tesla', az: 12.5, radius: 20, surging: false, label: 'TSLA' },
  { id: 'apple', az: -170, radius: 7, surging: false, label: 'AAPL' },
];

/** A strip whose camera the test moves: `move` calls what the strip asked to be told, as the sky's frames do. */
const CONSTELLATIONS = [{ id: 'solana', name: 'Solana', az: 10 }];

function setup(o: { selected?: string | null; pings?: CompassPing[]; constellation?: string | null; dimmed?: ReadonlySet<string> } = {}) {
  const turnTo = vi.fn<(az: number) => void>();
  const selectConstellation = vi.fn<(id: string) => void>();
  let told: ((c: Camera, vp: Viewport | null, azNow?: AzNow | null) => void) | null = null;
  const follow: FollowCamera = (fn) => {
    told = fn;
    return () => {
      told = null;
    };
  };
  const view = render(
    <Compass
      planets={PLANETS}
      selected={o.selected ?? null}
      dimmed={o.dimmed}
      turnTo={turnTo}
      follow={follow}
      pings={o.pings ?? []}
      constellations={CONSTELLATIONS}
      selectConstellation={selectConstellation}
      selectedConstellation={o.constellation ?? null}
    />,
  );
  const strip = screen.getByRole('group', { name: /^Compass/ });
  const move = (c: Camera, vp: Viewport | null, azNow: AzNow | null = null): void => act(() => told?.(c, vp, azNow));
  return { turnTo, selectConstellation, strip, move, view, isFollowing: () => told !== null };
}

/** The strip as 1,200 css px wide, from x = 100. */
function placeStrip(strip: Element): void {
  vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 0, width: 1200, height: 58, right: 1300, bottom: 58, x: 100, y: 0, toJSON: () => ({}) });
}

describe('the compass strip', () => {
  it('has one dot per planet, each named by its ticker, in ink, sized by its planet', () => {
    const { strip } = setup();
    const dots = within(strip).getAllByRole('listitem');
    expect(dots.map((d) => d.getAttribute('aria-label')).sort()).toEqual(['AAPL', 'NVDA', 'TSLA']);
    // Every dot has the ink fill class and none an issuer's colour.
    for (const d of dots) expect(d.getAttribute('class')).toBe('compass-dot');
    expect(strip.querySelectorAll('[class*="compass-issuer-"]')).toHaveLength(0);
    const nvda = within(strip).getByRole('listitem', { name: 'NVDA' });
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
    expect(half).toBeCloseTo((2 * Math.atan(1600 / (4 * 953)) * 180) / Math.PI);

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

  it('sends a gold ring out from the dot of each launch\'s planet, and none for a planet it does not have', () => {
    const { strip } = setup({ pings: [{ key: 1, id: 'tesla' }, { key: 2, id: 'tesla' }, { key: 3, id: 'apple' }, { key: 4, id: 'gone' }] });
    const rings = [...strip.querySelectorAll('.compass-ping')];
    expect(rings).toHaveLength(3);
    expect(Number(rings[0]!.getAttribute('cx'))).toBeCloseTo(600 + (12.5 / 360) * 1200);
    expect(Number(rings[0]!.getAttribute('r'))).toBeGreaterThan(dotRadius(20));
    expect(rings[0]!.closest('[aria-hidden="true"]')).not.toBeNull();
    // Each ring is in its dot's group, so it moves with the dot while the planet glides.
    expect(rings[0]!.parentElement).toBe(within(strip).getByRole('listitem', { name: 'TSLA' }).parentElement);
  });

  it('fills every dot with the ink, and keeps no issuer colour for the strip', () => {
    const sheet = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'shell', 'shell.css'), 'utf8');
    expect(sheet).toMatch(/\.compass-dot \{\s*fill: var\(--ink\);/);
    expect(sheet).not.toContain('compass-issuer-');
  });

  it('dims the dots (and the glow) of the planets in `dimmed`, by brightness alone; the selected ring stays', () => {
    const { strip } = setup({ dimmed: new Set(['nvidia', 'apple']), selected: 'apple' });
    const dot = (name: string): Element => within(strip).getByRole('listitem', { name });
    expect(dot('NVDA').getAttribute('class')).toBe('compass-dot compass-dim');
    expect(dot('AAPL').getAttribute('class')).toBe('compass-dot compass-dim');
    expect(dot('TSLA').getAttribute('class')).toBe('compass-dot');
    expect(strip.querySelector('.compass-surge')!.getAttribute('class')).toBe('compass-surge compass-dim');
    expect(strip.querySelector('.compass-selected')!.getAttribute('class')).toBe('compass-selected');
    // By opacity, at the sky's own share, and with no colour of its own.
    const sheet = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'shell', 'shell.css'), 'utf8');
    const rule = /\.compass-dim \{([^}]*)\}/.exec(sheet)?.[1] ?? '';
    expect(Number(/opacity: ([\d.]+);/.exec(rule)?.[1])).toBe(SCENE.highlightDim);
    expect(rule).not.toMatch(/fill|stroke|color/);
  });

  it('dims no dot without `dimmed`', () => {
    const { strip } = setup();
    expect(strip.querySelectorAll('.compass-dim')).toHaveLength(0);
  });

  it('grows and fades a launch ring over the landing ring\'s time, and holds it still under reduced motion', () => {
    const sheet = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'shell', 'shell.css'), 'utf8');
    const rule = /\.compass-ping \{[^}]*animation: compass-ping ([\d.]+)s/.exec(sheet);
    expect(Number(rule?.[1])).toBe(SCENE.traceFadeSec);
    const reduced = sheet.slice(sheet.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.compass-ping \{\s*animation: none;/);
  });

  it('moves gliding planets\' dots to where they are now, and puts them back when the glide is over', () => {
    const { strip, move } = setup({ selected: 'tesla' });
    const vp: Viewport = { w: 1600, h: 900, scale: 1 };
    const group = (name: string): Element => within(strip).getByRole('listitem', { name }).parentElement!;
    // Tesla is a quarter of the way round from where its props put it; NVDA is not gliding.
    move({ az: 0, tilt: 0, zoom: 1 }, vp, (id) => (id === 'tesla' ? 12.5 + 90 : null));
    expect(group('TSLA').getAttribute('transform')).toBe('translate(300.00 0)');
    expect(group('NVDA').getAttribute('transform')).toBeNull();
    // The selected ring and the glow move with their dot: they are in its group.
    expect(group('TSLA').querySelector('.compass-selected')).not.toBeNull();
    move({ az: 0, tilt: 0, zoom: 1 }, vp, null);
    expect(group('TSLA').getAttribute('transform')).toBeNull();
  });

  it('marks each constellation in gold above the dots at its centre, as a button that selects it', () => {
    const { strip, turnTo, selectConstellation } = setup();
    const marks = within(strip).getAllByRole('button', { name: /^Constellation / });
    expect(marks.map((m) => m.getAttribute('aria-label'))).toEqual(['Constellation Solana']);
    const mark = marks[0]!;
    expect(mark.getAttribute('aria-pressed')).toBe('false');
    expect(mark.querySelector('path')!.getAttribute('class')).toBe('compass-mark-star');
    // Placed by SVG attributes, centred at azimuth 10 on the 1,200 px strip, above the dots' row; no style attribute.
    const box = mark.closest('foreignObject')!;
    expect(Number(box.getAttribute('x')) + Number(box.getAttribute('width')) / 2).toBeCloseTo((190 / 360) * 1200);
    expect(Number(box.getAttribute('y')) + Number(box.getAttribute('height'))).toBeLessThan(33);
    expect(strip.querySelector('[style]')).toBeNull();
    fireEvent.click(mark);
    expect(selectConstellation).toHaveBeenCalledWith('solana');
    // The press is the mark's: the strip does not also turn the sky to where it was pressed.
    expect(turnTo).not.toHaveBeenCalled();
  });

  it('says which constellation is selected', () => {
    const { strip } = setup({ constellation: 'solana' });
    expect(within(strip).getByRole('button', { name: 'Constellation Solana' }).getAttribute('aria-pressed')).toBe('true');
  });
});
