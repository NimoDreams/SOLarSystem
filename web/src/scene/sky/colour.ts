// A planet's body colour (visual direction 3.3): a muted brand hue from a hand-made file, and a dark companion at
// the same hue and saturation for the band lines. A company not in the file is grey.
import COLOURS from '../../content/planet-colours.json';

/** Body and dark colours of a company without a chosen colour (visual direction 3.3). */
export const GREY = { body: '#9aa0a8', dark: '#4a4f58' } as const;
/** The dark companion's lightness. */
const DARK_LIGHTNESS = 0.25;

const CHOSEN: Readonly<Record<string, string>> = COLOURS;

/** Hue in degrees [0, 360), saturation and lightness in 0..1, of a #rrggbb colour. */
export function hslOf(hex: string): { h: number; s: number; l: number } {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function hexOf(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const byte = (v: number): string => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/** The dark companion of a body colour: the same hue and saturation at 25% lightness. */
export function darkOf(hex: string): string {
  const { h, s } = hslOf(hex);
  return hexOf(h, s, DARK_LIGHTNESS);
}

/** A planet's body colour and its dark companion, from the hand-made file; grey when the company is not in it. */
export function planetColours(companyId: string): { body: string; dark: string } {
  if (!Object.hasOwn(CHOSEN, companyId)) return { ...GREY };
  const body = CHOSEN[companyId]!;
  return { body, dark: darkOf(body) };
}
