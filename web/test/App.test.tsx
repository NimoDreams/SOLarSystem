import { keys } from '@solarsystem/shared';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, type SkyComponent } from '../src/App.js';
import { CONSTELLATIONS } from '../src/constellations/defs.js';
import { hashOf, type Fetcher } from '../src/data/fetch.js';
import { createStore, type Store } from '../src/data/store.js';
import { SCENE } from '../src/scene/legend.js';
import { pick } from '../src/scene/pick.js';
import { project } from '../src/scene/sky/project.js';
import { SkyView } from '../src/scene/SkyView.js';
import type { Camera, RendererFactory, Selection, SkyModel, Viewport } from '../src/scene/types.js';
import { NARROW } from '../src/state/media.js';
import { NO_WEBGL_NOTICE } from '../src/state/scene.js';
import { createReplayStore } from '../src/replay/store.js';
import { at, dataFrom, fakeStore, renderWith } from './cards-helpers.js';
import { fakeFrames } from './replay/frames.js';
import { addr, arrival, arrivals, chunk, company, meta, moons, row, system, T0 } from './data-fixtures.js';
import { pageText, rolesAndNames } from './roles.js';

/** A window whose media queries answer as a screen `narrow` or not would. */
function screenIs(o: { narrow: boolean }): void {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q === NARROW ? o.narrow : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const { planet: _none, ...TESLA } = company({ id: 'tesla', symbol: 'tsla', name: 'Tesla', kind: 'star' });

const DATA = dataFrom({
  companies: [company(), TESLA],
  moons: moons([row({ mint: addr('moon'), companyId: 'nvidia', tier: 'moon', name: 'Moonish' })]),
  arrivals: [arrival()],
});

beforeEach(() => {
  at('');
  // A window tall enough that the feed over the sky starts open (jsdom's is 768 px tall, under SCENE.feedFoldBelowPx).
  vi.stubGlobal('innerHeight', SCENE.feedFoldBelowPx);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the page under 900 px', () => {
  // The snapshots were taken from the page as it was before the sky became the page (plan 4, task 5): under 900 px
  // without WebGL it must stay exactly that page, but for what plan 6 added to it: the search box (task 4), the source
  // lines (task 5) and the notice saying why it has no sky (task 7).
  it('is the tables page of before the sky, with the search box, the notice and the source lines added', () => {
    screenIs({ narrow: true });
    const { container } = renderWith(fakeStore(DATA), <App webgl={() => false} />);
    expect(rolesAndNames(container)).toMatchSnapshot();
    expect(pageText(container)).toMatchSnapshot();
  });

  it('with a panel open is the tables page of before the sky, with the search box, the notice and the source lines added', () => {
    screenIs({ narrow: true });
    at('?tab=moons&company=nvidia');
    const { container } = renderWith(fakeStore(DATA), <App webgl={() => false} />);
    expect(rolesAndNames(container)).toMatchSnapshot();
    expect(pageText(container)).toMatchSnapshot();
  });
});

describe('a launchpad on the phone (round-two design, 4)', () => {
  it('a launchpad named on a token card opens its card in the panel, which covers the workspace as a planet panel does', () => {
    screenIs({ narrow: true });
    at(`?company=nvidia&coin=${addr('moon')}`);
    renderWith(fakeStore(DATA), <App webgl={() => false} />);
    fireEvent.click(within(document.querySelector<HTMLElement>('section.token-card')!).getByRole('button', { name: 'pump-fun' }));
    expect(new URLSearchParams(window.location.search).get('launchpad')).toBe('pump-fun');
    const panel = screen.getByRole('complementary', { name: 'Selection' });
    expect(within(panel).getByRole('heading', { level: 2 }).textContent).toBe('pump.fun');
    expect(document.querySelector('.workspace')!.classList.contains('workspace-panel')).toBe(true);
    expect(screen.getByRole('main', { name: 'Tables', hidden: true }).hasAttribute('inert')).toBe(true);
  });
});

/** The page's notice: why the sky is not shown. (The search box has a status line of its own.) */
const notice = (): string | null => document.querySelector('.notice[role="status"]')?.textContent ?? null;

const NOTICE = 'Your browser cannot show the sky (WebGL is unavailable). The tables hold the same data.';
const FAILED = 'The sky could not be shown this time. Reloading the page will try again; the tables hold the same data.';

/** A renderer that draws nothing and records what it was given. */
function fakeRenderer() {
  const calls = { made: 0, lost: [] as Array<() => void>, selections: [] as Selection[], frames: 0, disposed: 0 };
  const factory: RendererFactory = (_host, o) => {
    calls.made += 1;
    calls.lost.push(o.onContextLost);
    return {
      setModel: () => {},
      setLayoutBlend: () => {},
      play: () => {},
      setCamera: () => {},
      setSelection: (sel) => void calls.selections.push(sel),
      setHighlight: () => {},
      setStances: () => {},
      setTurnHint: () => {},
      setCardLeft: () => {},
      names: () => [],
      resize: () => {},
      frame: () => void (calls.frames += 1),
      dispose: () => void (calls.disposed += 1),
    };
  };
  return { calls, factory };
}

/** The page at 900 px or wider with WebGL, its sky drawing through a fake renderer; resolves once the sky is in. */
async function skyPage(o: { webgl?: boolean } = {}) {
  screenIs({ narrow: false });
  const { calls, factory } = fakeRenderer();
  const Sky: SkyComponent = (p) => <SkyView {...p} createRenderer={factory} />;
  const loadSky = vi.fn(() => Promise.resolve(Sky));
  const webgl = vi.fn(() => o.webgl ?? true);
  const view = renderWith(fakeStore(DATA), <App webgl={webgl} loadSky={loadSky} />);
  await act(async () => {
    await Promise.resolve();
  });
  return { calls, loadSky, webgl, ...view };
}

const skyHost = (): HTMLElement | null => document.querySelector<HTMLElement>('.sky');
const drawer = (): HTMLElement => document.querySelector<HTMLElement>('.drawer')!;

describe('the page at 900 px and wider', () => {
  it('draws the page around the sky at once, before the sky\'s chunk is in, then the sky', async () => {
    screenIs({ narrow: false });
    const { factory } = fakeRenderer();
    let resolve: (c: SkyComponent) => void = () => {};
    const pending = new Promise<SkyComponent>((r) => (resolve = r));
    renderWith(fakeStore(DATA), <App webgl={() => true} loadSky={() => pending} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('SOLarSystem');
    expect(screen.getByRole('group', { name: 'View' })).toBeTruthy();
    expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'New arrivals' })).toBeTruthy();
    expect(skyHost()).toBeNull();
    await act(async () => {
      resolve((p) => <SkyView {...p} createRenderer={factory} />);
      await pending;
    });
    expect(skyHost()).not.toBeNull();
    expect(screen.getByRole('group', { name: /^Compass/ })).toBeTruthy();
  });

  it('asks about WebGL before fetching the sky, and without it shows the tables alone with the notice and fetches nothing', async () => {
    const { loadSky, webgl } = await skyPage({ webgl: false });
    expect(webgl).toHaveBeenCalledTimes(1);
    expect(loadSky).not.toHaveBeenCalled();
    expect(notice()).toBe(NOTICE);
    expect(screen.getByRole('main', { name: 'Tables' })).toBeTruthy();
    expect(skyHost()).toBeNull();
  });

  it('falls back to the tables, saying a reload will try again, when the WebGL context is lost, and stays usable (Review Focus 4)', async () => {
    const { calls } = await skyPage();
    expect(calls.made).toBe(1);
    expect(skyHost()).not.toBeNull();
    act(() => calls.lost[0]!());
    expect(skyHost()).toBeNull();
    expect(calls.disposed).toBe(1);
    expect(notice()).toBe(FAILED);
    // The tables page works: a row opens its panel.
    const row = [...document.querySelectorAll<HTMLElement>('tr[data-key]')].find((r) => r.textContent?.includes('NVIDIA'))!;
    fireEvent.click(row);
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
    expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();
    // No second renderer until a reload.
    expect(calls.made).toBe(1);
  });

  it('falls back to the tables, saying a reload will try again, when the sky\'s script cannot be fetched', async () => {
    screenIs({ narrow: false });
    renderWith(fakeStore(DATA), <App webgl={() => true} loadSky={() => Promise.reject(new Error('offline'))} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(notice()).toBe(FAILED);
    expect(screen.getByRole('main', { name: 'Tables' })).toBeTruthy();
  });

  it('draws no frame while the sky has no size (Review Focus 5)', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => frames.push(fn));
    const { calls } = await skyPage();
    expect(skyHost()!.getBoundingClientRect().width).toBe(0);
    expect(frames).toEqual([]);
    expect(calls.frames).toBe(0);
  });

  it('keeps the attribution and How it works on the page with the drawer shut and open', async () => {
    await skyPage();
    for (const search of ['', '?view=tables']) {
      at(search);
      act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
      expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'How it works' })).toBeTruthy();
    }
  });

  it('the skip link opens the drawer and moves the focus to the tables', async () => {
    await skyPage();
    const skip = screen.getByRole('link', { name: 'Skip to the tables' });
    expect(drawer().hasAttribute('inert')).toBe(true);
    fireEvent.click(skip);
    expect(window.location.search).toBe('?view=tables');
    expect(drawer().hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('main', { name: 'Tables' }));
  });

  it('a row chosen in the drawer writes the sky and the selection in one history entry, and the sky selects it', async () => {
    at('?view=tables');
    const { calls } = await skyPage();
    const pushed = vi.spyOn(window.history, 'pushState');
    const row = [...drawer().querySelectorAll<HTMLElement>('tr[data-key]')].find((r) => r.textContent?.includes('NVIDIA'))!;
    fireEvent.click(row);
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?company=nvidia');
    expect(drawer().hasAttribute('inert')).toBe(true);
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
    expect(calls.selections.at(-1)?.planet).toBe('nvidia');
  });

  it('closing the panel of a row chosen in the drawer puts the focus on the sky, not in the shut drawer', async () => {
    at('?view=tables');
    await skyPage();
    const row = [...drawer().querySelectorAll<HTMLElement>('tr[data-key]')].find((r) => r.textContent?.includes('NVIDIA'))!;
    row.focus();
    fireEvent.click(row);
    expect(drawer().hasAttribute('inert')).toBe(true);
    const panel = screen.getByRole('complementary', { name: 'Selection' });
    fireEvent.click(within(panel).getByRole('button', { name: /Close/ }));
    expect(window.location.search).toBe('');
    expect(document.activeElement).toBe(skyHost());
  });

  it('a feed row chosen while the drawer is open shuts the drawer and writes the selection in one history entry', async () => {
    at('?view=tables');
    await skyPage();
    expect(drawer().hasAttribute('inert')).toBe(false);
    const pushed = vi.spyOn(window.history, 'pushState');
    const feed = screen.getByRole('region', { name: 'New arrivals' });
    fireEvent.click(within(feed).getByRole('button', { name: 'NVDA' }));
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?company=nvidia');
    expect(drawer().hasAttribute('inert')).toBe(true);
  });

  it('an old link with a tab and no view opens the sky; the drawer opens on that tab', async () => {
    at('?tab=moons');
    await skyPage();
    expect(skyHost()).not.toBeNull();
    expect(drawer().hasAttribute('inert')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Tables' }));
    expect(within(drawer()).getByRole('tab', { name: 'Moons' }).getAttribute('aria-selected')).toBe('true');
  });

  it('a selection made in the sky leaves the focus on the sky; one from a feed row moves it to the panel', async () => {
    await skyPage();
    const sky = skyHost()!;
    sky.focus();
    at('?company=nvidia');
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
    expect(document.activeElement).toBe(sky);

    at('');
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    const feed = screen.getByRole('region', { name: 'New arrivals' });
    const planet = within(feed).getByRole('button', { name: 'NVDA' });
    planet.focus();
    fireEvent.click(planet);
    expect(document.activeElement?.closest('.side-panel')).not.toBeNull();
  });

  it('How it works covers the page, which is inert behind it, and shows "Reading the sky"', async () => {
    at('?how=');
    await skyPage();
    expect(document.querySelector('.sky-page')!.hasAttribute('inert')).toBe(true);
    expect(document.getElementById('sky')?.querySelector('h2')?.textContent).toBe('Reading the sky');
  });
});

