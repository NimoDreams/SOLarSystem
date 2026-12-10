// The intro page's two development-only endpoints (design 7.3), in `vite dev` only, never in a build or `vite preview`:
//   GET  /__intro/logos/<stem>.(png|svg)  a launchpad's logo, or the followed coin's image, from <videoDir>/logos/, read only;
//   POST /__intro/frame/<n>               one frame of the intro as PNG, written once to <videoDir>/frames/NNNNN.png.
// The pattern is web/scripts/sample-data-plugin.ts. It never lists a folder, never serves a file outside logos/ and
// never writes outside frames/. <videoDir> is .superpowers/video/, which git ignores.
import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Connect, Plugin } from 'vite';
import { PADS, TOKEN_LOGO } from '../intro/pads.js';
import { parseTimeline } from '../intro/timeline.js';
import timing from '../intro/timing.json' with { type: 'json' };

/** A frame is 1920 x 1080 PNG; one larger than this is refused unread. */
export const MAX_FRAME_BYTES = 12 * 1024 * 1024;
/** A logo larger than this is not served. */
const MAX_LOGO_BYTES = 8 * 1024 * 1024;

const LOGOS = '/__intro/logos/';
const FRAME = '/__intro/frame/';
/** The image stems the intro asks for, and only those: the four pads' logos and the followed coin's image. */
export const LOGO_STEMS: ReadonlySet<string> = new Set([...PADS.map((p) => p.logo), TOKEN_LOGO]);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const pathOf = (url: string): string => url.split(/[?#]/, 1)[0] ?? '';

/** The image file for a request URL: one of LOGO_STEMS, .png or .svg, directly in `logosDir`; null for anything else. */
export function logoFileFor(url: string, logosDir: string): string | null {
  const pathname = pathOf(url);
  if (!pathname.startsWith(LOGOS)) return null;
  // Taken as written: no decoding, so no escape can name another folder.
  const m = /^([a-z0-9][a-z0-9-]*)\.(png|svg)$/.exec(pathname.slice(LOGOS.length));
  if (m === null || !LOGO_STEMS.has(m[1]!)) return null;
  return path.join(logosDir, `${m[1]}.${m[2]}`);
}

/** The file a frame post writes: frames/NNNNN.png for 0 <= n < frames, digits only; null for anything else. */
export function frameFileFor(url: string, framesDir: string, frames: number): string | null {
  const pathname = pathOf(url);
  if (!pathname.startsWith(FRAME)) return null;
  const rest = pathname.slice(FRAME.length);
  if (!/^[0-9]{1,5}$/.test(rest)) return null;
  const n = Number(rest);
  if (!Number.isInteger(n) || n < 0 || n >= frames) return null;
  return path.join(framesDir, `${String(n).padStart(5, '0')}.png`);
}

function answer(res: ServerResponse, status: number, text: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(text);
}

/** Whether these first bytes are a PNG or an SVG document. */
function imageKind(bytes: Buffer, ext: string): 'image/png' | 'image/svg+xml' | null {
  if (ext === 'png') return bytes.subarray(0, 8).equals(PNG_SIGNATURE) ? 'image/png' : null;
  const head = bytes.subarray(0, 1024).toString('utf8').replace(/^\ufeff/, '').trimStart();
  return /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head) ? 'image/svg+xml' : null;
}

/** A regular file, not a link, read whole if it is no larger than `max`; null otherwise. */
function readSmallFile(file: string, max: number): Buffer | null {
  let fd: number;
  try {
    // O_NOFOLLOW: a link in logos/ is not followed out of it.
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size === 0 || st.size > max) return null;
    const buf = Buffer.alloc(st.size);
    let at = 0;
    while (at < buf.length) {
      const n = readSync(fd, buf, at, buf.length - at, at);
      if (n === 0) return null;
      at += n;
    }
    return buf;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

function serveLogo(req: IncomingMessage, res: ServerResponse, logosDir: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    answer(res, 405, 'Method not allowed');
    return;
  }
  const file = logoFileFor(req.url ?? '', logosDir);
  const bytes = file === null ? null : readSmallFile(file, MAX_LOGO_BYTES);
  const kind = file === null || bytes === null ? null : imageKind(bytes, path.extname(file).slice(1));
  if (bytes === null || kind === null) {
    answer(res, 404, 'Not found');
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', kind);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // An SVG opened on its own runs nothing.
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

/** The request comes from a page of this server: its Origin is http(s)://<its own Host>. */
function ownOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string' || host === '') return false;
  return origin === `http://${host}` || origin === `https://${host}`;
}

/** The body, or 'large' once it passes `max` (what follows is drained and dropped). */
function readBody(req: IncomingMessage, max: number): Promise<Buffer | 'large'> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (chunk: Buffer) => {
      if (over) return;
      size += chunk.length;
      if (size > max) {
        over = true;
        parts.length = 0;
        return;
      }
      parts.push(chunk);
    });
    req.on('end', () => resolve(over ? 'large' : Buffer.concat(parts)));
    req.on('error', reject);
  });
}

async function saveFrame(req: IncomingMessage, res: ServerResponse, framesDir: string, frames: number): Promise<void> {
  if (req.method !== 'POST') {
    answer(res, 405, 'Method not allowed');
    return;
  }
  if (!ownOrigin(req)) {
    answer(res, 403, 'Forbidden: not this server\'s own page');
    return;
  }
  const file = frameFileFor(req.url ?? '', framesDir, frames);
  if (file === null) {
    answer(res, 404, 'Not found');
    return;
  }
  const declared = Number(req.headers['content-length'] ?? '');
  if (Number.isFinite(declared) && declared > MAX_FRAME_BYTES) {
    answer(res, 413, 'Too large');
    req.resume();
    return;
  }
  const body = await readBody(req, MAX_FRAME_BYTES);
  if (body === 'large') {
    answer(res, 413, 'Too large');
    return;
  }
  if (!body.subarray(0, 8).equals(PNG_SIGNATURE)) {
    answer(res, 415, 'Not a PNG');
    return;
  }
  mkdirSync(framesDir, { recursive: true });
  try {
    // 'wx': written once; a frame already there is never replaced.
    writeFileSync(file, body, { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') answer(res, 409, `Frame ${path.basename(file)} is already saved: empty frames/ to record again`);
    else answer(res, 500, 'Could not write the frame');
    return;
  }
  answer(res, 201, 'Saved');
}

/** The endpoints' middleware over `videoDir` (logos/ read, frames/ written), for a timeline of `frames` frames. */
export function introMiddleware(videoDir: string, frames: number): Connect.NextHandleFunction {
  const logosDir = path.join(videoDir, 'logos');
  const framesDir = path.join(videoDir, 'frames');
  return (req, res, next) => {
    const url = req.url ?? '';
    if (!url.startsWith('/__intro/')) {
      next();
      return;
    }
    if (url.startsWith(LOGOS)) {
      serveLogo(req, res, logosDir);
      return;
    }
    if (url.startsWith(FRAME)) {
      saveFrame(req, res, framesDir, frames).catch(() => {
        if (!res.headersSent) answer(res, 500, 'Could not save the frame');
      });
      return;
    }
    answer(res, 404, 'Not found');
  };
}

/** The Vite plugin, development server only; `videoDir` is .superpowers/video/. */
export function introPlugin(videoDir: string): Plugin {
  const frames = parseTimeline(timing).frames;
  return {
    name: 'solarsystem-intro',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(introMiddleware(videoDir, frames));
    },
  };
}
