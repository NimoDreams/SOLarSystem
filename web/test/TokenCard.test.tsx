import type { PlanetFile, TableRow, TokenDetails } from '@solarsystem/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, type SkyComponent } from '../src/App.js';
import { ArrivalsFeed } from '../src/cards/ArrivalsFeed.js';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { CoinLinks, ExplorerIcon, LinkIcons } from '../src/cards/Links.js';
import { SidePanel } from '../src/cards/SidePanel.js';
import { TokenCard } from '../src/cards/TokenCard.js';
import { TablesPage } from '../src/table/TablesPage.js';
import { NA, when } from '../src/format.js';
import type { Data, LoadedPlanet } from '../src/data/store.js';
import { REPLAY } from '../src/replay/config.js';
import { NARROW } from '../src/state/media.js';
import { FEATURES, type Features } from '../src/state/scene.js';
import { at, dataFrom, fakeStore, filed, renderWith, search, stillReplay, type FakeStore } from './cards-helpers.js';
import { addr, arrival, body, chunk, company, meta, moons, planetEntry, row, T0 } from './data-fixtures.js';

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

const MINT = addr('coin');
const short = (a: string): string => `${a.slice(0, 4)}\u2026${a.slice(-4)}`;
const sourceOf = (b: HTMLElement): string => document.getElementById(b.getAttribute('aria-controls')!)!.textContent!;
const card = (): HTMLElement => document.querySelector<HTMLElement>('section.token-card')!;
const figure = (name: RegExp): HTMLElement => within(card()).getByRole('button', { name });

const DETAILS: TokenDetails = {
  holders: 1204,
  top10Pct: 23.4,
  mintAuthority: true,
  freezeAuthority: false,
  detailsFetchedAt: T0 - 7200,
  lockedLiquidityPct: 100,
  lockedFetchedAt: T0 - 600,
};

/** A token card for one row, from moons.json (a moon) or the table chunks (anything else). */
function open(r: Partial<TableRow>, o: { loadPlanet?: (id: string) => Promise<LoadedPlanet | null>; extra?: React.ReactNode } = {}): FakeStore {
  const full = row({ mint: MINT, ...r });
  at(`?company=${full.companyId}&coin=${full.mint}`);
  const isMoon = full.tier === 'moon';
  const store = fakeStore(dataFrom(isMoon ? { companies: [company()], moons: moons([full]) } : { companies: [company()], chunks: [chunk([full])] }), o.loadPlanet);
  renderWith(
    store,
    <>
      <SidePanel />
      {o.extra}
    </>,
  );
  return store;
}