describe('the page under 900 px with WebGL: the sky as a strip (call 10, Review Focus 6)', () => {
  /** A window whose width the test changes, telling the page as a resize would. */
  function resizable(narrow: boolean) {
    const w = { narrow };
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() {
        return q === NARROW ? w.narrow : false;
      },
      media: q,
      addEventListener: (_: string, fn: () => void) => void listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => void listeners.delete(fn),
    }));
    const set = async (to: boolean): Promise<void> => {
      w.narrow = to;
      await act(async () => {
        for (const fn of [...listeners]) fn();
        await Promise.resolve();
      });
    };
    return set;
  }

  /** The page under 900 px with WebGL, its strip drawing through a fake renderer; resolves once the strip is in. */
  async function stripPage() {
    screenIs({ narrow: true });
    const { calls, factory } = fakeRenderer();
    const loadSky = vi.fn(() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />));
    const webgl = vi.fn(() => true);
    renderWith(fakeStore(DATA), <App webgl={webgl} loadSky={loadSky} />);
    await act(async () => {
      await Promise.resolve();
    });
    return { calls, loadSky, webgl };
  }
  const strip = (): HTMLElement | null => document.querySelector<HTMLElement>('.sky-strip');

  it('dev test scene: the strip page says it is on once, in flow above the strip (never inside the sky)', async () => {
    window.history.replaceState(null, '', '/?moons=14');
    await stripPage();
    const notes = screen.getAllByText('Test scene: sample moons repeated');
    expect(notes).toHaveLength(1);
    const note = notes[0]!;
    expect(note.closest('.sky-view')).toBeNull();
    expect(note.compareDocumentPosition(strip()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    window.history.replaceState(null, '', '/');
  });

  it('no test scene: the strip page has no note', async () => {
    window.history.replaceState(null, '', '/');
    await stripPage();
    expect(document.querySelector('.notice')).toBeNull();
  });

  it('under 900 px with WebGL it shows the tables page with the sky strip above, and no compass, scrubber or feed over the sky', async () => {
    const { calls, loadSky, webgl } = await stripPage();
    expect(webgl).toHaveBeenCalledTimes(1);
    expect(loadSky).toHaveBeenCalledTimes(1);
    expect(calls.made).toBe(1);
    // The tables page: wordmark, the strip between the masthead and the workspace, the feed and the tables in it.
    const box = strip()!;
    expect(box.querySelector('.sky')).toBe(skyHost());
    expect(box.previousElementSibling?.classList.contains('masthead')).toBe(true);
    expect(box.nextElementSibling?.classList.contains('workspace')).toBe(true);
    // The frame grows with the strip and the tables (shell.css .frame-strip).
    expect(box.closest('.frame')!.classList.contains('frame-strip')).toBe(true);
    expect(screen.getByRole('main', { name: 'Tables' })).toBeTruthy();
    // Under 900 px the feed is the tables page's folded list, in the workspace.
    expect(document.querySelector('.feed')!.closest('.workspace')).not.toBeNull();
    expect(box.querySelector('.feed')).toBeNull();
    expect(screen.queryByRole('group', { name: /^Compass/ })).toBeNull();
    expect(document.querySelector('.scrubber')).toBeNull();
    expect(document.querySelector('.drawer')).toBeNull();
    expect(screen.queryByRole('group', { name: 'View' })).toBeNull();
    expect(notice()).toBeNull();
    expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();
    expect(screen.getAllByRole('combobox', { name: 'Search' })).toHaveLength(1);
    // An open panel covers the workspace only: the strip above it stays in view and takes input.
    expect(box.hasAttribute('inert')).toBe(false);
    at('?company=nvidia');
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
    expect(strip()!.hasAttribute('inert')).toBe(false);
    expect(screen.getByRole('main', { name: 'Tables', hidden: true }).hasAttribute('inert')).toBe(true);
    expect(calls.selections.at(-1)?.planet).toBe('nvidia');
  });

  it('without WebGL under 900 px it asks for no sky script and says why', async () => {
    screenIs({ narrow: true });
    const loadSky = vi.fn(() => Promise.resolve<SkyComponent>(() => <div className="sky" />));
    const webgl = vi.fn(() => false);
    renderWith(fakeStore(DATA), <App webgl={webgl} loadSky={loadSky} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(webgl).toHaveBeenCalledTimes(1);
    expect(loadSky).not.toHaveBeenCalled();
    expect(notice()).toBe(NOTICE);
    expect(strip()).toBeNull();
    expect(document.querySelector('.frame')!.classList.contains('frame-strip')).toBe(false);
    expect(skyHost()).toBeNull();
  });

  it('crossing 900 px swaps strip and sky with one sky mounted at a time', async () => {
    const set = resizable(true);
    const { calls, factory } = fakeRenderer();
    const webgl = vi.fn(() => true);
    renderWith(fakeStore(DATA), <App webgl={webgl} loadSky={() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />)} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(strip()).not.toBeNull();
    expect(document.querySelectorAll('.sky')).toHaveLength(1);
    for (const [i, narrow] of [false, true, false].entries()) {
      await set(narrow);
      expect(document.querySelectorAll('.sky'), String(narrow)).toHaveLength(1);
      expect(strip() !== null).toBe(narrow);
      expect(document.querySelector('.compass') !== null).toBe(!narrow);
      // Every renderer made but the last is disposed.
      expect(calls.made).toBe(i + 2);
      expect(calls.disposed).toBe(i + 1);
    }
    // WebGL is asked about once.
    expect(webgl).toHaveBeenCalledTimes(1);
  });

  it('a lost context in the strip leaves the tables page with the notice', async () => {
    const { calls } = await stripPage();
    expect(skyHost()).not.toBeNull();
    act(() => calls.lost[0]!());
    expect(strip()).toBeNull();
    expect(skyHost()).toBeNull();
    expect(calls.disposed).toBe(1);
    expect(notice()).toBe(FAILED);
    expect(screen.getByRole('main', { name: 'Tables' })).toBeTruthy();
    expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();
    expect(calls.made).toBe(1);
  });

  it('the strip never offers a coin\u2019s life replay', async () => {
    const REPLAY_LIFE = "Replay this coin's life";
    at(`?company=nvidia&coin=${addr('moon')}`);
    // On the sky page the card offers it.
    await skyPage();
    expect(screen.getByRole('button', { name: REPLAY_LIFE })).toBeTruthy();
    cleanup();
    await stripPage();
    expect(skyHost()).not.toBeNull();
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: REPLAY_LIFE })).toBeNull();
  });
});

