import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HINT_TEXT, SCENE } from '../../src/scene/legend.js';
import { ink, PALETTE, TYPE } from '../../src/scene/palette.js';
import { globeExtent } from '../../src/scene/render/globe.js';
import { createOverlay, highlightCountText, ORBIT_STYLE, textPx, VEIL, type OverlayScene } from '../../src/scene/render/overlay.js';
import { piecePosition } from '../../src/scene/sky/belt.js';
import { moonBehindGlobe, moonPosition } from '../../src/scene/sky/moons.js';
import { insideEdge, systemEdge } from '../../src/scene/sky/reach.js';
import type { Box } from '../../src/scene/sky/labels.js';
import { strokeLaunchpad } from '../../src/scene/sky/launchpadIcon.js';
import { factoryDirs } from '../../src/scene/sky/layout.js';
import { project } from '../../src/scene/sky/project.js';
import type { Camera, Highlight, Hit, NameTarget, Selection, SkyConstellation, SkyPlanet, Viewport } from '../../src/scene/types.js';
import { constellation, model, moon, pieces, planet, star } from './sky-fixtures.js';

// The launchpads are drawn by the real strokeLaunchpad, watched.
vi.mock('../../src/scene/sky/launchpadIcon.js', async (actual) => {
  const m = await actual<typeof import('../../src/scene/sky/launchpadIcon.js')>();
  return { ...m, strokeLaunchpad: vi.fn(m.strokeLaunchpad) };
});

const VP: Viewport = { w: 1600, h: 900, scale: 1 };
const CAM: Camera = { az: 10, tilt: 20, zoom: 1 };
const NONE: Selection = { planet: null, coin: null, star: null, constellation: null, launchpad: null, hover: null };

/** Three vertices (two seated stars, one empty) and two lines, in front of CAM. */
const solana = constellation('solana', { az: 10, el: 23 }, [{ az: -4, el: 3 }, { az: 4, el: -3 }, { az: 0, el: 0 }], [[0, 1], [1, 2]], ['a', 'b', null]);

