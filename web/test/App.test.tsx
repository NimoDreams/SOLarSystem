import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, type SkyComponent } from '../src/App.js';
import { CONSTELLATIONS } from '../src/constellations/defs.js';
import { SCENE } from '../src/scene/legend.js';
import { SkyView } from '../src/scene/SkyView.js';
import type { RendererFactory, Selection } from '../src/scene/types.js';
import { NARROW } from '../src/state/media.js';
import { createReplayStore } from '../src/replay/store.js';
import { at, dataFrom, fakeStore, renderWith } from './cards-helpers.js';
import { fakeFrames } from './replay/frames.js';
import { addr, arrival, company, moons, row, T0 } from './data-fixtures.js';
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
  // without WebGL it must stay exactly that page, but for the notice saying why it has no sky (plan 6, task 7).
  it('is the tables page of before the sky, unchanged', () => {
    screenIs({ narrow: true });
    const { container } = renderWith(fakeStore(DATA), <App webgl={() => false} />);
    expect(rolesAndNames(container)).toMatchSnapshot();
    expect(pageText(container)).toMatchSnapshot();
  });

  it('with a panel open is the tables page of before the sky, unchanged', () => {
    screenIs({ narrow: true });
    at('?tab=moons&company=nvidia');
    const { container } = renderWith(fakeStore(DATA), <App webgl={() => false} />);
    expect(rolesAndNames(container)).toMatchSnapshot();
    expect(pageText(container)).toMatchSnapshot();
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
    // An open panel covers the page under 900 px: the strip is inert behind it with the feed and the tables.
    expect(box.hasAttribute('inert')).toBe(false);
    at('?company=nvidia');
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.getByRole('complementary', { name: 'Selection' })).toBeTruthy();
    expect(strip()!.hasAttribute('inert')).toBe(true);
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
