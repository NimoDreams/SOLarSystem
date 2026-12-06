import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider, type Data } from '../../src/data/store.js';
import { REPLAY } from '../../src/replay/config.js';
import { Scrubber } from '../../src/replay/Scrubber.js';
import { createReplayStore, ReplayProvider, type ReplayStore } from '../../src/replay/store.js';
import { sceneLabel } from '../../src/scene/sky/labels.js';
import { dataFrom, fakeStore, type FakeStore } from '../cards-helpers.js';
import { addr, chunk, company, meta, replayState, row, T0 } from '../data-fixtures.js';
import { fakeFrames } from './frames.js';

const DAY = 86400;
const FROM = T0 - REPLAY.rulerDays * DAY;
const LETTERS = 'abcdefghijkmnpqrstuvwxyz';
/** Launches on each ruler day: one to four, and eight on day 10, the tallest. */
const PER_DAY = Array.from({ length: REPLAY.rulerDays }, (_, d) => (d === 10 ? 8 : (d % 4) + 1));
const ROWS = PER_DAY.flatMap((n, d) =>
  Array.from({ length: n }, (_, k) =>
    row({ mint: addr(`m${LETTERS[d % 24]}${LETTERS[Math.floor(d / 24)]}${LETTERS[k]}`), firstPoolCreatedAt: FROM + d * DAY + 3600 * (k + 1) }),
  ),
);
const STATE = replayState();

/** The tables loaded and a state file recorded from a day before the data's time. */
const READY = (): Partial<Data> => ({
  ...dataFrom({ companies: [company()], chunks: [chunk(ROWS)], meta: meta() }),
  replay: { status: 'ready', state: STATE },
});

let replay: ReplayStore;
let frames: (n: number) => void;
let store: FakeStore;

beforeEach(() => {
  const f = fakeFrames();
  frames = f.frames;
  replay = createReplayStore({ nowSec: () => T0, raf: f.raf, caf: f.caf, reducedMotion: () => false });
});
afterEach(() => {
  cleanup();
  replay.dispose();
});

function mount(data: Partial<Data> = READY()) {
  store = fakeStore(data);
  store.needReplay = vi.fn<() => void>();
  return render(
    <StoreProvider store={store}>
      <ReplayProvider store={replay}>
        <Scrubber />
      </ReplayProvider>
    </StoreProvider>,
  );
}

const slider = (): HTMLElement => screen.getByRole('slider');
const play = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.scrub-play')!;
const status = (): string => document.querySelector('.scrub-status')!.textContent ?? '';
const line = (): string | null => document.querySelector('.scrub-line')?.textContent ?? null;
const ruler = (): SVGSVGElement => document.querySelector<SVGSVGElement>('.scrub-ruler')!;
const rulerWidth = (): number => Number(ruler().getAttribute('viewBox')!.split(' ')[2]);
const num = (el: Element, a: string): number => Number(el.getAttribute(a));

