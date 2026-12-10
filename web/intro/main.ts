// The intro page (design 7.3), served by the development server at /intro/ and never built into the site.
//   /intro/            plays the intro in real time, for review;
//   /intro/?frame=<n>  shows frame n alone;
//   /intro/?record=1   draws frames 0 to the last in order and posts each as PNG to /__intro/frame/<n>.
// Frame n is drawn from n alone. The first four shots are the commercial (commercial.ts), drawn at 1600 x 900 and
// scaled by 1.2; 'reveal' is the site's real sky (realsky.ts), its stacked canvases drawn onto the output in the same
// task they are drawn, cross-faded from the belt's last picture, with the title over them from half way.

import '../src/theme/fonts.css';
import './intro.css';
import { PALETTE, TYPE, withAlpha } from '../src/scene/palette.js';
import { drawCommercial, LOOK, type Logos } from './commercial.js';
import { CAPTION_A, CAPTION_B, PADS, SKIP_WORDS, TITLE } from './pads.js';
import { createRealSky, LAYOUT, type RealSky } from './realsky.js';
import { at, FPS, parseTimeline, shotOf } from './timeline.js';
import timing from './timing.json';

const T = parseTimeline(timing);
const OUT = { w: Math.round(LOOK.w * LAYOUT.dpr), h: Math.round(LOOK.h * LAYOUT.dpr) };
/** The cut from 'belt' to 'reveal': the belt's last picture fades out over the real sky for this long. */
const CROSSFADE_SEC = 0.5;
/** The title: from this fraction of 'reveal', faded in over TITLE_FADE_SEC, centred, in the display face. */
const TITLE_FROM_K = 0.5;
const TITLE_FADE_SEC = 0.8;
const TITLE_PX = 112;
/** The veil behind the title: an ellipse of the sky's paper, fading to nothing at its edge. */
const TITLE_VEIL = { rx: 560, ry: 150, alpha: 0.72 };

const canvas = document.getElementById('out') as HTMLCanvasElement;
const host = document.getElementById('sky-host') as HTMLElement;
const statusLine = document.getElementById('status') as HTMLElement;
canvas.width = OUT.w;
canvas.height = OUT.h;
const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

function say(text: string, state: 'loading' | 'ready' | 'done' | 'error'): void {
  statusLine.textContent = text;
  document.title = `Intro: ${text}`;
  document.body.dataset['state'] = state;
}

/** A logo from .superpowers/video/logos/, or null when it is absent or not an image (the pad is lettered instead). */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      img.decode().then(
        () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null),
        () => resolve(null),
      );
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Every pad's logo, PNG first then SVG; each one's load or failure is awaited. */
async function loadLogos(): Promise<Logos> {
  const logos = new Map<string, CanvasImageSource>();
  await Promise.all(
    PADS.map(async (pad) => {
      for (const ext of ['png', 'svg']) {
        const img = await loadImage(`/__intro/logos/${pad.logo}.${ext}`);
        if (img !== null) {
          logos.set(pad.logo, img);
          return;
        }
      }
    }),
  );
  return logos;
}

/** Every face the stylesheet declares, and the subsets every word on screen needs, loaded before frame 0. */
async function loadFonts(): Promise<void> {
  const words = [...PADS.map((p) => p.name), CAPTION_A, CAPTION_B, SKIP_WORDS, TITLE].join(' ');
  const specs = [`400 40px ${TYPE['--font-display']}`, `700 40px ${TYPE['--font-display']}`, `400 16px ${TYPE['--font-text']}`, `italic 400 16px ${TYPE['--font-text']}`, `600 16px ${TYPE['--font-text']}`];
  await Promise.all(specs.map((s) => document.fonts.load(s, words).catch(() => [])));
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => null)));
  await document.fonts.ready;
}

let logos: Logos = new Map();
let sky: RealSky | null = null;
let beltLast: HTMLCanvasElement | null = null;

/** The belt's last frame, drawn once: what the cut to 'reveal' fades out from. */
function beltPicture(): HTMLCanvasElement {
  if (beltLast !== null) return beltLast;
  const c = document.createElement('canvas');
  c.width = OUT.w;
  c.height = OUT.h;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.setTransform(LAYOUT.dpr, 0, 0, LAYOUT.dpr, 0, 0);
  drawCommercial(g, T, Math.round(shotOf(T, 'belt').end * FPS) - 1, logos);
  beltLast = c;
  return c;
}