describe('the token card', () => {
  it('shows the tier with its badge, the origin and the figures with their sources', () => {
    open({ tier: 'asteroid', liquidityUsd: 0, volume24hUsd: 500, change24hPct: 1.5, quoteMint: addr('stock'), dexes: ['pump-fun', 'raydium'] });
    const c = card();
    expect(within(c).getByRole('heading', { name: 'Coin' })).toBeTruthy();
    expect(c.textContent).toContain('Asteroid of NVDA');
    expect(c.textContent).toContain('launched on pump-fun');
    expect(within(c).getByRole('button', { name: /asteroid/i, expanded: false })).toBeTruthy();

    const liq = figure(/Liquidity/);
    expect(liq.textContent).toBe('$0');
    fireEvent.click(liq);
    expect(sourceOf(liq)).toContain('Source: CoinGecko on-chain pools.');
    expect(sourceOf(liq)).toContain('A zero here can mean the listing gave no value.');

    const change = figure(/24h change/);
    fireEvent.click(change);
    expect(sourceOf(change)).toContain('Time not recorded.');

    expect(c.textContent).toContain('pump-fun, raydium');
    expect(c.textContent).toContain('Quoted in nvdax');
    expect(c.textContent).toContain(short(addr('stock')));
  });

  it('marks the 24h change of a falling coin with a down triangle, the figure still read as its signed number', () => {
    open({ tier: 'asteroid', change24hPct: -4.65 });
    const change = figure(/24h change/);
    expect(change.textContent).toBe('\u25BC-4.65%');
    const down = change.querySelector('span.down')!;
    expect(down.querySelector('[aria-hidden="true"]')!.textContent).toBe('\u25BC');
    // The sign reads aloud; the mark does not.
    expect(figure(/24h change -4\.65%$/)).toBe(change);
  });

  it('marks the 24h change of a rising coin with an up triangle', () => {
    open({ tier: 'asteroid', change24hPct: 1.5 });
    expect(figure(/24h change/).textContent).toBe('\u25B2+1.50%');
    expect(figure(/24h change/).querySelector('span.up')).not.toBeNull();
  });

  it('a row from moons.json is as of the publish time, and says so', () => {
    open({ tier: 'moon', liquidityUsd: 61200, details: DETAILS });
    const price = figure(/Price/);
    fireEvent.click(price);
    expect(sourceOf(price)).toBe(
      `Source: CoinGecko on-chain pools. As of ${when(T0)}, under 1 min ago. Published at this time. The reading behind it can be older; see Where the data comes from.`,
    );
    const popover = document.getElementById(price.getAttribute('aria-controls')!)!;
    expect(within(popover).getByRole('link', { name: 'Where the data comes from' }).getAttribute('href')).toBe('?how=sources');
  });

  it('a dust token card shows no details and says why', () => {
    open({ tier: 'dust', volume24hUsd: 0, details: DETAILS });
    expect(card().textContent).toContain('Details are not collected for dust or faded tokens.');
    expect(within(card()).queryByRole('button', { name: /Holders/ })).toBeNull();
  });

  it('a moon with details shows holders, both authorities and locked liquidity with their times', () => {
    open({ tier: 'moon', liquidityUsd: 61200, details: DETAILS });
    const expectations: Array<[RegExp, string, string, number]> = [
      [/Holders/, '1,204', 'CoinGecko token info', T0 - 7200],
      [/Top 10 holders/, '23.40%', 'CoinGecko token info', T0 - 7200],
      [/Mint authority/, 'can still mint', 'CoinGecko token info', T0 - 7200],
      [/Freeze authority/, 'cannot freeze', 'CoinGecko token info', T0 - 7200],
      [/Locked liquidity/, '100.00%', 'CoinGecko on-chain pools', T0 - 600],
    ];
    for (const [name, value, source, t] of expectations) {
      const b = figure(name);
      expect(b.textContent).toBe(value);
      fireEvent.click(b);
      expect(sourceOf(b)).toContain(`Source: ${source}. As of ${when(t)}`);
    }
  });

  it('authorities say not available when unknown, and cannot mint when gone', () => {
    open({ tier: 'moon', liquidityUsd: 61200, details: { ...DETAILS, mintAuthority: false, freezeAuthority: null } });
    expect(figure(/Mint authority/).textContent).toBe('cannot mint');
    expect(figure(/Freeze authority/).textContent).toBe('not available');
  });

  it('a moon whose details are null says they are not collected yet', () => {
    open({ tier: 'moon', liquidityUsd: 61200, details: null });
    expect(card().textContent).toContain('Details not collected yet.');
    expect(within(card()).queryByRole('button', { name: /Holders/ })).toBeNull();
    cleanup();
    // Checked but never read: the locked half has its own time and is shown on its own.
    open({ tier: 'moon', liquidityUsd: 61200, details: { holders: null, top10Pct: null, mintAuthority: null, freezeAuthority: null, detailsFetchedAt: null, lockedLiquidityPct: 80, lockedFetchedAt: T0 - 60 } });
    expect(card().textContent).toContain('Details not collected yet.');
    expect(within(card()).queryByRole('button', { name: /Holders/ })).toBeNull();
    expect(figure(/Locked liquidity/).textContent).toBe('80.00%');
  });

  it('every outbound link has rel noopener noreferrer and a fixed https origin from links.ts', () => {
    open({ tier: 'asteroid', dexes: ['evil.example', 'pump-fun', 'pumpswap', 'raydium'], originDex: 'pump-fun', quoteMint: addr('stock') });
    const outbound = [...document.querySelectorAll('a')].filter((a) => !a.getAttribute('href')!.startsWith('?'));
    expect(outbound.length).toBeGreaterThanOrEqual(4);
    const origins = new Set(['https://solscan.io', 'https://www.geckoterminal.com', 'https://dexscreener.com', 'https://pump.fun', 'https://raydium.io']);
    for (const a of outbound) {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('target')).toBe('_blank');
      expect(origins.has(new URL(a.href).origin)).toBe(true);
    }
    const labels = within(card()).getAllByRole('link').map((a) => a.textContent);
    expect(labels).toContain('Open on Pump.fun');
    expect(labels).toContain('Open on Raydium');
    // pump-fun and pumpswap lead to the same page: one link.
    expect(labels.filter((l) => l === 'Open on Pump.fun').length).toBe(1);
    expect(labels.some((l) => l!.includes('evil'))).toBe(false);
  });

  it('a coin has three icon links, named Solscan, DEX Screener and GeckoTerminal, each to its fixed page', () => {
    open({ tier: 'asteroid', quoteMint: null });
    const c = card();
    const icon = (name: string): HTMLAnchorElement => within(c).getByRole('link', { name }) as HTMLAnchorElement;
    const expected: Array<[string, string]> = [
      ['Solscan', `https://solscan.io/token/${MINT}`],
      ['DEX Screener', `https://dexscreener.com/solana/${addr('pond')}`],
      ['GeckoTerminal', `https://www.geckoterminal.com/solana/pools/${addr('pond')}`],
    ];
    for (const [name, href] of expected) {
      const a = icon(name);
      expect(a.getAttribute('href')).toBe(href);
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('title')).toBe(name);
      // The image is decoration: the link's name is the site's, from aria-label.
      const img = a.querySelector('img')!;
      expect(img.getAttribute('alt')).toBe('');
      expect(img.hasAttribute('style')).toBe(false);
    }
    // In order, each a link of its own.
    expect([...c.querySelectorAll('.link-icons a')].map((a) => a.getAttribute('aria-label'))).toEqual(['Solscan', 'DEX Screener', 'GeckoTerminal']);
    // The sites' names are no longer text links.
    const texts = within(c).getAllByRole('link').map((a) => a.textContent);
    expect(texts).not.toContain('GeckoTerminal');
    expect(texts).not.toContain('Solscan');
  });

  it('a row with no top pool, or one that is not an address, links both pool sites to the mint', () => {
    for (const topPool of [null, 'javascript:alert(1)']) {
      open({ tier: 'asteroid', topPool });
      expect(within(card()).getByRole('link', { name: 'DEX Screener' }).getAttribute('href')).toBe(`https://dexscreener.com/solana/${MINT}`);
      expect(within(card()).getByRole('link', { name: 'GeckoTerminal' }).getAttribute('href')).toBe(`https://www.geckoterminal.com/solana/tokens/${MINT}`);
      expect([...document.querySelectorAll('a')].some((a) => a.href.includes('javascript'))).toBe(false);
      cleanup();
    }
  });

  it('a coin whose mint is not an address has no icon links, whatever its pool', () => {
    // The URL never opens a card for such a mint, so the links are rendered on their own.
    for (const mint of ['not a mint', '<script>', '']) {
      render(
        <>
          <LinkIcons mint={mint} topPool={addr('pond')} />
          <LinkIcons mint={mint} topPool={null} small />
          <ExplorerIcon address={mint} />
          <CoinLinks mint={mint} topPool={addr('pond')} dexIds={['pump-fun']} />
        </>,
      );
      expect(document.querySelectorAll('a, img')).toHaveLength(0);
      cleanup();
    }
  });

  it('the small icons are the same three links on a smaller tile', () => {
    render(<LinkIcons mint={MINT} topPool={null} small />);
    const tiles = [...document.querySelectorAll('.link-tile')];
    expect(tiles).toHaveLength(3);
    for (const t of tiles) expect(t.classList.contains('link-tile-small')).toBe(true);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual(['Solscan', 'DEX Screener', 'GeckoTerminal']);
  });

  it('the stock token a coin is quoted in has the Solscan icon in place of its text link', () => {
    open({ tier: 'asteroid', quoteMint: addr('stock') });
    const quoted = [...card().querySelectorAll('.card-line')].find((p) => p.textContent!.startsWith('Quoted in'))!;
    const a = within(quoted as HTMLElement).getByRole('link', { name: 'Solscan' });
    expect(a.getAttribute('href')).toBe(`https://solscan.io/token/${addr('stock')}`);
    expect(a.textContent).toBe('');
    expect(a.querySelector('img.link-tile-image')).not.toBeNull();
  });

  it('there is no element whose text is Buy, Sell, Swap or Trade', () => {
    open({ tier: 'moon', liquidityUsd: 61200, details: DETAILS, dexes: ['pump-fun', 'raydium', 'raydium-clmm', 'pumpswap'] }, { extra: <ArrivalsFeed /> });
    const trade = /\b(buy|sell|swap|trade)\b/i;
    for (const el of document.querySelectorAll('body *')) {
      expect(el.textContent!.trim()).not.toMatch(/^(buy|sell|swap|trade)$/i);
      expect(el.getAttribute('aria-label') ?? '').not.toMatch(trade);
    }
    for (const el of document.querySelectorAll('a, button')) expect(el.textContent).not.toMatch(trade);
  });

  it('a hostile name renders as text', () => {
    open({ tier: 'asteroid', name: '<img src=x onerror=alert(1)>\u202Eevil', symbol: '<b>' });
    expect(document.querySelector('.token-card b')).toBeNull();
    // The only images are the link icons, never one made from the name.
    for (const img of document.querySelectorAll('.token-card img')) expect(img.classList.contains('link-tile-image')).toBe(true);
    expect(document.querySelector('.token-card img[src="x"]')).toBeNull();
    expect(within(card()).getByRole('heading', { level: 2 }).textContent).toBe('<img src=x onerror=alert(1)>\u202Eevil');
  });

  it('a coin the planet file has is not looked for in the full list', async () => {
    at(`?company=nvidia&coin=${MINT}`);
    const file: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, name: 'From File' })] };
    const store = fakeStore(dataFrom({ companies: [company()] }), () => Promise.resolve(filed(file)));
    renderWith(store, <SidePanel />);
    // The planet file's answer, applied inside act: the card's effects (the figures' subscriptions) are in before a click.
    await act(async () => {});
    expect(await within(card()).findByRole('heading', { name: 'From File' })).toBeTruthy();
    expect(store.needTables).not.toHaveBeenCalled();
  });

  it("a planet file's row keeps the time it was published with, and follows a new file", async () => {
    at(`?company=nvidia&coin=${MINT}`);
    let file: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, name: 'Filed', liquidityUsd: 11111 })] };
    let fileAt = T0;
    const store = fakeStore(dataFrom({ companies: [company()] }), () => Promise.resolve(filed(file, fileAt)));
    renderWith(store, <SidePanel />, T0 + 300);
    // The planet file's answer, applied inside act: the card's effects (the figures' subscriptions) are in before a click.
    await act(async () => {});
    await within(card()).findByRole('heading', { name: 'Filed' });
    const timeOf = (): string => {
      const b = figure(/Liquidity/);
      fireEvent.click(b);
      const t = sourceOf(b);
      fireEvent.click(b);
      return t;
    };
    expect(timeOf()).toContain(`As of ${when(T0)}`);
    // A poll with a new meta and the same planet file: nothing is fetched and the time stays.
    store.update({ meta: meta({ generatedAt: T0 + 60 }) });
    expect(store.loadPlanet).toHaveBeenCalledTimes(1);
    expect(timeOf()).toContain(`As of ${when(T0)}`);
    // A new planet file: the card shows its row and its time.
    file = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, name: 'Filed', liquidityUsd: 77777 })] };
    fileAt = T0 + 120;
    store.update({ meta: meta({ generatedAt: T0 + 120 }, { planets: { nvidia: 'eeeeeeeeeeeeeeee' } }) });
    await waitFor(() => expect(figure(/Liquidity/).textContent).toBe('$77,777'));
    expect(store.loadPlanet).toHaveBeenCalledTimes(2);
    expect(timeOf()).toContain(`As of ${when(T0 + 120)}`);
  });

  it('a row known only from a system.json body never replaces the planet file row, though newer', async () => {
    for (const named of [true, false]) {
      at(`?company=nvidia&coin=${MINT}`);
      const file: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, name: 'Fresh', priceUsd: 0.25, dexes: ['pump-fun', 'raydium'] })] };
      const store = fakeStore(dataFrom({ companies: [company()] }), () => Promise.resolve(filed(file, T0)));
      renderWith(store, <SidePanel />, T0 + 120);
      await act(async () => {});
      await within(card()).findByRole('heading', { name: 'Fresh' });
      // A minute later system.json names the coin as a body (it was just launched); the planet file is unchanged.
      const launched = company({ planet: planetEntry({ bodies: [body(MINT, 1, 3000, 500)] }) });
      store.update(
        dataFrom({
          companies: [launched],
          meta: meta({ generatedAt: T0 + 60 }),
          chunks: [chunk([])],
          arrivals: named ? [arrival({ mint: MINT, name: 'Fresh' })] : [],
        }),
      );
      expect(store.get().coins.find((c) => c.mint === MINT)?.nameFrom).toBe(named ? 'arrivals' : null);
      expect(figure(/Price/).textContent).not.toBe('not available');
      expect(card().textContent).toContain('pump-fun, raydium');
      expect(within(card()).getByRole('heading', { level: 2 }).textContent).toBe('Fresh');
      cleanup();
    }
  });

  it('while no planet file row is held, the planet file is asked for again on each new meta', async () => {
    at(`?company=nvidia&coin=${MINT}`);
    const file: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, name: 'Late' })] };
    // The first answer failed (a stale edge, a dropped request); the next has the coin.
    let asked = 0;
    const store = fakeStore(dataFrom({ companies: [company()], tablesState: 'unavailable' }), () => Promise.resolve(asked++ === 0 ? null : filed(file)));
    renderWith(store, <SidePanel />);
    await waitFor(() => expect(card().textContent).toContain(`Not found: ${short(MINT)}`));
    expect(store.loadPlanet).toHaveBeenCalledTimes(1);
    // A new meta naming the same planet hash: asked again (a cache hit costs nothing), and found.
    store.update({ meta: meta({ generatedAt: T0 + 60 }) });
    await within(card()).findByRole('heading', { name: 'Late' });
    expect(store.loadPlanet).toHaveBeenCalledTimes(2);
    // Once a row is held, a new meta with the same hash asks for nothing.
    store.update({ meta: meta({ generatedAt: T0 + 120 }) });
    await act(async () => {});
    expect(store.loadPlanet).toHaveBeenCalledTimes(2);
  });

  it('the Not found card can be closed', async () => {
    at(`?company=nvidia&coin=${MINT}`);
    renderWith(fakeStore(dataFrom({ companies: [company()], tablesState: 'unavailable' })), <SidePanel />);
    await waitFor(() => expect(card().textContent).toContain(`Not found: ${short(MINT)}`));
    fireEvent.click(within(card()).getByRole('button', { name: 'Close card' }));
    expect(new URLSearchParams(window.location.search).get('coin')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('company')).toBe('nvidia');
    expect(document.querySelector('section.token-card')).toBeNull();
  });

  it('a newer moons.json row wins over an older planet file row', async () => {
    at(`?company=nvidia&coin=${MINT}`);
    const file: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, tier: 'moon', liquidityUsd: 61000 })] };
    const store = fakeStore(dataFrom({ companies: [company()], moons: moons([row({ mint: MINT, tier: 'moon', liquidityUsd: 60000 })]) }), () => Promise.resolve(filed(file)));
    renderWith(store, <SidePanel />);
    await waitFor(() => expect(figure(/Liquidity/).textContent).toBe('$61,000'));
    store.update({
      ...dataFrom({ companies: [company()], meta: meta({ generatedAt: T0 + 60 }), moons: moons([row({ mint: MINT, tier: 'moon', liquidityUsd: 65000 })]) }),
    });
    expect(figure(/Liquidity/).textContent).toBe('$65,000');
  });

  it("a cached planet file keeps its own time, for this card and another coin's", async () => {
    // Two polls after the file arrived: meta is newer, the file (same hash) is not.
    const OTHER = addr('other');
    const file: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, name: 'Filed' }), row({ mint: OTHER, name: 'Sibling' })] };
    const data = dataFrom({ companies: [company()], meta: meta({ generatedAt: T0 + 120 }) });
    for (const coin of [MINT, OTHER]) {
      at(`?company=nvidia&coin=${coin}`);
      renderWith(fakeStore({ ...data, publishedAt: { system: T0, moons: null, arrivals: T0 } }, () => Promise.resolve(filed(file, T0))), <SidePanel />, T0 + 300);
      // The planet file's answer, applied inside act: the card's effects (the figures' subscriptions) are in before a click.
      await act(async () => {});
      await within(card()).findByRole('heading', { name: coin === MINT ? 'Filed' : 'Sibling' });
      const price = figure(/Price/);
      fireEvent.click(price);
      expect(sourceOf(price)).toContain(`As of ${when(T0)}, 5 min ago.`);
      cleanup();
      closeOpenDisclosure();
    }
  });

  it('when a new planet file cannot be fetched, the old one keeps its time and a newer known row wins', async () => {
    const old: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, tier: 'moon', name: 'Old', liquidityUsd: 61000 })] };
    // The store hands back the old file with its own time T0, though meta named a new one at T0 + 60.
    const loader = () => Promise.resolve(filed(old, T0));
    at(`?company=nvidia&coin=${MINT}`);
    const fresh = dataFrom({ companies: [company()], meta: meta({ generatedAt: T0 + 60 }), moons: moons([row({ mint: MINT, tier: 'moon', name: 'Known', liquidityUsd: 65000 })]) });
    const store = fakeStore(fresh, loader);
    renderWith(store, <SidePanel />, T0 + 120);
    await waitFor(() => expect(store.loadPlanet).toHaveBeenCalled());
    await act(async () => {});
    expect(within(card()).getByRole('heading', { level: 2 }).textContent).toBe('Known');
    expect(figure(/Liquidity/).textContent).toBe('$65,000');
    cleanup();
    // No known row: the old row, dated by its own file.
    renderWith(fakeStore(dataFrom({ companies: [company()], meta: meta({ generatedAt: T0 + 60 }) }), loader), <SidePanel />, T0 + 120);
    // As above: the answer is applied inside act, so the figures have subscribed before the click.
    await act(async () => {});
    await within(card()).findByRole('heading', { name: 'Old' });
    const price = figure(/Price/);
    fireEvent.click(price);
    expect(sourceOf(price)).toContain(`As of ${when(T0)}`);
  });

  it('takes the fresher row from the planet file when it arrives', async () => {
    const file: PlanetFile = { version: 1, companyId: 'nvidia', memecoins: [{ ...row({ mint: MINT, liquidityUsd: 99999 }) }] };
    const store = open({ tier: 'asteroid', liquidityUsd: 3000 }, { loadPlanet: () => Promise.resolve(filed(file)) });
    expect(store.loadPlanet).toHaveBeenCalledWith('nvidia');
    await waitFor(() => expect(figure(/Liquidity/).textContent).toBe('$99,999'));
  });

  it('a late planet file for a card that is no longer open changes nothing', async () => {
    let resolve: (f: PlanetFile) => void = () => {};
    const pending = new Promise<PlanetFile>((r) => (resolve = r));
    open({ tier: 'asteroid', liquidityUsd: 3000 }, { loadPlanet: (id) => (id === 'nvidia' ? pending.then((f) => filed(f)) : Promise.resolve(null)) });
    // Another coin opens before the file arrives.
    const other = addr('other');
    act(() => {
      window.history.pushState(null, '', `/?company=nvidia&coin=${other}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await act(async () => {
      resolve({ version: 1, companyId: 'nvidia', memecoins: [row({ mint: MINT, liquidityUsd: 99999 })] });
      await pending;
    });
    expect(card().textContent).toContain(`Not found: ${short(other)}`);
    expect(document.body.textContent).not.toContain('$99,999');
  });

  it('a coin found nowhere yet asks for the full list and says it is looking', async () => {
    at(`?company=nvidia&coin=${MINT}`);
    const store = fakeStore(dataFrom({ companies: [company()] }));
    renderWith(store, <SidePanel />);
    expect(card().textContent).toContain('Looking for this token in the full list.');
    // The full list is asked for once the planet file has answered without the coin.
    await waitFor(() => expect(store.needTables).toHaveBeenCalled());
    expect(card().textContent).toContain('Looking for this token in the full list.');
    store.update({ ...dataFrom({ companies: [company()], chunks: [chunk([row({ mint: MINT, tier: 'faded', name: 'Old Coin' })])] }) });
    expect(within(card()).getByRole('heading', { name: 'Old Coin' })).toBeTruthy();
    // The focus stays on the card's heading when the searched coin is found.
    expect(document.activeElement).toBe(within(card()).getByRole('heading', { name: 'Old Coin' }));
    expect(card().textContent).toContain('Details are not collected for dust or faded tokens.');
  });

  it('Copy address says Copied, or Copy failed', async () => {
    const writeText = vi.fn<(s: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    open({ tier: 'asteroid' });
    fireEvent.click(within(card()).getByRole('button', { name: /Copy address/ }));
    expect(writeText).toHaveBeenCalledWith(MINT);
    expect(await within(card()).findByText('Copied')).toBeTruthy();
    cleanup();
    writeText.mockRejectedValue(new Error('denied'));
    open({ tier: 'asteroid' });
    fireEvent.click(within(card()).getByRole('button', { name: /Copy address/ }));
    expect(await within(card()).findByText('Copy failed')).toBeTruthy();
  });
});

describe("the coin's launchpad on its card (round-two design, 4)", () => {
  it('launched on pump-fun: the name is a control that opens the launchpad, closing the coin and its planet', () => {
    open({ tier: 'asteroid', originDex: 'pump-fun' });
    const c = card();
    expect(c.textContent).toContain('launched on pump-fun');
    fireEvent.click(within(c).getByRole('button', { name: 'pump-fun' }));
    expect(search().get('launchpad')).toBe('pump-fun');
    expect(search().get('company')).toBeNull();
    expect(search().get('coin')).toBeNull();
  });

  it('an origin that is not one of the five is plain text', () => {
    open({ tier: 'asteroid', originDex: '__proto__', dexes: [] });
    const c = card();
    expect(c.textContent).toContain('launched on __proto__');
    expect(within(c).queryByRole('button', { name: '__proto__' })).toBeNull();
  });

  it('during a replay the name is plain text', () => {
    const full = row({ mint: MINT, tier: 'asteroid', originDex: 'pump-fun' });
    at(`?company=${full.companyId}&coin=${full.mint}`);
    const replay = stillReplay();
    renderWith(fakeStore(dataFrom({ companies: [company()], chunks: [chunk([full])] })), <SidePanel />, T0, replay);
    act(() => replay.dispatch({ type: 'seek', t: T0 - 86400 }));
    expect(card().textContent).toContain('launched on pump-fun');
    expect(within(card()).queryByRole('button', { name: 'pump-fun' })).toBeNull();
  });
});

describe('the focus when a card closes', () => {
  const A = row({ mint: addr('alpha'), tier: 'moon', name: 'Alpha', liquidityUsd: 90000 });
  const B = row({ mint: addr('beta'), tier: 'moon', name: 'Beta', liquidityUsd: 80000 });
  const rowOf = (name: string): HTMLElement => within(screen.getByRole('table', { name: /^Moons:/ })).getByRole('row', { name: new RegExp(`^${name}`) });

  it('goes back to the row that opened it, or to the table\'s current row when that row is gone', () => {
    at('?tab=moons');
    const store = fakeStore(dataFrom({ companies: [company()], moons: moons([A, B]) }));
    renderWith(
      store,
      <>
        <TablesPage />
        <SidePanel />
      </>,
    );
    act(() => rowOf('Alpha').focus());
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowOf('Beta'));
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(document.activeElement).toBe(within(card()).getByRole('heading', { name: 'Beta' }));
    // The card gives the focus back to the panel's heading, and the panel to the row.
    fireEvent.click(within(card()).getByRole('button', { name: 'Close card' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(rowOf('Beta'));
    // Opened again; meanwhile Beta leaves the moons. Closing puts the focus on the table's current row.
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    store.update({ moons: store.get().moons.filter((m) => m.name !== 'Beta') });
    expect(screen.queryByRole('row', { name: /^Beta/ })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(rowOf('Alpha'));
    expect(rowOf('Alpha').tabIndex).toBe(0);
  });
});

describe('the token card with the feed', () => {
  it('opens from a launch in the feed', () => {
    at('');
    const store = fakeStore(dataFrom({ companies: [company()], arrivals: [arrival({ mint: MINT, name: 'Coin' })], moons: moons([row({ mint: MINT, tier: 'moon' })]) }));
    renderWith(
      store,
      <>
        <ArrivalsFeed />
        <SidePanel />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Coin' }));
    expect(within(card()).getByRole('heading', { name: 'Coin' })).toBeTruthy();
  });
});

describe("replaying a coin's life from its card", () => {
  const REPLAY_LIFE = "Replay this coin's life";
  const STOP = 'Stop the replay';
  const LAUNCHED = T0 - 3 * 86400;

  /** A window whose media queries answer as a screen `narrow` or not would. */
  function screenIs(o: { narrow: boolean }): void {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q === NARROW ? o.narrow : false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /**
   * The whole page with a coin's card open: the sky page (its sky a plain stand-in) unless narrow or without WebGL.
   * The card's row comes from the table chunks; the tables are loaded unless `tablesState` says otherwise.
   */
  async function page(
    o: { r?: Partial<TableRow>; others?: TableRow[]; narrow?: boolean; webgl?: boolean; features?: Features; tablesState?: Data['tablesState']; loadSky?: () => Promise<SkyComponent> } = {},
  ) {
    screenIs({ narrow: o.narrow ?? false });
    const full = row({ mint: MINT, firstPoolCreatedAt: LAUNCHED, ...o.r });
    at(`?company=${full.companyId}&coin=${full.mint}`);
    const data = dataFrom({ companies: [company()], chunks: [chunk([full, ...(o.others ?? [])])] });
    const store = fakeStore(o.tablesState === undefined ? data : { ...data, tablesState: o.tablesState, tablesAsOf: null });
    const needReplay = vi.spyOn(store, 'needReplay').mockImplementation(() => {});
    const replay = stillReplay();
    const sky: SkyComponent = () => <div className="sky" />;
    renderWith(store, <App webgl={() => o.webgl ?? true} loadSky={o.loadSky ?? (() => Promise.resolve(sky))} features={o.features ?? FEATURES} />, T0, replay);
    await act(async () => {
      await Promise.resolve();
    });
    return { store, needReplay, replay };
  }

  const lifeButton = (name: string): HTMLButtonElement | null => within(card()).queryByRole('button', { name }) as HTMLButtonElement | null;

  it('on the sky page a coin with a launch time has the button; pressing it replays its life and selects the coin', async () => {
    const { needReplay, replay } = await page();
    const button = lifeButton(REPLAY_LIFE)!;
    expect(button).not.toBeNull();
    expect(button.getAttribute('style')).toBeNull();
    fireEvent.click(button);
    expect(needReplay).toHaveBeenCalledTimes(1);
    // A ruler from the coin's launch, playing at the fast speed.
    expect(replay.get()).toMatchObject({ life: { companyId: 'nvidia', mint: MINT }, from: LAUNCHED, t: LAUNCHED, to: T0, playing: true, speed: 'fast' });
    expect(search().get('company')).toBe('nvidia');
    expect(search().get('coin')).toBe(MINT);
    // The card stays open, and its button now stops the replay.
    expect(lifeButton(REPLAY_LIFE)).toBeNull();
    fireEvent.click(lifeButton(STOP)!);
    expect(replay.get()).toMatchObject({ t: null, life: null, playing: false, from: T0 - REPLAY.rulerDays * 86400, to: T0 });
    expect(lifeButton(STOP)).toBeNull();
    expect(lifeButton(REPLAY_LIFE)).not.toBeNull();
    expect(card().querySelectorAll('[style]')).toHaveLength(0);
  });

  it('pressing it selects the coin: from a view that does not hold it, the URL gains its company and coin in one entry', async () => {
    at('?company=apple');
    const full = row({ mint: MINT, firstPoolCreatedAt: LAUNCHED });
    const data = dataFrom({ companies: [company()], chunks: [chunk([full])] });
    const store = fakeStore(data);
    vi.spyOn(store, 'needReplay').mockImplementation(() => {});
    const replay = stillReplay();
    renderWith(store, <TokenCard company={data.companies![0]!} mint={MINT} lifeReplay />, T0, replay);
    await act(async () => {
      await Promise.resolve();
    });
    const pushes = vi.spyOn(window.history, 'pushState');
    fireEvent.click(lifeButton(REPLAY_LIFE)!);
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(search().get('company')).toBe('nvidia');
    expect(search().get('coin')).toBe(MINT);
    expect(replay.get()).toMatchObject({ life: { companyId: 'nvidia', mint: MINT } });
  });

  it("while another coin's life is on the ruler the card offers this coin's life, and pressing it replays this one", async () => {
    const other = addr('othr');
    const { replay } = await page();
    act(() => replay.dispatch({ type: 'life', companyId: 'nvidia', mint: other, launchedAt: T0 - 86400 }));
    expect(lifeButton(STOP)).toBeNull();
    fireEvent.click(lifeButton(REPLAY_LIFE)!);
    expect(replay.get()).toMatchObject({ life: { companyId: 'nvidia', mint: MINT }, from: LAUNCHED });
    expect(lifeButton(STOP)).not.toBeNull();
  });

  it('pressed before the launch record is in, the life waits at its launch for it (the scrubber plays it when it arrives)', async () => {
    const { needReplay, replay } = await page({ tablesState: 'loading' });
    fireEvent.click(lifeButton(REPLAY_LIFE)!);
    expect(needReplay).toHaveBeenCalledTimes(1);
    expect(replay.get()).toMatchObject({ life: { companyId: 'nvidia', mint: MINT }, t: LAUNCHED, playing: false, waiting: true });
    expect(lifeButton(STOP)).not.toBeNull();
  });

  it('before the sky (and so the scrubber) has mounted there is no button, and a sky that then fails to load leaves the clock live', async () => {
    let fail: (e: Error) => void = () => {};
    const pending = new Promise<SkyComponent>((_, reject) => (fail = reject));
    const { needReplay, replay } = await page({ loadSky: () => pending });
    expect(card()).not.toBeNull();
    expect(lifeButton(REPLAY_LIFE)).toBeNull();
    await act(async () => {
      fail(new Error('offline'));
      await pending.catch(() => {});
    });
    expect(screen.getByRole('main', { name: 'Tables' })).toBeTruthy();
    expect(lifeButton(REPLAY_LIFE)).toBeNull();
    expect(needReplay).not.toHaveBeenCalled();
    expect(replay.get().t).toBeNull();
  });

  it('the button appears once the sky has mounted', async () => {
    let resolve: (c: SkyComponent) => void = () => {};
    const pending = new Promise<SkyComponent>((r) => (resolve = r));
    await page({ loadSky: () => pending });
    expect(lifeButton(REPLAY_LIFE)).toBeNull();
    await act(async () => {
      resolve(() => <div className="sky" />);
      await pending;
    });
    expect(lifeButton(REPLAY_LIFE)).not.toBeNull();
  });

  it('a coin without a usable launch time has no button', async () => {
    for (const firstPoolCreatedAt of [null, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await page({ r: { firstPoolCreatedAt } });
      expect(card(), String(firstPoolCreatedAt)).not.toBeNull();
      expect(lifeButton(REPLAY_LIFE), String(firstPoolCreatedAt)).toBeNull();
      cleanup();
    }
  });

  it('with replay switched off there is no button', async () => {
    await page({ features: { ...FEATURES, replay: false } });
    expect(card()).not.toBeNull();
    expect(lifeButton(REPLAY_LIFE)).toBeNull();
  });

  it('the tables-only page (under 900 px, or without WebGL) renders no button and never asks for the replay state file', async () => {
    for (const o of [{ narrow: true, webgl: true }, { narrow: false, webgl: false }]) {
      const { needReplay, replay } = await page(o);
      expect(card(), JSON.stringify(o)).not.toBeNull();
      expect(lifeButton(REPLAY_LIFE), JSON.stringify(o)).toBeNull();
      expect(lifeButton(STOP), JSON.stringify(o)).toBeNull();
      // Every button pressed, everything pointed at and focused: still no replay.
      for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
        fireEvent.pointerEnter(el);
        fireEvent.focus(el);
      }
      for (const b of within(card()).queryAllByRole('button')) fireEvent.click(b);
      expect(needReplay, JSON.stringify(o)).not.toHaveBeenCalled();
      expect(replay.get().t, JSON.stringify(o)).toBeNull();
      cleanup();
    }
  });
});

describe('the market cap or FDV figure', () => {
  const CAP_NOTE = "CoinGecko's market cap for this token, as of its deepest pool's last reading.";
  const FDV_NOTE = 'Fully diluted value: the price in its deepest pool times its total supply. A thin pool can make this large.';

  it('is one figure straight after 24h volume, for each of the three cases, with the pools source and no age', () => {
    const cases: [Partial<TableRow>, RegExp, string, string | null][] = [
      [{ marketCapUsd: 5000, fdvUsd: 9000 }, /^Market cap/, '$5,000', CAP_NOTE],
      [{ marketCapUsd: null, fdvUsd: 9000 }, /^FDV/, '$9,000', FDV_NOTE],
      [{ marketCapUsd: null, fdvUsd: null }, /^Market cap/, NA, null],
    ];
    for (const [fields, name, shown, note] of cases) {
      cleanup();
      open({ tier: 'asteroid', ...fields });
      const b = figure(name);
      expect(b.textContent).toBe(shown);
      const names = [...card().querySelectorAll('.figure-label')].map((x) => x.textContent ?? '');
      const volume = names.findIndex((n) => /^24h volume/.test(n));
      expect(names[volume + 1]).toMatch(name);
      fireEvent.click(b);
      const text = sourceOf(b);
      expect(text).toContain('Source: CoinGecko on-chain pools.');
      expect(text).toContain('Time not recorded.');
      if (note === null) expect(text).not.toContain('market cap for this token');
      else expect(text).toContain(note);
    }
  });

  it('is labelled Market cap, missing and without a note while the scrubber is on a past moment', () => {
    const full = row({ mint: MINT, tier: 'asteroid', marketCapUsd: null, fdvUsd: 9000 });
    at(`?company=${full.companyId}&coin=${full.mint}`);
    const replay = stillReplay();
    renderWith(fakeStore(dataFrom({ companies: [company()], chunks: [chunk([full])] })), <SidePanel />, T0, replay);
    expect(figure(/^FDV/).textContent).toBe('$9,000');
    act(() => replay.dispatch({ type: 'seek', t: T0 - 86400 }));
    const b = figure(/^Market cap/);
    expect(b.textContent).toBe(NA);
    expect(within(card()).queryByRole('button', { name: /^FDV/ })).toBeNull();
    fireEvent.click(b);
    expect(sourceOf(b)).not.toContain('FDV');
    expect(sourceOf(b)).not.toContain('market cap for this token');
  });

  it("is the same while a coin's life is replayed", () => {
    const full = row({ mint: MINT, tier: 'asteroid', marketCapUsd: 5000, fdvUsd: null, firstPoolCreatedAt: T0 - 86400 });
    at(`?company=${full.companyId}&coin=${full.mint}`);
    const replay = stillReplay();
    renderWith(fakeStore(dataFrom({ companies: [company()], chunks: [chunk([full])] })), <SidePanel />, T0, replay);
    expect(figure(/^Market cap/).textContent).toBe('$5,000');
    act(() => replay.dispatch({ type: 'life', companyId: full.companyId, mint: MINT, launchedAt: T0 - 86400 }));
    expect(replay.get().t).not.toBeNull();
    expect(figure(/^Market cap/).textContent).toBe(NA);
  });
});

describe('the memecoin card beside the planet card (close-up round, 7)', () => {
  it('marks the panel for two columns while a planet and its coin are open; in the page the card still follows the planet card and takes the focus', () => {
    open({ tier: 'moon' });
    const panel = document.querySelector<HTMLElement>('aside.side-panel')!;
    expect(panel.classList.contains('side-panel-two')).toBe(true);
    // Reading order and tab order: the planet card first, then the memecoin card.
    const cards = [...panel.querySelectorAll<HTMLElement>(':scope > section.panel-card')];
    expect(cards).toHaveLength(2);
    expect(cards[0]!.classList.contains('token-card')).toBe(false);
    expect(cards[1]).toBe(card());
    expect(document.activeElement).toBe(within(card()).getByRole('heading', { level: 2 }));
  });

  it('is one column with the planet card alone, and for a star\'s card', () => {
    at('?company=nvidia');
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <SidePanel />);
    expect(document.querySelector('aside.side-panel')!.classList.contains('side-panel-two')).toBe(false);
    cleanup();
    at(`?company=nvidia&coin=${MINT}`);
    renderWith(fakeStore(dataFrom({ companies: [company({ kind: 'star' })] })), <SidePanel />);
    expect(document.querySelector('aside.side-panel')!.classList.contains('side-panel-two')).toBe(false);
  });
});