describe('the strip takes input while a panel is open: the panel covers only the workspace (call 10, fix round 1)', () => {
  const SOLANA = CONSTELLATIONS.find((d) => d.id === 'solana')!;
  const { planet: _q, ...MEMBER } = company({ id: SOLANA.stars[0]!, symbol: 'ivv', name: 'Member', kind: 'star' });
  const WITH_MEMBER = dataFrom({ companies: [company(), MEMBER], moons: moons([]), arrivals: [arrival()] });
  // A phone's strip: 375 px wide, 308 px tall.
  const W = 375;
  const H = 308;
  const SVP: Viewport = { w: W, h: H, scale: Math.min(W / 1600, H / 900) };
  let queued: FrameRequestCallback[] = [];
  let clock = 0;

  beforeEach(() => {
    queued = [];
    clock = 0;
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => queued.push(fn));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    // The strip's host has its size at once.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly fn: ResizeObserverCallback) {}
        observe(target: Element): void {
          this.fn([{ target, contentRect: { width: W, height: H } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        }
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Long enough for any camera move to arrive. */
  function settle(): void {
    for (let i = 0; i < 80; i++) {
      clock += 100;
      const due = queued;
      queued = [];
      act(() => {
        for (const fn of due) fn(clock);
      });
    }
  }

  async function stripAt(query: string) {
    at(query);
    screenIs({ narrow: true });
    const seen = { models: [] as SkyModel[], cameras: [] as Camera[] };
    const factory: RendererFactory = () => ({
      setModel: (m) => void seen.models.push(m),
      setLayoutBlend: () => {},
      play: () => {},
      setCamera: (c) => void seen.cameras.push(c),
      setSelection: () => {},
      setHighlight: () => {},
      setStances: () => {},
      setTurnHint: () => {},
      setCardLeft: () => {},
      names: () => [],
      resize: () => {},
      frame: () => {},
      dispose: () => {},
    });
    renderWith(fakeStore(WITH_MEMBER), <App webgl={() => true} loadSky={() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />)} />);
    await act(async () => {
      await Promise.resolve();
    });
    settle();
    return { model: () => seen.models.at(-1)!, camera: () => seen.cameras.at(-1)! };
  }
  const tap = (x: number, y: number): void => {
    const sky = skyHost()!;
    fireEvent.pointerDown(sky, { button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y });
    fireEvent.pointerUp(sky, { button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y });
  };
  const panelTitle = (): string | null => screen.getByRole('complementary', { name: 'Selection' }).querySelector('h2')?.textContent ?? null;

  it('with a constellation selected the strip is not inert, and a tap on a member star selects it and the panel changes to it', async () => {
    const sky = await stripAt('?constellation=solana');
    expect(panelTitle()).toBe('Solana');
    expect(document.querySelector('.sky-strip')!.hasAttribute('inert')).toBe(false);
    expect(skyHost()!.closest('[inert]')).toBeNull();
    // The covered workspace is inert.
    expect(screen.getByRole('main', { name: 'Tables', hidden: true }).hasAttribute('inert')).toBe(true);
    const solana = sky.model().constellations.find((c) => c.id === 'solana')!;
    expect(sky.camera().tilt).toBeCloseTo(solana.centre.el, 3);
    const vertex = solana.vertices.find((v) => v.star === MEMBER.id)!;
    const at = project(vertex.dir, sky.camera(), SVP)!;
    expect(pick(sky.model(), sky.camera(), SVP, at.x, at.y, null, 0)).toEqual({ kind: 'star', id: MEMBER.id });
    tap(at.x, at.y);
    expect(window.location.search).toBe(`?company=${encodeURIComponent(MEMBER.id)}&constellation=solana`);
    expect(panelTitle()).toBe('IVV');
    settle();
    expect(sky.camera().tilt).toBeCloseTo(Math.min(vertex.dir.el, SCENE.tiltLimitDeg), 3);
  });

  it('with a member star selected, a sideways drag keeps its elevation and a tap on the constellation line selects the constellation', async () => {
    const sky = await stripAt(`?company=${encodeURIComponent(MEMBER.id)}`);
    expect(panelTitle()).toBe('IVV');
    const solana = sky.model().constellations.find((c) => c.id === 'solana')!;
    const el = solana.vertices.find((v) => v.star === MEMBER.id)!.dir.el;
    expect(sky.camera().tilt).toBeCloseTo(Math.min(el, SCENE.tiltLimitDeg), 3);
    const host = skyHost()!;
    fireEvent.pointerDown(host, { button: 0, pointerId: 2, pointerType: 'mouse', clientX: 200, clientY: 150 });
    for (const x of [190, 180, 170, 160]) fireEvent.pointerMove(host, { pointerId: 2, pointerType: 'mouse', clientX: x, clientY: 150 });
    fireEvent.pointerUp(host, { button: 0, pointerId: 2, pointerType: 'mouse', clientX: 160, clientY: 150 });
    settle();
    expect(window.location.search).toBe(`?company=${encodeURIComponent(MEMBER.id)}`);
    expect(sky.camera().tilt).toBeCloseTo(Math.min(el, SCENE.tiltLimitDeg), 3);
    const cam = sky.camera();
    let spot: { x: number; y: number } | null = null;
    for (const [i, j] of solana.lines) {
      const a = project(solana.vertices[i]!.dir, cam, SVP);
      const b = project(solana.vertices[j]!.dir, cam, SVP);
      if (a === null || b === null) continue;
      for (const t of [0.5, 0.3, 0.7]) {
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        if (x > 20 && x < W - 20 && y > 20 && y < H - 20 && pick(sky.model(), cam, SVP, x, y, null, 0)?.kind === 'constellation') spot ??= { x, y };
      }
    }
    expect(spot).not.toBeNull();
    tap(spot!.x, spot!.y);
    expect(window.location.search).toBe('?constellation=solana');
    expect(panelTitle()).toBe('Solana');
  });
});

describe('replay and the page mode', () => {
  /** Points at, focuses and clicks everything on the page, as a visitor reaching for anything would. */
  function reachForEverything(): void {
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      fireEvent.pointerEnter(el);
      fireEvent.focus(el);
    }
  }

  it('under 900 px and without WebGL renders no scrubber and never asks for the replay state file', async () => {
    for (const o of [{ narrow: true, webgl: true }, { narrow: false, webgl: false }]) {
      screenIs({ narrow: o.narrow });
      const store = fakeStore(DATA);
      const needReplay = vi.spyOn(store, 'needReplay');
      const { factory } = fakeRenderer();
      const loadSky = vi.fn(() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />));
      renderWith(store, <App webgl={() => o.webgl} loadSky={loadSky} />);
      await act(async () => {
        await Promise.resolve();
      });
      reachForEverything();
      expect(document.querySelector('.scrubber'), JSON.stringify(o)).toBeNull();
      expect(screen.queryByRole('slider')).toBeNull();
      expect(needReplay, JSON.stringify(o)).not.toHaveBeenCalled();
      // Under 900 px with WebGL the strip is fetched and shown; without WebGL nothing is.
      expect(loadSky).toHaveBeenCalledTimes(o.webgl ? 1 : 0);
      expect(skyHost() !== null, JSON.stringify(o)).toBe(o.webgl);
      cleanup();
    }
  });

  it('on the sky page the scrubber sits in the compass box and asks for the record only when reached for', async () => {
    screenIs({ narrow: false });
    const { factory } = fakeRenderer();
    const store = fakeStore(DATA);
    const needReplay = vi.spyOn(store, 'needReplay').mockImplementation(() => {});
    renderWith(store, <App webgl={() => true} loadSky={() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />)} />);
    await act(async () => {
      await Promise.resolve();
    });
    const scrubber = document.querySelector('.compass .scrubber');
    expect(scrubber).not.toBeNull();
    expect(needReplay).not.toHaveBeenCalled();
    fireEvent.pointerEnter(scrubber!);
    expect(needReplay).toHaveBeenCalledTimes(1);
  });

  it('a replay ends when the scrubber leaves the page: narrowed mid-play, the clock is live, no frame is asked for and the feed is not dimmed', async () => {
    // A window whose width the test changes, telling the page as a resize would.
    let narrow = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() {
        return q === NARROW ? narrow : false;
      },
      media: q,
      addEventListener: (_: string, fn: () => void) => void listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => void listeners.delete(fn),
    }));
    const f = fakeFrames();
    const replay = createReplayStore({ nowSec: () => T0, raf: f.raf, caf: f.caf, reducedMotion: () => false });
    const { factory } = fakeRenderer();
    renderWith(fakeStore(DATA), <App webgl={() => true} loadSky={() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />)} />, T0, replay);
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector('.scrubber')).not.toBeNull();
    act(() => replay.dispatch({ type: 'play' }));
    act(() => f.frames(5));
    expect(replay.get().playing).toBe(true);
    expect(document.querySelector('.feed')!.classList.contains('feed-replaying')).toBe(true);
    narrow = true;
    act(() => {
      for (const fn of [...listeners]) fn();
    });
    expect(screen.getByRole('main', { name: 'Tables' })).toBeTruthy();
    expect(document.querySelector('.scrubber')).toBeNull();
    expect(replay.get().t).toBeNull();
    expect(replay.get().playing).toBe(false);
    expect(f.pending()).toBe(0);
    expect(document.querySelector('.feed')!.classList.contains('feed-replaying')).toBe(false);
  });
});

