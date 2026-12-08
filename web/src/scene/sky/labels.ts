// Text the scene draws from the published files, and which planet labels are shown when they would collide.
import { cleanText } from '@solarsystem/shared';
import { shortAddress } from '../../format.js';
import { SCENE } from '../legend.js';

const ELLIPSIS = '\u2026';

/**
 * Untrusted text as a scene label: control, bidi and zero-width characters removed (`cleanText`), then at most `max`
 * characters, the last one an ellipsis when the text was cut. Empty for null and for text with nothing visible in it.
 * Plain text for canvas `fillText` or a React text node, never markup.
 */
export function sceneLabel(text: string | null, max: number = SCENE.labelMaxChars): string {
  const cap = Number.isFinite(max) ? Math.max(1, Math.floor(max)) : SCENE.labelMaxChars;
  // One character over the cap is asked for, to know whether anything was cut.
  const clean = cleanText(text, cap + 1);
  if (clean === null) return '';
  const chars = [...clean];
  if (chars.length <= cap) return clean;
  return chars.slice(0, cap - 1).join('').trimEnd() + ELLIPSIS;
}

/**
 * A planet's label: its ticker in capitals, or its name in capitals when the ticker has nothing visible in it; empty
 * when neither has. Upper-casing can lengthen text (one letter can become two or three), so the capitals are made
 * first and the cap of `sceneLabel` is applied to what will be drawn.
 */
export function planetLabel(ticker: string | null, name: string | null, max: number = SCENE.labelMaxChars): string {
  // Cleaned first, at a few times the cap, so the capitals are made from a short, visible text.
  const capitals = (text: string | null): string => sceneLabel(cleanText(text, 4 * SCENE.labelMaxChars)?.toUpperCase() ?? null, max);
  return capitals(ticker) || capitals(name);
}

/**
 * What the scene calls a memecoin: its name as a scene label, or its shortened address when the data has no name
 * with anything visible in it. Never a made-up name.
 */
export function coinName(name: string | null, mint: string): string {
  return sceneLabel(name) || sceneLabel(shortAddress(mint));
}

/** A text's box on screen: top left corner, width and height in css px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LabelBox extends Box {
  id: string;
  /** The planet's radius: the bigger planet keeps its label. */
  radius: number;
}

const finite = (b: LabelBox): boolean => [b.x, b.y, b.w, b.h, b.radius].every(Number.isFinite);

