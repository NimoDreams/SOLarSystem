// The colours of theme/tokens.css (visual direction section 3) as strings, for drawing on canvases, which cannot
// read CSS custom properties cheaply. Keyed by the custom property's name; a test reads tokens.css and fails on
// any difference, so a colour is changed in tokens.css and here together.
export const PALETTE = {
  '--paper': '#0f1a2b',
  '--paper-mottle-light': '#1c2c46',
  '--paper-mottle-dark': '#0a1220',
  '--panel': 'rgba(20, 33, 54, 0.94)',
  '--ink': '#e9dfc6',
  '--gold': '#d0a95c',
  '--gold-glow': '#e8b860',
  '--fresh-arrival': '#f3cf86',
  '--gold-wash': 'rgba(208, 169, 92, 0.3)',
  '--asteroid': '#dfe6f2',
  '--dust': 'rgba(150, 165, 190, 0.32)',
  '--asteroid-glow': '#cfdcf2',
  '--shadow-hatching': 'rgba(6, 11, 22, 0.85)',
  '--star-core': '#fff8e8',
  '--star-unlit': '#7d8798',
  '--moon-dark': '#172640',
  '--up': '#9fcaa0',
  '--down': '#dc8c80',
  '--focus': '#ffffff',
  '--link-tile': '#000000',
  '--ink-70': 'rgba(233, 223, 198, 0.7)',
  '--ink-60': 'rgba(233, 223, 198, 0.6)',
  '--ink-55': 'rgba(233, 223, 198, 0.55)',
  '--ink-35': 'rgba(233, 223, 198, 0.35)',
  '--ink-18': 'rgba(233, 223, 198, 0.18)',
  '--ink-07': 'rgba(233, 223, 198, 0.07)',
  '--vignette': 'rgba(0, 0, 0, 0.4)',
  '--issuer-xstocks': '#7fc0ae',
  '--issuer-ondo': '#8fa8e6',
  '--issuer-backpack': '#d9736a',
  '--issuer-4': '#b892d6',
  '--issuer-5': '#9bbf6c',
  '--issuer-6': '#d98fb0',
  '--issuer-unknown': '#9aa0a8',
} as const;

export type PaletteName = keyof typeof PALETTE;

/** The colour of a palette property by name, as `issuerColour` gives it; grey for a name the palette lacks. */
export function paletteColour(name: string): string {
  return Object.hasOwn(PALETTE, name) ? PALETTE[name as PaletteName] : PALETTE['--issuer-unknown'];
}

/** The type of tokens.css that the scene draws with (visual direction section 4), under the same test as the colours. */
export const TYPE = {
  '--font-display': "'Bodoni Moda', serif",
  '--font-text': "'Source Serif 4', serif",
  '--size-planet-label': 16,
  '--size-planet-label-small': 12,
  '--size-sub-label': 11.5,
} as const;

/**
 * Red, green and blue of a palette colour, each 0..1, as the canvas would paint them (no colour-space change).
 * The colour is #rrggbb, or rgb()/rgba() as the stylesheet writes it, whose opacity is left out.
 */
export function rgb01(colour: string): [number, number, number] {
  const parts = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(colour);
  if (parts !== null) return [Number(parts[1]) / 255, Number(parts[2]) / 255, Number(parts[3]) / 255];
  const n = Number.parseInt(colour.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** A palette colour at an opacity of its own, as a canvas fill or stroke style. */
export function withAlpha(colour: string, alpha: number): string {
  const [r, g, b] = rgb01(colour);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
}

/** Ink at an opacity: the colour of every ruled line and label in the scene. */
export const ink = (alpha: number): string => withAlpha(PALETTE['--ink'], alpha);
