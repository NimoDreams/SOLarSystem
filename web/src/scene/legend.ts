import { levelUsd, REPLAY_STEP_SEC, ROLLING_WINDOW, RULES, SCHEDULE, span, usd, type Rule, type RuleId } from '@solarsystem/shared';
import { REPLAY } from '../replay/config.js';

/** Every number that shapes the sky scene. Reference-frame pixels are for a 1600 x 900 viewport. */
export const SCENE = {
  focalRef: 953,
  tiltLimitDeg: 30,
  easeRate: 4.2,
  radiusMin: 6,
  radiusMax: 30,
  arcPerRadius: 3.4,
  arcBase: 34,
  // The planet band: four loose rows (middle, upper, lower, lowest), far enough apart that two of the tallest boxes
  // a system can have, plus systemGap, fit between neighbouring rows (no overlap rows design). A row's start is
  // shifted by this share of its average arc (upper right, lower left, lowest right by rowStartShiftLowest); each
  // planet is nudged sideways by up to this share of its own arc (never more than half its share of the row's spare).
  // systemGap is the clear space kept between two systems' boxes, in reference px; arcPerRadius and arcBase now only
  // share out a row's spare angle.
  rowElevationsDeg: [2.5, 14, -9, -20.5],
  rowStartShift: 1 / 3,
  rowStartShiftLowest: 1 / 6,
  rowAzJitter: 0.22,
  // A row's spare angle is not shared by size alone: each planet's size weight is multiplied by
  // rowShareMin + rowShareRange * hash01(id, 'row-share'), so the gaps along a row are uneven (0.2 to 1.8 times the
  // usual share), the same for the same id. Up and down, each planet wishes to sit up to rowDriftDeg above or below its
  // row (from its id) and drifts as far towards that as the planets of the other rows leave room, tested with the
  // offset between two systems turned by up to rowDriftTurnDeg either way (what a tilted view does). rowDriftTopDeg is
  // the lowest point of the constellations (Solana's lower bar, 27 - 5.3): no drifted planet's box reaches above it.
  // Below, no drifted planet's label (or box, where that reaches lower) reaches under factoryElevationDeg + 2.
  rowShareMin: 0.2,
  rowShareRange: 1.6,
  rowDriftDeg: 5.5,
  rowDriftTurnDeg: 15,
  rowDriftTopDeg: 21.7,
  systemGap: 6,
  bigPlanetRadius: 22,
  focusZoomMax: 3.4,
  focusZoomRadius: 150,
  focusOffsetX: 0.13,
  // The side column over the wide sky, in css px (shell.css and cards.css hold the same values; a test keeps them
  // equal): the planet card's width, the memecoin card's width beside it, the gap between the two, the column's
  // distance from the window's right edge, and the window width from which the two cards stand side by side (close-up
  // round, 7). With the memecoin card beside it, a focused planet sits further left when its system needs it, its
  // outermost orbit focusClearPx clear of that card and of the window's left edge (close-up round, 8).
  sideWidth: 300,
  coinCardWidth: 244,
  sideGap: 14,
  sideEdge: 36,
  sideBySideMinWidth: 1100,
  focusClearPx: 16,
  starElevationDeg: 55,
  factoryFirstAzDeg: 6,
  factoryStepDeg: 72,
  factoryElevationDeg: -29,
  rerankEverySec: 300,
  rerankGlideSec: 3,
  freshHours: 24,
  freshBand: 0.14,
  ageInnerDays: 180,
  brightVolumeUsd: 100_000,
  sizeLiquidityMinUsd: 500,
  sizeLiquidityMaxUsd: 25_000,
  moonVolumeMinUsd: 1_000,
  moonVolumeMaxUsd: 1_000_000,
  starCapMinUsd: 10_000_000,
  starCapMaxUsd: 1_000_000_000_000,
  maxFlights: 12,
  labelMaxChars: 24,
  // A planet's one issuer ring (round-two design, 2): wider by issuerRingStep of the one-issuer width for each issuer
  // more, up to issuerRingWidest issuers.
  issuerRingStep: 0.6,
  issuerRingWidest: 4,

  // Events (visual direction 5.2, 5.8, 7.5): an arrival is shown when it is new to the list and the list before was
  // seen at most arrivalGapSec earlier on the data's clock (a longer gap starts afresh); a launch also needs to be
  // fresh (freshHours). A flight takes flightSec, easing out, and arcs up by flightArc of the angle it crosses; on
  // landing its trace fades and the gold ring grows to landingRingPx (reference px) over traceFadeSec. A surging
  // planet's halo reaches haloRadius planet radii from its centre and pulses once every haloPulseSec.
  arrivalGapSec: 180,
  flightSec: 2.5,
  flightArc: 0.18,
  traceFadeSec: 1.8,
  landingRingPx: 18,
  haloRadius: 3.4,
  haloPulseSec: 4,
  // A promotion or demotion (visual direction 5.5) is shown over promoteSec.
  promoteSec: 1.6,

  // Belt extent and shape, in planet radii (visual direction 5.4).
  beltInner: 1.55,
  beltOuter: 2.45,
  beltOuterBig: 2.7,
  beltBigRadius: 22,
  beltSquashMin: 0.34,
  beltSquashRange: 0.08,
  beltTiltMax: 0.35,
  // Radial structure of the older pieces: share of the belt's width, from the inner edge.
  ringlets: [0.12, 0.38, 0.6, 0.86],
  ringletShare: 0.7,
  ringletSpread: 0.05,
  // Piece brightness (0..1) and size (css px at landing zoom).
  dustAlpha: 0.32,
  alphaMin: 0.3,
  dustSize: 0.9,
  sizeMin: 1.2,
  sizeMax: 2.5,
  // The opening a selected planet's moon leaves round each of its asteroids under it (close-up round, 4), so the belt's
  // own piece shows on top: the half-diagonal of the square the belt draws that piece as, plus this thin dark edge, in
  // css px at landing zoom, scaled with the view as the pieces are.
  pieceOpeningEdge: 0.5,
  glowShare: 0.2,
  // Belt drift: rad/s at the inner edge, falling off with radius to this power.
  driftInner: 0.045,
  driftPower: 1.5,
  // Moons: orbits in planet radii, radius in css px, speed in rad/s (visual direction 5.3).
  moonOrbitStart: 2.95,
  moonOrbitStep: 0.48,
  // Past moonOrbitFull moons the step shrinks so the outermost orbit stays where the last of moonOrbitFull was, however
  // many there are (no overlap rows design, the hard cap).
  moonOrbitFull: 6,
  // The clear margin round a globe and its rings, in reference px: every orbit line but a selected planet's own passes
  // behind it, and a moon whose centre is in it is not drawn unless its planet is selected (polish design, goal 1).
  // It is also the margin a system's edge adds beyond its outermost orbit, where a wider neighbour's lines stop and its
  // moons are not drawn (orbit cut and cap design, "Cut").
  orbitClear: 3,
  // A constellation vertex ticker's box, and a selected planet's moon name's and note's, is this many times its text
  // size tall, a line of text: the box decides which side of its star or moon is free, and whether the text is hidden
  // (polish design, goals 4 and 5).
  tickerLine: 1.2,
  // The gap between a selected planet's moon and its name, in hairlines: scaled with the planet and the zoom as the
  // orbit lines are (polish design, goal 5).
  moonNameGap: 5,
  moonRadiusMin: 3,
  moonRadiusShare: 0.25,
  moonSpeedInner: 0.12,
  moonSpeedOuter: 0.05,
  moonSpeedSteps: 7,
  // Stars with market data: core and glow radius in css px (visual direction 5.6).
  starCoreMin: 0.75,
  starCoreMax: 2,
  starGlowMin: 3,
  starGlowMax: 12,
  // Turning and picking (visual direction 6, 6.2): degrees per arrow key at the landing zoom (divided by the zoom),
  // and how near the pointer must be, in reference px. A press that moves less than clickPx (css px) is a click.
  keyTurnDeg: 6,
  keyTiltDeg: 3,
  clickPx: 4,
  pickMoonPx: 4,
  pickPiecePx: 5,
  pickStarPx: 9,
  // While the wide sky turns faster than fromDegPerSec, a veil in the paper colour dims its edges (round-two design,
  // 1): an ellipse clear inside `inner` and full at `outer`, in units of the half-width and half-height, at most
  // `alpha` opaque. Its level rises at riseRate a second and falls away at fallRate a second. None on the strip and
  // none under reduced motion.
  calm: { inner: 0.55, outer: 1.05, alpha: 0.75, fromDegPerSec: 2, riseRate: 14, fallRate: 3 },
  // Constellations (visual direction 5.7): the zoom a selected one turns to; a vertex star's core and glow radius in
  // css px; line opacity at rest (breathing between the two over lineBreatheSec) and on hover; the ease of hover in
  // seconds; the name's opacity at rest; how near the pointer must be to a line, in css px.
  constellationZoom: 1.7,
  // A constellation with more vertices than this is a crowd: selected, it draws no placed tickers (no side of a star
  // is free inside it); the pointer's tip names each star, and the selected star's ticker sits on a paper ground.
  tickerCrowd: 48,
  // A selected crowd zooms as a selected planet does, up to crowdZoomMax times the view selecting it gives; its tickers
  // are placed, among the stars on screen, once it is zoomed in crowdTickersFrom times or more.
  crowdZoomMax: 4,
  crowdTickersFrom: 1.6,
  vertexCore: 1.2,
  vertexGlow: 6,
  lineRestMin: 0.16,
  lineRestMax: 0.25,
  lineHover: 0.75,
  lineBreatheSec: 6,
  lineEaseSec: 0.3,
  nameRest: 0.45,
  pickLinePx: 6,
  // The arrivals feed over the sky (call 11): it starts folded when the window is under this many css px tall.
  feedFoldBelowPx: 800,
  // The sky as a strip over the tables under 900 px (call 10): the zoom it lands at and steps back to, and the smallest
  // text it draws, in css px (a name scaled with a phone's viewport would be about 5 px tall).
  stripZoom: 2.6,
  stripTextMinPx: 10,
  // While a launchpad's card is open (round-two design, 4), every planet without its coins, and every moon and belt
  // body that is not one of them, is drawn at this share of its brightness: by brightness, never by hue.
  highlightDim: 0.3,
  // A selected planet held still and turned by hand (round-two design, 5): degrees per press of [ or ], and the hint's
  // two gold arrowheads, fading between hintAlphaMin and fully drawn over hintPulseSec (steady under reduced motion).
  turnKeyDeg: 15,
  hintPulseSec: 2,
  hintAlphaMin: 0.35,
  // Zoom on a selected planet (round-two design, 5), the wide sky only: at most selectZoomMax times its selection
  // view; the wheel and a trackpad pinch zoom by exp(-deltaY x wheelZoomRate), each press of + or - by keyZoomStep.
  selectZoomMax: 2,
  wheelZoomRate: 0.0015,
  keyZoomStep: 1.25,
} as const;

