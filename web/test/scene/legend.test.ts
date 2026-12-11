import { buildRules, RULE_VALUES, ROLLING_WINDOW, type RuleId } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { HINT_TEXT, LEGEND, REPLAY_LEGEND, SCENE, SURGING_WORD, type ReplayValues, type SceneValues } from '../../src/scene/legend.js';

/** A number, a list of numbers or a group of numbers, every number doubled. */
const doubled = (v: unknown): unknown =>
  typeof v === 'number'
    ? 2 * v
    : Array.isArray(v)
      ? v.map((x: number) => 2 * x)
      : Object.fromEntries(Object.entries(v as Record<string, number>).map(([k, x]) => [k, 2 * x]));
/** SCENE with every number doubled. */
const doubledScene = Object.fromEntries(Object.entries(SCENE).map(([k, v]) => [k, doubled(v)])) as unknown as SceneValues;
// The recording step is worded "by the hour" (no digit) at one hour: it is doubled in a test of its own.
const doubledReplay = {
  ...(Object.fromEntries(Object.entries(REPLAY_LEGEND).map(([k, v]) => [k, 2 * v])) as unknown as ReplayValues),
  stepSec: REPLAY_LEGEND.stepSec,
};
const doubledRules = buildRules(Object.fromEntries(Object.entries(RULE_VALUES).map(([k, v]) => [k, 2 * v])) as Record<RuleId, number>);

/** The runs of digits in a text, with their separators. The rolling window is a name from shared, not a number. */
const numbers = (text: string): string[] => text.replaceAll(ROLLING_WINDOW, '').match(/\d(?:[\d,.]*\d)?/g) ?? [];

