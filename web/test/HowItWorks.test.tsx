import path from 'node:path';
import {
  buildRules,
  detailsCadence,
  GLOSSARY,
  LIMITS,
  RULE_VALUES,
  SCHEDULE,
  SOURCES,
  span,
  usd,
  type RuleId,
} from '@solarsystem/shared';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { App } from '../src/App.js';
import { closeOpenDisclosure } from '../src/cards/disclosure.js';
import { HowItWorks } from '../src/how/HowItWorks.js';
import { LEGEND, SCENE } from '../src/scene/legend.js';
import { FEATURES } from '../src/state/scene.js';
import { when } from '../src/format.js';
import { HOW_OFTEN, period, shownNow } from '../src/how/howOften.js';
import { at, dataFrom, fakeStore, renderWith, search } from './cards-helpers.js';
import { readMeta, readRulesInForce } from '../src/data/validate.js';
import { company, meta } from './data-fixtures.js';
import { read, WEB, walk } from './helpers.js';

// The tables page: these tests are about it, and jsdom has no WebGL to ask for.
const NO_WEBGL = (): boolean => false;

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  closeOpenDisclosure();
});

const RULE_IDS = Object.keys(RULE_VALUES) as RuleId[];

const open = (search = '?how=', data = dataFrom({ companies: [company()] })) => {
  at(search);
  return renderWith(fakeStore(data), <App webgl={NO_WEBGL} />);
};
const page = (): HTMLElement => screen.getByRole('dialog', { name: 'How it works' });
const section = (id: string): HTMLElement => {
  const s = page().querySelector<HTMLElement>(`#${id}`);
  if (s === null) throw new Error(`no section ${id}`);
  return s;
};
const text = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ');