describe('a constellation with a company that is not one of its stars (call 6, Review Focus 3)', () => {
  const NO_WEBGL = (): boolean => false;
  const SOLANA = CONSTELLATIONS.find((d) => d.id === 'solana')!;
  const { planet: _p, ...MEMBER } = company({ id: SOLANA.stars[0]!, symbol: 'ivv', name: 'Member', kind: 'star' });
  const WITH_MEMBER = dataFrom({ companies: [company(), MEMBER], moons: moons([]), arrivals: [arrival()] });
  const tablesPage = () => renderWith(fakeStore(WITH_MEMBER), <App webgl={NO_WEBGL} />);
  const nvidiaRow = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('tr[data-key]')].find((r) => r.textContent?.includes('NVIDIA'))!;

  it('on the tables page, a row for another company clears the constellation in place of the entry; Esc and Close then close', () => {
    screenIs({ narrow: false });
    at('?constellation=solana');
    tablesPage();
    expect(screen.getByRole('heading', { level: 2, name: 'Solana' })).toBeTruthy();
    const pushed = vi.spyOn(window.history, 'pushState');
    fireEvent.click(nvidiaRow());
    expect(window.location.search).toBe('?company=nvidia');
    // The row's own entry only: the clearing replaced it.
    expect(pushed).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(window.location.search).toBe('');
    expect(screen.queryByRole('complementary', { name: 'Selection' })).toBeNull();
  });

  it('on the tables page, a link with a non-member company opens that company alone, and a member keeps both', () => {
    screenIs({ narrow: false });
    at('?company=nvidia&constellation=solana');
    const pushed = vi.spyOn(window.history, 'pushState');
    tablesPage();
    expect(window.location.search).toBe('?company=nvidia');
    expect(pushed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(window.location.search).toBe('');
    cleanup();
    at(`?company=${SOLANA.stars[0]}&constellation=solana`);
    tablesPage();
    expect(window.location.search).toBe(`?company=${encodeURIComponent(SOLANA.stars[0]!)}&constellation=solana`);
  });

  it('under 900 px too', () => {
    screenIs({ narrow: true });
    at('?company=nvidia&coin=' + addr('moon') + '&constellation=solana');
    tablesPage();
    expect(window.location.search).toBe(`?company=nvidia&coin=${addr('moon')}`);
  });

  it('on the sky page the sky alone clears it: one replaced entry', async () => {
    at('?company=nvidia&constellation=solana');
    const replaced = vi.spyOn(window.history, 'replaceState');
    await skyPage();
    expect(window.location.search).toBe('?company=nvidia');
    expect(replaced.mock.calls.filter((c) => c[2] === '/?company=nvidia')).toHaveLength(1);
  });
});