/** A fill that clears the overlay (destination-out). */
const isClear = (o: Op | undefined): boolean => o?.op === 'fill' && o.composite === 'destination-out';
/** Whether a canvas colour is fully opaque: a hex colour with no alpha, or an rgb() or rgba() with alpha 1. */
const opaque = (c: string): boolean => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c) || /^rgb\(/.test(c) || /^rgba\(.*,\s*1\)$/.test(c);

type Op =
  | { op: 'ellipse'; x: number; y: number; a: number; b: number; tilt: number }
  | { op: 'arc'; x: number; y: number; r: number }
  | { op: 'fill'; composite: string; alpha: number; colour: string }
  | { op: 'stroke'; alpha: number };

/**
 * A 2D context that records strokes (with the alpha, colour and glow they were made with) and the text drawn, and in
 * `ops`, in call order, every ellipse, arc, fill and stroke (with the composite and alpha at the call, and a fill's
 * colour), and in `rects`
 * every strokeRect (with the colour and width it was made with). Each text carries the alignment and baseline it was
 * drawn with. `calls` lists every fillText and strokeText in order, with the colour each was made in. A text is 7 px a
 * character wide; with `perPx`, 7 px a character at the sub-label size and in proportion at any other font size. Its
 * colours start as a real canvas's do (opaque black) and, like a real canvas's, are kept from one draw to the next.
 */
function recorder(o: { perPx?: boolean } = {}) {
  const strokes: Array<{ alpha: number; colour: string; blur: number; width: number }> = [];
  const texts: Array<{ text: string; x: number; y: number; alpha: number; colour: string; font: string; align: string; baseline: string }> = [];
  const calls: Array<{ kind: 'fill' | 'stroke'; text: string; colour: string }> = [];
  const ops: Op[] = [];
  const rects: Array<{ colour: string; width: number }> = [];
  const lines: Array<[number, number]> = [];
  /** Each stroked path: the points its moveTo and lineTo calls passed through since its beginPath, with its colour and width. */
  const paths: Array<{ colour: string; width: number; points: Array<[number, number]> }> = [];
  let path: Array<[number, number]> = [];
  const state = { globalAlpha: 1, globalCompositeOperation: 'source-over', strokeStyle: '#000000', fillStyle: '#000000', shadowBlur: 0, shadowColor: '', lineWidth: 1, font: '', textAlign: 'start', textBaseline: 'alphabetic' };
  const saved: Array<typeof state> = [];
  const ctx = new Proxy(state as Record<string, unknown>, {
    get(target, key) {
      if (key === 'save') return () => saved.push({ ...state });
      if (key === 'restore') return () => Object.assign(state, saved.pop());
      if (key === 'ellipse') return (x: number, y: number, a: number, b: number, tilt: number) => ops.push({ op: 'ellipse', x, y, a, b, tilt });
      if (key === 'arc') return (x: number, y: number, r: number) => ops.push({ op: 'arc', x, y, r });
      if (key === 'fill') return () => ops.push({ op: 'fill', composite: state.globalCompositeOperation, alpha: state.globalAlpha, colour: state.fillStyle });
      if (key === 'stroke')
        return () => {
          ops.push({ op: 'stroke', alpha: state.globalAlpha });
          paths.push({ colour: state.strokeStyle, width: state.lineWidth, points: path });
          strokes.push({ alpha: state.globalAlpha, colour: state.strokeStyle, blur: state.shadowBlur, width: state.lineWidth });
        };
      if (key === 'beginPath') return () => void (path = []);
      if (key === 'moveTo' || key === 'lineTo')
        return (x: number, y: number) => {
          lines.push([x, y]);
          path.push([x, y]);
        };
      if (key === 'strokeRect') return () => rects.push({ colour: state.strokeStyle, width: state.lineWidth });
      if (key === 'fillText')
        return (text: string, x: number, y: number) => {
          texts.push({ text, x, y, alpha: state.globalAlpha, colour: state.fillStyle, font: state.font, align: state.textAlign, baseline: state.textBaseline });
          calls.push({ kind: 'fill', text, colour: state.fillStyle });
        };
      if (key === 'strokeText') return (text: string) => calls.push({ kind: 'stroke', text, colour: state.strokeStyle });
      if (key === 'measureText') return (text: string) => ({ width: 7 * text.length * (o.perPx === true ? sizeOf(state.font) / TYPE['--size-sub-label'] : 1) });
      if (key in target) return target[key as string];
      return () => undefined;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, strokes, texts, calls, ops, rects, lines, paths, gold: () => strokes.filter((s) => s.colour === PALETTE['--gold']) };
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
    turnHint: false,
  };
}

const hover: Hit = { kind: 'constellation', id: 'solana' };
/** The px size of a canvas font. */
const sizeOf = (font: string): number => Number(/([\d.]+)px/.exec(font)?.[1] ?? NaN);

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

  describe('a crowd: a constellation of more than tickerCrowd vertices', () => {
    // A grid of 60 stars half a degree apart, with no lines.
    const offsets = Array.from({ length: 60 }, (_, k) => ({ az: ((k % 10) - 4.5) * 0.5, el: (Math.floor(k / 10) - 2.5) * 0.5 }));
    const crowd = constellation('crowd', { az: 10, el: 23 }, offsets, [], offsets.map((_, k) => `s${k}`));
    const tickers = (texts: Array<{ text: string }>): string[] => texts.map((t) => t.text).filter((t) => /^S\d+$/.test(t));
    const at = (zoom: number): Camera => ({ az: crowd.centre.az, tilt: crowd.centre.el, zoom });

    it('selected at the view selecting it gives, draws its name and no ticker', () => {
      expect(crowd.vertices.length).toBeGreaterThan(SCENE.tickerCrowd);
      const r = recorder();
      createOverlay().draw(r.ctx, scene([crowd], { selection: { constellation: 'crowd' }, cam: at(SCENE.constellationZoom) }));
      expect(tickers(r.texts)).toEqual([]);
      expect(r.texts.map((t) => t.text)).toContain('Crowd');
    });

    it('zoomed in crowdTickersFrom times or more, places tickers beside the stars on screen, each once', () => {
      const under = recorder();
      createOverlay().draw(under.ctx, scene([crowd], { selection: { constellation: 'crowd' }, cam: at(SCENE.constellationZoom * SCENE.crowdTickersFrom * 0.99) }));
      expect(tickers(under.texts)).toEqual([]);
      const far = recorder();
      createOverlay().draw(far.ctx, scene([crowd], { selection: { constellation: 'crowd' }, cam: at(SCENE.constellationZoom * SCENE.crowdZoomMax) }));
      const drawn = tickers(far.texts);
      expect(drawn.length).toBeGreaterThan(20);
      expect(new Set(drawn).size).toBe(drawn.length);
      // Not selected, it has none however far in the view is.
      const rest = recorder();
      createOverlay().draw(rest.ctx, scene([crowd], { cam: at(SCENE.constellationZoom * SCENE.crowdZoomMax) }));
      expect(tickers(rest.texts)).toEqual([]);
    });

    it('leaves out the stars that are off the screen', () => {
      // Far in and turned to one corner of the grid: the stars of the far corner are off the screen.
      const cam: Camera = { az: crowd.vertices[0]!.dir.az, tilt: crowd.vertices[0]!.dir.el, zoom: 60 };
      const r = recorder();
      createOverlay().draw(r.ctx, scene([crowd], { selection: { constellation: 'crowd' }, cam }));
      const drawn = tickers(r.texts);
      expect(drawn).toContain('S0');
      expect(drawn).not.toContain('S59');
    });
  });

  it('writes the selected star\u2019s ticker in capitals, as the constellation\u2019s tickers are', () => {
    // The published files carry symbols in lower case ("nee"): the selected star's own label must not show that.
    const sc = scene([solana], { selection: { constellation: 'solana', star: 'a' } });
    const a = sc.model.stars.find((x) => x.id === 'a');
    if (a === undefined) throw new Error('fixture: star a');
    (a as { ticker: string }).ticker = 'nee';
    const r = recorder();
    createOverlay().draw(r.ctx, sc);
    expect(r.texts.map((t) => t.text)).toContain('NEE');
    expect(r.texts.map((t) => t.text)).not.toContain('nee');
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

  // The ticker gap is (STAR_RING + 6) reference px; the recorder measures 7 px a character.
  const GAP = 15;
  const at = (c: SkyConstellation, i: number) => project(c.vertices[i]!.dir, CAM, VP)!;

  it('a selected constellation\u2019s ticker moves off a line that runs right from its star', () => {
    const pair = constellation('solana', { az: 10, el: 23 }, [{ az: -3, el: 0 }, { az: 3, el: 0 }], [[0, 1]], ['a', 'b']);
    const r = recorder();
    createOverlay().draw(r.ctx, scene([pair], { selection: { constellation: 'solana' } }));
    const a = r.texts.find((t) => t.text === 'A')!;
    const b = r.texts.find((t) => t.text === 'B')!;
    const p0 = at(pair, 0);
    const p1 = at(pair, 1);
    expect(a.align).toBe('right');
    expect(a.x).toBeLessThan(p0.x);
    expect(a.x).toBeCloseTo(p0.x - GAP, 5);
    expect(a.y).toBeCloseTo(p0.y, 5);
    // Nothing runs right from the last vertex: its ticker stays on the right.
    expect(b.align).toBe('left');
    expect(b.x).toBeCloseTo(p1.x + GAP, 5);
  });

  it('a ticker with no free side is not drawn, and the name still sits past the right-most ticker drawn', () => {
    // Vertex 0 has lines right, left, up and down; vertex 1, at the right end, is free on its right.
    const cross = constellation(
      'solana',
      { az: 10, el: 23 },
      [{ az: 0, el: 0 }, { az: 4, el: 0 }, { az: -4, el: 0 }, { az: 0, el: 3 }, { az: 0, el: -3 }],
      [[0, 1], [0, 2], [0, 3], [0, 4]],
      ['a', 'b', null, null, null],
    );
    const r = recorder();
    createOverlay().draw(r.ctx, scene([cross], { selection: { constellation: 'solana' } }));
    expect(r.texts.map((t) => t.text).sort()).toEqual(['B', 'Solana']);
    const b = r.texts.find((t) => t.text === 'B')!;
    expect(b.align).toBe('left');
    expect(b.x).toBeCloseTo(at(cross, 1).x + GAP, 5);
    expect(r.texts.find((t) => t.text === 'Solana')!.x).toBeGreaterThan(b.x + 7 * 'B'.length);
    // Its lines are all drawn: hiding a ticker hides nothing else.
    expect(r.gold()).toHaveLength(4);
  });

  it('a member star\u2019s own label is taken: no ticker is placed over it', () => {
    // Vertex 1 sits just right of vertex 0: with 'a' selected, B's ticker on its right is clear of lines and stars,
    // but A's own label (drawn right of A) reaches past B, so B's ticker is placed elsewhere.
    const pair = constellation('solana', { az: 10, el: 23 }, [{ az: 0, el: 0 }, { az: 0.4, el: 0 }], [], ['a', 'b']);
    const p0 = at(pair, 0);
    const p1 = at(pair, 1);
    expect(p1.x - p0.x).toBeGreaterThan(5);
    expect(p1.x - p0.x).toBeLessThan(GAP);
    const r = recorder();
    createOverlay().draw(r.ctx, scene([pair], { selection: { constellation: 'solana', star: 'a' } }));
    const own = r.texts.filter((t) => t.text === 'A');
    expect(own).toHaveLength(1);
    // A ticker's box is a line of text tall: its size times SCENE.tickerLine.
    expect(SCENE.tickerLine).toBe(1.2);
    const h = Number(/([\d.]+)px/.exec(own[0]!.font)![1]) * SCENE.tickerLine;
    const label = { x: own[0]!.x, y: own[0]!.y - h / 2, w: 7, h };
    expect(label.x).toBeCloseTo(p0.x + GAP, 5);
    const b = r.texts.find((t) => t.text === 'B')!;
    const left = b.align === 'right' ? b.x - 7 : b.align === 'center' ? b.x - 3.5 : b.x;
    const box = { x: left, y: b.y - h / 2, w: 7, h };
    const overlap = box.x < label.x + label.w && label.x < box.x + box.w && box.y < label.y + label.h && label.y < box.y + box.h;
    expect(overlap).toBe(false);
    expect(b.align).not.toBe('left');
  });

  it('a selected constellation with no star seated draws only its name, past the right-most vertex', () => {
    const empty = constellation('solana', { az: 10, el: 23 }, [{ az: -4, el: 3 }, { az: 4, el: -3 }, { az: 0, el: 0 }], [[0, 1], [1, 2]], [null, null, null]);
    const r = recorder();
    expect(() => createOverlay().draw(r.ctx, scene([empty], { selection: { constellation: 'solana' } }))).not.toThrow();
    expect(r.texts.map((t) => t.text)).toEqual(['Solana']);
    const rightMost = Math.max(...[0, 1, 2].map((i) => at(empty, i).x));
    expect(r.texts[0]!.x).toBeGreaterThan(rightMost);
    expect(r.gold()).toHaveLength(2);
  });

  it('a vertex behind the viewer blocks nothing and places nothing', () => {
    // Vertex 1 is behind the viewer; the line from vertex 0 toward it is not drawn and does not move A's ticker.
    const behind = constellation('solana', { az: 10, el: 23 }, [{ az: 0, el: 0 }, { az: 150, el: 0 }, { az: -4, el: 0 }], [[0, 1], [2, 0]], ['a', 'b', null]);
    expect(project(behind.vertices[1]!.dir, CAM, VP)).toBeNull();
    const r = recorder();
    expect(() => createOverlay().draw(r.ctx, scene([behind], { selection: { constellation: 'solana' } }))).not.toThrow();
    expect(r.texts.map((t) => t.text).sort()).toEqual(['A', 'Solana']);
    const a = r.texts.find((t) => t.text === 'A')!;
    expect(a.align).toBe('left');
    expect(a.x).toBeCloseTo(at(behind, 0).x + GAP, 5);
    expect(r.texts.find((t) => t.text === 'Solana')!.x).toBeGreaterThan(a.x + 7 * 'A'.length);
    expect(r.gold()).toHaveLength(1);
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
      turnHint: false,
    };
  }

  it('wide, the same scene draws text under the floor, the "N bodies" line, every callout and every vertex ticker', () => {
    const r = recorder();
    createOverlay().draw(r.ctx, phoneScene());
    expect(Math.min(...r.texts.map((t) => sizeOf(t.font)))).toBeLessThan(SCENE.stripTextMinPx);
    const drawn = r.texts.map((t) => t.text);
    expect(drawn.some((t) => t.includes('bodies'))).toBe(true);
    for (const want of ['MCD', 'Moonish', 'Issued by xStocks', 'new arrivals', 'oldest', 'Solana', 'B', 'A', 'pump.fun']) expect(drawn, want).toContain(want);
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
    for (const gone of ['Moonish', 'Issued by xStocks', 'new arrivals', 'oldest', 'B']) expect(drawn, gone).not.toContain(gone);
  });

  it('wide draws the double frame: two strokeRect calls in ink-35', () => {
    const r = recorder();
    createOverlay().draw(r.ctx, phoneScene());
    expect(r.rects).toHaveLength(2);
    expect(r.rects.every((x) => x.colour === PALETTE['--ink-35'])).toBe(true);
    // The outer line is the heavier, as visual direction 5.1 rules it.
    expect(r.rects[0]!.width).toBeGreaterThan(r.rects[1]!.width);
  });

  it('compact draws no frame of its own: the strip\u2019s border is the frame', () => {
    const r = recorder();
    createOverlay({ reducedMotion: false, compact: true }).draw(r.ctx, phoneScene());
    expect(r.rects).toHaveLength(0);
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

describe('moon orbits pass behind every planet (polish design, goals 1 and 2)', () => {
  /** A big planet with three moons and a small one with one moon, both seen, at 1 css px per reference px. */
  const big = planet('big', { az: 10, el: 20 }, 30, { moons: [moon('b1', 2.95, 0), moon('b2', 3.43, 1), moon('b3', 3.91, 2)] });
  const small = planet('small', { az: 12, el: 21 }, 10, { moons: [moon('s1', 2.95, 0.5)] });
  const BIG = { x: 800, y: 450 };

  /**
   * The scene in the model's order (smallest first): `smallAt` places the small planet, `seen` is [small, big], and
   * `smallPx` and `smallK` are the small planet's css px per reference px and glide size (1 when not given); with
   * `smallBare` the small planet has no moon, so no system edge of its own: only its globe clears and hides.
   */
  function pair(o: { selected?: string; smallAt?: { x: number; y: number }; seen?: [number, number]; smallPx?: number; smallK?: number; smallBare?: boolean } = {}): OverlayScene {
    const at = o.smallAt ?? { x: 900, y: 400 };
    const m = model([big, o.smallBare === true ? { ...small, moons: [] } : small]);
    expect(m.planets.map((p) => p.id)).toEqual(['small', 'big']);
    return {
      model: m,
      placed: {
        x: Float32Array.of(at.x, BIG.x),
        y: Float32Array.of(at.y, BIG.y),
        px: Float32Array.of(o.smallPx ?? 1, 1),
        k: Float32Array.of(o.smallK ?? 1, 1),
        seen: Uint8Array.from(o.seen ?? [1, 1]),
      },
      cam: { ...CAM, zoom: 1 },
      vp: VP,
      selection: { ...NONE, planet: o.selected ?? null },
      timeSec: 0,
      fonts: false,
      changed: true,
      turnHint: false,
    };
  }
  function run(sc: OverlayScene): Op[] {
    const r = recorder();
    createOverlay().draw(r.ctx, sc);
    return r.ops;
  }
  /** The globe disc cleared at each destination-out fill traced with an arc, in order; a system edge's (an ellipse) is left out. */
  function clears(ops: Op[]): Array<{ x: number; y: number; r: number; at: number }> {
    const out: Array<{ x: number; y: number; r: number; at: number }> = [];
    ops.forEach((o, i) => {
      if (!isClear(o)) return;
      const path = ops.slice(0, i).findLast((q) => q.op === 'arc' || q.op === 'ellipse');
      if (path === undefined) throw new Error('a clear with no path');
      if (path.op === 'arc') out.push({ x: path.x, y: path.y, r: path.r, at: i });
    });
    return out;
  }
  /** The orbit lines traced at `c`, by index: its ellipses that are not a cleared system edge. */
  const ellipsesOf = (ops: Op[], c: { x: number; y: number }): number[] =>
    ops.flatMap((o, i) => (o.op === 'ellipse' && o.x === c.x && o.y === c.y && !isClear(ops[i + 1]!) ? [i] : []));
  /** The alpha of the first stroke at or after index `i`. */
  const strokeAfter = (ops: Op[], i: number): number => {
    const s = ops.slice(i).find((o) => o.op === 'stroke');
    if (s === undefined || s.op !== 'stroke') throw new Error('no stroke');
    return s.alpha;
  };

  it('draws every orbit line before any globe is cleared when nothing is selected', () => {
    const ops = run(pair());
    const lines = [...ellipsesOf(ops, BIG), ...ellipsesOf(ops, { x: 900, y: 400 })];
    const lastEllipse = Math.max(...lines);
    const firstClear = clears(ops)[0]!.at;
    expect(lines).toHaveLength(4);
    expect(lastEllipse).toBeGreaterThanOrEqual(0);
    expect(firstClear).toBeGreaterThanOrEqual(0);
    expect(lastEllipse).toBeLessThan(firstClear);
  });

  it('clears a disc of the globe extent plus SCENE.orbitClear for each seen planet', () => {
    expect(SCENE.orbitClear).toBe(3);
    const c = clears(run(pair()));
    expect(c.map((q) => q.r)).toEqual([globeExtent(small) + SCENE.orbitClear, globeExtent(big) + SCENE.orbitClear]);
    expect(c.map((q) => [q.x, q.y])).toEqual([[900, 400], [BIG.x, BIG.y]]);
  });

  it('draws the selected planet\u2019s orbits after its neighbours are cleared, at full alpha', () => {
    const ops = run(pair({ selected: 'big' }));
    const c = clears(ops);
    const smallClear = c.find((q) => q.x === 900 && q.y === 400)!;
    expect(smallClear).toBeDefined();
    const mine = ellipsesOf(ops, BIG);
    expect(mine).toHaveLength(3);
    for (const i of mine) expect(i).toBeGreaterThan(smallClear.at);
    expect(strokeAfter(ops, mine.at(-1)!)).toBe(1);
    // Then its own globe is cleared again, over its own lines; and among its moons, its globe's own disc, which covers
    // the moons on the far half (close-up round, 5).
    const after = c.filter((q) => q.at > mine.at(-1)!);
    expect(after.map((q) => [q.x, q.y, q.r])).toEqual([
      [BIG.x, BIG.y, globeExtent(big) + SCENE.orbitClear],
      [BIG.x, BIG.y, big.place.radius],
    ]);
  });

  it('draws a neighbour\u2019s orbits veiled and before the clears when another planet is selected', () => {
    const ops = run(pair({ selected: 'big' }));
    const theirs = ellipsesOf(ops, { x: 900, y: 400 });
    expect(theirs).toHaveLength(1);
    expect(theirs[0]!).toBeLessThan(clears(ops)[0]!.at);
    expect(strokeAfter(ops, theirs[0]!)).toBeCloseTo(1 - VEIL, 6);
    // And the other way round: the big planet veiled and first when the small one is selected.
    const other = run(pair({ selected: 'small' }));
    const bigs = ellipsesOf(other, BIG);
    expect(bigs).toHaveLength(3);
    expect(bigs.at(-1)!).toBeLessThan(clears(other)[0]!.at);
    expect(strokeAfter(other, bigs.at(-1)!)).toBeCloseTo(1 - VEIL, 6);
  });

  it('a planet that is not seen clears nothing', () => {
    const ops = run(pair({ seen: [1, 0] }));
    const c = clears(ops);
    expect(c).toHaveLength(1);
    expect(c[0]!.r).toBe(globeExtent(small) + SCENE.orbitClear);
    // Nor are its orbits drawn.
    expect(ellipsesOf(ops, BIG)).toEqual([]);
  });

  it('does not draw a moon whose centre is inside another planet\u2019s cleared disc, unless its planet is selected', () => {
    const at = moonPosition(big.belt, big.moons[0]!, 0);
    const m = { x: BIG.x + at.x * big.place.radius, y: BIG.y + at.y * big.place.radius };
    // The small planet a little off the moon, so its own clear is not traced at the moon's centre.
    const smallAt = { x: m.x + 4, y: m.y };
    expect(4).toBeLessThan(globeExtent(small) + SCENE.orbitClear);
    const arcsAtMoon = (ops: Op[]): number => ops.filter((o) => o.op === 'arc' && Math.abs(o.x - m.x) < 1e-6 && Math.abs(o.y - m.y) < 1e-6).length;
    expect(arcsAtMoon(run(pair({ smallAt })))).toBe(0);
    expect(arcsAtMoon(run(pair({ smallAt, selected: 'small' })))).toBe(0);
    expect(arcsAtMoon(run(pair({ smallAt, selected: 'big' })))).toBeGreaterThan(0);
    // Away from the small planet the same moon is drawn.
    expect(arcsAtMoon(run(pair()))).toBeGreaterThan(0);
    // A planet that is not seen hides nothing.
    expect(arcsAtMoon(run(pair({ smallAt, seen: [0, 1] })))).toBeGreaterThan(0);
  });

  it('a gliding planet clears, and hides a neighbour\u2019s moon, at the size it has reached: px times k', () => {
    const at = moonPosition(big.belt, big.moons[0]!, 0);
    const m = { x: BIG.x + at.x * big.place.radius, y: BIG.y + at.y * big.place.radius };
    const unscaled = globeExtent(small) + SCENE.orbitClear;
    const r = unscaled * 2 * 1.5;
    // The small planet at 2 css px per reference px, drawn mid-glide at 1.5 times that size (k). With no moon of its
    // own it has no system edge, which would hide the moon too: this is the globe's clearing alone.
    const glide = (dx: number): OverlayScene => pair({ smallAt: { x: m.x + dx, y: m.y }, smallPx: 2, smallK: 1.5, smallBare: true });
    const smallClears = (ops: Op[], dx: number): number[] => clears(ops).filter((q) => q.x === Math.fround(m.x + dx)).map((q) => q.r);
    expect(smallClears(run(glide(r - 0.5)), r - 0.5)).toEqual([r]);
    const arcsAtMoon = (ops: Op[]): number => ops.filter((o) => o.op === 'arc' && Math.abs(o.x - m.x) < 1e-3 && Math.abs(o.y - m.y) < 1e-3).length;
    // Its moon is inside the scaled disc but outside the disc at px alone, and at k alone: hidden only by the scaled one.
    expect(r - 0.5).toBeGreaterThan(unscaled * 2);
    expect(arcsAtMoon(run(glide(r - 0.5)))).toBe(0);
    // Just outside the scaled disc the moon is drawn.
    expect(arcsAtMoon(run(glide(r + 0.5)))).toBeGreaterThan(0);
  });
});

describe('a selected planet\u2019s moon names keep off its notes and label (polish design, goal 5)', () => {
  const MOONS = ['Phobos', 'Deimos', 'Callisto'];
  /** The one ink note that names the planet's two issuers. */
  const ISSUERS = ['Issued by xStocks and Backed'];
  /** A selected planet with a belt, two named issuers and three named moons, at 1 css px per reference px. */
  const full = planet('sel', { az: 10, el: 20 }, 30, {
    bodies: 12,
    rings: [{ colour: PALETTE['--ink'], issuer: ISSUERS[0]!, radius: 35, width: 2.56 }],
    pieces: pieces([
      { mint: 'p1', t: 0.2, phase: 0 },
      { mint: 'p2', t: 0.9, phase: 2 },
    ]),
    moons: [
      moon('m1', 2.95, 0, { name: MOONS[0]!, speed: 0.12, radius: 6 }),
      moon('m2', 3.43, 2.1, { name: MOONS[1]!, speed: 0.1, radius: 5 }),
      moon('m3', 3.91, 4.2, { name: MOONS[2]!, speed: 0.08, radius: 4 }),
    ],
  });
  /** One with no belt, no named issuer and no moons. */
  const bare = planet('bare', { az: 10, el: 20 }, 30, { rings: [{ colour: PALETTE['--ink'], issuer: '', radius: 35, width: 2 }] });

  function sky(p: typeof full, timeSec: number): OverlayScene {
    return {
      model: model([p]),
      placed: { x: Float32Array.of(800), y: Float32Array.of(450), px: Float32Array.of(1), k: Float32Array.of(1), seen: Uint8Array.of(1) },
      cam: { ...CAM, zoom: 1 },
      vp: VP,
      selection: { ...NONE, planet: p.id },
      timeSec,
      fonts: true,
      changed: true,
      turnHint: false,
    };
  }
  type Text = ReturnType<typeof recorder>['texts'][number];
  /** A text's box: 7 px a character at the sub-label size and in proportion, the font's px size high, placed by its alignment and baseline. */
  function boxOf(t: Text): Box {
    const h = sizeOf(t.font);
    const w = (7 * t.text.length * h) / TYPE['--size-sub-label'];
    const x = t.align === 'right' ? t.x - w : t.align === 'center' ? t.x - w / 2 : t.x;
    const y = t.baseline === 'middle' ? t.y - h / 2 : t.baseline === 'top' ? t.y : Number.NaN;
    return { x, y, w, h };
  }
  const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const TIMES = Array.from({ length: 61 }, (_, i) => i * 10);
  function sweep(): Array<{ t: number; texts: Text[] }> {
    const ov = createOverlay();
    return TIMES.map((t) => {
      const r = recorder({ perPx: true });
      ov.draw(r.ctx, sky(full, t));
      return { t, texts: r.texts };
    });
  }

  it('no moon name overlaps "new arrivals", "oldest", an issuer note or the planet\u2019s label, at every timeSec from 0 to 600 in steps of 10', () => {
    const fixedTexts = ['new arrivals', 'oldest', ...ISSUERS, 'SEL', '12 bodies'];
    for (const { t, texts } of sweep()) {
      // Every fixed text is drawn, every frame.
      for (const want of fixedTexts) expect(texts.filter((x) => x.text === want), `${want} at ${t}`).toHaveLength(1);
      for (const x of texts) expect(Number.isFinite(boxOf(x).y), `${x.text} at ${t}`).toBe(true);
      const fixed = texts.filter((x) => fixedTexts.includes(x.text)).map(boxOf);
      const names = texts.filter((x) => MOONS.includes(x.text));
      for (const n of names) for (const f of fixed) expect(overlap(boxOf(n), f), `${n.text} at ${t}`).toBe(false);
      // And no two moon names overlap each other.
      for (let i = 0; i < names.length; i++)
        for (let j = i + 1; j < names.length; j++) expect(overlap(boxOf(names[i]!), boxOf(names[j]!)), `${names[i]!.text} and ${names[j]!.text} at ${t}`).toBe(false);
      // Each name at most once, beside its own moon: right of it aligned left, else left of it aligned right.
      for (const n of names) {
        expect(names.filter((x) => x.text === n.text)).toHaveLength(1);
        const m = full.moons[MOONS.indexOf(n.text)]!;
        const at = moonPosition(full.belt, m, t);
        const mx = 800 + at.x * 30;
        expect(n.y).toBeCloseTo(450 + at.y * 30, 4);
        expect(n.x).toBeCloseTo(n.align === 'left' ? mx + m.radius + 5 : mx - m.radius - 5, 4);
        expect(['left', 'right']).toContain(n.align);
      }
    }
  });

  it('names the issuers in one note in ink, and draws nothing in an issuer\u2019s colour', () => {
    const issuerColours = new Set<string>(Object.entries(PALETTE).filter(([k]) => k.startsWith('--issuer-')).map(([, v]) => v));
    const r = recorder({ perPx: true });
    createOverlay().draw(r.ctx, sky(full, 0));
    const notes = r.texts.filter((t) => t.text.startsWith('Issued by'));
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toMatch(/^Issued by .+ and .+$/);
    expect(notes[0]!.colour).toBe(PALETTE['--ink']);
    for (const t of r.texts) expect(issuerColours.has(t.colour), t.text).toBe(false);
    for (const c of r.calls) expect(issuerColours.has(c.colour), c.text).toBe(false);
    for (const s of r.strokes) expect(issuerColours.has(s.colour)).toBe(false);
  });

  it('strokes the issuer note’s leader at the notes’ thin width, after the belt notes’ halo text (final review of the close-up round)', () => {
    const r = recorder({ perPx: true });
    createOverlay().draw(r.ctx, sky(full, 0));
    const issuer = r.texts.find((t) => t.text === ISSUERS[0])!;
    // The issuer leader: up from the ring, then right to its note's row.
    const leader = r.paths.filter(
      ({ points: p }) => p.length === 3 && p[0]![0] === p[1]![0] && p[1]![1] === issuer.y && p[2]![1] === issuer.y && p[2]![0] > p[1]![0],
    );
    expect(leader).toHaveLength(1);
    // The belt notes' leaders, drawn by `note`, set the thin width; their halo text, drawn before the issuer leader, sets a wider one.
    const oldest = r.texts.find((t) => t.text === 'oldest')!;
    const beltLeader = r.paths.find(({ points: p }) => p.length === 3 && p[2]![1] === oldest.y)!;
    expect(beltLeader.width).toBeLessThan(1);
    expect(leader[0]!.width).toBe(beltLeader.width);
    expect(r.calls.some((c) => c.kind === 'stroke' && c.text === 'oldest')).toBe(true);
  });

  it('every moon is named at some moment in that span', () => {
    const named = new Set<string>();
    const sides = new Set<string>();
    let hiddenOnce = false;
    for (const { texts } of sweep()) {
      const names = texts.filter((x) => MOONS.includes(x.text));
      for (const n of names) {
        named.add(n.text);
        sides.add(n.align);
      }
      if (names.length < MOONS.length) hiddenOnce = true;
    }
    expect([...named].sort()).toEqual([...MOONS].sort());
    // The fixture does exercise the rule: names go to both sides, and some frame leaves a name out.
    expect([...sides].sort()).toEqual(['left', 'right']);
    expect(hiddenOnce).toBe(true);
  });

  it('the selected planet\u2019s ticker and "N bodies" line are drawn with the paper halo', () => {
    const r = recorder({ perPx: true });
    createOverlay().draw(r.ctx, sky(full, 0));
    for (const text of ['SEL', '12 bodies']) {
      const fills = r.calls.flatMap((c, i) => (c.kind === 'fill' && c.text === text ? [i] : []));
      expect(fills, text).toHaveLength(1);
      expect(r.calls[fills[0]! - 1], text).toEqual({ kind: 'stroke', text, colour: PALETTE['--paper'] });
    }
  });

  it('a selected planet with no belt, no named issuer and no moons draws its label and nothing else', () => {
    const r = recorder({ perPx: true });
    expect(() => createOverlay().draw(r.ctx, sky(bare, 0))).not.toThrow();
    expect(r.texts.map((t) => t.text)).toEqual(['BARE', '0 bodies']);
    expect(r.calls.filter((c) => c.kind === 'stroke').map((c) => c.text)).toEqual(['BARE', '0 bodies']);
  });

  it('a selected planet with moons but no belt and no named issuer keeps every moon name off its label, and draws no note', () => {
    // The fixed boxes are the label alone: drawNotes returns none.
    const lone = planet('lone', { az: 10, el: 20 }, 30, {
      bodies: 3,
      rings: [{ colour: PALETTE['--ink'], issuer: '', radius: 35, width: 2 }],
      moons: full.moons,
    });
    const label = ['LONE', '3 bodies'];
    const ov = createOverlay();
    const named = new Set<string>();
    for (const t of TIMES) {
      const r = recorder({ perPx: true });
      expect(() => ov.draw(r.ctx, sky(lone, t)), `at ${t}`).not.toThrow();
      const drawn = r.texts.map((x) => x.text);
      for (const want of label) expect(drawn.filter((x) => x === want), `${want} at ${t}`).toHaveLength(1);
      // No note: only the label and moon names are written.
      for (const x of drawn) expect([...label, ...MOONS], `${x} at ${t}`).toContain(x);
      const fixed = r.texts.filter((x) => label.includes(x.text)).map(boxOf);
      for (const n of r.texts.filter((x) => MOONS.includes(x.text))) {
        named.add(n.text);
        for (const f of fixed) expect(overlap(boxOf(n), f), `${n.text} at ${t}`).toBe(false);
      }
    }
    expect([...named].sort()).toEqual([...MOONS].sort());
  });

  it('compact still draws no moon names and no notes', () => {
    for (const t of [0, 100, 300]) {
      const r = recorder({ perPx: true });
      createOverlay({ reducedMotion: false, compact: true }).draw(r.ctx, sky(full, t));
      const drawn = r.texts.map((x) => x.text);
      expect(drawn).toContain('SEL');
      for (const gone of [...MOONS, ...ISSUERS, 'new arrivals', 'oldest']) expect(drawn, gone).not.toContain(gone);
    }
  });
});

describe('the launchpads are rocket pads (round-two design, goal 4)', () => {
  const stroked = vi.mocked(strokeLaunchpad);
  beforeEach(() => {
    stroked.mockClear();
  });
  /** The old factory's saw-tooth roof and chimney, in its own 34 x 26 units. */
  const SAW_TOOTH: Array<[number, number]> = [[0, 7], [8, 13], [8, 7], [16, 13], [16, 7], [24, 13], [26, 0], [31, 0], [31, 13], [34, 13]];

  it('strokes each of the five with strokeLaunchpad, 34 reference px wide in ink, centred on its place, with its name below', () => {
    const pads = factoryDirs();
    expect(pads).toHaveLength(5);
    for (const f of pads) {
      stroked.mockClear();
      const cam: Camera = { az: f.dir.az, tilt: f.dir.el, zoom: 1 };
      const r = recorder();
      createOverlay().draw(r.ctx, { ...scene([], { cam }), model: { ...model([], [], []), factories: pads } });
      const at = project(f.dir, cam, VP)!;
      const call = stroked.mock.calls.find(([, x]) => Math.abs(x - at.x) < 1e-6);
      expect(call, f.dex).toBeDefined();
      const [, x, y, size, colour] = call!;
      expect(x).toBeCloseTo(at.x, 6);
      expect(size).toBeCloseTo(34, 6);
      // The square box is centred on the launchpad's place: it stands half its size below.
      expect(y).toBeCloseTo(at.y + 17, 6);
      expect(colour).toBe(PALETTE['--ink']);
      const name = r.texts.find((t) => t.text === f.name);
      expect(name, f.name).toBeDefined();
      expect(name!.x).toBeCloseTo(at.x, 6);
      expect(name!.baseline).toBe('top');
      expect(name!.y).toBeGreaterThan(y);
      expect(r.lines.some(([a, b]) => SAW_TOOTH.some(([p, q]) => p === a && q === b)), 'saw-tooth').toBe(false);
    }
  });

  it('scales with the view: 34 reference px times the scale at its place', () => {
    const f = factoryDirs()[0]!;
    const cam: Camera = { az: f.dir.az, tilt: f.dir.el, zoom: 2 };
    const vp: Viewport = { w: 1280, h: 720, scale: 0.8 };
    createOverlay().draw(recorder().ctx, { ...scene([], { cam }), vp, model: { ...model([], [], []), factories: [f] } });
    expect(stroked.mock.calls).toHaveLength(1);
    expect(stroked.mock.calls[0]![3]).toBeCloseTo(34 * 0.8 * 2, 6);
  });

  it('rings the hovered one thinly in ink and the open one in the focus colour, as a star; none otherwise', () => {
    const f = factoryDirs()[0]!;
    const cam: Camera = { az: f.dir.az, tilt: f.dir.el, zoom: 1 };
    const at = project(f.dir, cam, VP)!;
    const rings = (selection: Partial<Selection>) => {
      const r = recorder();
      createOverlay().draw(r.ctx, { ...scene([], { cam, selection }), model: { ...model([], [], []), factories: [f] } });
      return { arcs: r.ops.filter((o) => o.op === 'arc' && Math.abs(o.x - at.x) < 1e-6 && Math.abs(o.y - at.y) < 1e-6), r };
    };
    expect(rings({}).arcs).toHaveLength(0);
    const hovered = rings({ hover: { kind: 'launchpad', dex: f.dex } });
    expect(hovered.arcs).toHaveLength(1);
    // Clear of the box: wider than half its side.
    expect((hovered.arcs[0] as { r: number }).r).toBeGreaterThan(17);
    expect(hovered.r.strokes.some((x) => x.colour === PALETTE['--focus'])).toBe(false);
    const open = rings({ launchpad: f.dex, hover: { kind: 'launchpad', dex: f.dex } });
    expect(open.arcs).toHaveLength(1);
    expect(open.r.strokes.some((x) => x.colour === PALETTE['--focus'])).toBe(true);
    expect(rings({ launchpad: 'stonkfun' }).arcs).toHaveLength(f.dex === 'stonkfun' ? 1 : 0);
  });

  it('draws none behind the viewer', () => {
    const f = factoryDirs()[0]!;
    const cam: Camera = { az: f.dir.az + 180, tilt: 0, zoom: 1 };
    createOverlay().draw(recorder().ctx, { ...scene([], { cam }), model: { ...model([], [], []), factories: [f] } });
    expect(stroked.mock.calls).toHaveLength(0);
  });
});

describe('an open launchpad\u2019s highlight (round-two design, 4): brightness only, nothing moves', () => {
  const stroked = vi.mocked(strokeLaunchpad);
  beforeEach(() => {
    stroked.mockClear();
  });
  /** Two planets with moons, far enough apart that their labels do not meet, and the five launchpads in view. */
  const lit = planet('lit', { az: 10, el: 20 }, 30, { bodies: 5, moons: [moon('mine', 2.95, 0), moon('theirs', 3.43, 2)] });
  const dim = planet('dim', { az: 12, el: 21 }, 12, { bodies: 2, moons: [moon('other', 2.95, 1)] });
  const H: Highlight = { dex: 'pump-fun', counts: new Map([['lit', 3]]), mints: new Set(['mine']) };
  /** Facing pump.fun's pad, so it is in view. */
  const PUMP = factoryDirs().find((f) => f.dex === 'pump-fun')!;
  const FACING: Camera = { az: PUMP.dir.az, tilt: PUMP.dir.el, zoom: 1 };

  function sky(o: { highlight?: Highlight | null; selection?: Partial<Selection> } = {}): OverlayScene {
    const m = { ...model([lit, dim]), factories: factoryDirs() };
    expect(m.planets.map((p) => p.id)).toEqual(['dim', 'lit']);
    const sc: OverlayScene = {
      model: m,
      placed: { x: Float32Array.of(300, 900), y: Float32Array.of(300, 400), px: Float32Array.of(1, 1), k: Float32Array.of(1, 1), seen: Uint8Array.of(1, 1) },
      cam: FACING,
      vp: VP,
      selection: { ...NONE, launchpad: 'pump-fun', ...o.selection },
      timeSec: 0,
      fonts: true,
      changed: true,
      turnHint: false,
    };
    return 'highlight' in o ? { ...sc, highlight: o.highlight } : sc;
  }
  function run(sc: OverlayScene) {
    const r = recorder();
    createOverlay().draw(r.ctx, sc);
    return r;
  }

  it('the named planet\u2019s label is at full ink with its count; the other\u2019s is at highlightDim and carries none', () => {
    expect(SCENE.highlightDim).toBe(0.3);
    const r = run(sky({ highlight: H }));
    const text = (t: string) => r.texts.find((x) => x.text === t);
    expect(text('LIT')!.alpha).toBe(1);
    expect(text('5 bodies')!.alpha).toBe(1);
    const n = text(highlightCountText(3));
    expect(n, 'the count').toBeDefined();
    expect(n!.alpha).toBe(1);
    expect(n!.colour).toBe(PALETTE['--ink']);
    // Under the label, centred on the planet, below its "N bodies" line.
    expect(n!.x).toBeCloseTo(900, 6);
    expect(n!.y).toBeGreaterThan(text('5 bodies')!.y);
    expect(text('DIM')!.alpha).toBeCloseTo(SCENE.highlightDim, 9);
    expect(text('2 bodies')!.alpha).toBeCloseTo(SCENE.highlightDim, 9);
    expect(r.texts.filter((t) => t.text.includes('from this launchpad'))).toHaveLength(1);
    // The colours are the usual ones: brightness changes, hue does not.
    expect(text('DIM')!.colour).toBe(text('LIT')!.colour);
  });

  it('says the count as "now", the number the card shows, never as a lifetime total', () => {
    expect(highlightCountText(3)).toBe('3 from this launchpad now');
    expect(highlightCountText(1200)).toBe('1,200 from this launchpad now');
    expect(highlightCountText(3)).not.toMatch(/ever|total|launched/i);
  });

  it('dims the other planet\u2019s orbits and moons, and a moon of the named planet that is not one of its coins', () => {
    const r = run(sky({ highlight: H }));
    // Moons are drawn as arcs then fills: a moon's ink disc is the fill after its arc at the moon's centre.
    const fillAt = (x: number, y: number): number[] => {
      const out: number[] = [];
      r.ops.forEach((o, i) => {
        if (o.op !== 'arc' || Math.abs(o.x - x) > 1e-6 || Math.abs(o.y - y) > 1e-6) return;
        const f = r.ops[i + 1];
        if (f?.op === 'fill' && f.composite === 'source-over') out.push(f.alpha);
      });
      return out;
    };
    const at = (p: typeof lit, i: number, x: number, y: number) => {
      const q = moonPosition(p.belt, p.moons[i]!, 0);
      return fillAt(x + q.x * p.place.radius, y + q.y * p.place.radius);
    };
    expect(at(lit, 0, 900, 400).every((a) => a === 1)).toBe(true);
    expect(at(lit, 0, 900, 400).length).toBeGreaterThan(0);
    for (const a of at(lit, 1, 900, 400)) expect(a).toBeCloseTo(SCENE.highlightDim, 9);
    for (const a of at(dim, 0, 300, 300)) expect(a).toBeCloseTo(SCENE.highlightDim, 9);
    expect(at(lit, 1, 900, 400).length).toBeGreaterThan(0);
    // The orbits: the dimmed planet's at highlightDim, the named planet's as usual.
    const orbits = r.strokes.filter((x) => x.colour === ORBIT_STYLE).map((x) => x.alpha);
    expect(orbits).toHaveLength(2);
    expect(orbits.filter((a) => Math.abs(a - SCENE.highlightDim) < 1e-9)).toHaveLength(1);
    expect(orbits.filter((a) => a === 1)).toHaveLength(1);
  });

  it('strokes the open launchpad\u2019s icon in gold, keeps its focus ring, and the other four in ink', () => {
    // Facing each pad in turn: only pump.fun's is gold, and it alone has the focus ring.
    for (const f of factoryDirs()) {
      stroked.mockClear();
      const cam: Camera = { az: f.dir.az, tilt: f.dir.el, zoom: 1 };
      const r = run({ ...sky({ highlight: H }), cam });
      const at = project(f.dir, cam, VP)!;
      const call = stroked.mock.calls.find(([, x]) => Math.abs(x - at.x) < 1e-6);
      expect(call, f.dex).toBeDefined();
      expect(call![4], f.dex).toBe(f.dex === 'pump-fun' ? PALETTE['--gold'] : PALETTE['--ink']);
      // Gold never stands alone: the open one has the focus ring round it.
      expect(r.strokes.some((x) => x.colour === PALETTE['--focus']), f.dex).toBe(f.dex === 'pump-fun');
      // Its name is drawn as usual.
      expect(r.texts.find((t) => t.text === f.name)?.alpha, f.name).toBe(1);
    }
  });

  it('with none, nothing differs from the sky drawn without a highlight', () => {
    const before = run(sky());
    const calls = stroked.mock.calls.map((c) => c.slice(1));
    stroked.mockClear();
    const none = run(sky({ highlight: null }));
    expect(none.ops).toEqual(before.ops);
    expect(none.texts).toEqual(before.texts);
    expect(none.strokes).toEqual(before.strokes);
    expect(none.calls).toEqual(before.calls);
    expect(stroked.mock.calls.map((c) => c.slice(1))).toEqual(calls);
    expect(before.texts.some((t) => t.text.includes('from this launchpad'))).toBe(false);
    // The systems do not overlap here, so the cut changes nothing drawn; its clearing ops are added all the same: each
    // planet's system edge, the wider (lit) first, then the two globe discs in the model's order, all at full strength.
    const cleared = before.ops.flatMap((o, i) => {
      if (!isClear(o)) return [];
      const path = before.ops.slice(0, i).findLast((q) => q.op === 'arc' || q.op === 'ellipse')!;
      return [{ shape: path.op, x: (path as { x: number }).x, y: (path as { y: number }).y, alpha: (o as { alpha: number }).alpha }];
    });
    expect(cleared).toEqual([
      { shape: 'ellipse', x: 900, y: 400, alpha: 1 },
      { shape: 'ellipse', x: 300, y: 300, alpha: 1 },
      { shape: 'arc', x: 300, y: 300, alpha: 1 },
      { shape: 'arc', x: 900, y: 400, alpha: 1 },
    ]);
  });

  it('with no coins in the sky, every planet dims and none carries a count', () => {
    const r = run(sky({ highlight: { dex: 'pump-fun', counts: new Map(), mints: new Set() } }));
    for (const t of ['LIT', 'DIM', '5 bodies', '2 bodies']) expect(r.texts.find((x) => x.text === t)!.alpha, t).toBeCloseTo(SCENE.highlightDim, 9);
    expect(r.texts.some((t) => t.text.includes('from this launchpad'))).toBe(false);
  });

  it('a planet with the launchpad\u2019s coins keeps its label and count where a bigger dimmed planet\u2019s would cover it', () => {
    // The dimmed planet is the bigger one, and their labels meet: without the highlight the bigger keeps its label.
    const big = planet('big', { az: 10, el: 20 }, 30, { bodies: 9 });
    const small = planet('small', { az: 11, el: 20 }, 12, { bodies: 4 });
    const pair = (h: Highlight | null, smallY = 400): OverlayScene => ({
      model: model([big, small]),
      placed: { x: Float32Array.of(800, 800), y: Float32Array.of(smallY, 400), px: Float32Array.of(1, 1), k: Float32Array.of(1, 1), seen: Uint8Array.of(1, 1) },
      cam: CAM,
      vp: VP,
      selection: NONE,
      timeSec: 0,
      fonts: true,
      changed: true,
      turnHint: false,
      highlight: h,
    });
    // The small planet lower down, where its label meets the big one's (which sits below a wider belt).
    const y = Array.from({ length: 80 }, (_, i) => 400 + 2 * i).find((at) => !run(pair(null, at)).texts.some((t) => t.text === 'SMALL'));
    expect(y, 'a place where the labels meet').toBeDefined();
    const plain = run(pair(null, y)).texts.map((t) => t.text);
    expect(plain).toContain('BIG');
    expect(plain).not.toContain('SMALL');
    const on = run(pair({ dex: 'pump-fun', counts: new Map([['small', 2]]), mints: new Set(['x']) }, y)).texts;
    const words = on.map((t) => t.text);
    expect(words).toContain('SMALL');
    expect(words).toContain(highlightCountText(2));
    expect(words).not.toContain('BIG');
  });
});

describe('a selected planet held and turned in the hand (round-two design, 5)', () => {
  /** A selected planet with a belt and two moons, tilted, at 1 css px per reference px, at (800, 450). */
  const sys = planet('sys', { az: 10, el: 20 }, 30, {
    pieces: pieces([
      { mint: 'p1', t: 0.2, phase: 0 },
      { mint: 'p2', t: 0.9, phase: 2 },
    ]),
    moons: [moon('m1', 2.95, 0.4), moon('m2', 3.43, 2.1)],
  });
  const tilted = { ...sys, belt: { ...sys.belt, tilt: 0.25 } };
  const beltOnly = { ...tilted, moons: [] };
  const bare = { ...tilted, moons: [], pieces: pieces([]) };
  function sky(p: SkyPlanet, o: { timeSec?: number; turnHint?: boolean; selected?: boolean; stance?: OverlayScene['stance'] } = {}): OverlayScene {
    return {
      model: model([p]),
      placed: { x: Float32Array.of(800), y: Float32Array.of(450), px: Float32Array.of(1), k: Float32Array.of(1), seen: Uint8Array.of(1) },
      cam: { ...CAM, zoom: 1 },
      vp: VP,
      selection: { ...NONE, planet: o.selected === false ? null : p.id },
      timeSec: o.timeSec ?? 0,
      // No text: the belt's gold "new arrivals" note is not drawn, so every gold stroke is the hint's.
      fonts: false,
      changed: true,
      turnHint: o.turnHint ?? true,
      ...(o.stance === undefined ? {} : { stance: o.stance }),
    };
  }
  /** The gold strokes a scene draws (with no text, only the hint's), and the points its lines pass through. */
  function hint(p: SkyPlanet, o: Parameters<typeof sky>[1] = {}, overlay = createOverlay()) {
    const on = recorder();
    overlay.draw(on.ctx, sky(p, o));
    const off = recorder();
    createOverlay().draw(off.ctx, sky(p, { ...o, turnHint: false }));
    expect(off.gold()).toEqual([]);
    return { strokes: on.gold(), lines: on.lines };
  }
  const ends = (p: SkyPlanet, a: number) => [
    { x: 800 + a * Math.cos(p.belt.tilt), y: 450 + a * Math.sin(p.belt.tilt) },
    { x: 800 - a * Math.cos(p.belt.tilt), y: 450 - a * Math.sin(p.belt.tilt) },
  ];
  const passes = (lines: Array<[number, number]>, pt: { x: number; y: number }): boolean => lines.some(([x, y]) => Math.hypot(x - pt.x, y - pt.y) < 1e-6);

  it('strokes two gold arrowheads at the left and right ends of the outermost orbit', () => {
    for (const p of [tilted, beltOnly]) {
      const h = hint(p);
      expect(h.strokes, p.moons.length > 0 ? 'with moons' : 'belt only').toHaveLength(2);
      const a = (p.moons.length > 0 ? 3.43 : p.belt.outer) * 30;
      for (const end of ends(p, a)) expect(passes(h.lines, end)).toBe(true);
    }
  });

  it('their alpha follows the scene time between hintAlphaMin and 1, and is steady at 1 under reduced motion', () => {
    expect(SCENE.hintPulseSec).toBe(2);
    expect(SCENE.hintAlphaMin).toBe(0.35);
    const alphas = [0, 0.25, 0.5, 0.75, 1, 1.5].map((f) => hint(tilted, { timeSec: f * SCENE.hintPulseSec }).strokes.map((s) => s.alpha));
    for (const pair of alphas) {
      expect(pair[0]).toBe(pair[1]);
      expect(pair[0]!).toBeGreaterThanOrEqual(SCENE.hintAlphaMin - 1e-9);
      expect(pair[0]!).toBeLessThanOrEqual(1);
    }
    expect(alphas[0]![0]).toBeCloseTo(1, 9);
    expect(alphas[2]![0]).toBeCloseTo(SCENE.hintAlphaMin, 9);
    expect(new Set(alphas.map((x) => x[0]!.toFixed(6))).size).toBeGreaterThan(2);
    for (const t of [0, 0.5, 1.3]) {
      const still = hint(tilted, { timeSec: t }, createOverlay({ reducedMotion: true }));
      expect(still.strokes.map((s) => s.alpha)).toEqual([1, 1]);
    }
  });

  it('draws none when turnHint is false, when no planet is selected, when compact, or for a planet with neither moons nor pieces', () => {
    const count = (sc: OverlayScene, overlay = createOverlay()) => {
      const r = recorder();
      overlay.draw(r.ctx, sc);
      return r.gold().length;
    };
    const base = count(sky(tilted, { turnHint: false }));
    expect(count(sky(tilted))).toBe(base + 2);
    expect(count(sky(tilted, { selected: false }))).toBe(count(sky(tilted, { selected: false, turnHint: false })));
    expect(count(sky(tilted), createOverlay({ reducedMotion: false, compact: true }))).toBe(count(sky(tilted, { turnHint: false }), createOverlay({ reducedMotion: false, compact: true })));
    expect(count(sky(bare))).toBe(count(sky(bare, { turnHint: false })));
  });

  it('draws each moon and ringed piece at its planet’s held and turned place', () => {
    const stance = { lag: 40, turn: 0.9 };
    const sc = { ...sky(tilted, { timeSec: 100, turnHint: false, stance: () => stance }), selection: { ...NONE, planet: tilted.id, coin: 'p2' } };
    const r = recorder();
    createOverlay().draw(r.ctx, sc);
    for (const m of tilted.moons) {
      const at = moonPosition(tilted.belt, m, 100 - stance.lag, stance.turn);
      expect(r.ops.some((o) => o.op === 'arc' && Math.hypot(o.x - (800 + at.x * 30), o.y - (450 + at.y * 30)) < 1e-6 && o.r === m.radius)).toBe(true);
    }
    const p = piecePosition(tilted.belt, tilted.pieces, 1, 100 - stance.lag, stance.turn);
    expect(r.ops.some((o) => o.op === 'arc' && Math.hypot(o.x - (800 + p.x * 30), o.y - (450 + p.y * 30)) < 1e-6)).toBe(true);
  });
});

describe('a smaller neighbour\u2019s system is kept whole (orbit cut and cap design, "Cut")', () => {
  // The wide planet W (9 moons) at (600, 450) and the small S (1 moon) inside W's outermost orbit, both at 1 css px per
  // reference px, tilt 0 and squash 0.4. At timeSec 0 W's fifth moon is at the right end of its orbit (phase 0) and S
  // sits 25 px left of it, so that moon is inside S's edge but clear of S's globe; W's last moon is at the top of its
  // orbit (phase pi/2), outside S's edge; the others are on the far side (phase about pi). S's moon is at the top of
  // its own orbit, inside W's system.
  const ORBITS = [2.95, 3.25, 3.55, 3.85, 4.15, 4.45, 4.75, 5.05, 5.35];
  const PHASES = [3.1, 3.2, 3.3, 3.4, 0, 3.5, 3.6, 3.7, Math.PI / 2];
  const wide = planet('w', { az: 10, el: 20 }, 30, { moons: ORBITS.map((o, k) => moon(`w${k}`, o, PHASES[k]!)) });
  const narrow = planet('s', { az: 11, el: 20 }, 10, { moons: [moon('s0', 2.95, Math.PI / 2)] });
  const bare = planet('bare', { az: 12, el: 20 }, 20, { pieces: pieces([]), moons: [] });
  const W = { x: 600, y: 450 };
  const inside = moonPosition(wide.belt, wide.moons[4]!, 0);
  const S = { x: W.x + inside.x * 30 - 25, y: W.y + inside.y * 30 };
  const BARE = { x: 1300, y: 700 };
  /** S's edge axes: its reach plus SCENE.orbitClear at 1 css px per reference px. */
  const EDGE = { a: 2.95 * 10 + SCENE.orbitClear, b: 2.95 * 10 * 0.4 + SCENE.orbitClear };

  function sky(o: { selected?: string | undefined; seenS?: number; highlight?: Highlight | null; changed?: boolean; withBare?: boolean } = {}): OverlayScene {
    const m = model(o.withBare === true ? [wide, narrow, bare] : [wide, narrow]);
    const at = (id: string) => (id === 's' ? S : id === 'w' ? W : BARE);
    const n = m.planets.length;
    return {
      model: m,
      placed: {
        x: Float32Array.from(m.planets.map((p) => at(p.id).x)),
        y: Float32Array.from(m.planets.map((p) => at(p.id).y)),
        px: new Float32Array(n).fill(1),
        k: new Float32Array(n).fill(1),
        seen: Uint8Array.from(m.planets.map((p) => (p.id === 's' ? (o.seenS ?? 1) : 1))),
      },
      cam: { ...CAM, zoom: 1 },
      vp: VP,
      selection: { ...NONE, planet: o.selected ?? null },
      timeSec: 0,
      fonts: false,
      changed: o.changed ?? true,
      turnHint: false,
      highlight: o.highlight ?? null,
    };
  }
  function run(sc: OverlayScene): Op[] {
    const r = recorder();
    createOverlay().draw(r.ctx, sc);
    return r.ops;
  }
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3;
  /** Indices of the orbit lines traced at `c`: ellipses there not cleared at once. */
  const linesAt = (ops: Op[], c: { x: number; y: number }): number[] =>
    ops.flatMap((o, i) => (o.op === 'ellipse' && near(o.x, c.x) && near(o.y, c.y) && !isClear(ops[i + 1]) ? [i] : []));
  /** Indices of the system edges cleared at `c`: an ellipse there with a destination-out fill straight after. */
  const edgeClearsAt = (ops: Op[], c: { x: number; y: number }): number[] =>
    ops.flatMap((o, i) => (o.op === 'ellipse' && near(o.x, c.x) && near(o.y, c.y) && isClear(ops[i + 1]) ? [i] : []));
  /** Index of the first globe disc cleared: a destination-out fill straight after an arc. */
  const firstDisc = (ops: Op[]): number => ops.findIndex((o, i) => isClear(o) && ops[i - 1]?.op === 'arc');
  /** Whether a moon is drawn with its centre at `c`: an arc of the moon's own radius (`c.r`, from the fixture) there. */
  const drawnAt = (ops: Op[], c: { x: number; y: number; r: number }): boolean => ops.some((o) => o.op === 'arc' && near(o.x, c.x) && near(o.y, c.y) && o.r === c.r);
  const moonAt = (p: SkyPlanet, i: number, c: { x: number; y: number }) => {
    const q = moonPosition(p.belt, p.moons[i]!, 0);
    // At 1 css px per reference px a moon's disc is its radius.
    return { x: c.x + q.x * p.place.radius, y: c.y + q.y * p.place.radius, r: p.moons[i]!.radius };
  };
  const strokeAfter = (ops: Op[], i: number): number => (ops.slice(i).find((o) => o.op === 'stroke') as { alpha: number }).alpha;

  it('the fixture: S is inside W\u2019s outermost orbit, W\u2019s fifth moon inside S\u2019s edge and clear of its globe, the last outside', () => {
    expect(insideEdge({ ...W, a: 5.35 * 30, b: 5.35 * 30 * 0.4, tilt: 0 }, S.x, S.y)).toBe(true);
    const wEdge = systemEdge(wide, W.x, W.y, 1, SCENE.orbitClear, { x: 0, y: 0, a: 0, b: 0, tilt: 0 })!;
    const sEdge = { x: S.x, y: S.y, ...EDGE, tilt: 0 };
    expect(insideEdge(sEdge, moonAt(wide, 4, W).x, moonAt(wide, 4, W).y)).toBe(true);
    expect(Math.hypot(moonAt(wide, 4, W).x - S.x, moonAt(wide, 4, W).y - S.y)).toBeGreaterThan(globeExtent(narrow) + SCENE.orbitClear);
    for (const k of [0, 1, 2, 3, 5, 6, 7, 8]) expect(insideEdge(sEdge, moonAt(wide, k, W).x, moonAt(wide, k, W).y), `w${k}`).toBe(false);
    // S's moon is inside W's system and clear of W's globe.
    const sm = moonAt(narrow, 0, S);
    expect(insideEdge(wEdge, sm.x, sm.y)).toBe(true);
    expect(Math.hypot(sm.x - W.x, sm.y - W.y)).toBeGreaterThan(globeExtent(wide) + SCENE.orbitClear);
  });

  it('every clearing erases fully on every frame drawn on one kept context, with labels on and nothing selected', () => {
    // The overlay's context is kept across frames; destination-out erases by the source's alpha, so a clearing that
    // took the colour left by the frame before (the last label's translucent sub-line) would leave part of a line.
    const r = recorder();
    const o = createOverlay();
    for (let frame = 0; frame < 3; frame++) {
      const from = r.ops.length;
      o.draw(r.ctx, { ...sky(), fonts: true });
      const fills = r.ops.slice(from).filter(isClear) as Array<Extract<Op, { op: 'fill' }>>;
      expect(fills.length, `frame ${frame}`).toBeGreaterThan(1);
      for (const f of fills) expect(opaque(f.colour), `frame ${frame}: ${f.colour}`).toBe(true);
    }
  });

  it('draws W\u2019s orbits, then clears S\u2019s edge at full strength, then S\u2019s orbit, then the globe discs', () => {
    const ops = run(sky());
    const wLines = linesAt(ops, W);
    const sClear = edgeClearsAt(ops, S);
    const sLines = linesAt(ops, S);
    expect(wLines).toHaveLength(9);
    expect(sClear).toHaveLength(1);
    expect(sLines).toHaveLength(1);
    expect(Math.max(...wLines)).toBeLessThan(sClear[0]!);
    expect(sClear[0]!).toBeLessThan(sLines[0]!);
    expect(sLines[0]!).toBeLessThan(firstDisc(ops));
    const e = ops[sClear[0]!] as Extract<Op, { op: 'ellipse' }>;
    expect(e.a).toBeCloseTo(EDGE.a, 4);
    expect(e.b).toBeCloseTo(EDGE.b, 4);
    expect(e.tilt).toBe(0);
    const fills = ops.filter(isClear);
    expect(fills.length).toBeGreaterThan(0);
    for (const f of fills) expect((f as { alpha: number }).alpha).toBe(1);
  });

  it('does not draw a moon of W inside S\u2019s edge, draws one outside, and draws S\u2019s own moon inside W\u2019s system', () => {
    const ops = run(sky());
    expect(drawnAt(ops, moonAt(wide, 4, W))).toBe(false);
    expect(drawnAt(ops, moonAt(wide, 8, W))).toBe(true);
    expect(drawnAt(ops, moonAt(narrow, 0, S))).toBe(true);
  });

  it('with W selected: S\u2019s line is drawn first, then W clears its edge and draws its orbits whole, and all 9 of its moons', () => {
    const ops = run(sky({ selected: 'w' }));
    const wClear = edgeClearsAt(ops, W);
    expect(wClear).toHaveLength(1);
    const wLines = linesAt(ops, W);
    expect(wLines).toHaveLength(9);
    for (const i of wLines) expect(i).toBeGreaterThan(wClear[0]!);
    expect(linesAt(ops, S)[0]!).toBeLessThan(wClear[0]!);
    // W's own lines at full strength.
    expect(strokeAfter(ops, wLines.at(-1)!)).toBe(1);
    for (let k = 0; k < 9; k++) expect(drawnAt(ops, moonAt(wide, k, W)), `w${k}`).toBe(true);
  });

  it('a moon of another planet inside the selected planet\u2019s edge is not drawn, whatever the cut order; the selected planet\u2019s own moons always are', () => {
    // S's moon is inside W's system; S comes after W in the cut order, so only the selection hides it.
    expect(drawnAt(run(sky()), moonAt(narrow, 0, S))).toBe(true);
    expect(drawnAt(run(sky({ selected: 'w' })), moonAt(narrow, 0, S))).toBe(false);
    // S selected: its moon is drawn, and W's moon inside S's edge stays hidden.
    const chosen = run(sky({ selected: 's' }));
    expect(drawnAt(chosen, moonAt(narrow, 0, S))).toBe(true);
    expect(drawnAt(chosen, moonAt(wide, 4, W))).toBe(false);
    expect(drawnAt(chosen, moonAt(wide, 8, W))).toBe(true);
  });

  it('the selected planet\u2019s edge scales with its size as drawn: the zoom (px) and mid-glide (k)', () => {
    const sc = sky({ selected: 's' });
    const of = (v: number, i: number, k: number): number => (sc.model.planets[i]!.id === 's' ? k : v);
    const zoomed: OverlayScene = { ...sc, placed: { ...sc.placed, px: sc.placed.px.map((v, i) => of(v, i, 2)), k: sc.placed.k.map((v, i) => of(v, i, 1.5)) } };
    const ops = run(zoomed);
    const e = ops[edgeClearsAt(ops, S)[0]!] as Extract<Op, { op: 'ellipse' }>;
    expect(e.a).toBeCloseTo(3 * EDGE.a, 4);
    expect(e.b).toBeCloseTo(3 * EDGE.b, 4);
  });

  it('with S not seen: nothing is cleared at S and no moon of W is hidden by it', () => {
    const ops = run(sky({ seenS: 0 }));
    expect(edgeClearsAt(ops, S)).toEqual([]);
    expect(ops.some((o, i) => o.op === 'arc' && near(o.x, S.x) && near(o.y, S.y) && isClear(ops[i + 1]))).toBe(false);
    for (let k = 0; k < 9; k++) expect(drawnAt(ops, moonAt(wide, k, W)), `w${k}`).toBe(true);
  });

  it('under a highlight that dims W, or a veil, S\u2019s edge is cleared at full strength and W\u2019s lines are dimmed as before', () => {
    const h: Highlight = { dex: 'pump-fun', counts: new Map([['s', 1]]), mints: new Set(['s0']) };
    for (const [sc, dim] of [
      [sky({ highlight: h }), SCENE.highlightDim],
      [sky({ selected: 's' }), 1 - VEIL],
    ] as const) {
      const ops = run(sc);
      const sClear = edgeClearsAt(ops, S);
      expect(sClear).toHaveLength(1);
      expect((ops[sClear[0]! + 1] as { alpha: number }).alpha).toBe(1);
      expect(strokeAfter(ops, linesAt(ops, W).at(-1)!)).toBeCloseTo(dim, 9);
    }
  });

  it('a planet with no pieces and no moons clears no edge', () => {
    const ops = run(sky({ withBare: true }));
    expect(edgeClearsAt(ops, BARE)).toEqual([]);
    // Its globe is still cleared.
    expect(ops.some((o, i) => o.op === 'arc' && near(o.x, BARE.x) && near(o.y, BARE.y) && isClear(ops[i + 1]))).toBe(true);
    for (const o of ops) if (o.op === 'ellipse') for (const v of [o.x, o.y, o.a, o.b, o.tilt]) expect(Number.isFinite(v)).toBe(true);
  });

  it('draws the same with changed false after a draw with changed true: the kept order and edges are used', () => {
    for (const selected of [undefined, 'w', 's']) {
      // One scene, one model and one planets array: a redraw with changed false takes the kept path.
      const sc = sky({ selected });
      const o = createOverlay();
      const first = recorder();
      o.draw(first.ctx, sc);
      expect(edgeClearsAt(first.ops, S), selected ?? 'none').toHaveLength(1);
      for (let k = 0; k < 2; k++) {
        const again = recorder();
        o.draw(again.ctx, { ...sc, changed: false });
        expect(again.ops, `${selected ?? 'none'} ${k}`).toEqual(first.ops);
      }
    }
  });

  it('the edges are worked out only when the scene changed: a placement altered under changed false still uses the kept ones', () => {
    // The renderer moves `placed` only with changed true; here it is moved without, to show which edges are drawn.
    const sc = sky();
    const s = sc.model.planets.findIndex((p) => p.id === 's');
    const o = createOverlay();
    o.draw(recorder().ctx, sc);
    const MOVED = { x: S.x - 200, y: S.y + 100 };
    sc.placed.x[s] = MOVED.x;
    sc.placed.y[s] = MOVED.y;
    const kept = recorder();
    o.draw(kept.ctx, { ...sc, changed: false });
    // The kept edge is still at S (and still hides W's moon there); the order is kept too: W's lines, then S's edge.
    expect(edgeClearsAt(kept.ops, S)).toHaveLength(1);
    expect(edgeClearsAt(kept.ops, MOVED)).toEqual([]);
    expect(Math.max(...linesAt(kept.ops, W))).toBeLessThan(edgeClearsAt(kept.ops, S)[0]!);
    expect(drawnAt(kept.ops, moonAt(wide, 4, W))).toBe(false);
    // With changed true the edge follows the placement, and W's moon is drawn again.
    const fresh = recorder();
    o.draw(fresh.ctx, { ...sc, changed: true });
    expect(edgeClearsAt(fresh.ops, S)).toEqual([]);
    expect(edgeClearsAt(fresh.ops, MOVED)).toHaveLength(1);
    expect(drawnAt(fresh.ops, moonAt(wide, 4, W))).toBe(true);
  });

  it('a new model with changed false is not drawn with the edges of the one before', () => {
    const o = createOverlay();
    o.draw(recorder().ctx, sky());
    const moved = sky({ changed: false, withBare: true });
    const r = recorder();
    o.draw(r.ctx, moved);
    expect(r.ops).toEqual(run({ ...moved, changed: true }));
  });
});

describe('the selected planet covers the moons behind it; asteroids show on top of a moon (close-up round, 4 and 5)', () => {
  /** Where the planet is drawn, and its size. */
  const C = { x: 800, y: 450 };
  const R = 30;
  /**
   * A planet of radius 30 on a flat belt squashed to 0.3 (outer edge 2.7), with three moons of radius 8 on the 2.95
   * orbit: `behind` straight behind it (0.885 radii from its centre, inside the globe), `front` straight in front, and
   * `far` on the far half clear of the globe. Its pieces, on the belt's outer edge: two asteroids (kinds 1 and 2) and
   * a dust piece under `front`, an asteroid under `behind` that the globe covers, an asteroid under `far`, and one
   * clear of every moon. Every phase is less `shift`, for a stance turned by `shift`.
   */
  function system(shift = 0): SkyPlanet {
    const ps = pieces([
      { mint: 'a1', t: 1, phase: Math.PI / 2 - shift },
      { mint: 'a2', t: 1, phase: Math.PI / 2 + 0.05 - shift },
      { mint: 'd1', t: 1, phase: Math.PI / 2 - 0.03 - shift },
      { mint: 'c1', t: 1, phase: -Math.PI / 2 - shift },
      { mint: 'a3', t: 1, phase: -0.908 - shift },
      { mint: 'o1', t: 0, phase: 0 - shift },
    ]);
    ps.kind.set([1, 2, 0, 1, 1, 1]);
    const p = planet('sys', { az: 10, el: 20 }, R, {
      pieces: ps,
      moons: [
        moon('behind', 2.95, -Math.PI / 2 - shift, { radius: 8, name: 'Behind' }),
        moon('front', 2.95, Math.PI / 2 - shift, { radius: 8, name: 'Front' }),
        moon('far', 2.95, -Math.PI / 2 + 0.6 - shift, { radius: 8, name: 'Far' }),
      ],
    });
    return { ...p, belt: { ...p.belt, squash: 0.3 } };
  }
  const plain = system();
  function sky(p: SkyPlanet, o: { selected?: boolean; selection?: Partial<Selection>; fonts?: boolean; timeSec?: number; stance?: { lag: number; turn: number }; px?: number; k?: number; highlight?: Highlight } = {}): OverlayScene {
    return {
      model: model([p]),
      placed: { x: Float32Array.of(C.x), y: Float32Array.of(C.y), px: Float32Array.of(o.px ?? 1), k: Float32Array.of(o.k ?? 1), seen: Uint8Array.of(1) },
      cam: { ...CAM, zoom: 1 },
      vp: VP,
      selection: { ...NONE, planet: o.selected === false ? null : p.id, ...o.selection },
      timeSec: o.timeSec ?? 0,
      fonts: o.fonts ?? false,
      changed: true,
      turnHint: false,
      ...(o.stance === undefined ? {} : { stance: () => o.stance! }),
      ...(o.highlight === undefined ? {} : { highlight: o.highlight }),
    };
  }
  /** Where a moon or piece of `p` is on screen at own time `t` and turn `turn`, at `unit` css px per planet radius. */
  const moonOn = (p: SkyPlanet, mint: string, t = 0, turn = 0, unit = R) => {
    const at = moonPosition(p.belt, p.moons.find((m) => m.mint === mint)!, t, turn);
    return { x: C.x + at.x * unit, y: C.y + at.y * unit, near: at.near, behind: moonBehindGlobe(p, at) };
  };
  const pieceOn = (p: SkyPlanet, mint: string, t = 0, turn = 0, unit = R) => {
    const at = piecePosition(p.belt, p.pieces, p.pieces.mints.indexOf(mint), t, turn);
    return { x: C.x + at.x * unit, y: C.y + at.y * unit, near: at.near, onGlobe: Math.hypot(at.x, at.y) < 1 };
  };
  const near = (o: { x: number; y: number }, q: { x: number; y: number }, eps = 1e-3): boolean => Math.abs(o.x - q.x) < eps && Math.abs(o.y - q.y) < eps;
  /** The indices of the destination-out fills whose path is an arc at `q`, with that arc's radius. */
  function clearsAt(ops: Op[], q: { x: number; y: number }): Array<{ at: number; r: number; fill: Extract<Op, { op: 'fill' }> }> {
    const out: Array<{ at: number; r: number; fill: Extract<Op, { op: 'fill' }> }> = [];
    ops.forEach((o, i) => {
      if (!isClear(o)) return;
      const path = ops.slice(0, i).findLast((x) => x.op === 'arc' || x.op === 'ellipse');
      if (path?.op === 'arc' && near(path, q)) out.push({ at: i, r: path.r, fill: o as Extract<Op, { op: 'fill' }> });
    });
    return out;
  }
  /** The index of the first arc at `q` of radius `r` (a moon's ink disc, or a ring), or -1. */
  const arcAt = (ops: Op[], q: { x: number; y: number }, r: number): number => ops.findIndex((o) => o.op === 'arc' && near(o, q) && Math.abs(o.r - r) < 1e-6);
  /** The opening the ruling gives piece `mint` of `p` at `px`: its drawn square's half-diagonal plus the edge. */
  const opening = (p: SkyPlanet, mint: string, px: number): number =>
    p.pieces.size[p.pieces.mints.indexOf(mint)]! * px * Math.SQRT1_2 + SCENE.pieceOpeningEdge * px;
  function run(sc: OverlayScene) {
    const r = recorder();
    // A translucent fill and alpha left over from an earlier frame, as a kept context has.
    r.ctx.fillStyle = 'rgba(10, 20, 30, 0.38)';
    r.ctx.globalAlpha = 0.38;
    const marks: Array<{ text: string; at: number }> = [];
    const ctx = new Proxy(r.ctx, {
      get(t, k) {
        if (k === 'fillText')
          return (text: string, x: number, y: number) => {
            marks.push({ text, at: r.ops.length });
            t.fillText(text, x, y);
          };
        return Reflect.get(t, k) as unknown;
      },
      set(t, k, v) {
        (t as unknown as Record<string | symbol, unknown>)[k] = v;
        return true;
      },
    });
    createOverlay().draw(ctx, sc);
    return { ...r, marks };
  }

  it('the fixture: `behind` is behind the globe, `far` on the far half clear of it, `front` in front; the pieces lie where their names say', () => {
    expect(moonOn(plain, 'behind').behind).toBe(true);
    expect(moonOn(plain, 'far').near).toBe(false);
    expect(moonOn(plain, 'far').behind).toBe(false);
    expect(moonOn(plain, 'front').near).toBe(true);
    const inside = (piece: string, m: string): boolean => {
      const a = pieceOn(plain, piece);
      const b = moonOn(plain, m);
      return Math.hypot(a.x - b.x, a.y - b.y) < 8;
    };
    for (const piece of ['a1', 'a2', 'd1']) expect(inside(piece, 'front'), piece).toBe(true);
    expect(inside('c1', 'behind')).toBe(true);
    expect(pieceOn(plain, 'c1').near).toBe(false);
    expect(pieceOn(plain, 'c1').onGlobe).toBe(true);
    expect(inside('a3', 'far')).toBe(true);
    expect(pieceOn(plain, 'a3').onGlobe).toBe(false);
    for (const m of ['behind', 'front', 'far']) expect(inside('o1', m), m).toBe(false);
  });

  it('draws its far-half moons, then clears its globe’s own disc, then its near-half moons; the wider clearing stays first', () => {
    const { ops } = run(sky(plain));
    const globe = clearsAt(ops, C).filter((c) => c.r === R);
    expect(globe).toHaveLength(1);
    const wide = clearsAt(ops, C).filter((c) => c.r === globeExtent(plain) + SCENE.orbitClear);
    expect(wide.length).toBeGreaterThan(0);
    const body = (m: string): number => arcAt(ops, moonOn(plain, m), 8);
    for (const m of ['behind', 'far', 'front']) expect(body(m), m).toBeGreaterThan(wide.at(-1)!.at);
    expect(body('behind')).toBeLessThan(globe[0]!.at);
    expect(body('far')).toBeLessThan(globe[0]!.at);
    expect(body('front')).toBeGreaterThan(globe[0]!.at);
    // At full strength, in an opaque colour, under a highlight that dims every moon too.
    const H: Highlight = { dex: 'pump-fun', counts: new Map([['sys', 1]]), mints: new Set() };
    for (const sc of [sky(plain), sky(plain, { highlight: H })]) {
      const g = clearsAt(run(sc).ops, C).filter((c) => c.r === R);
      expect(g).toHaveLength(1);
      expect(g[0]!.fill.alpha).toBe(1);
      expect(opaque(g[0]!.fill.colour)).toBe(true);
    }
  });

  it('an unselected planet’s moons are drawn as before: no globe clearing of its own and no openings', () => {
    const { ops } = run(sky(plain, { selected: false }));
    expect(clearsAt(ops, C).filter((c) => c.r === R)).toEqual([]);
    for (const m of ['behind', 'far', 'front']) expect(arcAt(ops, moonOn(plain, m), 8), m).toBeGreaterThanOrEqual(0);
    for (const piece of plain.pieces.mints) expect(clearsAt(ops, pieceOn(plain, piece)), piece).toEqual([]);
  });

  it('the strip draws a selected planet\u2019s moons as before: no globe clearing of its own, no openings, a behind moon ringed', () => {
    const r = recorder();
    createOverlay({ reducedMotion: false, compact: true }).draw(r.ctx, sky(plain, { selection: { coin: 'behind' } }));
    expect(clearsAt(r.ops, C).filter((c) => c.r === R)).toEqual([]);
    for (const piece of plain.pieces.mints) expect(clearsAt(r.ops, pieceOn(plain, piece)), piece).toEqual([]);
    expect(arcAt(r.ops, moonOn(plain, 'behind'), 8 + 3.5)).toBeGreaterThanOrEqual(0);
  });

  it('a moon behind the globe has no selection ring, no hover ring and no name; turned to the near half it has all three', () => {
    const ringR = 8 + 3.5;
    const chosen = run(sky(plain, { selection: { coin: 'behind' }, fonts: true }));
    expect(arcAt(chosen.ops, moonOn(plain, 'behind'), ringR)).toBe(-1);
    expect(chosen.texts.map((t) => t.text)).not.toContain('Behind');
    expect(chosen.texts.map((t) => t.text)).toContain('Front');
    const hovered = run(sky(plain, { selection: { hover: { kind: 'moon', companyId: 'sys', mint: 'behind' } } }));
    expect(arcAt(hovered.ops, moonOn(plain, 'behind'), ringR)).toBe(-1);
    // A turn of pi: `behind` in front, `front` behind.
    const stance = { lag: 0, turn: Math.PI };
    const out = moonOn(plain, 'behind', 0, Math.PI);
    expect(out.near).toBe(true);
    expect(moonOn(plain, 'front', 0, Math.PI).behind).toBe(true);
    const turned = run(sky(plain, { selection: { coin: 'behind' }, fonts: true, stance }));
    expect(arcAt(turned.ops, out, ringR)).toBeGreaterThanOrEqual(0);
    expect(turned.texts.map((t) => t.text)).toContain('Behind');
    expect(turned.texts.map((t) => t.text)).not.toContain('Front');
    const hoverTurned = run(sky(plain, { selection: { hover: { kind: 'moon', companyId: 'sys', mint: 'behind' } }, stance }));
    expect(arcAt(hoverTurned.ops, out, ringR)).toBeGreaterThanOrEqual(0);
  });

  it('a far-half moon clear of the globe keeps its ring and name', () => {
    const r = run(sky(plain, { selection: { coin: 'far' }, fonts: true }));
    expect(arcAt(r.ops, moonOn(plain, 'far'), 8 + 3.5)).toBeGreaterThanOrEqual(0);
    expect(r.texts.map((t) => t.text)).toContain('Far');
  });

  it('clears one opening at each asteroid inside a moon, where piecePosition puts it on the planet’s own time and turn; none for dust, a piece the globe covers, or one clear of the moons', () => {
    expect(SCENE.pieceOpeningEdge).toBe(0.5);
    // Held at own time 0 at scene time 100, turned by 0.7: every phase of the fixture is 0.7 less.
    const shifted = system(0.7);
    const stance = { lag: 100, turn: 0.7 };
    const { ops } = run(sky(shifted, { timeSec: 100, stance }));
    for (const piece of ['a1', 'a2', 'a3']) {
      const c = clearsAt(ops, pieceOn(shifted, piece, 0, 0.7));
      expect(c, piece).toHaveLength(1);
      expect(c[0]!.r, piece).toBeCloseTo(opening(shifted, piece, 1), 9);
    }
    for (const piece of ['d1', 'c1', 'o1']) expect(clearsAt(ops, pieceOn(shifted, piece, 0, 0.7)), piece).toEqual([]);
    // Nowhere else: at scene time 100 unheld, the pieces would be elsewhere.
    const discs = ops.filter((o, i) => isClear(o) && ops.slice(0, i).findLast((x) => x.op === 'arc' || x.op === 'ellipse')?.op === 'arc').length;
    expect(discs).toBe(clearsAt(ops, C).length + 3);
  });

  it('each opening sets its own opaque fill at full strength, under a highlight that dims the moon too', () => {
    const H: Highlight = { dex: 'pump-fun', counts: new Map([['sys', 1]]), mints: new Set() };
    for (const highlight of [undefined, H]) {
      const { ops } = run(sky(plain, highlight === undefined ? {} : { highlight }));
      for (const piece of ['a1', 'a2', 'a3']) {
        const c = clearsAt(ops, pieceOn(plain, piece));
        expect(c, piece).toHaveLength(1);
        expect(c[0]!.fill.alpha, piece).toBe(1);
        expect(opaque(c[0]!.fill.colour), `${piece}: ${c[0]!.fill.colour}`).toBe(true);
      }
    }
  });

  it('openings are sized in css px as pieces are: by the planet’s px, not its glide size, at the place the belt draws them', () => {
    const { ops } = run(sky(plain, { px: 2, k: 1.5 }));
    const c = clearsAt(ops, pieceOn(plain, 'a1', 0, 0, R * 2 * 1.5));
    expect(c).toHaveLength(1);
    expect(c[0]!.r).toBeCloseTo(opening(plain, 'a1', 2), 9);
  });

  it('each opening follows its own asteroid\u2019s size: the half-diagonal of the square the belt draws, plus a thin edge', () => {
    // a1 and a2 under the same moon, a1 the smallest asteroid and a2 the largest.
    const sized = system();
    const size = Float32Array.from(sized.pieces.size);
    size[sized.pieces.mints.indexOf('a1')] = SCENE.sizeMin;
    size[sized.pieces.mints.indexOf('a2')] = SCENE.sizeMax;
    const p = { ...sized, pieces: { ...sized.pieces, size } };
    for (const px of [1, 2]) {
      const { ops } = run(sky(p, { px }));
      const r1 = clearsAt(ops, pieceOn(p, 'a1', 0, 0, R * px))[0]!.r;
      const r2 = clearsAt(ops, pieceOn(p, 'a2', 0, 0, R * px))[0]!.r;
      expect(r1).toBeCloseTo(SCENE.sizeMin * px * Math.SQRT1_2 + SCENE.pieceOpeningEdge * px, 5);
      expect(r2).toBeCloseTo(SCENE.sizeMax * px * Math.SQRT1_2 + SCENE.pieceOpeningEdge * px, 5);
      expect(r2).toBeGreaterThan(r1);
    }
  });

  it('the moon’s rings and names are drawn after the openings', () => {
    const { ops, marks } = run(sky(plain, { selection: { coin: 'front', hover: { kind: 'moon', companyId: 'sys', mint: 'far' } }, fonts: true }));
    const last = Math.max(...['a1', 'a2', 'a3'].map((p) => clearsAt(ops, pieceOn(plain, p))[0]!.at));
    expect(arcAt(ops, moonOn(plain, 'front'), 8 + 3.5)).toBeGreaterThan(last);
    expect(arcAt(ops, moonOn(plain, 'far'), 8 + 3.5)).toBeGreaterThan(last);
    const names = marks.filter((m) => m.text === 'Front' || m.text === 'Far');
    expect(names).toHaveLength(2);
    for (const n of names) expect(n.at, n.text).toBeGreaterThan(last);
    // And nothing is cleared after the first name.
    expect(ops.slice(Math.min(...names.map((n) => n.at))).some(isClear)).toBe(false);
  });
});

describe('the turn hint\u2019s words (close-up round, 1)', () => {
  const SUB = TYPE['--size-sub-label'];
  /** A planet at (800, 450), 1 css px per reference px, its belt flat: no belt pieces, no issuer note, moons on one orbit standing still. */
  const held = (moons: SkyPlanet['moons']): SkyPlanet =>
    planet('hp', { az: 10, el: 20 }, 30, { rings: [{ colour: PALETTE['--ink'], issuer: '', radius: 35, width: 2 }], moons });
  const lone = held([moon('m0', 3.91, Math.PI / 2, { name: 'Io', speed: 0 })]);
  /** A moon whose name lies on the place below the right-hand arrowhead, and one whose name lies on the left-hand place. */
  const onRight = moon('m1', 3.91, 0.35, { name: 'Phobos', speed: 0 });
  const onLeft = moon('m2', 3.91, Math.PI - 0.35, { name: 'Deimos', speed: 0 });
  /** A selected planet with a belt, two named issuers and three named moons. */
  const full = planet('sel', { az: 10, el: 20 }, 30, {
    bodies: 12,
    rings: [{ colour: PALETTE['--ink'], issuer: 'Issued by xStocks and Backed', radius: 35, width: 2.56 }],
    pieces: pieces([
      { mint: 'p1', t: 0.2, phase: 0 },
      { mint: 'p2', t: 0.9, phase: 2 },
    ]),
    moons: [
      moon('f1', 2.95, 0, { name: 'Phobos', speed: 0.12, radius: 6 }),
      moon('f2', 3.43, 2.1, { name: 'Deimos', speed: 0.1, radius: 5 }),
      moon('f3', 3.91, 4.2, { name: 'Callisto', speed: 0.08, radius: 4 }),
    ],
  });
  function sky(p: SkyPlanet, o: { timeSec?: number; turnHint?: boolean; fonts?: boolean; turn?: number } = {}): OverlayScene {
    return {
      ...(o.turn === undefined ? {} : { stance: () => ({ lag: 0, turn: o.turn! }) }),
      model: model([p]),
      placed: { x: Float32Array.of(800), y: Float32Array.of(450), px: Float32Array.of(1), k: Float32Array.of(1), seen: Uint8Array.of(1) },
      cam: { ...CAM, zoom: 1 },
      vp: VP,
      selection: { ...NONE, planet: p.id },
      timeSec: o.timeSec ?? 0,
      fonts: o.fonts ?? true,
      changed: true,
      turnHint: o.turnHint ?? true,
    };
  }
  function run(sc: OverlayScene, overlay = createOverlay()) {
    const r = recorder({ perPx: true });
    overlay.draw(r.ctx, sc);
    return r;
  }
  type R = ReturnType<typeof recorder>;
  type Text = R['texts'][number];
  function boxOf(t: Text): Box {
    const h = sizeOf(t.font);
    const w = (7 * t.text.length * h) / SUB;
    const x = t.align === 'right' ? t.x - w : t.align === 'center' ? t.x - w / 2 : t.x;
    const y = t.baseline === 'middle' ? t.y - h / 2 : t.baseline === 'top' ? t.y : Number.NaN;
    return { x, y, w, h };
  }
  const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const words = (r: R): Text[] => r.texts.filter((t) => t.text === HINT_TEXT);
  /** The two arrowheads as drawn: the gold paths of three points at the arrowheads' width (the notes' gold leader has its own). */
  const arrowheads = (r: R) => r.paths.filter((q) => q.colour === PALETTE['--gold'] && q.points.length === 3 && q.width === 1.3);
  /** The right-hand and left-hand arrowheads, by their tips (the middle point). */
  function heads(r: R) {
    const all = arrowheads(r);
    expect(all).toHaveLength(2);
    const [a, b] = all.map((q) => ({ tip: q.points[1]!, low: Math.max(...q.points.map((pt) => pt[1])) }));
    return a!.tip[0] > b!.tip[0] ? { right: a!, left: b! } : { right: b!, left: a! };
  }
  /** Whether a text sits below an arrowhead: its top at or under the arrowhead's lowest point, its box across the tip. */
  function below(t: Text, head: { tip: [number, number]; low: number }): boolean {
    const b = boxOf(t);
    return b.y >= head.low && b.y - head.low <= SUB && b.x < head.tip[0] && head.tip[0] < b.x + b.w;
  }

  it('says HINT_TEXT, the constant', () => {
    expect(HINT_TEXT).toBe('Drag to rotate');
  });

  it('draws the words once, in gold italic at the sub-label size, below the right-hand arrowhead', () => {
    const r = run(sky(lone));
    const w = words(r);
    expect(w).toHaveLength(1);
    expect(w[0]!.colour).toBe(PALETTE['--gold']);
    expect(w[0]!.font).toMatch(/^italic /);
    expect(sizeOf(w[0]!.font)).toBe(SUB);
    expect(below(w[0]!, heads(r).right)).toBe(true);
  });

  it('fades with the arrowheads at their alpha, and is steady under reduced motion', () => {
    for (const t of [0, 0.5, 1, 1.5]) {
      const r = run(sky(lone, { timeSec: t }));
      const alpha = r.strokes.filter((x) => x.colour === PALETTE['--gold'])[0]!.alpha;
      expect(words(r)[0]!.alpha, `at ${t}`).toBe(alpha);
    }
    expect(words(run(sky(lone, { timeSec: 1 })))[0]!.alpha).toBeCloseTo(SCENE.hintAlphaMin, 9);
    for (const t of [0, 0.5, 1, 1.5]) expect(words(run(sky(lone, { timeSec: t }), createOverlay({ reducedMotion: true })))[0]!.alpha).toBe(1);
  });

  it('goes below the left-hand arrowhead when a name takes the right-hand place; with both taken it is left out and the arrowheads stay', () => {
    const right = run(sky(held([onRight])));
    expect(right.texts.some((t) => t.text === 'Phobos')).toBe(true);
    const w = words(right);
    expect(w).toHaveLength(1);
    expect(below(w[0]!, heads(right).left)).toBe(true);
    expect(overlap(boxOf(w[0]!), boxOf(right.texts.find((t) => t.text === 'Phobos')!))).toBe(false);
    // Unblocked, the right-hand place would have covered the name: the fixture does block it.
    const free = run(sky(lone));
    expect(overlap(boxOf(words(free)[0]!), boxOf(right.texts.find((t) => t.text === 'Phobos')!))).toBe(true);

    const both = run(sky(held([onRight, onLeft])));
    expect(both.texts.filter((t) => t.text === 'Phobos' || t.text === 'Deimos')).toHaveLength(2);
    expect(words(both)).toEqual([]);
    expect(arrowheads(both)).toHaveLength(2);
  });

  it('keeps out from under the memecoin card: a right-hand place whose box would pass cardLeft is taken (close-up round, 8)', () => {
    const free = run(sky(lone));
    const box = boxOf(words(free)[0]!);
    const end = box.x + box.w;
    // Absent or null: as before.
    expect(words(run({ ...sky(lone), cardLeft: null }))).toEqual(words(free));
    // A card whose edge is past the box: the words stay right.
    const clear = run({ ...sky(lone), cardLeft: end + 1 });
    expect(below(words(clear)[0]!, heads(clear).right)).toBe(true);
    // A card whose edge the box would pass: the words go below the left-hand arrowhead.
    const passed = run({ ...sky(lone), cardLeft: end - 1 });
    expect(words(passed)).toHaveLength(1);
    expect(below(words(passed)[0]!, heads(passed).left)).toBe(true);
    // With the left-hand place taken too, they are left out; the arrowheads stay.
    const none = run({ ...sky(held([onLeft])), cardLeft: end - 1 });
    expect(words(none)).toEqual([]);
    expect(arrowheads(none)).toHaveLength(2);
    // Not a finite number: no card.
    expect(words(run({ ...sky(lone), cardLeft: Number.NaN }))).toEqual(words(free));
  });

  it('gives way to a leader line where the line, not its note, lies on the left-hand place', () => {
    // A belt tilted so its inner left end sits below its outer one: the "oldest" leader runs down through the place
    // below the left-hand arrowhead, and its text ends lower; a still moon's name takes the right-hand place.
    const tilt = 0.3;
    const blocker = moon('mb', 2.7, 0.5, { name: 'Phobos', speed: 0 });
    const base = held([blocker]);
    const belted: SkyPlanet = {
      ...base,
      belt: { ...base.belt, inner: 1.55, outer: 2.7, squash: 0.4, tilt },
      pieces: pieces([{ mint: 'p1', t: 0.5, phase: 1.5 }]),
    };
    const bare: SkyPlanet = { ...belted, pieces: pieces([]) };
    const control = run(sky(bare));
    // Without the belt's notes the words go left, so the right-hand place is taken and the left-hand one is free.
    const w = words(control);
    expect(w).toHaveLength(1);
    expect(below(w[0]!, heads(control).left)).toBe(true);
    const r = run(sky(belted));
    // With them, the place the words took crosses the "oldest" leader but none of the notes' texts.
    for (const t of r.texts) expect(overlap(boxOf(w[0]!), boxOf(t)), t.text).toBe(false);
    expect(r.texts.map((t) => t.text)).toEqual(expect.arrayContaining(['new arrivals', 'oldest', 'Phobos']));
    expect(words(r)).toEqual([]);
    expect(arrowheads(r)).toHaveLength(2);
  });

  it('gives way to a moon\u2019s disc: right-hand place covered goes left, both covered is left out, the moon turned away is back at the right', () => {
    // Big still moons just above each end: their names sit level with them, clear of the words; their discs reach down
    // over the place below the arrowhead (with the halo and rim round them).
    const right = moon('mr', 3.91, -0.15, { name: 'Ra', speed: 0, radius: 16 });
    const left = moon('ml', 3.91, Math.PI + 0.15, { name: 'Lu', speed: 0, radius: 16 });
    /** Whether a box overlaps the disc of radius r round (cx, cy). */
    const onDisc = (b: Box, cx: number, cy: number, r: number): boolean => {
      const nx = Math.max(b.x, Math.min(cx, b.x + b.w));
      const ny = Math.max(b.y, Math.min(cy, b.y + b.h));
      return Math.hypot(nx - cx, ny - cy) < r;
    };
    const discOf = (m: SkyPlanet['moons'][number], turn = 0) => {
      const at = moonPosition(held([m]).belt, m, 0, turn);
      return { x: 800 + at.x * 30, y: 450 + at.y * 30, r: m.radius };
    };
    // The fixture: the free right-hand place lies over the right moon's disc, and its name does not block it.
    const free = words(run(sky(lone)))[0]!;
    const dr = discOf(right);
    expect(onDisc(boxOf(free), dr.x, dr.y, dr.r)).toBe(true);

    const one = run(sky(held([right])));
    expect(one.texts.some((t) => t.text === 'Ra')).toBe(true);
    const w = words(one);
    expect(w).toHaveLength(1);
    expect(below(w[0]!, heads(one).left)).toBe(true);
    expect(onDisc(boxOf(w[0]!), dr.x, dr.y, dr.r + 2)).toBe(false);

    const both = run(sky(held([right, left])));
    expect(words(both)).toEqual([]);
    expect(arrowheads(both)).toHaveLength(2);

    // Turned a quarter round, the right moon is near the bottom of its orbit: the right-hand place is free again.
    const turned = run(sky(held([right]), { turn: Math.PI / 2 }));
    const back = words(turned);
    expect(back).toHaveLength(1);
    expect(below(back[0]!, heads(turned).right)).toBe(true);
    const dt = discOf(right, Math.PI / 2);
    expect(onDisc(boxOf(back[0]!), dt.x, dt.y, dt.r + 2)).toBe(false);
  });

  it('a moon behind the globe blocks nothing', () => {
    // A flat orbit puts the moon's centre behind the globe at the top of it; so big a disc would reach over both places.
    const hidden = moon('mh', 3.91, -Math.PI / 2, { name: 'Nyx', speed: 0, radius: 80 });
    const base = held([hidden]);
    const p: SkyPlanet = { ...base, belt: { ...base.belt, squash: 0.2, tilt: 0 } };
    expect(moonBehindGlobe(p, moonPosition(p.belt, hidden, 0))).toBe(true);
    const r = run(sky(p));
    const w = words(r);
    expect(w).toHaveLength(1);
    expect(below(w[0]!, heads(r).right)).toBe(true);
  });

  it('never covers the label, a moon name, a note or a leader line, and moves nothing that is drawn, at every timeSec from 0 to 600 in steps of 10', () => {
    const NOTE_LINES = new Set([PALETTE['--gold'], ink(0.6)]);
    const sides = new Set<string>();
    const ov = createOverlay();
    const offOv = createOverlay();
    for (let t = 0; t <= 600; t += 10) {
      const r = run(sky(full, { timeSec: t }), ov);
      const off = run(sky(full, { timeSec: t, turnHint: false }), offOv);
      // Everything else is drawn where it is without the hint.
      expect(r.texts.filter((x) => x.text !== HINT_TEXT), `at ${t}`).toEqual(off.texts);
      const w = words(r);
      expect(w.length, `at ${t}`).toBeLessThanOrEqual(1);
      if (w.length === 0) {
        sides.add('none');
        continue;
      }
      const box = boxOf(w[0]!);
      const h = heads(r);
      sides.add(below(w[0]!, h.right) ? 'right' : below(w[0]!, h.left) ? 'left' : 'elsewhere');
      for (const x of r.texts) if (x.text !== HINT_TEXT) expect(overlap(box, boxOf(x)), `${x.text} at ${t}`).toBe(false);
      // Nor a moon drawn this frame, with its halo.
      for (const m of full.moons) {
        const at = moonPosition(full.belt, m, t);
        if (moonBehindGlobe(full, at)) continue;
        const cx = 800 + at.x * 30;
        const cy = 450 + at.y * 30;
        const nx = Math.max(box.x, Math.min(cx, box.x + box.w));
        const ny = Math.max(box.y, Math.min(cy, box.y + box.h));
        expect(Math.hypot(nx - cx, ny - cy), `${m.mint} at ${t}`).toBeGreaterThanOrEqual(m.radius + 2);
      }
      // A leader line: a note's line, gold for "new arrivals" and ink for the rest (the arrowheads are the other gold paths).
      const heads2 = arrowheads(r);
      const leaders = r.paths.filter((q) => NOTE_LINES.has(q.colour) && !heads2.includes(q));
      expect(leaders).toHaveLength(3);
      for (const q of leaders)
        for (let i = 1; i < q.points.length; i++) {
          const [ax, ay] = q.points[i - 1]!;
          const [bx, by] = q.points[i]!;
          for (let k = 0; k <= 40; k++) {
            const x = ax + ((bx - ax) * k) / 40;
            const y = ay + ((by - ay) * k) / 40;
            expect(x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h, `leader at ${t}`).toBe(false);
          }
        }
    }
    expect(sides.has('elsewhere')).toBe(false);
    expect(sides.has('right')).toBe(true);
  });

  it('is not drawn with turnHint off, on the strip, before the fonts have loaded, or for a planet with nothing to turn', () => {
    expect(words(run(sky(lone, { turnHint: false })))).toEqual([]);
    expect(words(run(sky(lone), createOverlay({ reducedMotion: false, compact: true })))).toEqual([]);
    expect(words(run(sky(lone, { fonts: false })))).toEqual([]);
    const bare = planet('bare', { az: 10, el: 20 }, 30, { rings: [{ colour: PALETTE['--ink'], issuer: '', radius: 35, width: 2 }] });
    const r = run(sky(bare));
    expect(words(r)).toEqual([]);
    expect(r.texts.map((t) => t.text)).toEqual(['BARE', '0 bodies']);
  });
});

describe('the overlay hands pick the names it drew (close-up round, 6)', () => {
  type R = ReturnType<typeof recorder>;
  /** The box a recorded text covers, as the recorder measures it (7 px a character), with a middle baseline. */
  const covers = (r: R, text: string) => {
    const t = r.texts.find((x) => x.text === text)!;
    const w = 7 * text.length;
    return { x: t.align === 'right' ? t.x - w : t.align === 'center' ? t.x - w / 2 : t.x, y: t.y, w };
  };
  function check(b: NameTarget, r: R, text: string): void {
    const c = covers(r, text);
    expect(b.x).toBeCloseTo(c.x, 6);
    expect(b.w).toBeCloseTo(c.w, 6);
    // Level with the text, its middle on the text's middle, as tall as a line of it.
    expect(b.y + b.h / 2).toBeCloseTo(c.y, 6);
    expect(b.h).toBeGreaterThanOrEqual(sizeOf(r.texts.find((x) => x.text === text)!.font));
  }

  it('one constellation box per name drawn, at the name, with the constellation’s id', () => {
    const ov = createOverlay();
    const r = recorder();
    ov.draw(r.ctx, scene([solana]));
    const names = ov.names();
    expect(names.map((n) => [n.kind, n.id])).toEqual([['constellation', 'solana']]);
    check(names[0]!, r, 'Solana');
  });

  it('with a constellation selected on the wide sky, one star box per ticker drawn, by the star’s id, not its text', () => {
    const ov = createOverlay();
    const r = recorder();
    ov.draw(r.ctx, scene([solana], { selection: { constellation: 'solana' } }));
    const names = ov.names();
    const stars = names.filter((n) => n.kind === 'star');
    expect(stars.map((n) => n.id).sort()).toEqual(['a', 'b']);
    check(stars.find((n) => n.id === 'a')!, r, 'A');
    check(stars.find((n) => n.id === 'b')!, r, 'B');
    expect(names.filter((n) => n.kind === 'constellation').map((n) => n.id)).toEqual(['solana']);
    check(names.find((n) => n.kind === 'constellation')!, r, 'Solana');
  });

  it('nothing for a name not drawn: before the fonts load, behind the viewer, or a ticker left to the selected star’s label', () => {
    const ov = createOverlay();
    ov.draw(recorder().ctx, scene([solana], { fonts: false }));
    expect(ov.names()).toEqual([]);
    ov.draw(recorder().ctx, scene([solana], { cam: { az: 190, tilt: -20, zoom: 1 } }));
    expect(ov.names()).toEqual([]);
    const r = recorder();
    ov.draw(r.ctx, scene([solana], { selection: { constellation: 'solana', star: 'a' } }));
    // The selected star carries its own label, not a ticker: only b's ticker is a target.
    expect(ov.names().filter((n) => n.kind === 'star').map((n) => n.id)).toEqual(['b']);
  });

  it('a ticker left out for want of room is no target: the star boxes are the tickers drawn', () => {
    // Five seated stars packed close round one point: not every ticker finds a free side.
    const packed = constellation(
      'packed',
      { az: 10, el: 23 },
      [{ az: 0, el: 0 }, { az: 0.3, el: 0 }, { az: -0.3, el: 0 }, { az: 0, el: 0.3 }, { az: 0, el: -0.3 }],
      [[0, 1], [0, 2], [0, 3], [0, 4]],
      ['s0', 's1', 's2', 's3', 's4'],
    );
    const ov = createOverlay();
    const r = recorder();
    ov.draw(r.ctx, scene([packed], { selection: { constellation: 'packed' } }));
    const tickers = r.texts.filter((t) => /^S\d$/.test(t.text)).map((t) => t.text.toLowerCase());
    expect(tickers.length).toBeLessThan(5);
    expect(ov.names().filter((n) => n.kind === 'star').map((n) => n.id).sort()).toEqual(tickers.sort());
  });

  it('on the strip the name is a target and no ticker is', () => {
    const ov = createOverlay({ reducedMotion: false, compact: true });
    ov.draw(recorder().ctx, scene([solana], { selection: { constellation: 'solana' } }));
    expect(ov.names().map((n) => [n.kind, n.id])).toEqual([['constellation', 'solana']]);
  });

  it('keeps one array and its boxes from frame to frame', () => {
    const ov = createOverlay();
    ov.draw(recorder().ctx, scene([solana], { selection: { constellation: 'solana' } }));
    const first = ov.names();
    const boxes = [...first];
    ov.draw(recorder().ctx, scene([solana], { selection: { constellation: 'solana' } }));
    expect(ov.names()).toBe(first);
    for (const b of ov.names()) expect(boxes).toContain(b);
  });
});
