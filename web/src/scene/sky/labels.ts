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

interface LabelBox {
  id: string;
  /** Top left corner, width and height in css px. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The planet's radius: the bigger planet keeps its label. */
  radius: number;
}

const finite = (b: LabelBox): boolean => [b.x, b.y, b.w, b.h, b.radius].every(Number.isFinite);

const overlaps = (a: LabelBox, b: LabelBox): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The labels to draw. The labels in `always` (the hovered and the selected planet) are all shown. The others are
 * taken biggest planet first (equal radius: by id) and one is hidden when it overlaps a label already shown, so the
 * smaller of two colliding labels gives way, and so does any label that would cover an `always` one.
 */
export function visibleLabels(boxes: ReadonlyArray<LabelBox>, always: ReadonlySet<string>): Set<string> {
  const shown: LabelBox[] = [];
  for (const b of boxes) if (always.has(b.id) && finite(b)) shown.push(b);
  const rest = boxes.filter((b) => !always.has(b.id) && finite(b));
  rest.sort((a, b) => b.radius - a.radius || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const b of rest) if (!shown.some((s) => overlaps(s, b))) shown.push(b);
  return new Set(shown.map((b) => b.id));
}