/** The word a surging planet carries, in gold: under its name in the sky and beside its heat rank in its panel. */
export const SURGING_WORD = 'surging';

/** The words drawn with a selected planet's turn hint (close-up round, 1): fixed here, never from a published file. */
export const HINT_TEXT = 'Drag to rotate';

/** The shape of SCENE with its values widened, so a legend text can be built from other values to test it. */
export type SceneValues = {
  readonly [K in keyof typeof SCENE]: (typeof SCENE)[K] extends ReadonlyArray<number>
    ? ReadonlyArray<number>
    : (typeof SCENE)[K] extends number
      ? number
      : { readonly [J in keyof (typeof SCENE)[K]]: number };
};

type Rules = Record<RuleId, Rule>;

/**
 * Every number the replay entry prints: the ruler, the two speeds and the arrow keys' steps (REPLAY), the step states
 * are recorded to (REPLAY_STEP_SEC), how often the replay data is rebuilt (SCHEDULE) and how far a recorded
 * liquidity or volume can be from the dollars (half a money level, as a share).
 */
export const REPLAY_LEGEND = {
  rulerDays: REPLAY.rulerDays,
  playSec: REPLAY.playSec,
  slowRate: REPLAY.slowRate,
  keyStepSec: REPLAY.keyStepSec,
  keyBigStepSec: REPLAY.keyBigStepSec,
  stepSec: REPLAY_STEP_SEC,
  rebuildSec: SCHEDULE.replaySec,
  moneyShare: Math.sqrt(levelUsd(2)! / levelUsd(1)!) - 1,
} as const;