describe('LEGEND', () => {
  it('has one entry for each thing the sky shows, in order', () => {
    expect(LEGEND.map((e) => e.id)).toEqual([
      'planet-size',
      'planet-direction',
      'halo',
      'rings',
      'body-colour',
      'belt-position',
      'belt-brightness',
      'gold-pieces',
      'moons',
      'stars',
      'constellations',
      'factories',
      'not-drawn',
      'keys',
      'strip',
      'replay',
    ]);
    expect(LEGEND.filter((e) => e.shownIn === 'replay').map((e) => e.id)).toEqual(['replay']);
    expect(LEGEND.filter((e) => e.shownIn === 'constellations').map((e) => e.id)).toEqual(['constellations']);
    for (const e of LEGEND) {
      expect(e.title.length, e.id).toBeGreaterThan(2);
      expect(e.text().length, e.id).toBeGreaterThan(40);
    }
  });

  it('prints no number that SCENE or RULES does not hold', () => {
    for (const e of LEGEND) {
      const real = numbers(e.text());
      const doubled = numbers(e.text(doubledScene, doubledRules, doubledReplay));
      expect(doubled, e.id).toHaveLength(real.length);
      real.forEach((n, i) => expect(doubled[i], `${e.id}: ${n}`).not.toBe(n));
    }
  });

  it('explains replay from REPLAY, SCHEDULE and the state step: the ruler, both speeds, the hour, the money step, what is today\'s and launches only', () => {
    const t = LEGEND.find((e) => e.id === 'replay')!.text();
    for (const s of ['30 days', '12 seconds', '1 hour of data a second', '24 hours', '30 minutes', '19%', "today's", 'pool creation time', 'UTC']) {
      expect(t, s).toContain(s);
    }
    expect(REPLAY_LEGEND.moneyShare).toBeCloseTo(0.19, 2);
    // States to the hour, from REPLAY_STEP_SEC: another step changes the words.
    const replay = LEGEND.find((e) => e.id === 'replay')!;
    expect(t).toContain('States were recorded by the hour');
    expect(replay.text(SCENE, undefined, { ...REPLAY_LEGEND, stepSec: 7200 })).toContain('States were recorded every 2 hours');
    expect(replay.text(SCENE, undefined, { ...REPLAY_LEGEND, stepSec: 1800 })).toContain('States were recorded every 30 minutes');
  });

  it('explains the constellations: real stocks moved from their place, an arbitrary choice, tributes not data, the zoom from SCENE', () => {
    const entry = LEGEND.find((e) => e.id === 'constellations')!;
    expect(entry.title).toBe('Constellations');
    const t = entry.text();
    expect(t).toContain(`${String(SCENE.constellationZoom)} times`);
    for (const s of ['real tokenized stock', 'its own place', 'means nothing', 'arbitrary', 'tributes, not data']) expect(t, s).toContain(s);
    expect(entry.text({ ...SCENE, constellationZoom: 2.5 })).toContain('2.5 times');
  });

  it('names the keys of the sky as they are built: arrows, Page Down and Page Up, Esc and /', () => {
    const entry = LEGEND.find((e) => e.id === 'keys')!;
    expect(entry.shownIn).toBeUndefined();
    const t = entry.text();
    for (const s of ['arrow keys', 'Page Down and Page Up', 'hottest first', 'Esc', 'memecoin card first, then the selected company, then a selected constellation', 'The / key', 'search box', 'compass strip', 'search and the tables']) {
      expect(t, s).toContain(s);
    }
    // Tilting and the compass are the wide sky's: the sky strip turns left and right only and has no compass.
    expect(t).toContain('On the wide sky, with the sky focused, the arrow keys turn it left and right and tilt it up and down');
    expect(t).toContain('in the sky strip on a small screen only the left and right arrow keys turn it');
    expect(t).toContain('On the wide sky the constellations are buttons on the compass strip');
    expect(t).not.toMatch(/^With the sky focused, the arrow keys/);
  });

  it('says how the sky strip on a small screen differs, from SCENE: its zoom, its smallest text, no tilt, what a selection does, tickers only', () => {
    const entry = LEGEND.find((e) => e.id === 'strip')!;
    expect(entry.title).toBe('On a small screen');
    expect(entry.shownIn).toBeUndefined();
    const t = entry.text();
    expect(t).toContain(`${String(SCENE.stripZoom)} times`);
    expect(t).toContain(`${String(SCENE.stripTextMinPx)} pixels`);
    expect(t).toContain(`${String(SCENE.tiltLimitDeg)} degrees`);
    for (const s of [
      'strip above the tables',
      'Dragging sideways, or the left and right arrow keys, turn it',
      'you cannot tilt it',
      'a vertical swipe scrolls the page',
      'turns the strip up or down to it',
      'stepping back to nothing levels it again',
      'its ticker alone',
      `no ${SURGING_WORD} word`,
      'the panel under the strip lists them all',
      'no compass, no scrubber',
    ]) {
      expect(t, s).toContain(s);
    }
    const other = entry.text({ ...SCENE, stripZoom: 3.1, stripTextMinPx: 12, tiltLimitDeg: 25 });
    for (const s of ['3.1 times', '12 pixels', '25 degrees']) expect(other, s).toContain(s);
  });

  it('says what selecting a constellation does on the wide sky and in the sky strip', () => {
    const t = LEGEND.find((e) => e.id === 'constellations')!.text();
    expect(t).toContain(`On the wide sky, selecting one turns the sky to it and zooms in ${String(SCENE.constellationZoom)} times, names the stock at each point where its ticker has room (one with no free side is left out) and lists them all in the panel`);
    expect(t).toContain('In the sky strip on a small screen, selecting one turns the strip up to it without zooming in, and only the panel names its stocks');
  });

  it('says the edges of the wide sky dim while it turns, from SCENE: how fast, how far in, how dim; not on the strip, not with reduced motion', () => {
    const entry = LEGEND.find((e) => e.id === 'not-drawn')!;
    const t = entry.text();
    expect(t).toContain(
      'While the wide sky turns faster than 2 degrees a second, by hand or to a selection or a search, its edges fade softly toward the paper, from about 55% of the way from the middle to each side, by at most 75%, and clear again once it stops; the sky strip on a small screen does not fade, and with reduced motion turned on nothing does.',
    );
    const other = entry.text({ ...SCENE, calm: { ...SCENE.calm, fromDegPerSec: 3, inner: 0.6, alpha: 0.8 } });
    for (const s of ['faster than 3 degrees a second', 'about 60% of the way from the middle', 'by at most 80%']) expect(other, s).toContain(s);
  });

  it('says what an open launchpad does to the sky, from SCENE: its planets bright with a count, the rest at highlightDim, nothing moved', () => {
    const entry = LEGEND.find((e) => e.id === 'factories')!;
    const t = entry.text();
    expect(t).toContain(
      'While its card is open, and once its figures have loaded, the planets with its coins stay bright and each carries how many it has in the sky now; every other planet, and every moon and belt body that is not one of its coins, is drawn at 30% of its brightness. Nothing moves, and the stars and constellations are drawn as usual.',
    );
    expect(entry.text({ ...SCENE, highlightDim: 0.4 })).toContain('drawn at 40% of its brightness');
  });

  it('says that a planet with more than moonOrbitFull moons packs their orbits closer, from SCENE', () => {
    const entry = LEGEND.find((e) => e.id === 'moons')!;
    const t = entry.text();
    expect(t).toContain(
      'A planet with more than 6 moons packs their orbits closer together, so it reaches no further than one with 6 however many it has; there a moon arriving or leaving shifts the other orbits a little.',
    );
    expect(entry.text({ ...SCENE, moonOrbitFull: 4 })).toContain('A planet with more than 4 moons packs their orbits closer together, so it reaches no further than one with 4 however many it has;');
    expect(t).not.toContain('little or no further');
  });

  it('says that while planets move two systems can briefly overlap, and then the one that reaches less far is kept whole (no overlap rows design, "Words")', () => {
    const t = LEGEND.find((e) => e.id === 'moons')!.text();
    expect(t).toContain('kept whole');
    expect(t).toContain(
      'While planets are moving to new places two systems can briefly overlap; then the one that reaches less far is kept whole: the wider one\u2019s orbit lines stop at its edge, and a moon passing through it, or behind any planet, is not drawn until it comes out; selecting a planet shows its orbits whole, and a neighbour\u2019s moons inside its system are not drawn while it is selected.',
    );
    expect(t).not.toContain('shows all its moons');
    expect(t).not.toContain('A moon passing behind another planet');
    expect(t).not.toContain('Where two planets');
  });

  it('says a selected planet covers the part of a far moon that passes behind it and a turn brings it out, and its asteroids show on top of a moon (close-up round, 4 and 5)', () => {
    const t = LEGEND.find((e) => e.id === 'moons')!.text();
    expect(t).toContain(
      "On the wide sky a selected planet covers the part of a moon on the far half of its orbit that passes behind it, and a turn brings the moon out; its asteroids show on top of a moon that passes over them, while its dust stays under the moon.",
    );
  });

  it('says a memecoin\'s card opens beside its planet\'s card on a wide window and the view keeps the system clear of it, from SCENE (close-up round, 7 and 8)', () => {
    const moons = LEGEND.find((e) => e.id === 'moons')!;
    expect(moons.text()).toContain(
      "On a window at least 1100 pixels wide a memecoin's card opens beside its planet's card, to its left, and the view moves the planet left far enough to keep its system 16 pixels clear of that card, never nearer than 16 pixels to the window's left edge (a system too wide for both is centred between them); once the view is moved by hand, a moon clicked in the sky leaves it where it was put, while a moon chosen from the planet card\u2019s list, or the memecoin\u2019s card closed with Close or Esc, turns it back to the planet.",
    );
    const other = moons.text({ ...SCENE, sideBySideMinWidth: 1200, focusClearPx: 20 });
    expect(other).toContain('at least 1200 pixels wide');
    expect(other).toContain('20 pixels clear of that card, never nearer than 20 pixels');
  });

  it('says how a selected planet zooms, from SCENE: the wheel, a pinch and the plus and minus keys, up to selectZoomMax times, at once under reduced motion', () => {
    const moons = LEGEND.find((e) => e.id === 'moons')!;
    const t = moons.text();
    expect(t).toContain(
      'On the wide sky the wheel, a trackpad pinch and the plus and minus keys zoom in on a selected planet, from the view selecting it gives up to 2 times that and never further out, wherever the view is: after a drag of the sky or an arrow key it keeps how far in it is and zooms where it looks, without turning back to the planet; a small ruled line at the bottom left of the sky marks the two ends and where the view is between them while the planet is selected, and Esc, Close or selecting something else returns to the usual view.',
    );
    expect(t).toContain('With reduced motion turned on a turn or a zoom still applies, at once.');
    expect(moons.text({ ...SCENE, selectZoomMax: 3 })).toContain('up to 3 times that');
  });

  it('says where a drag turns a selected planet’s system, from SCENE: on its moons or belt pieces, or a little past its outermost orbit; a press that does not move is a click (close-up round, 2)', () => {
    const moons = LEGEND.find((e) => e.id === 'moons')!;
    expect(moons.text()).toContain(
      'On the wide sky a drag that starts on one of its moons or belt pieces, inside its outermost orbit, or just past it (by the largest outer moon’s radius and 4 pixels more, or by 5 pixels past the belt’s edge) turns its moons and belt together, sideways only, instead of the sky, though a press there that moves less than 4 pixels is still a click on what is under it; the [ and ] keys turn them 15 degrees a press;',
    );
    const other = moons.text({ ...SCENE, pickMoonPx: 6, pickPiecePx: 7, clickPx: 3 });
    expect(other).toContain('radius and 6 pixels more, or by 7 pixels past');
    expect(other).toContain('moves less than 3 pixels');
    const keys = LEGEND.find((e) => e.id === 'keys')!.text();
    expect(keys).toContain(
      'On the wide sky, with a planet selected, the [ and ] keys turn its moons and belt 15 degrees a press, and the plus and minus keys zoom in on it and out again, 1.25 times a press, up to 2 times the view selecting it gives.',
    );
  });

  it('says the turn hint fades slowly in and out, from SCENE.hintPulseSec, and is steady with reduced motion (final review, issue 10)', () => {
    const moons = LEGEND.find((e) => e.id === 'moons')!;
    expect(moons.text()).toContain(
      'two small gold arrowheads on that orbit, fading slowly in and out every 2 seconds (steady with reduced motion), show it can be turned until it first is.',
    );
    expect(moons.text({ ...SCENE, hintPulseSec: 3 })).toContain('fading slowly in and out every 3 seconds');
  });

  it('quotes the hint\u2019s words from HINT_TEXT, and says they give way (close-up round, 1)', () => {
    const t = LEGEND.find((e) => e.id === 'moons')!.text();
    expect(t).toContain(
      `With the arrowheads the words \u201c${HINT_TEXT}\u201d are written below the one at the right-hand end, or below the left-hand one when the planet\u2019s label, a moon, a moon\u2019s name, a note or the memecoin\u2019s card is in the way there; with no room at either they are left out. `,
    );
  });

  it('says a constellation\u2019s name and, with it selected, a stock\u2019s ticker can be clicked (close-up round, 6)', () => {
    const t = LEGEND.find((e) => e.id === 'constellations')!.text();
    expect(t).toContain('Clicking its name selects it, as clicking its lines does, in the sky strip too; on the wide sky, with it selected, clicking a ticker beside one of its points selects that stock, and the constellation stays selected. ');
  });

  it('says how a crowded constellation behaves, from SCENE: no tickers at first, the zoom up to crowdZoomMax, tickers from crowdTickersFrom', () => {
    const entry = LEGEND.find((e) => e.id === 'constellations')!;
    const t = entry.text();
    expect(t).toContain('A constellation may have no lines at all and be a cloud of stars that make a picture together. ');
    expect(t).toContain(
      `One with more than ${String(SCENE.tickerCrowd)} stars is a crowd: selected, it shows no tickers beside its stars at first, because no side of a star is free inside it. `,
    );
    expect(t).toContain(
      `On the wide sky, while a crowd is selected and no planet is, the wheel, a trackpad pinch and the plus and minus keys zoom in on it, from the view selecting it gives up to ${String(SCENE.crowdZoomMax)} times that and never further out; the small ruled line at the bottom left of the sky marks the two ends and where the view is between them. `,
    );
    expect(t).toContain(
      `Once it is zoomed in ${String(SCENE.crowdTickersFrom)} times or more, tickers are placed beside the stars on screen wherever a side is free, and at ${String(SCENE.crowdZoomMax)} times nearly every star has one. `,
    );
    expect(t).toContain(
      'Pointing at any star of a crowd shows its ticker, issuer and price, and a selected star inside a crowd has its ticker drawn on a small paper-coloured ground. ',
    );
    expect(t).toContain(
      "While a crowd is selected the view tilts up as far as its topmost star, past the limit the rest of the sky keeps, so every star of it can be brought on screen; a click anywhere among its stars selects it, a click on a star selects that stock, and closing a stock's card leaves the view where it was and as far in as it was zoomed. ",
    );
    const other = entry.text({ ...SCENE, tickerCrowd: 60, crowdZoomMax: 5, crowdTickersFrom: 2.5 });
    for (const s of ['more than 60 stars', 'up to 5 times that', 'zoomed in 2.5 times or more', 'at 5 times nearly every star']) expect(other, s).toContain(s);
    const keys = LEGEND.find((e) => e.id === 'keys')!;
    expect(keys.text()).toContain(
      `With a constellation of more than ${String(SCENE.tickerCrowd)} stars selected and no planet, the plus and minus keys zoom in on it and out again the same way, ${String(SCENE.keyZoomStep)} times a press, up to ${String(SCENE.crowdZoomMax)} times. `,
    );
    expect(keys.text({ ...SCENE, crowdZoomMax: 6 })).toContain('up to 6 times. ');
  });

  it('the check finds a typed number', () => {
    const typed = (s: SceneValues): string => `Up to ${s.maxFlights} flights, glide over 3 seconds.`;
    const real = numbers(typed(SCENE));
    const doubled = numbers(typed(doubledScene));
    expect(real.filter((n, i) => doubled[i] === n)).toEqual(['3']);
  });

  it('prints the scales the plan names, from SCENE', () => {
    const all = LEGEND.map((e) => e.text()).join(' ');
    for (const s of ['$100,000', '$500', '$25,000', '$1,000', '$1,000,000', '$10 million', '$1 trillion', '180 days', '14%', '24 hours', '5 minutes', '3 seconds', '12 ']) {
      expect(all, s).toContain(s);
    }
  });

  it('says where planets sit as the layout places them: the hottest ahead, the quietest behind, in loose rows counted from SCENE', () => {
    const entry = LEGEND.find((e) => e.id === 'planet-direction')!;
    const text = entry.text();
    expect(SCENE.rowElevationsDeg).toHaveLength(4);
    expect(text).toContain('The hottest planet is straight ahead');
    expect(text).toContain('the quietest meet behind you');
    expect(text).toContain('four loose rows');
    expect(text).not.toMatch(/to its (right|left)/);
    expect(text).toContain(
      "They are spread over four loose rows around eye level, each planet a little off its row, so the hottest few sit together in front of you. They are spaced so that no planet's belt or moons reach into another's; when a planet gains or loses a moon, its neighbours move a little to keep it so. ",
    );
    expect(text).toContain('A planet sits a little above or below its row, as far as the planets around it leave room.');
    expect('rowElJitterDeg' in SCENE).toBe(false);
    const three = entry.text({ ...SCENE, rowElevationsDeg: [0, 1, 2] });
    expect(three).toContain('three loose rows');
    expect(three).not.toContain('four');
  });

  it('speaks plainly: no dashes for pauses, no talk of quota or cost', () => {
    for (const e of LEGEND) {
      const t = e.text();
      expect(t, e.id).not.toMatch(/—|–| - /);
      expect(t, e.id).not.toMatch(/quota|budget|rate limit|calls? (a|per|each) day|\d[\d,]* calls|cost/i);
      expect(t, e.id).not.toMatch(/radians|rad\/s|hash|gnomonic|azimuth|NaN/i);
    }
  });
});