describe('the How it works page', () => {
  it('is closed without how in the URL and opens as a modal dialog over an inert app with how=', () => {
    at('');
    const { unmount } = renderWith(fakeStore(dataFrom({ companies: [company()] })), <App webgl={NO_WEBGL} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    open();
    expect(page().getAttribute('aria-modal')).toBe('true');
    expect(document.querySelector('.frame')!.hasAttribute('inert')).toBe(true);
    expect(page().closest('[inert]')).toBeNull();
    expect(text(page())).toContain('Data by CoinGecko API');
  });

  it('has a section for every rule id, with its statement, its reason and its value', () => {
    open();
    const rules = buildRules(meta().rules);
    for (const id of RULE_IDS) {
      const s = section(`rule-${id}`);
      expect(s.querySelector('h2'), id).not.toBeNull();
      expect(text(s), id).toContain(rules[id].statement);
      expect(text(s), id).toContain(`Why: ${rules[id].reason}`);
    }
    expect(text(section('rule-moonLiquidityUsd'))).toContain(usd(rules.moonLiquidityUsd.value));
    expect(text(section('rule-moonDemoteMinGapSec'))).toContain(span(rules.moonDemoteMinGapSec.value));
    expect(text(section('rule-fadeAfterDays'))).toContain(`${rules.fadeAfterDays.value} days`);
    expect(text(section('rule-moonDemoteChecks'))).toContain(`${rules.moonDemoteChecks.value} readings`);
    expect(text(section('rule-heatRatioCap'))).toContain(`${rules.heatRatioCap.value} times`);
  });

  it('puts the sections in order, each with an id and a heading', () => {
    open();
    const ids = [...page().querySelectorAll('section[id]')].map((s) => s.id);
    expect(ids).toEqual(['bodies', ...RULE_IDS.map((id) => `rule-${id}`), 'heat', 'sky', 'sources', 'details', 'limits', 'not', 'live']);
    for (const id of ids) expect(section(id).querySelector('h2'), id).not.toBeNull();
    const toc = within(screen.getByRole('navigation', { name: 'Contents' }));
    for (const id of ids) expect(toc.getAllByRole('link').some((a) => a.getAttribute('href') === `?how=${id}`), id).toBe(true);
  });

  it('prints the values from meta.rules, not the bundled defaults', () => {
    const data = dataFrom({ companies: [company()], meta: meta({ rules: { ...meta().rules, moonLiquidityUsd: 75000 } }) });
    open('?how=', data);
    expect(text(page())).toContain('$75,000');
    expect(text(page())).not.toContain('$50,000');
  });

  it('lists every source with its endpoint and how often it is read', () => {
    open();
    const rows = within(section('sources')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(SOURCES.length);
    SOURCES.forEach((s, i) => {
      const row = text(rows[i]!);
      expect(row).toContain(s.endpoint);
      for (const k of s.every) {
        const wording = HOW_OFTEN[k];
        expect(wording, k).not.toBeNull();
        expect(row, k).toContain(wording!(period(SCHEDULE[k])));
      }
    });
    expect(text(rows[0]!)).toContain('every 1 minute');
    expect(text(rows[3]!)).toContain('at least 12 hours apart');
    expect(text(rows[5]!)).toContain('every 7 days');
    // An asteroid's period is not fixed: the table promises none.
    const details = text(rows[SOURCES.findIndex((s) => s.id === 'token-details')]!.querySelectorAll('td')[2]!);
    expect(details).toContain('each moon about every 6 hours');
    expect(details).not.toMatch(/asteroid[^;]*every/);
  });

  it('words a period in hours or minutes, and in days from two days up', () => {
    expect(period(60)).toBe('1 minute');
    expect(period(1800)).toBe('30 minutes');
    expect(period(86400)).toBe('24 hours');
    expect(period(604800)).toBe('7 days');
  });

  it('shows only tables-era entries while the sky is off', () => {
    at('?how=');
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <HowItWorks features={{ sky: false, constellations: false, replay: false }} />);
    const bodies = within(section('bodies'));
    const headings = bodies.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(GLOSSARY.filter((g) => g.shownIn === 'tables').map((g) => g.title));
    expect(text(page())).not.toMatch(/belt|factory|constellation/i);
    expect(page().querySelector('#sky')).toBeNull();
    // The shared limits of the tables era, and the search box's own line (search is on every page).
    expect(within(section('limits')).getAllByRole('listitem')).toHaveLength(LIMITS.filter((l) => l.shownIn === 'tables').length + 1);
    expect(text(section('limits'))).toContain('memecoins are searchable once their list has loaded');
    const none = { sky: false, constellations: false, replay: false };
    const all = { sky: true, constellations: true, replay: true };
    expect(shownNow(GLOSSARY, all)).toHaveLength(GLOSSARY.length);
    expect(shownNow(LIMITS, all)).toHaveLength(LIMITS.length);
    expect(shownNow(GLOSSARY, none).every((g) => g.shownIn === 'tables')).toBe(true);
    expect(shownNow(GLOSSARY, { ...none, sky: true }).map((g) => g.id)).toEqual(
      GLOSSARY.filter((g) => g.shownIn === 'tables' || g.shownIn === 'sky').map((g) => g.id),
    );
    expect(shownNow(LIMITS, { ...none, replay: true }).map((l) => l.id)).toContain('replay-start');
    expect(shownNow(LIMITS, { ...none, sky: true }).map((l) => l.id)).not.toContain('replay-start');
  });

  it('with the sky on: the belt and factory entries and a section "Reading the sky" printing the legend; no constellation or replay while they are off', () => {
    at('?how=');
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <HowItWorks features={{ ...FEATURES, sky: true, constellations: false, replay: false }} />);
    const headings = within(section('bodies')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(GLOSSARY.filter((g) => g.shownIn === 'tables' || g.shownIn === 'sky').map((g) => g.title));
    expect(headings).toContain('Asteroid belt');
    expect(headings).not.toContain('Constellation');
    const limits = text(section('limits'));
    expect(limits).not.toMatch(/constellation|replay/i);
    const sky = section('sky');
    expect(within(sky).getByRole('heading', { level: 2 }).textContent).toBe('Reading the sky');
    const entries = within(sky).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    const skyOnly = LEGEND.filter((e) => e.shownIn === undefined);
    expect(entries).toEqual(skyOnly.map((e) => e.title));
    expect(entries).not.toContain('Replay');
    expect(entries).not.toContain('Constellations');
    const rules = buildRules(meta().rules);
    for (const e of skyOnly) expect(text(sky), e.id).toContain(e.text(SCENE, rules));
    const ids = [...page().querySelectorAll('section[id]')].map((s) => s.id);
    expect(ids).toEqual(['bodies', ...RULE_IDS.map((id) => `rule-${id}`), 'heat', 'sky', 'sources', 'details', 'limits', 'not', 'live']);
    const toc = within(screen.getByRole('navigation', { name: 'Contents' }));
    expect(toc.getByRole('link', { name: 'Reading the sky' }).getAttribute('href')).toBe('?how=sky');
    // The page bans the same words with the sky on.
    expect(text(page())).not.toMatch(/quota|budget|rate limit|calls? (a|per|each) day|\d[\d,]* calls|cost/i);
  });

  it('calls the launchpads launchpads: "factory" appears nowhere a reader sees, in the glossary, the legend or the page', () => {
    const rules = buildRules(meta().rules);
    const factory = /factor/i;
    for (const g of GLOSSARY) {
      expect(g.title, g.id).not.toMatch(factory);
      expect(g.text(rules), g.id).not.toMatch(factory);
    }
    for (const e of LEGEND) {
      expect(e.title, e.id).not.toMatch(factory);
      expect(e.text(SCENE, rules), e.id).not.toMatch(factory);
    }
    expect(GLOSSARY.find((g) => g.id === 'factory')?.title).toBe('Rocket launchpad');
    expect(LEGEND.find((e) => e.id === 'factories')?.title).toBe('Launchpads and launches');
    at('?how=');
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <HowItWorks features={{ sky: true, constellations: true, replay: true }} />);
    expect(text(page())).not.toMatch(factory);
    expect(text(page())).toContain('Rocket launchpad');
    for (const el of page().querySelectorAll('[aria-label], [title]')) {
      expect(el.getAttribute('aria-label') ?? '').not.toMatch(factory);
      expect(el.getAttribute('title') ?? '').not.toMatch(factory);
    }
  });

  it('with constellations on: the "Constellations" legend entry, the glossary entry and its known limit', () => {
    at('?how=');
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <HowItWorks features={{ ...FEATURES, sky: true, constellations: true, replay: false }} />);
    const sky = section('sky');
    const entries = within(sky).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(entries).toContain('Constellations');
    expect(entries).not.toContain('Replay');
    const legend = LEGEND.find((e) => e.id === 'constellations')!;
    expect(text(sky)).toContain(legend.text());
    expect(text(sky)).toContain(`${String(SCENE.constellationZoom)} times`);
    const bodies = within(section('bodies')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(bodies).toContain('Constellation');
    const rules = buildRules(meta().rules);
    const glossary = GLOSSARY.find((g) => g.id === 'constellation')!;
    expect(text(section('bodies'))).toContain(glossary.text(rules));
    expect(glossary.text(rules)).toMatch(/real tokenized stocks/);
    expect(glossary.text(rules)).toMatch(/background field/);
    const limit = LIMITS.find((l) => l.id === 'constellations')!;
    expect(text(section('limits'))).toContain(limit.text(rules));
    expect(FEATURES.constellations).toBe(true);
  });

  it('with replay on: the "Replay" legend entry and both replay limits', () => {
    at('?how=');
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <HowItWorks features={{ ...FEATURES, sky: true, replay: true }} />);
    const sky = section('sky');
    const entries = within(sky).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(entries).toEqual(LEGEND.map((e) => e.title));
    expect(entries).toContain('Replay');
    const replay = LEGEND.find((e) => e.id === 'replay')!;
    expect(text(sky)).toContain(replay.text());
    const limits = text(section('limits'));
    const rules = buildRules(meta().rules);
    for (const id of ['replay-start', 'replay-reconstructed']) {
      const limit = LIMITS.find((l) => l.id === id)!;
      expect(limit.shownIn, id).toBe('replay');
      expect(limits, id).toContain(limit.text(rules));
    }
    expect(FEATURES.replay).toBe(true);
  });

  it('prints the legend with the rule values meta carries', () => {
    at('?how=sky');
    const data = dataFrom({ companies: [company()], meta: meta({ rules: { ...meta().rules, surgeActivityUsd: 43210 } }) });
    renderWith(fakeStore(data), <HowItWorks features={{ ...FEATURES, sky: true }} />);
    expect(text(section('sky'))).toContain('$43,210');
    expect(document.activeElement).toBe(section('sky').querySelector('h2'));
  });

  it("links each body to its rules' sections", () => {
    open();
    const moon = section('bodies').querySelector('#body-moon')!;
    const hrefs = [...moon.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(GLOSSARY.find((g) => g.id === 'moon')!.ruleIds.map((id) => `?how=rule-${id}`));
  });

  it('explains heat from the heat rules, and a planet with no days recorded yet', () => {
    open();
    const heat = text(section('heat'));
    const rules = buildRules(meta().rules);
    for (const id of ['heatLaunchUsd', 'heatCushionUsd', 'heatRatioCap', 'surgeRatio', 'surgeActivityUsd', 'normDays'] as const) {
      expect(heat, id).toContain(rules[id].statement);
    }
    expect(heat).toMatch(/no days recorded/i);
    expect(heat).toMatch(/compared with itself, so its ratio is one\./i);
    // Whether it is surging is the surge rules' to say, not this sentence's.
    expect(heat).not.toMatch(/not surging/i);
    expect(heat).toMatch(/rank/i);
  });

  it("works out the token details cadence from today's counts", () => {
    const m = meta();
    const counts = { ...m.counts, memecoins: { moon: 27, asteroid: 1418, dust: 3000, faded: 400 } };
    open('?how=', dataFrom({ companies: [company()], meta: meta({ counts }) }));
    const details = text(section('details'));
    const c = detailsCadence({ moon: 27, asteroid: 1418 });
    expect(details).toContain(`about every ${span(SCHEDULE.moonDetailsSec)}`);
    expect(details).toContain(`no sooner than ${span(SCHEDULE.asteroidDetailsSec)} after its last read`);
    expect(details).toContain(`at least about ${Math.ceil(c.asteroidDaysAtBest!)} days`);
    expect(details).toMatch(/newly seen/i);
    expect(details).toMatch(/longest ago/i);
    expect(details).toMatch(/dust and faded tokens are never read/i);
    for (const n of [c.infoCallsPerDay, c.moonCallsPerDay, c.asteroidCallsPerDay]) expect(details).not.toContain(String(n));
  });

  it('says the round of the asteroids is not available before meta loads, and handles no asteroids', () => {
    open('?how=', { ...dataFrom({ companies: [company()] }), meta: null });
    expect(text(section('details'))).toContain('not available');
    cleanup();
    const counts = { ...meta().counts, memecoins: { moon: 2, asteroid: 0, dust: 0, faded: 0 } };
    open('?how=', dataFrom({ companies: [company()], meta: meta({ counts }) }));
    expect(text(section('details'))).toMatch(/no asteroids/i);
  });

  it('shows the recording start, the last update and the counts by tier from meta', () => {
    const m = meta();
    const counts = { ...m.counts, planets: 44, stars: 236, memecoins: { moon: 27, asteroid: 1418, dust: 3017, faded: 409 } };
    open('?how=', dataFrom({ companies: [company()], meta: meta({ counts }) }));
    const live = text(section('live'));
    expect(live).toContain(when(m.recordingStartedAt));
    expect(live).toContain(when(m.lastRecordedAt));
    for (const n of ['44', '236', '27', '1,418', '3,017', '409']) expect(live).toContain(n);
    expect(live).toMatch(/live/i);
  });

  it('says not available for every live figure when meta is missing', () => {
    open('?how=', { ...dataFrom({ companies: [company()] }), meta: null });
    const values = [...section('live').querySelectorAll('dd')].map((d) => d.textContent);
    expect(values.length).toBeGreaterThanOrEqual(8);
    for (const v of values) expect(v).toBe('not available');
  });

  it('says what the app does not do: trading, wallet, advice, affiliation', () => {
    open();
    const not = text(section('not'));
    for (const word of [/trading/i, /wallet/i, /financial advice/i, /not affiliated/i, /CoinGecko/, /Superteam/, /Solana/, /issuer/, /launchpad/]) {
      expect(not).toMatch(word);
    }
  });

  it('mentions no quota, call count or budget', () => {
    open();
    const all = text(page());
    expect(all).not.toMatch(/quota|budget|rate limit|calls? (a|per|each) day|\d[\d,]* calls|cost/i);
  });

  it('?how=rule-fadeAfterDays focuses that section', () => {
    open('?how=rule-fadeAfterDays');
    expect(document.activeElement).toBe(section('rule-fadeAfterDays').querySelector('h2'));
  });

  it('opens an unknown section at the top, focused on its title', () => {
    open('?how=no-such-section');
    expect(document.activeElement).toBe(within(page()).getByRole('heading', { level: 1, name: 'How it works' }));
  });

  it('moves to a section from the contents in the app, without loading a page', () => {
    open();
    const link = within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('link', { name: 'Live figures' });
    fireEvent.click(link);
    expect(search().get('how')).toBe('live');
    expect(document.activeElement).toBe(section('live').querySelector('h2'));
  });

  it('opens from the How it works link in the app and gives the focus back when it closes', () => {
    renderWith(fakeStore(dataFrom({ companies: [company()] })), <App webgl={NO_WEBGL} />);
    const link = screen.getByRole('link', { name: 'How it works' });
    expect(link.getAttribute('href')).toBe('?how=');
    link.focus();
    const before = history.length;
    fireEvent.click(link);
    expect(search().get('how')).toBe('');
    expect(history.length).toBe(before + 1);
    expect(document.activeElement).toBe(within(page()).getByRole('heading', { level: 1 }));
    fireEvent.click(within(page()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(search().has('how')).toBe(false);
    expect(history.length).toBe(before + 2);
    expect(document.activeElement).toBe(link);
  });

  it("opens the heat explanation's How this works link in place, at that rule, and closes the popover", () => {
    open('?company=nvidia');
    const badge = document.querySelector<HTMLButtonElement>('.heat-rank');
    expect(badge).not.toBeNull();
    fireEvent.click(badge!);
    const link = screen.getByRole('link', { name: 'How this works' });
    const href = link.getAttribute('href')!;
    expect(href).toMatch(/^\?how=rule-[A-Za-z]+$/);
    const before = history.length;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      link.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(history.length).toBe(before + 1);
    expect(search().get('how')).toBe(href.slice('?how='.length));
    expect(search().get('company')).toBe('nvidia');
    expect(document.activeElement).toBe(section(href.slice('?how='.length)).querySelector('h2'));
    expect(screen.queryByRole('link', { name: 'How this works' })).toBeNull();
  });

  it('leaves a ctrl, meta, shift or middle click on a How link to the browser', () => {
    open('?company=nvidia');
    // After the app's own handlers: notes what the app left to the browser, then keeps jsdom from navigating.
    let leftToBrowser = false;
    // On the body, where the popover is rendered and React listens for it; added after React's listener there.
    const onClick = (e: MouseEvent): void => {
      leftToBrowser = !e.defaultPrevented;
      e.preventDefault();
    };
    document.body.addEventListener('click', onClick);
    onTestFinished(() => document.body.removeEventListener('click', onClick));
    fireEvent.click(document.querySelector<HTMLButtonElement>('.heat-rank')!);
    const link = screen.getByRole('link', { name: 'How this works' });
    const colophon = screen.getByRole('link', { name: 'How it works' });
    for (const [el, init] of [
      [link, { ctrlKey: true }],
      [link, { metaKey: true }],
      [link, { shiftKey: true }],
      [link, { button: 1 }],
      [colophon, { metaKey: true }],
    ] as const) {
      leftToBrowser = false;
      act(() => {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
      });
      expect(leftToBrowser, JSON.stringify(init)).toBe(true);
      expect(search().has('how'), JSON.stringify(init)).toBe(false);
    }
  });

  it('closes on Esc before the card behind it, which stays open', () => {
    open('?company=nvidia&how=');
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(search().get('company')).toBe('nvidia');
  });

  it('the source files type no threshold or interval', () => {
    const files = walk(path.join(WEB, 'src/how')).filter((f) => /\.tsx?$/.test(f));
    expect(files.map((f) => path.basename(f)).sort()).toEqual(['HowItWorks.tsx', 'HowLink.tsx', 'howOften.ts']);
    const typed = ['50,000', '25,000', '10,000', '1,000', '30 days', '7 days', '15 minutes', '30 minutes', '6 hours', '12 hours', '1 minute', '60 seconds', '24 hours'];
    for (const f of files) {
      const src = read(f);
      expect(src, f).not.toMatch(/\$\d|\d\$/);
      for (const t of typed) expect(src.includes(t), `${path.basename(f)} types ${t}`).toBe(false);
    }
  });

  it('has a row for the wider collection, read every so often by SCHEDULE', () => {
    open();
    const i = SOURCES.findIndex((s) => s.id === 'wide-active');
    const row = text(within(section('sources')).getAllByRole('row')[i + 1]!);
    expect(row).toContain('/onchain/networks/solana/tokens/{mint}/pools');
    expect(row).toContain(`a pass every ${period(SCHEDULE.wideActiveSec)}`);
    expect(row).toMatch(/read on every pass, the others in turn, so a token with nothing traded yet can wait several passes/);
  });

  describe('explains only the rules in force', () => {
    const ruleSections = (): string[] => [...page().querySelectorAll('section[id^="rule-"]')].map((s) => s.id);
    const tocRules = (): string[] =>
      within(screen.getByRole('navigation', { name: 'Contents' }))
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')!)
        .filter((h) => h.startsWith('?how=rule-'));

    it('with recorder-v5 data (a fixture meta without the two newer rules): twelve rule sections, no volume bar, no silence limit', () => {
      const raw = JSON.parse(JSON.stringify(meta()));
      delete raw.rules.moonVolumeUsd;
      delete raw.rules.moonSilentDays;
      open('?how=', dataFrom({ companies: [company()], meta: readMeta(raw)!, rulesInForce: readRulesInForce(raw) }));
      expect(ruleSections()).toHaveLength(12);
      expect(ruleSections()).not.toContain('rule-moonVolumeUsd');
      expect(ruleSections()).not.toContain('rule-moonSilentDays');
      expect(tocRules()).toHaveLength(12);
      const all = text(page());
      expect(all).not.toContain('$5,000');
      // The asteroid bar is a volume bar too, of $1: only the moon's volume half and the silence limit must be absent.
      expect(all).not.toMatch(/and its 24 hour volume is at least|and it has traded at least|has not traded for|without trading|keeps the title on a quiet day|two ways/);
      expect(text(section('rule-moonLiquidityUsd'))).toContain('A memecoin becomes a moon when the liquidity of its deepest pool is at least $50,000.');
      const moon = section('bodies').querySelector('#body-moon')!;
      expect(text(moon)).toContain('at least $50,000 of liquidity.');
      const hrefs = [...moon.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      // The wider collection and the limits that come with it ship with recorder-v6: not stated here.
      expect(text(section('sources'))).not.toContain('/onchain/networks/solana/tokens/{mint}/pools');
      expect(within(section('sources')).getAllByRole('row')).toHaveLength(SOURCES.length);
      expect(text(section('limits'))).not.toMatch(/listed tokenized asset|only memecoins that trade are collected/);
      expect(hrefs).not.toContain('?how=rule-moonVolumeUsd');
      expect(hrefs).not.toContain('?how=rule-moonSilentDays');
    });

    it('with recorder-v6 data: fourteen rule sections, the volume bar and the silence limit', () => {
      const raw = JSON.parse(JSON.stringify(meta()));
      open('?how=', dataFrom({ companies: [company()], meta: readMeta(raw)!, rulesInForce: readRulesInForce(raw) }));
      expect(ruleSections()).toHaveLength(14);
      expect(tocRules()).toHaveLength(14);
      expect(text(section('rule-moonLiquidityUsd'))).toContain('and its 24 hour volume is at least $5,000.');
      expect(text(section('rule-moonSilentDays'))).toContain('A moon that has not traded for 7 days loses the title.');
      expect(text(section('bodies').querySelector('#body-moon')!)).toMatch(/two ways only.*Two: it has not traded for 7 days/);
      expect(text(section('sources'))).toContain('/onchain/networks/solana/tokens/{mint}/pools');
      expect(text(section('limits'))).toMatch(/listed tokenized asset/);
      expect(text(section('limits'))).toMatch(/only memecoins that trade are collected/);
    });

    it('prints no rule before meta has loaded, and goes to the section asked for once it has', () => {
      at('?how=rule-fadeAfterDays');
      const store = fakeStore({ ...dataFrom({ companies: [company()] }), meta: null, rulesInForce: new Set() });
      renderWith(store, <App webgl={NO_WEBGL} />);
      expect(ruleSections()).toEqual([]);
      expect(page().querySelector('#bodies')).toBeNull();
      expect(page().querySelector('#heat')).toBeNull();
      expect(page().querySelector('#limits')).toBeNull();
      expect(tocRules()).toEqual([]);
      expect(text(page())).toMatch(/once the data has loaded/);
      store.update(dataFrom({ companies: [company()] }));
      expect(ruleSections()).toHaveLength(14);
      expect(document.activeElement).toBe(section('rule-fadeAfterDays').querySelector('h2'));
    });
  });

  it('closes an open popover when it opens, however it was opened', () => {
    open('?company=nvidia');
    const badge = document.querySelector<HTMLButtonElement>('.heat-rank')!;
    fireEvent.click(badge);
    expect(badge.getAttribute('aria-expanded')).toBe('true');
    act(() => {
      window.history.pushState(null, '', '/?company=nvidia&how=');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(page()).toBeTruthy();
    expect(badge.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('the market cap entry', () => {
  it('names both labels and says what they are, where they come from, and that neither shapes the sky', () => {
    open();
    const entry = section('sources').querySelector<HTMLElement>('#sources-cap');
    expect(entry).not.toBeNull();
    const t = text(entry!);
    expect(t).toContain('Market cap');
    expect(t).toContain('FDV');
    expect(t).toMatch(/deepest pool/);
    expect(t).toMatch(/verified circulating supply/);
    // The three cases of the figure, as web/src/cards/cap.ts has them.
    expect(t).toMatch(/The figure shown is the market cap where CoinGecko has one for the memecoin/);
    expect(t).toMatch(/Otherwise it is the FDV, marked as FDV/);
    expect(t).toMatch(/where CoinGecko has neither the figure is marked as not available/);
    // No real figure has been seen on the page yet: it does not say how many memecoins show which.
    expect(t).not.toMatch(/Most memecoins/);
    expect(t).toMatch(/thin pool/);
    expect(t).toMatch(/neither .*sky/i);
  });
});
