import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { PALETTE } from '../../src/scene/palette.js';
import { createOverlay, textPx, type OverlayScene } from '../../src/scene/render/overlay.js';
import type { Camera, Hit, Selection, SkyConstellation, Viewport } from '../../src/scene/types.js';
import { constellation, model, moon, pieces, planet, star } from './sky-fixtures.js';

const VP: Viewport = { w: 1600, h: 900, scale: 1 };
const CAM: Camera = { az: 10, tilt: 20, zoom: 1 };
const NONE: Selection = { planet: null, coin: null, star: null, constellation: null, hover: null };

/** Three vertices (two seated stars, one empty) and two lines, in front of CAM. */
const solana = constellation('solana', { az: 10, el: 23 }, [{ az: -4, el: 3 }, { az: 4, el: -3 }, { az: 0, el: 0 }], [[0, 1], [1, 2]], ['a', 'b', null]);

/** A 2D context that records strokes (with the alpha, colour and glow they were made with) and the text drawn. */
function recorder() {
  const strokes: Array<{ alpha: number; colour: string; blur: number; width: number }> = [];
  const texts: Array<{ text: string; x: number; y: number; alpha: number; colour: string; font: string }> = [];
  const state = { globalAlpha: 1, strokeStyle: '', fillStyle: '', shadowBlur: 0, shadowColor: '', lineWidth: 1, font: '' };
  const saved: Array<typeof state> = [];
  const ctx = new Proxy(state as Record<string, unknown>, {
    get(target, key) {
      if (key === 'save') return () => saved.push({ ...state });
      if (key === 'restore') return () => Object.assign(state, saved.pop());
      if (key === 'stroke') return () => strokes.push({ alpha: state.globalAlpha, colour: state.strokeStyle, blur: state.shadowBlur, width: state.lineWidth });
      if (key === 'fillText') return (text: string, x: number, y: number) => texts.push({ text, x, y, alpha: state.globalAlpha, colour: state.fillStyle, font: state.font });
      if (key === 'measureText') return (text: string) => ({ width: 7 * text.length });
      if (key in target) return target[key as string];
      return () => undefined;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, strokes, texts, gold: () => strokes.filter((s) => s.colour === PALETTE['--gold']) };
}

function scene(c: SkyConstellation[], o: { selection?: Partial<Selection>; timeSec?: number; cam?: Camera; fonts?: boolean } = {}): OverlayScene {
  const m = model([], [star('a', c[0]?.vertices[0]?.dir ?? { az: 0, el: 0 }), star('b', c[0]?.vertices[1]?.dir ?? { az: 0, el: 0 })], c);
  return {
    model: m,
    placed: { x: new Float32Array(0), y: new Float32Array(0), px: new Float32Array(0), k: new Float32Array(0), seen: new Uint8Array(0) },
    cam: o.cam ?? CAM,
    vp: VP,
    selection: { ...NONE, ...o.selection },
    timeSec: o.timeSec ?? 0,
    fonts: o.fonts ?? true,
    changed: true,
  };
}

const hover: Hit = { kind: 'constellation', id: 'solana' };

describe('the overlay draws constellations (visual direction 5.7)', () => {
  it('strokes one gold line per visible line, 1 px times the viewport scale', () => {
    const r = recorder();
    createOverlay().draw(r.ctx, scene([solana]));
    expect(r.gold()).toHaveLength(2);
    expect(r.gold().every((s) => s.width === 1)).toBe(true);
    const half = recorder();
    createOverlay().draw(half.ctx, { ...scene([solana]), vp: { w: 800, h: 450, scale: 0.5 } });
    expect(half.gold().every((s) => s.width === 0.5)).toBe(true);
  });

  it('draws no line with an end behind the viewer', () => {
    // One end 150 degrees round from the centre: behind a camera facing the other end.
    const wide = constellation('solana', { az: 10, el: 0 }, [{ az: 0, el: 0 }, { az: 150, el: 0 }, { az: 5, el: 0 }], [[0, 1], [0, 2]], [null, null, null]);
    const r = recorder();
    createOverlay().draw(r.ctx, scene([wide], { cam: { az: 0, tilt: 0, zoom: 1 } }));
    expect(r.gold()).toHaveLength(1);
  });

  it('breathes between the two rest alphas at rest, and holds the higher under reduced motion', () => {
    const quarter = SCENE.lineBreatheSec / 4;
    const peak = recorder();
    createOverlay().draw(peak.ctx, scene([solana], { timeSec: quarter }));
    expect(peak.gold()[0]!.alpha).toBeCloseTo(SCENE.lineRestMax, 6);
    const trough = recorder();
    createOverlay().draw(trough.ctx, scene([solana], { timeSec: 3 * quarter }));
    expect(trough.gold()[0]!.alpha).toBeCloseTo(SCENE.lineRestMin, 6);
    expect(peak.gold()[0]!.blur).toBe(0);
    for (const t of [0, quarter, 3 * quarter]) {
      const still = recorder();
      createOverlay({ reducedMotion: true }).draw(still.ctx, scene([solana], { timeSec: t }));
      expect(still.gold()[0]!.alpha).toBe(SCENE.lineRestMax);
    }
  });

  it('eases a hovered constellation up to lineHover with a gold glow over lineEaseSec, and at once under reduced motion', () => {
    const o = createOverlay();
    o.draw(recorder().ctx, scene([solana], { timeSec: 0 }));
    const half = recorder();
    o.draw(half.ctx, scene([solana], { timeSec: SCENE.lineEaseSec / 2, selection: { hover } }));
    const a = half.gold()[0]!.alpha;
    expect(a).toBeGreaterThan(SCENE.lineRestMax);
    expect(a).toBeLessThan(SCENE.lineHover);
    const full = recorder();
    o.draw(full.ctx, scene([solana], { timeSec: SCENE.lineEaseSec * 1.5, selection: { hover } }));
    expect(full.gold()[0]!.alpha).toBeCloseTo(SCENE.lineHover, 6);
    expect(full.gold()[0]!.blur).toBe(6);

    const still = createOverlay({ reducedMotion: true });
    still.draw(recorder().ctx, scene([solana]));
    const at = recorder();
    still.draw(at.ctx, scene([solana], { selection: { constellation: 'solana' } }));
    expect(at.gold()[0]!.alpha).toBe(SCENE.lineHover);
  });

  it('writes the name once, in the italic display face, at nameRest at rest and in full when lit', () => {
    const rest = recorder();
    createOverlay({ reducedMotion: true }).draw(rest.ctx, scene([solana]));
    const names = rest.texts.filter((t) => t.text === 'Solana');
    expect(names).toHaveLength(1);
    expect(names[0]!.alpha).toBe(SCENE.nameRest);
    expect(names[0]!.colour).toBe(PALETTE['--gold']);
    expect(names[0]!.font).toMatch(/^italic .*Bodoni Moda/);
    const on = recorder();
    createOverlay({ reducedMotion: true }).draw(on.ctx, scene([solana], { selection: { hover } }));
    expect(on.texts.filter((t) => t.text === 'Solana').map((t) => t.alpha)).toEqual([1]);
  });

  it('labels each seated vertex with its ticker only when the constellation is selected', () => {
    const rest = recorder();
    createOverlay().draw(rest.ctx, scene([solana], { selection: { hover } }));
    expect(rest.texts.map((t) => t.text)).toEqual(['Solana']);
    const chosen = recorder();
    createOverlay().draw(chosen.ctx, scene([solana], { selection: { constellation: 'solana' } }));
    expect(chosen.texts.map((t) => t.text).sort()).toEqual(['A', 'B', 'Solana']);
    // The selected member star's ticker is its own label's, drawn once.
    const member = recorder();
    createOverlay().draw(member.ctx, scene([solana], { selection: { constellation: 'solana', star: 'a' } }));
    expect(member.texts.filter((t) => t.text === 'A')).toHaveLength(1);
  });

  it('writes no text before the faces have loaded', () => {
    const r = recorder();
    createOverlay().draw(r.ctx, scene([solana], { fonts: false, selection: { constellation: 'solana' } }));
    expect(r.texts).toEqual([]);
    expect(r.gold()).toHaveLength(2);
  });

  it('puts the name past the end of every vertex ticker when selected, the ticker of the vertex level with the centre included', () => {
    // A vertex level with the centre and furthest right, as BMNR is in the Solana shape, with a long ticker.
    const level = constellation('solana', { az: 10, el: 23 }, [{ az: -4, el: 3 }, { az: 4, el: 0 }, { az: 0, el: -3 }], [[0, 1], [1, 2]], ['a', 'longticker', null]);
    const rest = recorder();
    createOverlay().draw(rest.ctx, scene([level]));
    const chosen = recorder();
    createOverlay().draw(chosen.ctx, scene([level], { selection: { constellation: 'solana' } }));
    const ticker = chosen.texts.find((t) => t.text === 'LONGTICKER')!;
    const name = chosen.texts.find((t) => t.text === 'Solana')!;
    expect(Math.abs(name.y - ticker.y)).toBeLessThan(1);
    expect(name.x).toBeGreaterThan(ticker.x + 7 * 'LONGTICKER'.length);
    // At rest no ticker is drawn and the name sits just past the shape.
    expect(rest.texts.find((t) => t.text === 'Solana')!.x).toBeLessThan(ticker.x);
    // The selected member's own label is where its ticker would be: the name clears it too.
    const member = recorder();
    createOverlay().draw(member.ctx, scene([level], { selection: { constellation: 'solana', star: 'longticker' } }));
    expect(member.texts.find((t) => t.text === 'Solana')!.x).toBe(name.x);
  });
});


describe('the overlay in the strip (call 10): text never smaller than SCENE.stripTextMinPx', () => {
  it('textPx floors a size at the minimum, and leaves a larger one or no minimum alone', () => {
    expect(textPx(4.2, SCENE.stripTextMinPx)).toBe(SCENE.stripTextMinPx);
    expect(textPx(16, SCENE.stripTextMinPx)).toBe(16);
    expect(textPx(4.2, 0)).toBe(4.2);
    expect(SCENE.stripTextMinPx).toBeGreaterThanOrEqual(10);
  });

  /** A phone's strip: 375 x 308 css px, its scale about 0.23; a planet with a moon, a factory and a star, all selected. */
  function phoneScene(): OverlayScene {
    const vp: Viewport = { w: 375, h: 308, scale: 375 / 1600 };
    const p = planet('mcd', { az: 10, el: 20 }, 14, { bodies: 348, moons: [moon('m1', 2.95, 0, { name: 'Moonish' })], pieces: pieces([{ mint: 'p1', t: 0.5, phase: 0 }]) });
    const m = { ...model([p], [star('a', solana.vertices[0]!.dir), star('b', solana.vertices[1]!.dir)], [solana]), factories: [{ dex: 'pump-fun', name: 'pump.fun', dir: { az: 14, el: 18 } }] };
    return {
      model: m,
      placed: { x: Float32Array.of(187), y: Float32Array.of(154), px: Float32Array.of(vp.scale), k: Float32Array.of(1), seen: Uint8Array.of(1) },
      cam: { az: 10, tilt: 20, zoom: SCENE.stripZoom },
      vp,
      selection: { ...NONE, planet: 'mcd', star: 'a', constellation: 'solana' },
      timeSec: 0,
      fonts: true,
      changed: true,
    };
  }
  const sizeOf = (font: string): number => Number(/([\d.]+)px/.exec(font)?.[1] ?? NaN);

  it('wide, the same scene draws text under the floor, the "N bodies" line, every callout and every vertex ticker', () => {
    const r = recorder();
    createOverlay().draw(r.ctx, phoneScene());
    expect(Math.min(...r.texts.map((t) => sizeOf(t.font)))).toBeLessThan(SCENE.stripTextMinPx);
    const drawn = r.texts.map((t) => t.text);
    expect(drawn.some((t) => t.includes('bodies'))).toBe(true);
    for (const want of ['MCD', 'Moonish', 'xStocks', 'new arrivals', 'oldest', 'Solana', 'B', 'A', 'pump.fun']) expect(drawn, want).toContain(want);
  });

  it('compact: every text is at least the floor; a selected planet keeps its name but draws no callouts, a selected constellation its name but no vertex tickers', () => {
    const r = recorder();
    createOverlay({ reducedMotion: false, compact: true }).draw(r.ctx, phoneScene());
    const drawn = r.texts.map((t) => t.text);
    // The planet's name, the constellation's name, the selected star's own ticker, the factory.
    for (const want of ['MCD', 'Solana', 'A', 'pump.fun']) expect(drawn, want).toContain(want);
    for (const t of r.texts) expect(sizeOf(t.font), t.text).toBeGreaterThanOrEqual(SCENE.stripTextMinPx);
    expect(drawn.some((t) => t.includes('bodies'))).toBe(false);
    // No issuer, moon-name or belt notes (the panel lists them), and no vertex ticker of the constellation.
    for (const gone of ['Moonish', 'xStocks', 'new arrivals', 'oldest', 'B']) expect(drawn, gone).not.toContain(gone);
  });

  it('compact changes no stroke of a selected planet or constellation: only text is left out', () => {
    const wide = recorder();
    createOverlay().draw(wide.ctx, phoneScene());
    const strip = recorder();
    createOverlay({ reducedMotion: false, compact: true }).draw(strip.ctx, phoneScene());
    // The constellation's gold lines (drawn lit, under full alpha) are drawn the same; the gold leader line of the
    // "new arrivals" note goes with its note.
    const lines = (r: ReturnType<typeof recorder>) => r.gold().filter((x) => x.alpha < 1);
    expect(lines(wide).length).toBeGreaterThan(0);
    expect(lines(strip)).toEqual(lines(wide));
  });
});