function drawTitle(alpha: number): void {
  ctx.save();
  ctx.setTransform(LAYOUT.dpr, 0, 0, LAYOUT.dpr, 0, 0);
  // A soft veil of the sky's paper behind the word, so it reads over the planets without hiding them.
  const veil = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  veil.addColorStop(0, PALETTE['--paper']);
  veil.addColorStop(1, withAlpha(PALETTE['--paper'], 0));
  ctx.save();
  ctx.translate(LOOK.w / 2, LOOK.h / 2);
  ctx.scale(TITLE_VEIL.rx, TITLE_VEIL.ry);
  ctx.globalAlpha = alpha * TITLE_VEIL.alpha;
  ctx.fillStyle = veil;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
  ctx.globalAlpha = alpha;
  ctx.font = `400 ${TITLE_PX}px ${TYPE['--font-display']}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = PALETTE['--paper'];
  ctx.shadowBlur = 28;
  ctx.fillStyle = PALETTE['--ink'];
  ctx.fillText(TITLE, LOOK.w / 2, LOOK.h / 2);
  ctx.restore();
}

/** Draws frame `f` on the output canvas, from f alone. */
function drawFrame(f: number): void {
  const { shot, k } = at(T, f);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, OUT.w, OUT.h);
  ctx.restore();
  if (shot.id !== 'reveal') {
    ctx.save();
    ctx.setTransform(LAYOUT.dpr, 0, 0, LAYOUT.dpr, 0, 0);
    drawCommercial(ctx, T, f, logos);
    ctx.restore();
    return;
  }
  const real = sky as RealSky;
  real.draw(f, k);
  // In this same task: the WebGL layer is read before the browser presents and clears it.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const layer of real.canvases) ctx.drawImage(layer, 0, 0, OUT.w, OUT.h);
  const into = f / FPS - shot.start;
  if (into < CROSSFADE_SEC) {
    ctx.globalAlpha = 1 - smooth(into / CROSSFADE_SEC);
    ctx.drawImage(beltPicture(), 0, 0);
  }
  ctx.restore();
  if (k >= TITLE_FROM_K) {
    const titleSec = f / FPS - (shot.start + TITLE_FROM_K * (shot.end - shot.start));
    drawTitle(smooth(titleSec / TITLE_FADE_SEC));
  }
}

/** The page stops: the message on the canvas and under it. */
function stop(message: string): void {
  ctx.save();
  ctx.setTransform(LAYOUT.dpr, 0, 0, LAYOUT.dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE['--paper'];
  ctx.fillRect(0, 0, LOOK.w, LOOK.h);
  ctx.fillStyle = PALETTE['--ink'];
  ctx.font = `400 28px ${TYPE['--font-text']}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(message, LOOK.w / 2, LOOK.h / 2);
  ctx.restore();
  say(message, 'error');
}

function play(): void {
  let startMs: number | null = null;
  const tick = (ms: number): void => {
    startMs ??= ms;
    const f = Math.floor(((ms - startMs) / 1000) * FPS);
    if (f >= T.frames) {
      drawFrame(T.frames - 1);
      say('Played. Click the picture to play again.', 'done');
      return;
    }
    drawFrame(f);
    requestAnimationFrame(tick);
  };
  canvas.onclick = () => {
    if (document.body.dataset['state'] !== 'done') return;
    say('Playing', 'ready');
    startMs = null;
    requestAnimationFrame(tick);
  };
  say('Playing', 'ready');
  requestAnimationFrame(tick);
}

function still(raw: string): void {
  if (!/^[0-9]{1,5}$/.test(raw) || Number(raw) >= T.frames) {
    stop(`frame must be a whole number from 0 to ${T.frames - 1}`);
    return;
  }
  drawFrame(Number(raw));
  say(`Frame ${raw} of ${T.frames}`, 'done');
}

async function record(): Promise<void> {
  say(`Saved 0 of ${T.frames}`, 'ready');
  for (let f = 0; f < T.frames; f += 1) {
    drawFrame(f);
    // toBlob copies the canvas as it is now; the post's answer is awaited before the next frame is drawn.
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob === null) throw new Error(`Frame ${f} could not be made into a PNG`);
    const res = await fetch(`/__intro/frame/${f}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob });
    if (res.status !== 201) throw new Error(`Frame ${f} was refused (${res.status}): ${await res.text()}`);
    say(`Saved ${f + 1} of ${T.frames}`, f + 1 === T.frames ? 'done' : 'ready');
  }
}

async function main(): Promise<void> {
  say('Loading', 'loading');
  await loadFonts();
  logos = await loadLogos();
  sky = await createRealSky(host);
  const params = new URLSearchParams(window.location.search);
  if (params.get('record') === '1') await record();
  else if (params.has('frame')) still(params.get('frame') ?? '');
  else play();
}

main().catch((e: unknown) => stop(e instanceof Error ? e.message : String(e)));
