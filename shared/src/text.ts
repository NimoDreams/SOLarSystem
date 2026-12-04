const cp = String.fromCodePoint;

// Built from code points so this file holds no raw invisible character.
// C0 and C1 controls (tab and newline are handled first), soft hyphen, Arabic letter mark,
// Mongolian vowel separator, zero-width and bidi controls, line and paragraph separators,
// word joiner and invisible operators, bidi isolates, interlinear annotation marks,
// the byte order mark, and the tag characters.
const INVISIBLE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x2028, 0x2029],
  [0x202a, 0x202e],
  [0x2060, 0x2069],
  [0xfeff, 0xfeff],
  [0xfff9, 0xfffb],
  [0xe0000, 0xe007f],
];
const hex = (n: number): string => n.toString(16).padStart(6, '0');
const INVISIBLE = new RegExp(
  `[${INVISIBLE_RANGES.map(([a, b]) => `${cp(0x5c)}u{${hex(a)}}-${cp(0x5c)}u{${hex(b)}}`).join('')}]`,
  'gu',
);
// A surrogate that is not half of a pair. With the u flag a real pair is one code point
// and is never matched; a lone half is.
const LONE_SURROGATE = new RegExp(`[${cp(0x5c)}u{00d800}-${cp(0x5c)}u{00dfff}]`, 'gu');

/**
 * Makes untrusted API text safe to publish as plain text: removes lone surrogates, then
 * control, bidi, zero-width and tag characters, collapses spaces, trims, and caps the length
 * by code point. Returns null when nothing is left. It does not escape markup; consumers
 * must render the result as text, never as HTML.
 */
export function cleanText(s: unknown, max = 80): string | null {
  if (typeof s !== 'string') return null;
  // Work is bounded first: no real name needs more than a few times the cap, and a
  // code point is at most 2 code units. A cut may split a pair; the surrogate pass below removes the half.
  const bounded = s.length > max * 4 ? s.slice(0, max * 4) : s;
  const cleaned = bounded
    .replace(LONE_SURROGATE, '')
    .replace(/[\t\n\r]+/g, ' ')
    .replace(INVISIBLE, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  if (cleaned === '') return null;
  return [...cleaned].slice(0, max).join('').trim() || null;
}