describe('search on both pages (Review Focus 5)', () => {
  const searchBoxes = (): HTMLElement[] => screen.queryAllByRole('combobox', { name: 'Search' });

  it('both pages render exactly one search box', async () => {
    screenIs({ narrow: true });
    renderWith(fakeStore(DATA), <App />);
    expect(searchBoxes()).toHaveLength(1);
    expect(document.querySelector('.masthead .masthead-search')).not.toBeNull();
    cleanup();
    for (const search of ['', '?view=tables']) {
      at(search);
      await skyPage();
      expect(searchBoxes(), search).toHaveLength(1);
      expect(document.querySelector('.sky-search .search')).not.toBeNull();
      cleanup();
    }
  });

  it('choosing a result with the drawer open closes the drawer, selects in the sky, and leaves a running replay running', async () => {
    at('?view=tables');
    screenIs({ narrow: false });
    const f = fakeFrames();
    const replay = createReplayStore({ nowSec: () => T0, raf: f.raf, caf: f.caf, reducedMotion: () => false });
    const { calls, factory } = fakeRenderer();
    renderWith(fakeStore(DATA), <App webgl={() => true} loadSky={() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />)} />, T0, replay);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => replay.dispatch({ type: 'play' }));
    act(() => f.frames(5));
    expect(replay.get().playing).toBe(true);
    expect(drawer().hasAttribute('inert')).toBe(false);
    const pushed = vi.spyOn(window.history, 'pushState');
    const box = searchBoxes()[0]!;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'nvda' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?company=nvidia');
    expect(drawer().hasAttribute('inert')).toBe(true);
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
    expect(calls.selections.at(-1)?.planet).toBe('nvidia');
    act(() => f.frames(5));
    expect(replay.get().t).not.toBeNull();
    expect(replay.get().playing).toBe(true);
  });

  it('"/" from the page focuses the box, and does nothing behind How it works', async () => {
    await skyPage();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(searchBoxes()[0]);
    cleanup();
    at('?how=');
    await skyPage();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).not.toBe(searchBoxes()[0]);
  });
});