/** A recording step in words: "by the hour" for one hour (one of any unit), "every 2 hours" otherwise. */
const byThe = (sec: number): string => {
  const s = span(sec);
  return s.startsWith('1 ') ? `by the ${s.slice(2)}` : `every ${s}`;
};

/** The shape of REPLAY_LEGEND with its values widened, so the replay text can be built from other values to test it. */
export type ReplayValues = { readonly [K in keyof typeof REPLAY_LEGEND]: number };

/** A share in whole percent: 0.14 is "14%". */
const pct = (x: number): string => `${Math.round(x * 100)}%`;

const BIG: ReadonlyArray<readonly [number, string]> = [
  [1e12, 'trillion'],
  [1e9, 'billion'],
  [1e6, 'million'],
];

/** Large dollar amounts in words: "$10 million", "$1 trillion"; smaller ones as `usd` writes them. */
function bigUsd(n: number): string {
  for (const [scale, word] of BIG) if (n >= scale) return `$${Number((n / scale).toFixed(2))} ${word}`;
  return usd(n);
}

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

/** A small count in words, as running text has it: 3 is "three". */
const countWord = (n: number): string => COUNT_WORDS[n] ?? String(n);

/**
 * How many degrees of sky the opening view shows across a window of the reference frame's width (1600 px), with focal
 * length `focal` in reference px: the stereographic projection's `2 * 2 atan(w / (4 f))`, rounded.
 */