/** Whether two boxes share any area: boxes that only touch do not overlap. */
export const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The labels to draw. The labels in `always` (the hovered and the selected planet) are all shown. The others are
 * taken biggest planet first (equal radius: by id) and one is hidden when it overlaps a label already shown, so the
 * smaller of two colliding labels gives way, and so does any label that would cover an `always` one. The labels in
 * `first` (an open launchpad's planets, which carry its count) are taken before any other, so a dimmed label gives way
 * to a bright one.
 */
export function visibleLabels(boxes: ReadonlyArray<LabelBox>, always: ReadonlySet<string>, first: Pick<ReadonlySet<string>, 'has'> | null = null): Set<string> {
  const shown: LabelBox[] = [];
  for (const b of boxes) if (always.has(b.id) && finite(b)) shown.push(b);
  const rest = boxes.filter((b) => !always.has(b.id) && finite(b));
  const rank = (b: LabelBox): number => (first !== null && first.has(b.id) ? 0 : 1);
  rest.sort((a, b) => rank(a) - rank(b) || b.radius - a.radius || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const b of rest) if (!shown.some((s) => overlaps(s, b))) shown.push(b);
  return new Set(shown.map((b) => b.id));
}

interface Pt {
  x: number;
  y: number;
}

export interface TickerPlace {
  /** Where the text is drawn, with a middle baseline and this alignment. */
  x: number;
  y: number;
  align: 'left' | 'right' | 'center';
  box: Box;
}

/** Whether a point is inside a box, not on its edge. */
const holds = (b: Box, p: Pt): boolean => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;

/**
 * Whether a segment crosses a box or lies inside it; one that only touches its edge or a corner does not. The part
 * of the segment within the closed box is found by clipping (Liang and Barsky); the segment enters the inside when
 * the middle of that part is inside, as the box is convex.
 */
function crosses(b: Box, p: Pt, q: Pt): boolean {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let t0 = 0;
  let t1 = 1;
  // The four edges, left, right, top and bottom, with nothing allocated: across each, the segment moves out `d` per
  // unit of t and starts `room` inside it.
  for (let e = 0; e < 4; e++) {
    const d = e === 0 ? -dx : e === 1 ? dx : e === 2 ? -dy : dy;
    const room = e === 0 ? p.x - b.x : e === 1 ? b.x + b.w - p.x : e === 2 ? p.y - b.y : b.y + b.h - p.y;
    if (d === 0) {
      if (room < 0) return false;
    } else if (d < 0) t0 = Math.max(t0, room / d);
    else t1 = Math.min(t1, room / d);
  }
  if (t0 > t1) return false;
  const t = (t0 + t1) / 2;
  const x = p.x + dx * t;
  const y = p.y + dy * t;
  return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
}

/**
 * Where each ticker sits beside its star: right, else left, else above, else below; null when no side is free.
 * `items[i]` is a star's screen point and its text width; `points` are every vertex of the constellation in view
 * (the items' own points included); `lines` its line segments in view; `fixed` boxes already taken (the selected
 * star's own label). Items are placed in order. A side is free when its box overlaps no fixed box and no box already
 * placed, holds no point but the star's own, and no line crosses it or lies inside it.
 */
export function placeTickers(
  items: ReadonlyArray<{ x: number; y: number; w: number }>,
  points: ReadonlyArray<Pt>,
  lines: ReadonlyArray<readonly [Pt, Pt]>,
  o: { gap: number; h: number },
  fixed: ReadonlyArray<Box> = [],
): Array<TickerPlace | null> {
  const { gap, h } = o;
  const placed: Box[] = [...fixed];
  const free = (box: Box, own: Pt): boolean =>
    placed.every((b) => !overlaps(b, box)) &&
    points.every((p) => (p.x === own.x && p.y === own.y) || !holds(box, p)) &&
    lines.every(([p, q]) => !crosses(box, p, q));
  return items.map(({ x, y, w }) => {
    if (![x, y, w].every(Number.isFinite)) return null;
    const own = { x, y };
    const sides: TickerPlace[] = [
      { x: x + gap, y, align: 'left', box: { x: x + gap, y: y - h / 2, w, h } },
      { x: x - gap, y, align: 'right', box: { x: x - gap - w, y: y - h / 2, w, h } },
      { x, y: y - gap - h / 2, align: 'center', box: { x: x - w / 2, y: y - gap - h, w, h } },
      { x, y: y + gap + h / 2, align: 'center', box: { x: x - w / 2, y: y + gap, w, h } },
    ];
    const side = sides.find((t) => free(t.box, own)) ?? null;
    if (side !== null) placed.push(side.box);
    return side;
  });
}

export interface MoonNamePlace {
  /** Where the text is drawn, level with the moon's centre, with a middle baseline and this alignment. */
  x: number;
  align: 'left' | 'right';
  box: Box;
}

/**
 * Which side each moon's name sits on this frame: right of the moon, else left; null when it would overlap a
 * fixed box or a name already placed. `x`, `y`, `r` are the moon's disc on screen and `w` its name's width. Moons
 * are placed in order; one whose place, radius or width is not a number is not named.
 */
export function placeMoonNames(
  moons: ReadonlyArray<{ x: number; y: number; r: number; w: number }>,
  fixed: ReadonlyArray<Box>,
  o: { gap: number; h: number },
): Array<MoonNamePlace | null> {
  const { gap, h } = o;
  const placed: Box[] = [...fixed];
  const free = (box: Box): boolean => placed.every((b) => !overlaps(b, box));
  return moons.map(({ x, y, r, w }) => {
    if (![x, y, r, w].every(Number.isFinite)) return null;
    const right: MoonNamePlace = { x: x + r + gap, align: 'left', box: { x: x + r + gap, y: y - h / 2, w, h } };
    const left: MoonNamePlace = { x: x - r - gap, align: 'right', box: { x: x - r - gap - w, y: y - h / 2, w, h } };
    const side = free(right.box) ? right : free(left.box) ? left : null;
    if (side !== null) placed.push(side.box);
    return side;
  });
}
