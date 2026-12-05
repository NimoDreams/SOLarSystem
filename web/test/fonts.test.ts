import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as fontkit from 'fontkit';
import { describe, expect, it } from 'vitest';
import { read, WEB } from './helpers.js';

const fontsCss = read(path.join(WEB, 'src/theme/fonts.css'));
const tokensCss = read(path.join(WEB, 'src/theme/tokens.css'));
const requireFromWeb = createRequire(path.join(WEB, 'package.json'));

interface FontFace {
  family: string;
  style: string;
  weight: string;
  url: string;
  unicodeRange: string;
}

function fontFaces(css: string): FontFace[] {
  return [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => {
    const body = m[1] ?? '';
    const get = (prop: string): string => {
      const v = new RegExp(`${prop}\\s*:\\s*([^;]+);`).exec(body)?.[1];
      if (v === undefined) throw new Error(`@font-face without ${prop}: ${body}`);
      return v.trim();
    };
    const url = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(get('src'))?.[1];
    if (url === undefined) throw new Error(`@font-face without a url: ${body}`);
    return {
      family: get('font-family').replace(/['"]/g, ''),
      style: get('font-style'),
      weight: get('font-weight'),
      url,
      unicodeRange: get('unicode-range'),
    };
  });
}

/** The first family named by a font custom property in tokens.css. */
function familyOf(property: string): string {
  const v = new RegExp(`${property}\\s*:\\s*([^;]+);`).exec(tokensCss)?.[1];
  if (v === undefined) throw new Error(`tokens.css has no ${property}`);
  return (v.split(',')[0] ?? '').trim().replace(/['"]/g, '');
}

/** Whether a CSS unicode-range covers every code point from `from` to `to`. */
function covers(range: string, from: number, to: number): boolean {
  const spans = range.split(',').map((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, '').split('-');
    const lo = Number.parseInt(a ?? '', 16);
    return [lo, b === undefined ? lo : Number.parseInt(b, 16)] as const;
  });
  for (let cp = from; cp <= to; cp++) if (!spans.some(([lo, hi]) => cp >= lo && cp <= hi)) return false;
  return true;
}

const DIGITS = '0123456789';

/** The single font in a file (fontkit also opens collections). */
function openFont(url: string): fontkit.Font {
  const font = fontkit.openSync(requireFromWeb.resolve(url));
  if (!('availableFeatures' in font)) throw new Error(`${url} is a collection, not a font`);
  return font;
}

/**
 * Lining figures: either the font offers the lnum feature, or it has no old-style
 * figures (no onum) and its default digits stand on the baseline at about cap height.
 * Subset files of Source Serif 4 drop lnum because their default figures already line.
 */
function hasLiningFigures(font: fontkit.Font): boolean {
  if (font.availableFeatures.includes('lnum')) return true;
  if (font.availableFeatures.includes('onum')) return false;
  return [...DIGITS].every((d) => {
    const { minY, maxY } = font.glyphForCodePoint(d.charCodeAt(0)).bbox;
    return minY >= -0.03 * font.unitsPerEm && maxY >= 0.9 * font.capHeight;
  });
}

const faces = fontFaces(fontsCss);
const textFamily = familyOf('--font-text');
const displayFamily = familyOf('--font-display');

describe('fonts', () => {
  it('the text face has tabular and lining figures in every shipped file', () => {
    // Digits live in the latin subset; a latin-ext file has no digit glyphs, so no figure features.
    const files = faces.filter((f) => f.family === textFamily);
    const withDigits = files.filter((f) => covers(f.unicodeRange, 0x30, 0x39));
    expect([...new Set(withDigits.map((f) => `${f.style} ${f.weight}`))].sort()).toEqual([
      'italic 400',
      'italic 700',
      'normal 400',
      'normal 700',
    ]);
    for (const face of withDigits) {
      const font = openFont(face.url);
      expect(font.availableFeatures, face.url).toContain('tnum');
      const advances = font.layout(DIGITS, ['tnum']).positions.map((p) => p.xAdvance);
      expect(new Set(advances).size, `${face.url} tabular advances`).toBe(1);
      expect(hasLiningFigures(font), `${face.url} lining figures`).toBe(true);
    }
    for (const face of files.filter((f) => !withDigits.includes(f))) {
      expect(openFont(face.url).glyphForCodePoint(0x30).id, `${face.url} has no digits`).toBe(0);
    }
  });

  it('the text face ships roman and italic 400 and 700; the display face roman 400 and 700', () => {
    const shipped = (family: string): string[] =>
      [...new Set(faces.filter((f) => f.family === family).map((f) => `${f.style} ${f.weight}`))].sort();
    expect(shipped(textFamily)).toEqual(['italic 400', 'italic 700', 'normal 400', 'normal 700']);
    expect(shipped(displayFamily)).toEqual(['normal 400', 'normal 700']);
  });

  it('every font file is a latin or latin-ext woff2 from an npm package and exists', () => {
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(face.url).toMatch(/^@fontsource\/[a-z0-9-]+\/files\/[a-z0-9-]+-latin(-ext)?-\d{3}-(normal|italic)\.woff2$/);
      expect(existsSync(requireFromWeb.resolve(face.url)), face.url).toBe(true);
    }
  });

  it('no font is loaded from another host', () => {
    for (const css of [fontsCss, tokensCss]) {
      expect(css).not.toMatch(/https?:/i);
      expect(css).not.toMatch(/url\(\s*['"]?\/\//);
      expect(css).not.toMatch(/@import/);
    }
  });
});