const viewAcrossDeg = (focal: number): number => Math.round((4 * Math.atan(1600 / (4 * focal)) * 180) / Math.PI);

/**
 * What each mark of the sky means, printed on "How it works". Every number in a text comes from SCENE, the rules or
 * REPLAY_LEGEND; a text takes them as arguments (the real ones by default) so a test can build it from others. An
 * entry shown in 'constellations' or 'replay' is printed only once that is on.
 */
export const LEGEND: ReadonlyArray<{
  id: string;
  title: string;
  shownIn?: 'constellations' | 'replay';
  text: (scene?: SceneValues, rules?: Rules, replay?: ReplayValues) => string;
}> = [
  {
    id: 'planet-size',
    title: 'Planet size',
    text: (s = SCENE) =>
      "A planet's size is how much its memecoins add up to overall: the liquidity they hold, how much they have traded on an average day lately, and how many there are. " +
      `The smallest planet is drawn with a radius of ${s.radiusMin} pixels and the largest with ${s.radiusMax} pixels in the opening view, and everything in the sky scales with the window.`,
  },
  {
    id: 'planet-direction',
    title: 'Where a planet sits',
    text: (s = SCENE) =>
      'Where a planet sits shows its heat: how unusual its activity is right now. The hottest planet is straight ahead when the page opens. Hotter planets sit nearer the front and the quietest meet behind you. ' +
      `They are spread over ${countWord(s.rowElevationsDeg.length)} loose rows around eye level, each planet a little off its row, so the hottest few sit together in front of you. ` +
      "They are spaced so that no planet's belt or moons reach into another's; when a planet gains or loses a moon, its neighbours move a little to keep it so. " +
      'A planet sits a little above or below its row, as far as the planets around it leave room. ' +
      `New ranks and sizes are put in place at most once every ${span(s.rerankEverySec)}, and never while you hold the pointer down or have a planet selected: then they wait until you let go or step back. ` +
      `When they change, planets glide to their new places and sizes over ${s.rerankGlideSec} seconds, the shorter way round; with reduced motion turned on they move at once. ` +
      'What a planet holds, its belt, its moons and its count of bodies, is always up to date. ' +
      'A company not yet on the stock list sits at the quiet end, after the ranked planets, in grey.',
  },
  {
    id: 'halo',
    title: 'The gold halo',
    text: (s = SCENE, r = RULES) =>
      `A planet is surging when its ratio, worked out as above, reaches ${r.surgeRatio.value} times and its activity is at least ${usd(r.surgeActivityUsd.value)}. ` +
      `A surging planet wears a soft gold halo, reaching about ${s.haloRadius} times its radius from its centre, that pulses slowly (with reduced motion turned on it is still), and the word ${SURGING_WORD} in gold under its name. ` +
      'Gold in the sky always means something is happening.',
  },
  {
    id: 'rings',
    title: 'Rings',
    text: (s = SCENE) =>
      'A planet whose stock tokens come from at least one issuer wears a single ring in the ink of the sky. ' +
      `Its width says how many issuers there are: for each issuer after the first it is ${pct(s.issuerRingStep)} wider than a single issuer's ring, up to ${s.issuerRingWidest} issuers, so a planet with more than that wears the widest ring. ` +
      'A selected planet names its issuers in a note above it. The cards and tables show each issuer by name, beside its colour.',
  },
  {
    id: 'body-colour',
    title: 'Body colour',
    text: () =>
      "A planet's body takes a muted version of its company's brand colour, chosen by hand. " +
      'A company with no clear brand colour, or one that became a planet after the colours were chosen, is grey. ' +
      'The colour helps you recognise a planet and says nothing about the data.',
  },
  {
    id: 'belt-position',
    title: 'Where a memecoin sits in the belt',
    text: (s = SCENE) =>
      "Each point in a planet's belt is one of its memecoins that is not a moon: an asteroid or dust. Its distance from the planet is its age. " +
      `A memecoin launched less than ${s.freshHours} hours ago sits in the outer ${pct(s.freshBand)} of the belt and moves inward through it as the hours pass. ` +
      `After that it keeps moving inward, quickly at first and then more slowly, and reaches the inner edge at ${s.ageInnerDays} days old. ` +
      `About ${pct(s.ringletShare)} of the older memecoins gather on a few thin ringlets, so a busy belt reads as one ringed structure. ` +
      'The belt turns slowly, its inner part faster than its outer part.',
  },
  {
    id: 'belt-brightness',
    title: 'Brightness and size in the belt',
    text: (s = SCENE, r = RULES) =>
      `An asteroid's brightness is how much it traded over ${ROLLING_WINDOW}, on a logarithmic scale: ${pct(s.alphaMin)} bright with no trading, and fully bright at ${usd(s.brightVolumeUsd)} or more. ` +
      `Its size is the liquidity of its deepest pool: ${s.sizeMin} pixels at ${usd(s.sizeLiquidityMinUsd)} or less, up to ${s.sizeMax} pixels at ${usd(s.sizeLiquidityMaxUsd)} or more. ` +
      `The brightest ${pct(s.glowShare)} of a planet's asteroids also glow. ` +
      `Dust, which traded under ${usd(r.activeVolumeUsd.value)} over ${ROLLING_WINDOW}, is drawn smaller than any asteroid, all at one faint brightness, about as faint as the quietest asteroids.`,
  },
  {
    id: 'gold-pieces',
    title: 'Gold points',
    text: (s = SCENE) =>
      `A gold point in a belt is a memecoin launched less than ${s.freshHours} hours ago. ` +
      'It glows and sits at the outer edge of the belt, so a burst of launches thickens that edge in gold. ' +
      `Once it is ${s.freshHours} hours old it is drawn as the asteroid or dust it is.`,
  },
  {
    id: 'moons',
    title: 'Moons',
    text: (s = SCENE) =>
      'A moon has left the belt and has its own ruled orbit outside it. ' +
      'Orbits go by seniority: the moon that has held the title longest is innermost, so moons do not swap orbits when their volumes change. ' +
      `A planet with more than ${s.moonOrbitFull} moons packs their orbits closer together, so it reaches no further than one with ${s.moonOrbitFull} however many it has; there a moon arriving or leaving shifts the other orbits a little. ` +
      `A moon's size is how much it traded over ${ROLLING_WINDOW}: a radius of ${s.moonRadiusMin} pixels at ${usd(s.moonVolumeMinUsd)} or less, ` +
      `growing on a logarithmic scale up to ${pct(s.moonRadiusShare)} of its planet's radius at ${usd(s.moonVolumeMaxUsd)} or more. ` +
      `Around a small planet, where that share is under ${s.moonRadiusMin} pixels, every moon is drawn at ${s.moonRadiusMin} pixels. ` +
      'Moons further out move more slowly, down to a slowest pace that the outermost moons share. ' +
      'While planets are moving to new places two systems can briefly overlap; then the one that reaches less far is kept whole: the wider one\u2019s orbit lines stop at its edge, and a moon passing through it, or behind any planet, is not drawn until it comes out; selecting a planet shows its orbits whole, and a neighbour\u2019s moons inside its system are not drawn while it is selected. ' +
      "On the wide sky a selected planet covers the part of a moon on the far half of its orbit that passes behind it, and a turn brings the moon out; its asteroids show on top of a moon that passes over them, while its dust stays under the moon. " +
      "On the wide sky a selected planet's moons are named beside them, and a name is left out while it would cover a note, the planet's label or another name; the panel lists every moon. " +
      'With reduced motion turned on moons stand still, so what is hidden stays hidden. ' +
      'While a planet is selected its moons and belt stand still where they were, and when it is closed they move on from there. ' +
      `On the wide sky a drag that starts on one of its moons or belt pieces, inside its outermost orbit, or just past it (by the largest outer moon\u2019s radius and ${s.pickMoonPx} pixels more, or by ${s.pickPiecePx} pixels past the belt\u2019s edge) turns its moons and belt together, sideways only, instead of the sky, though a press there that moves less than ${s.clickPx} pixels is still a click on what is under it; the [ and ] keys turn them ${s.turnKeyDeg} degrees a press; two small gold arrowheads on that orbit, fading slowly in and out every ${s.hintPulseSec} seconds (steady with reduced motion), show it can be turned until it first is. ` +
      `With the arrowheads the words \u201c${HINT_TEXT}\u201d are written below the one at the right-hand end, or below the left-hand one when the planet\u2019s label, a moon, a moon\u2019s name, a note or the memecoin\u2019s card is in the way there; with no room at either they are left out. ` +
      `On the wide sky the wheel, a trackpad pinch and the plus and minus keys zoom in on a selected planet, from the view selecting it gives up to ${s.selectZoomMax} times that and never further out, wherever the view is: ` +
      'after a drag of the sky or an arrow key it keeps how far in it is and zooms where it looks, without turning back to the planet; ' +
      'a small ruled line at the bottom left of the sky marks the two ends and where the view is between them while the planet is selected, and Esc, Close or selecting something else returns to the usual view. ' +
      `On a window at least ${s.sideBySideMinWidth} pixels wide a memecoin's card opens beside its planet's card, to its left, and the view moves the planet left far enough to keep its system ${s.focusClearPx} pixels clear of that card, never nearer than ${s.focusClearPx} pixels to the window's left edge (a system too wide for both is centred between them); once the view is moved by hand, a moon clicked in the sky leaves it where it was put, while a moon chosen from the planet card\u2019s list, or the memecoin\u2019s card closed with Close or Esc, turns it back to the planet. ` +
      'With reduced motion turned on a turn or a zoom still applies, at once.',
  },
  {
    id: 'stars',
    title: 'Stars',
    text: (s = SCENE) =>
      'Every star is a real company with tokens on Solana and no memecoin yet. ' +
      'A star with market data has a warm white core and a glow in the colour of its first issuer. ' +
      `Both grow with its market cap across all chains, on a logarithmic scale, from the smallest at ${bigUsd(s.starCapMinUsd)} or less to the largest at ${bigUsd(s.starCapMaxUsd)} or more. ` +
      'A star that CoinGecko has no market data for is a small grey point with no glow.',
  },
  {
    id: 'constellations',
    title: 'Constellations',
    shownIn: 'constellations',
    text: (s = SCENE) =>
      'A constellation is a hand-made shape of faint gold lines with its name beside it. ' +
      'Each point of it is a real tokenized stock, a star moved there from its own place in the field and drawn with a white core and a gold glow, with or without market data. ' +
      'Which stock sits at which point means nothing: the choice is arbitrary, and it is not a ranking or a recommendation. ' +
      'When a stock at a point is no longer a star, another stock takes its place; with none left, the lines still meet there and no star is drawn. ' +
      'The constellations are hand-made tributes, not data. ' +
      `Hovering one brightens it. On the wide sky, selecting one turns the sky to it and zooms in ${s.constellationZoom} times, names the stock at each point where its ticker has room (one with no free side is left out) and lists them all in the panel. ` +
      'In the sky strip on a small screen, selecting one turns the strip up to it without zooming in, and only the panel names its stocks. ' +
      'Clicking its name selects it, as clicking its lines does, in the sky strip too; on the wide sky, with it selected, clicking a ticker beside one of its points selects that stock, and the constellation stays selected. ' +
      'A constellation may have no lines at all and be a cloud of stars that make a picture together. ' +
      `One with more than ${s.tickerCrowd} stars is a crowd: selected, it shows no tickers beside its stars at first, because no side of a star is free inside it. ` +
      `On the wide sky, while a crowd is selected and no planet is, the wheel, a trackpad pinch and the plus and minus keys zoom in on it, from the view selecting it gives up to ${s.crowdZoomMax} times that and never further out; the small ruled line at the bottom left of the sky marks the two ends and where the view is between them. ` +
      `Once it is zoomed in ${s.crowdTickersFrom} times or more, tickers are placed beside the stars on screen wherever a side is free, and at ${s.crowdZoomMax} times nearly every star has one. ` +
      'Pointing at any star of a crowd shows its ticker, issuer and price, and a selected star inside a crowd has its ticker drawn on a small paper-coloured ground. ' +
      'While a crowd is selected the view tilts up as far as its topmost star, past the limit the rest of the sky keeps, so every star of it can be brought on screen; a click anywhere among its stars selects it, a click on a star selects that stock, and closing a stock\'s card leaves the view where it was and as far in as it was zoomed. ' +
      'With reduced motion turned on its lines stay still.',
  },
  {
    id: 'factories',
    title: 'Launchpads and launches',
    text: (s = SCENE) =>
      'The launchpads below the band, each drawn as a rocket on its pad, are where memecoins are made. ' +
      "When a memecoin launches, a gold point flies from its launchpad to the outer edge of its planet's belt, and a thin gold ring marks where it lands. " +
      'A memecoin from a launchpad not drawn in the sky appears with the ring alone. ' +
      "Clicking a launchpad, or its name on a memecoin's card, in the feed or in the tables, opens its card: how many of its coins are moons and belt asteroids in the sky now, their combined daily volume and liquidity, the planets with most of them and its biggest coins. " +
      'It counts only coins that reference a stock and are in the sky now (not faded, on a planet), not everything the launchpad has ever launched, and it opens only on the live sky, not during a replay. ' +
      `While its card is open, and once its figures have loaded, the planets with its coins stay bright and each carries how many it has in the sky now; every other planet, and every moon and belt body that is not one of its coins, is drawn at ${pct(s.highlightDim)} of its brightness. Nothing moves, and the stars and constellations are drawn as usual. ` +
      `At most ${s.maxFlights} flights are shown at once: in a burst, the rest land with the ring alone. ` +
      'With reduced motion turned on, every launch shows its ring without the flight. ' +
      "Every launch also sends a gold ring out from its planet's dot on the compass as it lands. " +
      `Only launches that arrive while the page is open, and less than ${s.freshHours} hours old, are shown this way; after more than ${span(s.arrivalGapSec)} without news, as when the page was hidden, what arrived meanwhile is not replayed. The feed lists them all.`,
  },
  {
    id: 'not-drawn',
    title: 'What is not drawn',
    text: (s = SCENE, r = RULES) =>
      `Faded memecoins, quiet for more than ${r.fadeAfterDays.value} days, are not drawn. They stay in the tables, and one that trades again returns to its belt. ` +
      'The sky goes all the way round you: the planets behind you, with their memecoins, are still there, a turn away. ' +
      `In the opening view about ${viewAcrossDeg(s.focalRef)} degrees of it show from side to side (more on a very wide window), drawn as a stereographic map: the edges of the view are stretched only a little, so they keep close pace with the middle while the sky turns. ` +
      `While the wide sky turns faster than ${s.calm.fromDegPerSec} degrees a second, by hand or to a selection or a search, its edges fade softly toward the paper, from about ${pct(s.calm.inner)} of the way from the middle to each side, by at most ${pct(s.calm.alpha)}, and clear again once it stops; ` +
      'the sky strip on a small screen does not fade, and with reduced motion turned on nothing does.',
  },
  {
    id: 'keys',
    title: 'The sky by keyboard',
    text: (s = SCENE) =>
      'On the wide sky, with the sky focused, the arrow keys turn it left and right and tilt it up and down, by less when it is zoomed in; in the sky strip on a small screen only the left and right arrow keys turn it, and the up and down keys scroll the page. ' +
      'Page Down and Page Up step through the planets, hottest first: each is selected, its panel opens and the sky turns to it. ' +
      'Past the last planet they reach the launchpads, one at a time, and Enter opens the card of the one in focus; past the last launchpad the steps start again. ' +
      `On the wide sky, with a planet selected, the [ and ] keys turn its moons and belt ${s.turnKeyDeg} degrees a press, and the plus and minus keys zoom in on it and out again, ${s.keyZoomStep} times a press, up to ${s.selectZoomMax} times the view selecting it gives. ` +
      `With a constellation of more than ${s.tickerCrowd} stars selected and no planet, the plus and minus keys zoom in on it and out again the same way, ${s.keyZoomStep} times a press, up to ${s.crowdZoomMax} times. ` +
      'Esc steps back one level at a time: an open memecoin card first, then the selected company, then a selected constellation or launchpad. ' +
      'The / key, typed anywhere outside a text field, moves to the search box. ' +
      "On the wide sky the constellations are buttons on the compass strip; the sky strip has no compass, and a constellation is reached there by its link, or by a tap once the strip has turned up to it. A planet's moons are buttons in its panel, and every star and memecoin is reached through search and the tables.",
  },
  {
    id: 'strip',
    title: 'On a small screen',
    text: (s = SCENE) =>
      'On a narrow window, such as a phone held upright, the sky is a strip above the tables. ' +
      `It opens level, zoomed in ${s.stripZoom} times compared with the wide sky's opening view, and keeps that zoom. ` +
      'Dragging sideways, or the left and right arrow keys, turn it all the way round; you cannot tilt it, and a vertical swipe scrolls the page. ' +
      `A selection, whether a tap, a search, a table row, a link or Page Down and Page Up, turns the strip up or down to it, by at most ${s.tiltLimitDeg} degrees, and stepping back to nothing levels it again. ` +
      `Its text is never drawn smaller than ${s.stripTextMinPx} pixels, so it carries fewer words than the wide sky: a planet's label is its ticker alone (its name when it has no ticker), with no count of bodies and no ${SURGING_WORD} word, though a surging planet keeps its gold halo. ` +
      'A selected planet has no names of issuers or moons around it, and a selected constellation no tickers at its points: the panel under the strip lists them all. ' +
      'The strip has no compass, no scrubber and no hover note, and no arrivals feed over it: the feed is with the tables, below.',
  },
  {
    id: 'replay',
    title: 'Replay',
    shownIn: 'replay',
    text: (_s = SCENE, _r = RULES, p = REPLAY_LEGEND) =>
      `The scrubber in the compass box replays the last ${p.rulerDays} days: one bar per day counts its launches, and the playhead can be dragged, or moved with the arrow keys by ${span(p.keyStepSec)} (with Shift, ${span(p.keyBigStepSec)}). ` +
      `Play runs the whole ruler in ${p.playSec} seconds, or at the slow speed ${span(p.slowRate)} of data a second, to watch a burst of launches. ` +
      "While a replay is on screen the belts, the launches and the moons are as they were; planets keep today's places, sizes and rings, and the panels, cards, tables and feed show today's figures (the feed dims). " +
      `States were recorded ${byThe(p.stepSec)}, so a change shows from the start of its step, and liquidity and volume to within about ${pct(p.moneyShare)}; the replay data is rebuilt every ${span(p.rebuildSec)}. ` +
      "Before the recorder's start only launches were recorded: each memecoin appears at its pool creation time, drawn as it is today, and the ruler hatches that stretch as launches only. " +
      'Dates on the scrubber are in UTC. A link always opens the live sky.',
  },
];
