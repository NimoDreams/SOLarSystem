import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawCommercial, inkOf, type Logos } from '../../intro/commercial.js';
import { CAPTION_A, CAPTION_B, PADS, SKIP_WORDS } from '../../intro/pads.js';
import { parseTimeline } from '../../intro/timeline.js';
import timing from '../../intro/timing.json';
import { WEB } from '../helpers.js';
import { recorder } from './recorder.js';

const T = parseTimeline(timing);
const NONE: Logos = new Map();
/** A stand-in logo, twice as wide as it is tall. */
const WIDE = { width: 200, height: 100 } as unknown as CanvasImageSource;
/** A stand-in logo with no size: not a usable image. */
const BROKEN = { width: 0, height: 0 } as unknown as CanvasImageSource;

/** The texts drawn for one frame. */
function textsAt(frame: number, logos: Logos = NONE): string[] {
  const r = recorder();
  drawCommercial(r.ctx, T, frame, logos);
  return r.texts.map((t) => t.text);
}

/** Every frame of a span, stepping by `step`. */
const span = (from: number, to: number, step = 1): number[] => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('the intro commercial', () => {
  it('draws a pad name in lettering when its logo is absent and the logo, unscaled in shape, when present', () => {
    // Frame 30 is pump.fun's, frame 280 the columns: all four pads on screen.
    expect(textsAt(30)).toContain('pump.fun');
    const withLogo = recorder();
    drawCommercial(withLogo.ctx, T, 30, new Map([['pump-fun', WIDE]]));
    expect(withLogo.texts.map((t) => t.text)).not.toContain('pump.fun');
    expect(withLogo.images.length).toBeGreaterThan(0);
    for (const img of withLogo.images) {
      expect(img.image).toBe(WIDE);
      expect(img.args).toHaveLength(4);
      const [, , w, h] = img.args as [number, number, number, number];
      expect(w / h).toBeCloseTo(2, 6);
    }
    for (const name of PADS.map((p) => p.name)) expect(textsAt(280)).toContain(name);
    const some = recorder();
    drawCommercial(some.ctx, T, 280, new Map([['raydium', WIDE]]));
    expect(some.texts.map((t) => t.text)).not.toContain('Raydium');
    expect(some.texts.map((t) => t.text)).toContain('Meteora');
  });

  it('a logo with no size is not drawn and the name is lettered instead', () => {
    const r = recorder();
    drawCommercial(r.ctx, T, 30, new Map([['pump-fun', BROKEN]]));
    expect(r.images).toHaveLength(0);
    expect(r.texts.map((t) => t.text)).toContain('pump.fun');
  });

  it('shows the four pads in order through the first shot', () => {
    expect([30, 90, 150, 250].map((f) => PADS.find((p) => textsAt(f).includes(p.name))?.dex)).toEqual(['pump-fun', 'stonkfun', 'meteora-dbc', 'raydium']);
  });

  it('the columns shot draws four rockets with no token name and no number', () => {
    for (const frame of span(270, 389)) {
      for (const text of textsAt(frame)) {
        expect(text).not.toMatch(/\d/);
        expect(PADS.map((p) => p.name)).toContain(text);
      }
    }
  });

  it('no figure appears on screen but the launch date in caption A', () => {
    for (const frame of span(0, 809, 3)) {
      for (const text of textsAt(frame)) if (text !== CAPTION_A) expect(text).not.toMatch(/\d/);
    }
  });

  it('the same frame drawn twice issues the same calls', () => {
    for (const frame of [0, 100, 269, 300, 389, 450, 569, 600, 700, 809]) {
      const a = recorder();
      const b = recorder();
      drawCommercial(a.ctx, T, frame, NONE);
      drawCommercial(b.ctx, T, 300, NONE);
      const c = recorder();
      drawCommercial(c.ctx, T, frame, NONE);
      expect(a.log.length).toBeGreaterThan(0);
      expect(c.log).toEqual(a.log);
    }
  });

  it('colour drains through the climb: inkOf is 0 until 13 s, rises, and is 1 from 19 s', () => {
    for (const frame of span(0, 390)) expect(inkOf(frame, T)).toBe(0);
    const climb = span(390, 569).map((f) => inkOf(f, T));
    for (let i = 1; i < climb.length; i++) expect(climb[i]).toBeGreaterThanOrEqual(climb[i - 1] ?? 0);
    expect(inkOf(480, T)).toBeGreaterThan(0);
    expect(inkOf(480, T)).toBeLessThan(1);
    for (const frame of span(570, 809)) expect(inkOf(frame, T)).toBe(1);
  });

  it('caption A shows only in climb; caption B from 13 s to 23 s; the skip words only in belt', () => {
    for (const frame of span(0, 809, 2)) {
      const texts = textsAt(frame);
      const sec = frame / 30;
      if (texts.includes(CAPTION_A)) expect(sec >= 13 && sec < 19).toBe(true);
      if (texts.includes(CAPTION_B)) expect(sec >= 13 && sec < 23).toBe(true);
      if (texts.includes(SKIP_WORDS)) expect(sec >= 19 && sec < 23).toBe(true);
    }
    expect(textsAt(450)).toContain(CAPTION_A);
    expect(textsAt(450)).toContain(CAPTION_B);
    expect(textsAt(640)).toContain(CAPTION_B);
    expect(textsAt(670)).toContain(SKIP_WORDS);
    expect(textsAt(600)).not.toContain(SKIP_WORDS);
  });

  it('is a function of the frame alone: no clock, no chance, no drawing code of the site', () => {
    const source = readFileSync(path.join(WEB, 'intro/commercial.ts'), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\b|performance\.now|requestAnimationFrame/);
    expect(source).not.toMatch(/scene\/render\//);
    // No raw character outside printable ASCII, tab and newline.
    for (const file of ['commercial.ts', 'timeline.ts', 'pads.ts', 'timing.json']) {
      expect(readFileSync(path.join(WEB, 'intro', file), 'utf8')).not.toMatch(/[^\x20-\x7e\n]/);
    }
  });
});
