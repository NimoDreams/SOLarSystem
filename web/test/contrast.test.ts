import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Every text colour in tokens.css against the paper meets WCAG AA for body text, 4.5 to 1. A colour that fails is
// never changed here: it is raised to the owner and named in KNOWN_FAILURES, which must stay exact (a listed colour
// that starts passing, or a new failure, breaks the test).
const tokens = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'theme', 'tokens.css'), 'utf8');

/** The colours that fail 4.5 to 1 against the paper today, each reported to the owner. Empty: none fails. */
const KNOWN_FAILURES: ReadonlyArray<string> = [];
const AA_TEXT = 4.5;

/** Every custom property declared in tokens.css, name to raw value. */
const declared = new Map([...tokens.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));

/** A property's value with every var(...) followed to what it names. */
function resolve(name: string, seen: ReadonlyArray<string> = []): string {
  const raw = declared.get(name);
  if (raw === undefined) throw new Error(`${name} is not declared in tokens.css`);
  if (seen.includes(name)) throw new Error(`${name} refers to itself`);
  const ref = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(raw);
  return ref === null ? raw : resolve(ref[1]!, [...seen, name]);
}

/** Red, green and blue 0..255 and alpha 0..1 of a #rgb, #rrggbb, #rrggbbaa, rgb() or rgba() colour. */
function parse(value: string): { rgb: [number, number, number]; alpha: number } {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
  if (hex !== null) {
    const h = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join('') : hex[1]!;
    const n = (i: number): number => parseInt(h.slice(i, i + 2), 16);
    return { rgb: [n(0), n(2), n(4)], alpha: h.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(value);
  if (fn !== null) return { rgb: [Number(fn[1]), Number(fn[2]), Number(fn[3])], alpha: fn[4] === undefined ? 1 : Number(fn[4]) };
  throw new Error(`not a colour this test reads: ${value}`);
}

/** WCAG relative luminance of an opaque colour. */
function luminance([r, g, b]: readonly [number, number, number]): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The WCAG contrast ratio of a colour against an opaque background; a translucent colour is laid on it first. */
function contrast(fg: string, bg: string): number {
  const back = parse(bg);
  if (back.alpha !== 1) throw new Error(`the background ${bg} is not opaque`);
  const front = parse(fg);
  const over = front.rgb.map((c, i) => c * front.alpha + back.rgb[i]! * (1 - front.alpha)) as [number, number, number];
  const [a, b] = [luminance(over), luminance(back.rgb)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const PAPER = resolve('--paper');
const ISSUERS = [...declared.keys()].filter((k) => k.startsWith('--issuer-'));
const TEXT_COLOURS = ['--ink', '--gold', '--up', '--down', '--fresh-arrival', '--asteroid', ...ISSUERS];

describe('contrast against the paper', () => {
  it('reads the paper and every named colour from tokens.css, the issuers included', () => {
    expect(parse(PAPER).alpha).toBe(1);
    expect(ISSUERS.length).toBeGreaterThanOrEqual(7);
    for (const name of TEXT_COLOURS) expect(() => parse(resolve(name)), name).not.toThrow();
  });

  it('the WCAG ratio is the known one for black on white and for a colour on itself', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrast('#0f1a2b', '#0f1a2b')).toBe(1);
  });

  it.each(TEXT_COLOURS.filter((n) => !KNOWN_FAILURES.includes(n)))('%s meets 4.5 to 1 against the paper', (name) => {
    expect(contrast(resolve(name), PAPER)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('every colour listed as failing is a named colour and still fails, so the list stays exact', () => {
    for (const name of KNOWN_FAILURES) {
      expect(TEXT_COLOURS, name).toContain(name);
      expect(contrast(resolve(name), PAPER), name).toBeLessThan(AA_TEXT);
    }
  });
});
