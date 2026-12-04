// C0 and C1 controls (tab and newline are handled first), bidi controls, zero-width characters,
// line and paragraph separators, and the byte order mark.
const INVISIBLE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u2028\u2029]/g;

/**
 * Makes untrusted API text safe to publish as plain text: removes control, bidi and
 * zero-width characters and lone surrogates, collapses spaces, trims, and caps the length
 * by code point. Returns null when nothing is left. It does not escape markup; consumers
 * must render the result as text, never as HTML.
 */
export function publishText(s: unknown, max = 80): string | null {
  if (typeof s !== 'string') return null;
  const cleaned = s
    .replace(/[\t\n\r]+/g, ' ')
    .replace(INVISIBLE, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  if (cleaned === '') return null;
  return [...cleaned].slice(0, max).join('').trim() || null;
}
