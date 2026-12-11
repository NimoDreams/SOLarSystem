// The intro page (design 7.3), served by the development server at /intro/ and never built into the site.
//   /intro/            plays the intro in real time, for review;
//   /intro/?frame=<n>  shows frame n alone;
//   /intro/?record=1   draws frames 0 to the last in order and posts each as PNG to /__intro/frame/<n>.
// Frame n is drawn from n alone. The first four shots are the commercial (commercial.ts), drawn at 1600 x 900 and
// scaled by 1.2; 'reveal' is the site's real sky (realsky.ts), its stacked canvases drawn onto the output in the same
// task they are drawn. For LOOK.reveal.handoverSec the belt carries on, still moving, cross-fading out over the sky,
// which frames Nvidia where the belt drew it; the title comes in at LOOK.reveal.titleFromSec.

import '../src/theme/fonts.css';
import './intro.css';
import { PALETTE, TYPE, withAlpha } from '../src/scene/palette.js';
import { drawCommercial, LOOK, type Logos } from './commercial.js';
import { CAPTION_A, CAPTION_B, PADS, TITLE, TOKEN_LOGO } from './pads.js';
import { createRealSky, LAYOUT, type RealSky } from './realsky.js';
import { at, FPS, parseTimeline } from './timeline.js';
import timing from './timing.json';

const T = parseTimeline(timing);
const OUT = { w: Math.round(LOOK.w * LAYOUT.dpr), h: Math.round(LOOK.h * LAYOUT.dpr) };
/** The title, centred, in the display face; when it comes in is LOOK.reveal. */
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

/** An image from .superpowers/video/logos/, or null when it is absent or not an image (a pad is lettered instead). */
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

/** Every pad's logo, PNG first then SVG, and the followed coin's image, PNG only; each one's load or failure is awaited. */
async function loadLogos(): Promise<Logos> {
  const logos = new Map<string, CanvasImageSource>();
  const wanted: Array<[string, string[]]> = [...PADS.map((pad): [string, string[]] => [pad.logo, ['png', 'svg']]), [TOKEN_LOGO, ['png']]];
  await Promise.all(
    wanted.map(async ([stem, exts]) => {
      for (const ext of exts) {
        const img = await loadImage(`/__intro/logos/${stem}.${ext}`);
        if (img !== null) {
          logos.set(stem, img);
          return;
        }
      }
    }),
  );
  return logos;
}

/** Every face the stylesheet declares, and the subsets every word on screen needs, loaded before frame 0. */
async function loadFonts(): Promise<void> {
  const words = [...PADS.map((p) => p.name), CAPTION_A, CAPTION_B, TITLE].join(' ');
  const specs = [`400 40px ${TYPE['--font-display']}`, `italic 400 40px ${TYPE['--font-display']}`, `700 40px ${TYPE['--font-display']}`, `400 16px ${TYPE['--font-text']}`, `italic 400 16px ${TYPE['--font-text']}`, `600 16px ${TYPE['--font-text']}`];
  await Promise.all(specs.map((s) => document.fonts.load(s, words).catch(() => [])));
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => null)));
  await document.fonts.ready;
}

let logos: Logos = new Map();
let sky: RealSky | null = null;
let handover: CanvasRenderingContext2D | null = null;

/** Frame `f` of the commercial on a canvas of its own: in 'reveal', the belt carried on, which the cut fades out. */
function commercialPicture(f: number): HTMLCanvasElement {
  if (handover === null) {
    const c = document.createElement('canvas');
    c.width = OUT.w;
    c.height = OUT.h;
    handover = c.getContext('2d') as CanvasRenderingContext2D;
  }
  handover.setTransform(LAYOUT.dpr, 0, 0, LAYOUT.dpr, 0, 0);
  drawCommercial(handover, T, f, logos);
  return handover.canvas;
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
  const R = LOOK.reveal;
  if (into < R.handoverSec) {
    // The belt, still moving, fades out over the sky: from the first frame the sky shows through, never black.
    ctx.globalAlpha = 1 - smooth((into + 1 / FPS) / (R.handoverSec + 1 / FPS));
    ctx.drawImage(commercialPicture(f), 0, 0);
  }
  ctx.restore();
  if (into >= R.titleFromSec) drawTitle(smooth((into - R.titleFromSec) / R.titleFadeSec));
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

/** The canvas as it is now, as PNG bytes; null when the browser gives no PNG. */
function pngBytes(source: HTMLCanvasElement): Uint8Array<ArrayBuffer> | null {
  const url = source.toDataURL('image/png');
  const head = 'data:image/png;base64,';
  if (!url.startsWith(head)) return null;
  const text = atob(url.slice(head.length));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes;
}

async function record(): Promise<void> {
  say(`Saved 0 of ${T.frames}`, 'ready');
  for (let f = 0; f < T.frames; f += 1) {
    drawFrame(f);
    // The PNG is sent as plain bytes, not as a Blob. Measured in headless Chromium: with toBlob and a Blob body
    // the post of frame 312 failed every time with ERR_BLOB_OUT_OF_MEMORY, and forcing garbage collection did
    // not help. toDataURL is synchronous, so the frame is captured before anything is awaited.
    const body = pngBytes(canvas);
    if (body === null) throw new Error(`Frame ${f} could not be made into a PNG`);
    const res = await fetch(`/__intro/frame/${f}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body });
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