describe('the replay scrubber', () => {
  it('shows LIVE, a slider at the ruler end named Live, and no replay line', () => {
    mount();
    expect(status()).toBe('LIVE');
    expect(slider().getAttribute('aria-valuetext')).toBe('Live');
    expect(slider().getAttribute('aria-valuemin')).toBe(String(FROM));
    expect(slider().getAttribute('aria-valuemax')).toBe(String(T0));
    expect(slider().getAttribute('aria-valuenow')).toBe(String(T0));
    expect(slider().tabIndex).toBe(0);
    expect(play().getAttribute('aria-label')).toBe(`Play the last ${REPLAY.rulerDays} days`);
    expect(line()).toBeNull();
    const speed = screen.getByRole('button', { name: `${REPLAY.rulerDays} days in ${REPLAY.playSec} s` });
    expect(speed.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(speed);
    expect(speed.getAttribute('aria-pressed')).toBe('true');
    expect(speed.textContent).toBe('1 hour a second');
    expect(replay.get().speed).toBe('slow');
  });

  it('reaching for it asks for the launch record once; until it is there play is disabled and the label says it is loading', () => {
    const idle = dataFrom({ companies: [company()], meta: meta() });
    mount(idle);
    expect(store.needReplay).not.toHaveBeenCalled();
    expect(play().disabled).toBe(true);
    const root = document.querySelector<HTMLElement>('.scrubber')!;
    fireEvent.pointerEnter(root);
    fireEvent.focus(slider());
    fireEvent.click(root);
    expect(store.needReplay).toHaveBeenCalledTimes(1);
    store.update({ tablesState: 'loading', replay: { status: 'loading', state: null } });
    expect(status()).toBe('Loading the launch record\u2026');
    expect(play().disabled).toBe(true);
    fireEvent.click(play());
    fireEvent.keyDown(slider(), { key: 'ArrowLeft' });
    fireEvent.keyDown(slider(), { key: ' ' });
    expect(replay.get().t).toBeNull();
    expect(slider().getAttribute('aria-disabled')).toBe('true');
    // The record arrives: play works and nothing threw.
    store.update(READY());
    expect(status()).toBe('LIVE');
    expect(play().disabled).toBe(false);
    fireEvent.click(play());
    expect(replay.get().playing).toBe(true);
    expect(store.needReplay).toHaveBeenCalledTimes(1);
  });

  it('with the tables unavailable it says replay is unavailable and stays live', () => {
    mount({ ...dataFrom({ companies: [company()], meta: meta() }), tablesState: 'unavailable' });
    expect(status()).toBe('Replay is unavailable: the launch record could not be loaded.');
    expect(play().disabled).toBe(true);
    fireEvent.click(play());
    fireEvent.keyDown(slider(), { key: 'Home' });
    fireEvent.pointerDown(ruler(), { clientX: 10, pointerId: 1 });
    expect(replay.get().t).toBeNull();
    expect(document.querySelectorAll('.scrub-bar')).toHaveLength(0);
  });

  it("play shows REPLAY over a UTC date to the hour and the line about what is today's", () => {
    mount();
    fireEvent.click(play());
    expect(play().getAttribute('aria-label')).toBe('Pause');
    expect(document.querySelector('.scrub-replay')!.textContent).toBe('REPLAY');
    expect(document.querySelector('.scrub-date')!.textContent).toBe('5 Nov 2026, 00:00 UTC');
    expect(slider().getAttribute('aria-valuetext')).toBe('5 Nov 2026, 00:00 UTC');
    expect(slider().getAttribute('aria-valuenow')).toBe(String(FROM));
    expect(line()).toContain("Belts, launches and moons as they were. Planets, panels and tables are today's.");
    // Before the recorder's start: launches only.
    expect(line()).toContain("Before 4 Dec 2026, 00:00 UTC only launches were recorded: bodies appear at today's state.");
    act(() => frames(30));
    expect(Number(slider().getAttribute('aria-valuenow'))).toBeGreaterThan(FROM);
    fireEvent.click(play());
    expect(play().getAttribute('aria-label')).toBe('Play');
    expect(replay.get().playing).toBe(false);
    // Past the recorder's start the second sentence goes.
    act(() => replay.dispatch({ type: 'seek', t: T0 - 3600 * 12 }));
    expect(line()).toBe("Belts, launches and moons as they were. Planets, panels and tables are today's.");
  });

  it('thirty bars, the tallest full height, none taller; bars after the playhead carry the dim class', () => {
    mount();
    const bars = [...document.querySelectorAll('.scrub-bar')];
    expect(bars).toHaveLength(REPLAY.rulerDays);
    const heights = bars.map((b) => num(b, 'height'));
    const tallest = Math.max(...heights);
    expect(heights[10]).toBe(tallest);
    expect(heights.filter((h) => h === tallest)).toHaveLength(1);
    for (let d = 0; d < bars.length; d++) expect(heights[d]).toBeCloseTo((tallest * PER_DAY[d]!) / 8, 5);
    // Live: every bar is gold.
    expect(bars.some((b) => b.classList.contains('scrub-bar-dim'))).toBe(false);
    act(() => replay.dispatch({ type: 'seek', t: FROM + 12.5 * DAY }));
    const dim = [...document.querySelectorAll('.scrub-bar')].map((b) => b.classList.contains('scrub-bar-dim'));
    expect(dim.slice(0, 13).every((x) => !x)).toBe(true);
    expect(dim.slice(13).every((x) => x)).toBe(true);
    // The playhead line sits at the time.
    const x = num(document.querySelector('.scrub-head-line')!, 'x1');
    expect(x / rulerWidth()).toBeCloseTo(12.5 / REPLAY.rulerDays, 3);
  });

  it("the launches-only band runs from the ruler start to the recorder's start, and over the whole ruler when the server has no state file", () => {
    mount();
    let band = document.querySelector('.scrub-band')!;
    expect(num(band, 'x')).toBe(0);
    expect(num(band, 'width') / rulerWidth()).toBeCloseTo((STATE.from! - FROM) / (T0 - FROM), 5);
    expect(document.querySelector('.scrub-band-label')!.textContent).toBe('launches only');
    for (const status of ['none', 'unavailable'] as const) {
      store.update({ replay: { status, state: null } });
      band = document.querySelector('.scrub-band')!;
      expect(num(band, 'x')).toBe(0);
      expect(num(band, 'width')).toBe(rulerWidth());
    }
    // Replay works over it.
    fireEvent.click(play());
    expect(replay.get().playing).toBe(true);
    expect(line()).toContain('only launches were recorded');
  });

  it('Right steps an hour, Shift+Right a day, Home goes to the start, End goes live, Space plays and pauses', () => {
    mount();
    fireEvent.keyDown(slider(), { key: 'ArrowLeft' });
    expect(replay.get().t).toBe(T0 - REPLAY.keyStepSec);
    fireEvent.keyDown(slider(), { key: 'Home' });
    expect(replay.get().t).toBe(FROM);
    fireEvent.keyDown(slider(), { key: 'ArrowRight' });
    expect(replay.get().t).toBe(FROM + REPLAY.keyStepSec);
    fireEvent.keyDown(slider(), { key: 'ArrowRight', shiftKey: true });
    expect(replay.get().t).toBe(FROM + REPLAY.keyStepSec + REPLAY.keyBigStepSec);
    fireEvent.keyDown(slider(), { key: 'ArrowLeft', shiftKey: true });
    expect(replay.get().t).toBe(FROM + REPLAY.keyStepSec);
    fireEvent.keyDown(slider(), { key: ' ' });
    expect(replay.get().playing).toBe(true);
    fireEvent.keyDown(slider(), { key: ' ' });
    expect(replay.get().playing).toBe(false);
    fireEvent.keyDown(slider(), { key: 'End' });
    expect(replay.get().t).toBeNull();
    expect(slider().getAttribute('aria-valuetext')).toBe('Live');
  });

  it('a press on the ruler seeks there; a release in the last 1.5% is live', () => {
    mount();
    const svg = ruler();
    svg.setPointerCapture = vi.fn();
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 0, width: 1000, height: 34, right: 1100, bottom: 34, x: 100, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(svg, { clientX: 350, pointerId: 1 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.25 * (T0 - FROM), 0);
    expect(svg.setPointerCapture).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(svg, { clientX: 600, pointerId: 1 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.5 * (T0 - FROM), 0);
    // A move without a press seeks nothing.
    fireEvent.pointerUp(svg, { clientX: 600, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 700, pointerId: 1 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.5 * (T0 - FROM), 0);
    // Dragged into the last 1.5% and let go there: live.
    fireEvent.pointerDown(svg, { clientX: 900, pointerId: 2 });
    fireEvent.pointerMove(svg, { clientX: 1100 - 10, pointerId: 2 });
    fireEvent.pointerUp(svg, { clientX: 1100 - 10, pointerId: 2 });
    expect(replay.get().t).toBeNull();
    expect(status()).toBe('LIVE');
    expect(replay.get().playing).toBe(false);
  });

  it('a pointer the browser cannot capture still seeks', () => {
    mount();
    const svg = ruler();
    svg.setPointerCapture = vi.fn(() => {
      throw new DOMException('No active pointer with the given id is found.', 'NotFoundError');
    });
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 0, width: 1000, height: 24, right: 1100, bottom: 24, x: 100, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(svg, { clientX: 350, pointerId: 9 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.25 * (T0 - FROM), 0);
    fireEvent.pointerMove(svg, { clientX: 600, pointerId: 9 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.5 * (T0 - FROM), 0);
  });

  it('new data arriving mid-drag neither throws, nor moves the ruler under the pointer, nor ends the drag (Review Focus 1)', () => {
    mount({ ...READY(), replay: { status: 'loading', state: null } });
    const svg = ruler();
    svg.setPointerCapture = vi.fn();
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 0, width: 1000, height: 24, right: 1100, bottom: 24, x: 100, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(svg, { clientX: 350, pointerId: 1 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.25 * (T0 - FROM), 0);
    // The state file, newer tables and a newer meta all arrive while the pointer is down.
    store.update({ ...READY(), meta: meta({ generatedAt: T0 + 600 }), tablesAsOf: T0 - 600 });
    expect(replay.get()).toMatchObject({ from: FROM, to: T0 });
    expect(slider().getAttribute('aria-valuemax')).toBe(String(T0));
    expect(document.querySelector('.scrub-band')).not.toBeNull();
    // The drag goes on where the pointer is.
    fireEvent.pointerMove(svg, { clientX: 600, pointerId: 1 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.5 * (T0 - FROM), 0);
    fireEvent.pointerUp(svg, { clientX: 700, pointerId: 1 });
    expect(replay.get().t).toBeCloseTo(FROM + 0.6 * (T0 - FROM), 0);
    // Back to live, the ruler moves on to the newest data.
    act(() => replay.dispatch({ type: 'live' }));
    store.update({ meta: meta({ generatedAt: T0 + 660 }) });
    expect(replay.get().to).toBe(T0 + 660);
  });

  it('goes live when it leaves the page, and a mount, unmount and mount again still plays', () => {
    const { unmount } = mount();
    fireEvent.click(play());
    expect(replay.get().playing).toBe(true);
    unmount();
    expect(replay.get().t).toBeNull();
    expect(replay.get().playing).toBe(false);
    mount();
    fireEvent.click(play());
    act(() => frames(10));
    expect(replay.get().playing).toBe(true);
    expect(replay.get().t!).toBeGreaterThan(FROM);
  });

  it('a hostile coin name in a life line is plain text, cut by sceneLabel', () => {
    const name = '<img src=x onerror=alert(1)>\u202E' + 'A'.repeat(300);
    const mint = addr('evq');
    const rows = [...ROWS, row({ mint, name, symbol: null, firstPoolCreatedAt: T0 - 3 * DAY })];
    const state = replayState({ coins: [[1, mint, 1, [0, 1]]] });
    mount({ ...dataFrom({ companies: [company()], chunks: [chunk(rows)], meta: meta() }), replay: { status: 'ready', state } });
    act(() => replay.dispatch({ type: 'life', companyId: 'nvidia', mint, launchedAt: T0 - 3 * DAY }));
    const text = line()!;
    expect(text).toContain(`The life of ${sceneLabel(name)}`);
    expect(text).not.toContain('\u202E');
    expect(text).not.toContain('A'.repeat(30));
    expect(document.querySelector('.scrubber img')).toBeNull();
    expect(text).toContain('Includes reconstructed history');
    // A life has no day bars or ticks; the launch date at the left end and now at the right.
    expect(document.querySelectorAll('.scrub-bar')).toHaveLength(0);
    expect(document.querySelector('.scrub-ticks')).toBeNull();
    expect(document.querySelector('.scrub-end-from')!.textContent).toBe('2 Dec 2026 UTC');
    expect(document.querySelector('.scrub-end-to')!.textContent).toBe('now');
    // The fast speed plays this life's ruler, not 30 days, in REPLAY.playSec; the slow label is the same.
    const speed = document.querySelector<HTMLButtonElement>('.scrub-speed')!;
    expect(speed.textContent).toBe(`This life in ${REPLAY.playSec} s`);
    fireEvent.click(speed);
    expect(speed.textContent).toBe('1 hour a second');
    fireEvent.click(speed);
    fireEvent.click(screen.getByRole('button', { name: `Back to ${REPLAY.rulerDays} days` }));
    expect(speed.textContent).toBe(`${REPLAY.rulerDays} days in ${REPLAY.playSec} s`);
    expect(replay.get()).toMatchObject({ t: null, life: null, from: FROM, to: T0 });
  });

  it("a life launched 200 days ago is on a ruler from its launch, launches-only up to the recorder's start; its end is live on the 30-day ruler", () => {
    const mint = addr('olde');
    const launchedAt = T0 - 200 * DAY;
    mount({ ...dataFrom({ companies: [company()], chunks: [chunk([...ROWS, row({ mint, symbol: 'OLDE', firstPoolCreatedAt: launchedAt })])], meta: meta() }), replay: { status: 'ready', state: STATE } });
    act(() => replay.dispatch({ type: 'life', companyId: 'nvidia', mint, launchedAt }));
    // The ruler starts at the launch, not 30 days back.
    expect(slider().getAttribute('aria-valuemin')).toBe(String(launchedAt));
    expect(slider().getAttribute('aria-valuemax')).toBe(String(T0));
    expect(document.querySelector('.scrub-end-from')!.textContent).toBe('19 May 2026 UTC');
    expect(line()).toContain('The life of OLDE');
    // Launches only from the launch up to the recorder's start (STATE.from), labelled on the ruler.
    const band = document.querySelector('.scrub-band')!;
    const share = (STATE.from! - launchedAt) / (T0 - launchedAt);
    expect(num(band, 'width')).toBeCloseTo(share * rulerWidth(), 3);
    expect(document.querySelector('.scrub-band-label')!.textContent).toBe('launches only');
    // Played to its end: live, on the 30-day ruler.
    act(() => frames(60 * (REPLAY.playSec + 1)));
    expect(replay.get()).toMatchObject({ t: null, life: null, playing: false, from: FROM, to: T0 });
    expect(status()).toBe('LIVE');
    expect(line()).toBeNull();
  });

  it('a life that waits for the launch record plays from its launch once the record arrives', () => {
    const launchedAt = T0 - 3 * DAY;
    mount({ ...READY(), tablesState: 'loading', tablesAsOf: null, coins: [] });
    act(() => replay.dispatch({ type: 'life', companyId: 'nvidia', mint: addr('coin'), launchedAt, wait: true }));
    act(() => frames(30));
    expect(replay.get()).toMatchObject({ t: launchedAt, playing: false, waiting: true });
    store.update(READY());
    expect(replay.get()).toMatchObject({ t: launchedAt, playing: true, waiting: false });
    act(() => frames(30));
    expect(replay.get().t!).toBeGreaterThan(launchedAt);
  });

  it('a pause made while a life waits for the launch record is kept when the record arrives', () => {
    const launchedAt = T0 - 3 * DAY;
    mount({ ...READY(), tablesState: 'loading', tablesAsOf: null, coins: [] });
    act(() => replay.dispatch({ type: 'life', companyId: 'nvidia', mint: addr('coin'), launchedAt, wait: true }));
    act(() => replay.dispatch({ type: 'pause' }));
    store.update(READY());
    act(() => frames(30));
    expect(replay.get()).toMatchObject({ t: launchedAt, playing: false, waiting: false, life: { mint: addr('coin') } });
  });

  it('has no style attribute in its markup', () => {
    const { container } = mount();
    fireEvent.click(play());
    act(() => frames(20));
    expect(container.innerHTML).not.toMatch(/\sstyle=/);
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
    // In every state: replaying in a life, and with the record loading.
    act(() => replay.dispatch({ type: 'life', companyId: 'nvidia', mint: addr('coin'), launchedAt: T0 - DAY }));
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
    store.update({ tablesState: 'loading', tablesAsOf: null });
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
  });

  it('follows the data time while live, and keeps the ruler while replaying', () => {
    mount();
    store.update({ meta: meta({ generatedAt: T0 + 60 }) });
    expect(replay.get().to).toBe(T0 + 60);
    act(() => replay.dispatch({ type: 'seek', t: T0 - DAY }));
    store.update({ meta: meta({ generatedAt: T0 + 120 }) });
    expect(replay.get().to).toBe(T0 + 60);
  });
});
