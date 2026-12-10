import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawCommercial, inkOf, LOOK, tokenAlpha, type Logos } from '../../intro/commercial.js';
import { PALETTE } from '../../src/scene/palette.js';
import { CAPTION_A, CAPTION_B, PADS, TOKEN_LOGO } from '../../intro/pads.js';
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
/** A stand-in for the followed coin's square image. */
const SQUARE = { width: 500, height: 500 } as unknown as CanvasImageSource;
/** The climb, in frames: 13 s to 19 s; the belt, 19 s to 23 s; the reveal from 23 s. */
const CLIMB = { from: 390, to: 569 };
const BELT = { from: 570, to: 689 };
const REVEAL = 690;

/** The gold trace of one frame: its points as drawn (in the belt's own units), or [] when none is drawn. */
function traceAt(frame: number): Array<[number, number]> {
  const r = recorder();
  drawCommercial(r.ctx, T, frame, NONE);
  const from = r.log.indexOf(`strokeStyle=${PALETTE['--gold']}`);
  if (from < 0) return [];
  const pts: Array<[number, number]> = [];
  for (const entry of r.log.slice(from)) {
    if (entry === 'stroke()') break;
    const m = /^(?:moveTo|lineTo)\(([-\d.e]+),([-\d.e]+)\)$/.exec(entry);
    if (m !== null) pts.push([Number(m[1]), Number(m[2])]);
  }
  return pts;
}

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
    for (const frame of [0, 100, 269, 300, 389, 450, 569, 600, 689, 695, 700, 809]) {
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

  it('colour drains through the climb and finishes as it ends: inkOf is 0 until 13 s, rises, and is 1 from 19 s', () => {
    for (const frame of span(0, 390)) expect(inkOf(frame, T)).toBe(0);
    const climb = span(CLIMB.from, CLIMB.to).map((f) => inkOf(f, T));
    for (let i = 1; i < climb.length; i++) expect(climb[i]).toBeGreaterThanOrEqual(climb[i - 1] ?? 0);
    expect(inkOf(480, T)).toBeGreaterThan(0);
    expect(inkOf(480, T)).toBeLessThan(1);
    // Still draining in the climb's last second, done on its last frame.
    expect(inkOf(540, T)).toBeLessThan(0.99);
    expect(inkOf(CLIMB.to, T)).toBeGreaterThan(0.999);
    for (const frame of span(BELT.from, 809)) expect(inkOf(frame, T)).toBe(1);
  });

  it('caption A and caption B show only in the climb; B is readable for at least 3 s; no time-skip words anywhere', () => {
    let bFrames = 0;
    for (const frame of span(0, 809)) {
      const r = recorder();
      drawCommercial(r.ctx, T, frame, NONE);
      const texts = r.texts.map((t) => t.text);
      const sec = frame / 30;
      if (texts.includes(CAPTION_A)) expect(sec >= 13 && sec < 19).toBe(true);
      if (texts.includes(CAPTION_B)) expect(sec >= 13 && sec < 19).toBe(true);
      const b = r.texts.find((t) => t.text === CAPTION_B);
      if (b !== undefined && b.alpha >= 0.6) bFrames += 1;
      for (const text of texts) expect(text).not.toMatch(/September|\u2192/);
    }
    expect(bFrames / 30).toBeGreaterThanOrEqual(3);
    expect(textsAt(450)).toContain(CAPTION_A);
    expect(textsAt(450)).toContain(CAPTION_B);
    expect(textsAt(560)).toContain(CAPTION_B);
  });

  it('caption A is italic and about a fifth smaller than its first cut (40 px)', () => {
    const r = recorder();
    drawCommercial(r.ctx, T, 450, NONE);
    const a = r.texts.find((t) => t.text === CAPTION_A);
    expect(a).toBeDefined();
    expect(a!.font).toMatch(/^italic /);
    const px = Number(/([\d.]+)px/.exec(a!.font)?.[1]);
    expect(px / 40).toBeGreaterThanOrEqual(0.75);
    expect(px / 40).toBeLessThanOrEqual(0.8);
  });

  it("draws the followed coin's image above the rocket early in the climb, see-through, and fades it out before the colour has drained", () => {
    const logos: Logos = new Map([[TOKEN_LOGO, SQUARE]]);
    const tokenImages = (frame: number) => {
      const r = recorder();
      drawCommercial(r.ctx, T, frame, logos);
      return r.images.filter((i) => i.image === SQUARE);
    };
    // From the climb's first frame, one image, a square drawn 1.6 to 2 rocket widths across, at about 0.75.
    for (const frame of [CLIMB.from, 420, 460]) {
      const shown = tokenImages(frame);
      expect(shown, String(frame)).toHaveLength(1);
      const [, , w, h] = shown[0]!.args as [number, number, number, number];
      expect(w).toBeCloseTo(h, 6);
      expect(w / LOOK.rocket.w).toBeGreaterThanOrEqual(1.6);
      expect(w / LOOK.rocket.w).toBeLessThanOrEqual(2);
      expect(shown[0]!.alpha).toBeCloseTo(0.75, 2);
    }
    // Gone by 55 to 65 % of the climb, after a fade of about a second; never outside the climb.
    const end = LOOK.token.fadeEndK;
    expect(end).toBeGreaterThanOrEqual(0.55);
    expect(end).toBeLessThanOrEqual(0.65);
    expect(LOOK.token.fadeSec).toBeGreaterThanOrEqual(0.8);
    expect(LOOK.token.fadeSec).toBeLessThanOrEqual(1.2);
    const endFrame = Math.ceil(CLIMB.from + end * (CLIMB.to + 1 - CLIMB.from));
    for (const frame of span(endFrame, 809, 3)) expect(tokenImages(frame), String(frame)).toHaveLength(0);
    for (const frame of span(0, CLIMB.from - 1, 3)) expect(tokenImages(frame), String(frame)).toHaveLength(0);
    const mid = tokenImages(Math.round(endFrame - 15));
    expect(mid).toHaveLength(1);
    expect(mid[0]!.alpha).toBeGreaterThan(0.05);
    expect(mid[0]!.alpha).toBeLessThan(0.7);
    // The fade is over while the colour is still draining.
    expect(inkOf(endFrame, T)).toBeLessThan(0.9);
    // In seconds: shown from 13 s, fading from 15.6 s, gone at 16.6 s, with the climb 6 s long.
    expect(LOOK.token.fadeEndK * 6).toBeCloseTo(3.6, 6);
    expect(tokenAlpha(-0.1, 6)).toBe(0);
    expect(tokenAlpha(0, 6)).toBeCloseTo(LOOK.token.alpha, 6);
    expect(tokenAlpha(2.6, 6)).toBeCloseTo(LOOK.token.alpha, 6);
    expect(tokenAlpha(LOOK.token.fadeEndK * 6, 6)).toBe(0);
    expect(tokenAlpha(5.9, 6)).toBe(0);
  });

  it("draws nothing in the image's place when it is absent or unusable, and no placeholder", () => {
    for (const logos of [NONE, new Map([[TOKEN_LOGO, BROKEN]]) as Logos]) {
      for (const frame of [CLIMB.from, 420, 460]) {
        const r = recorder();
        drawCommercial(r.ctx, T, frame, logos);
        expect(r.images).toHaveLength(0);
        expect(r.texts.map((t) => t.text).filter((x) => x !== CAPTION_A && x !== CAPTION_B && !PADS.some((p) => p.name === x))).toEqual([]);
      }
    }
  });

  it('the belt follows the rocket: its gold trace grows from the first frames, arcs into the belt and runs round it', () => {
    const lengths = span(BELT.from, BELT.to).map((f) => traceAt(f).length);
    for (const n of lengths) expect(n).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < lengths.length; i++) expect(lengths[i]).toBeGreaterThanOrEqual(lengths[i - 1] ?? 0);
    // From the belt's first frame its head is on screen, so the rocket never drops out at the cut from the climb.
    const B0 = LOOK.belt;
    for (const frame of span(BELT.from, BELT.from + 10)) {
      const [hx, hy] = traceAt(frame).at(-1)!;
      const zoom = B0.zoomFrom + (B0.zoomTo - B0.zoomFrom) * (1 - (1 - (frame - BELT.from) / 30 / 4) ** 3);
      const x = B0.anchor[0] + zoom * hx;
      const y = B0.anchor[1] + zoom * hy;
      expect(x, String(frame)).toBeGreaterThan(20);
      expect(x, String(frame)).toBeLessThan(LOOK.w - 20);
      expect(y, String(frame)).toBeGreaterThan(20);
      expect(y, String(frame)).toBeLessThan(LOOK.h - 20);
    }
    // By LOOK.belt.trace.sec it is drawn whole.
    const whole = traceAt(BELT.from + Math.ceil(LOOK.belt.trace.sec * 30));
    expect(traceAt(BELT.to)).toEqual(whole);
    // Its head ends on the belt's ellipse round the planet, not off in the sky.
    const B = LOOK.belt;
    const tilt = (B.tiltDeg * Math.PI) / 180;
    const [hx, hy] = whole.at(-1)!;
    const x = hx * Math.cos(-tilt) - hy * Math.sin(-tilt);
    const y = hx * Math.sin(-tilt) + hy * Math.cos(-tilt);
    expect((x / B.a) ** 2 + (y / B.b) ** 2).toBeCloseTo(1, 6);
  });

  it('the belt and its hand-over carry no words at all: no time-skip caption, no arrow, nothing in their place', () => {
    for (const frame of span(BELT.from, REVEAL + 20)) {
      const r = recorder();
      drawCommercial(r.ctx, T, frame, new Map([[TOKEN_LOGO, SQUARE]]));
      expect(r.texts, String(frame)).toEqual([]);
      expect(r.images, String(frame)).toEqual([]);
    }
  });

  it('the reveal: the belt carries on briefly under the sky, then plain paper; the title at half of its 4 s', () => {
    expect(LOOK.reveal.titleFromSec).toBe(2);
    expect(LOOK.reveal.titleFadeSec).toBe(0.8);
    expect(LOOK.reveal.handoverSec).toBeGreaterThan(0.2);
    expect(LOOK.reveal.handoverSec).toBeLessThanOrEqual(0.7);
    // Through the hand-over the belt is still moving: its trace drawn, its dashes marching on.
    const into = traceAt(REVEAL + 3);
    expect(into).toEqual(traceAt(BELT.to));
    const a = recorder();
    drawCommercial(a.ctx, T, REVEAL + 3, NONE);
    const b = recorder();
    drawCommercial(b.ctx, T, REVEAL + 4, NONE);
    expect(a.log).not.toEqual(b.log);
    const after = recorder();
    drawCommercial(after.ctx, T, 760, NONE);
    expect(traceAt(760)).toEqual([]);
    expect(a.log.length).toBeGreaterThan(after.log.length * 10);
    expect(after.texts).toHaveLength(0);
  });

  it('is a function of the frame alone: no clock, no chance, no drawing code of the site', () => {
    const source = readFileSync(path.join(WEB, 'intro/commercial.ts'), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\b|performance\.now|requestAnimationFrame/);
    expect(source).not.toMatch(/scene\/render\//);
    // No raw character outside printable ASCII, tab and newline.
    for (const file of ['commercial.ts', 'timeline.ts', 'pads.ts', 'timing.json']) {
      expect(readFileSync(path.join(WEB, 'intro', file), 'utf8'), file).not.toMatch(/SKIP_WORDS|September|skipSec|skipPx/);
      expect(readFileSync(path.join(WEB, 'intro', file), 'utf8')).not.toMatch(/[^\x20-\x7e\n]/);
    }
  });
});