describe('site-v6 on an older server (Review Focus 7)', () => {
  // The store's meta fixtures for the two older servers: recorder-v6 names no replay file (its meta has no `replay`
  // field at all), and recorder-v5 also lacks the two rules that came with recorder-v6. The files are read by the real
  // store, as the browser reads them, so what the page gets is what that server would give it.
  const BASE = '/data/v1/';
  // The shipped constellations, each with one member star in the data.
  const SOLANA = CONSTELLATIONS.find((d) => d.id === 'solana')!;
  const COINGECKO = CONSTELLATIONS.find((d) => d.id === 'coingecko')!;
  const SUPERTEAM = CONSTELLATIONS.find((d) => d.id === 'superteam')!;
  const { planet: _p, ...MEMBER } = company({ id: SOLANA.stars[0]!, symbol: 'ivv', name: 'Member', kind: 'star' });
  const { planet: _g, ...GECKO_MEMBER } = company({ id: COINGECKO.stars[0]!, symbol: 'soxs', name: 'Gecko member', kind: 'star' });
  const { planet: _t, ...TEAM_MEMBER } = company({ id: SUPERTEAM.stars[0]!, symbol: 'sqqq', name: 'Team member', kind: 'star' });
  const COIN = row({ mint: addr('memo'), name: 'Memorable', symbol: 'MEMO' });

  /** The panel's heading and its member star's ticker, for a constellation selected by any means. */
  function expectConstellationPanel(name: string, ticker: string): void {
    const panel = screen.getByRole('complementary', { name: 'Selection' });
    expect(within(panel).getByRole('heading', { level: 2, name })).toBeTruthy();
    expect(within(panel).getByText(ticker)).toBeTruthy();
  }

  /** Follows a link to a constellation as the browser's Back and Forward would. */
  function openLink(search: string): void {
    at(search);
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
  }

  async function olderServer(release: 'recorder-v5' | 'recorder-v6') {
    const files = new Map<string, Uint8Array>();
    const put = async (key: string, value: unknown): Promise<string> => {
      const bytes = new TextEncoder().encode(JSON.stringify(value));
      files.set(key, bytes);
      return hashOf(bytes);
    };
    const version = T0 - 1200;
    const named = {
      system: await put(keys.system, system([company(), MEMBER, GECKO_MEMBER, TEAM_MEMBER])),
      arrivals: await put(keys.arrivals, arrivals([arrival()])),
      moons: await put(keys.moons, moons([])),
      planets: {},
    };
    await put(keys.table(version, 0), chunk([COIN]));
    const raw = JSON.parse(JSON.stringify(meta({}, { ...named, tables: { version, chunks: 1 } })));
    delete raw.files.replay;
    if (release === 'recorder-v5') {
      delete raw.rules.moonVolumeUsd;
      delete raw.rules.moonSilentDays;
    }
    await put(keys.meta, raw);
    const fetcher: Fetcher = async (url) => {
      const bytes = files.get(url.slice(BASE.length));
      return bytes === undefined ? { ok: false, status: 404, bytes: new Uint8Array() } : { ok: true, status: 200, bytes };
    };
    const warn = vi.fn();
    const store = createStore({ fetcher, base: BASE, now: () => (T0 + 5) * 1000, sample: false, setTimer: (() => 0) as unknown as typeof setTimeout, isHidden: () => false, warn });
    store.start();
    await act(async () => {
      await vi.waitFor(() => expect(store.get().meta).not.toBeNull());
    });
    expect(store.get().meta!.files.replay).toBeNull();
    expect(store.get().rulesInForce.size).toBe(release === 'recorder-v5' ? 12 : 14);
    return { store, warn };
  }

  const searchBox = (): HTMLElement => screen.getByRole('combobox', { name: 'Search' });

  /** Types into the search box after focusing it (which asks for the tables), and returns the results offered. */
  async function searchFor(store: Store, text: string): Promise<string[]> {
    const box = searchBox();
    fireEvent.focus(box);
    await act(async () => {
      await vi.waitFor(() => expect(store.get().tablesState).toBe('ready'));
    });
    fireEvent.change(box, { target: { value: text } });
    return screen.queryAllByRole('option').map((o) => o.textContent ?? '');
  }

  for (const release of ['recorder-v5', 'recorder-v6'] as const) {
    it(`on ${release}, the sky page: search, both constellations, the source lines, and a replay of launches only`, async () => {
      const errors = vi.spyOn(console, 'error');
      const { store, warn } = await olderServer(release);
      screenIs({ narrow: false });
      const { factory } = fakeRenderer();
      renderWith(store, <App webgl={() => true} loadSky={() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />)} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(skyHost()).not.toBeNull();

      // Search: a company at once, a memecoin once the tables are in.
      expect(await searchFor(store, 'nvda')).toEqual(expect.arrayContaining([expect.stringContaining('NVIDIA')]));
      fireEvent.change(searchBox(), { target: { value: 'memorable' } });
      expect(screen.queryAllByRole('option').map((o) => o.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Memorable')]));
      fireEvent.change(searchBox(), { target: { value: '' } });

      // Each constellation: its compass button selects it and its panel lists its stars.
      fireEvent.click(screen.getByRole('button', { name: 'Constellation Solana' }));
      expect(window.location.search).toBe('?constellation=solana');
      expectConstellationPanel('Solana', 'IVV');
      fireEvent.click(screen.getByRole('button', { name: 'Constellation CoinGecko' }));
      expect(window.location.search).toBe('?constellation=coingecko');
      expectConstellationPanel('CoinGecko', 'SOXS');

      // A source line above the table in the drawer.
      fireEvent.click(screen.getByRole('button', { name: 'Tables' }));
      expect(drawer().querySelector('.table-source')?.textContent).toMatch(/As of .+ UTC/);
      fireEvent.click(screen.getByRole('button', { name: 'Sky' }));

      // Replay: the server names no state file, so the whole ruler is launches only, and play works over it.
      fireEvent.pointerEnter(document.querySelector('.scrubber')!);
      await act(async () => {
        await vi.waitFor(() => expect(store.get().replay.status).toBe('none'));
      });
      const play = document.querySelector<HTMLButtonElement>('.scrub-play')!;
      expect(play.disabled).toBe(false);
      fireEvent.click(play);
      expect(document.querySelector('.scrub-line')?.textContent).toContain("Over this ruler only launches were recorded: bodies appear at today's state.");

      expect(warn).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
      store.stop();
    });

    it(`on ${release}, the tables-only page (no WebGL): search, the source lines, and each constellation from its link`, async () => {
      const errors = vi.spyOn(console, 'error');
      const { store, warn } = await olderServer(release);
      screenIs({ narrow: true });
      at('?constellation=solana');
      const loadSky = vi.fn(() => Promise.resolve<SkyComponent>(() => <div className="sky" />));
      renderWith(store, <App webgl={() => false} loadSky={loadSky} />);
      // No WebGL: the page says why it has no sky, and asks for no sky script.
      expect(notice()).toBe(NO_WEBGL_NOTICE);
      expect(loadSky).not.toHaveBeenCalled();
      expect(document.querySelector('.sky-strip')).toBeNull();
      expect(screen.getAllByRole('combobox', { name: 'Search' })).toHaveLength(1);
      expect(document.querySelector('.table-source')?.textContent).toMatch(/As of .+ UTC/);
      expectConstellationPanel('Solana', 'IVV');
      openLink('?constellation=coingecko');
      expectConstellationPanel('CoinGecko', 'SOXS');
      expect(await searchFor(store, 'memorable')).toEqual(expect.arrayContaining([expect.stringContaining('Memorable')]));
      // No scrubber on this page, and nothing for replay is asked for.
      expect(document.querySelector('.scrubber')).toBeNull();
      expect(store.get().replay.status).toBe('idle');
      expect(warn).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
      store.stop();
    });

    it(`on ${release}, under 900 px with WebGL: the strip mounts above the tables, and search, the source lines and each constellation work`, async () => {
      const errors = vi.spyOn(console, 'error');
      const { store, warn } = await olderServer(release);
      screenIs({ narrow: true });
      const { calls, factory } = fakeRenderer();
      const loadSky = vi.fn(() => Promise.resolve<SkyComponent>((p) => <SkyView {...p} createRenderer={factory} />));
      renderWith(store, <App webgl={() => true} loadSky={loadSky} />);
      await act(async () => {
        await Promise.resolve();
      });

      // The strip: one sky, drawing, between the masthead and the tables, with no notice, compass or scrubber.
      const strip = document.querySelector<HTMLElement>('.sky-strip');
      expect(strip).not.toBeNull();
      expect(strip!.querySelector('.sky')).toBe(skyHost());
      expect(document.querySelectorAll('.sky')).toHaveLength(1);
      expect(strip!.previousElementSibling?.classList.contains('masthead')).toBe(true);
      expect(strip!.nextElementSibling?.classList.contains('workspace')).toBe(true);
      expect(loadSky).toHaveBeenCalledTimes(1);
      expect(calls.made).toBe(1);
      expect(notice()).toBeNull();
      expect(screen.getByRole('main', { name: 'Tables' })).toBeTruthy();
      expect(document.querySelector('.compass')).toBeNull();
      expect(document.querySelector('.scrubber')).toBeNull();
      expect(screen.getByText('Data by CoinGecko API')).toBeTruthy();

      // Search and the source lines, as on the tables page.
      expect(screen.getAllByRole('combobox', { name: 'Search' })).toHaveLength(1);
      expect(document.querySelector('.table-source')?.textContent).toMatch(/As of .+ UTC/);
      expect(await searchFor(store, 'memorable')).toEqual(expect.arrayContaining([expect.stringContaining('Memorable')]));
      fireEvent.change(searchBox(), { target: { value: '' } });

      // Each constellation from its link: its panel opens and the strip is given the selection.
      for (const [id, name, ticker] of [['solana', 'Solana', 'IVV'], ['coingecko', 'CoinGecko', 'SOXS'], ['superteam', 'Superteam', 'SQQQ']] as const) {
        openLink(`?constellation=${id}`);
        expectConstellationPanel(name, ticker);
        expect(calls.selections.at(-1)?.constellation).toBe(id);
      }

      // Nothing for replay is asked for.
      expect(store.get().replay.status).toBe('idle');
      expect(warn).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
      store.stop();
    });
  }
});
