import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { findSensitive } from '../../scripts/check-sensitive.mjs';
import { htmlPolicyProblems, read, WEB, walk } from './helpers.js';

const DIST = path.join(WEB, 'dist');

function distFiles(): string[] {
  if (!existsSync(path.join(DIST, 'index.html'))) throw new Error('web/dist is missing: run npm run build');
  return walk(DIST);
}

const isText = (buf: Buffer): boolean => !buf.subarray(0, 8000).includes(0);

/** The script index.html loads: the entry. */
function entryScript(): string {
  const html = read(path.join(DIST, 'index.html'));
  const src = /<script[^>]*\ssrc="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  if (src === undefined) throw new Error('index.html loads no script');
  return path.join(DIST, src);
}

/** A mint address from the sample data, which must never reach a build. */
function sampleMint(): string {
  const moons = gunzipSync(readFileSync(path.join(WEB, 'sample/data/v1/moons.json.gz'))).toString('utf8');
  const mint = /"([1-9A-HJ-NP-Za-km-z]{32,44})"/.exec(moons)?.[1];
  if (mint === undefined) throw new Error('no mint found in the sample');
  return mint;
}

describe('the built site', () => {
  it('the built index.html references only its own files', () => {
    distFiles();
    const html = read(path.join(DIST, 'index.html'));
    expect(htmlPolicyProblems(html)).toEqual([]);
    const refs = [...html.matchAll(/\s(?:src|href)\s*=\s*"([^"]*)"/g)].map((m) => m[1] ?? '');
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      if (ref.startsWith('?')) continue;
      expect(ref, ref).toMatch(/^\/(?!\/)/);
      expect(existsSync(path.join(DIST, ref.replace(/[?#].*$/, ''))), ref).toBe(true);
    }
  });

  it('assets are hashed files, and the stylesheets use no other host', () => {
    distFiles();
    const assets = readdirSync(path.join(DIST, 'assets'));
    expect(assets.some((f) => f.endsWith('.js'))).toBe(true);
    expect(assets.some((f) => f.endsWith('.css'))).toBe(true);
    for (const f of assets) expect(f).toMatch(/-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/);
    for (const f of assets.filter((a) => a.endsWith('.css'))) {
      expect(read(path.join(DIST, 'assets', f))).not.toMatch(/url\(\s*['"]?(?:https?:)?\/\//);
    }
  });

  it('no built file contains the CoinGecko API host, the key header name, or sample data', () => {
    const mint = sampleMint();
    const files = distFiles();
    expect(files.some((f) => f.includes(`${path.sep}data${path.sep}`) || f.endsWith('.gz'))).toBe(false);
    for (const file of files) {
      const text = readFileSync(file).toString('latin1');
      expect(text.includes('pro-api.coingecko.com'), file).toBe(false);
      expect(text.toLowerCase().includes('x-cg-pro-api-key'), file).toBe(false);
      expect(text.includes(mint), file).toBe(false);
    }
  });

  it('404.html is in dist and carries the attribution', () => {
    distFiles();
    const html = read(path.join(DIST, '404.html'));
    expect(html).toContain('Data by CoinGecko API');
    expect(htmlPolicyProblems(html)).toEqual([]);
  });

  it('holds exactly the files the runbook uploads: the two pages, the 404 stylesheet and the assets folder', () => {
    distFiles();
    expect(readdirSync(DIST).sort()).toEqual(['404.css', '404.html', 'assets', 'index.html']);
    // The link icons are files of the site itself: the policy allows images from 'self'.
    for (const f of readdirSync(path.join(DIST, 'assets'))) expect(f, f).toMatch(/\.(?:js|css|woff2|svg|png)$/);
  });

  it('404.html names the site, links home and uses only its own stylesheet', () => {
    distFiles();
    const html = read(path.join(DIST, '404.html'));
    expect(html).toMatch(/<title>[^<]*SOLarSystem[^<]*<\/title>/);
    expect(html).toContain('href="/"');
    const refs = [...html.matchAll(/\s(?:src|href)\s*=\s*"([^"]*)"/g)].map((m) => m[1] ?? '');
    for (const ref of refs.filter((r) => r !== '/')) {
      expect(ref, ref).toMatch(/^\/(?!\/)/);
      expect(existsSync(path.join(DIST, ref)), ref).toBe(true);
    }
  });

  it('no page has a javascript: URL, and no stylesheet imports another file or names a host', () => {
    const files = distFiles();
    for (const file of files.filter((f) => f.endsWith('.html'))) expect(read(file), file).not.toMatch(/javascript:/i);
    const sheets = files.filter((f) => f.endsWith('.css'));
    expect(sheets.map((f) => path.basename(f))).toContain('404.css');
    for (const file of sheets) {
      const css = read(file);
      expect(css, file).not.toMatch(/@import/i);
      expect(css, file).not.toMatch(/url\(\s*['"]?(?:[a-z][a-z0-9+.-]*:|\/\/)/i);
    }
  });

  it('the entry script names no host but the fixed link patterns, the scene chunks only what three.js ships, and none opens another kind of connection', () => {
    // React's error-page link and the SVG and MathML namespaces are inert strings; the rest are the patterns in
    // shared/src/links.ts.
    const allowed = ['dexscreener.com', 'pump.fun', 'raydium.io', 'react.dev', 'solscan.io', 'www.geckoterminal.com', 'www.w3.org'];
    // three.js names one URL, the XHTML namespace it creates its canvas in: allowed by exact string, nothing else.
    const threeShips = ['http://www.w3.org/1999/xhtml'];
    const entry = entryScript();
    const scripts = distFiles().filter((f) => f.endsWith('.js'));
    expect(scripts).toContain(entry);
    for (const file of scripts) {
      const js = read(file);
      if (file === entry) {
        const hosts = new Set([...js.matchAll(/[a-z][a-z0-9+.-]*:\/\/([a-z0-9.-]+)/gi)].map((m) => (m[1] ?? '').toLowerCase()));
        expect([...hosts].filter((h) => !allowed.includes(h)), file).toEqual([]);
      } else {
        const urls = new Set([...js.matchAll(/[a-z][a-z0-9+.-]*:\/\/[^\s"'`)\\]*/gi)].map((m) => m[0]));
        expect([...urls].filter((u) => !threeShips.includes(u)), file).toEqual([]);
      }
      for (const api of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'localStorage']) expect(js.includes(api), `${file}: ${api}`).toBe(false);
      // No Function constructor anywhere (neither React nor three.js needs one).
      expect(js, `${file}: Function(`).not.toMatch(/\bFunction\s*\(/);
    }
  });

  it('loads the sky on demand: the entry imports one chunk, which imports one more, and nothing else is imported at run time', () => {
    const entry = entryScript();
    const scripts = distFiles().filter((f) => f.endsWith('.js'));
    const dynamic = (file: string): string[] => [...read(file).matchAll(/\bimport\s*\(\s*([^)]*)\)/g)].map((m) => m[1]!.trim());
    const target = (spec: string): string => path.join(path.dirname(entry), spec.replace(/^[`'"]\.\/|[`'"]$/g, ''));
    // The entry's one dynamic import is the sky's chunk; the sky's one is the renderer's (three.js); that has none.
    const fromEntry = dynamic(entry);
    expect(fromEntry).toHaveLength(1);
    const sky = target(fromEntry[0]!);
    expect(path.basename(sky)).toMatch(/^SkyView-[A-Za-z0-9_-]{8}\.js$/);
    const fromSky = dynamic(sky);
    expect(fromSky).toHaveLength(1);
    const renderer = target(fromSky[0]!);
    expect(path.basename(renderer)).toMatch(/^renderer-[A-Za-z0-9_-]{8}\.js$/);
    expect(dynamic(renderer)).toEqual([]);
    expect([...scripts].sort()).toEqual([entry, sky, renderer].sort());
  });

  it('keeps three.js out of the entry script and its stylesheet, in a chunk of its own under assets/', () => {
    const entry = entryScript();
    const html = read(path.join(DIST, 'index.html'));
    const sheet = /<link[^>]*rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"/.exec(html)?.[1];
    expect(sheet).toBeDefined();
    for (const file of [entry, path.join(DIST, sheet!)]) {
      for (const mark of ['WebGLRenderer', 'gl_PointSize', 'sky-layer']) expect(read(file).includes(mark), `${file}: ${mark}`).toBe(false);
    }
    const others = distFiles().filter((f) => f.endsWith('.js') && f !== entry);
    expect(others.some((f) => path.dirname(f) === path.join(DIST, 'assets') && read(f).includes('WebGLRenderer'))).toBe(true);
  });

  it('keeps exactly three script files in assets', () => {
    distFiles();
    expect(readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js'))).toHaveLength(3);
  });

  it('every image the built scripts and stylesheets name is a file of the site itself or a data: URI', () => {
    const files = distFiles().filter((f) => f.endsWith('.js') || f.endsWith('.css'));
    const images = files.flatMap((file) =>
      [...read(file).matchAll(/["'`(]([^"'`()\s]*\.(?:svg|png|jpe?g|gif|webp|avif|ico|bmp))(?=["'`)])/gi)].map((m) => ({ file, ref: m[1]! })),
    );
    // The three link icons, at least, are named.
    expect(images.length).toBeGreaterThanOrEqual(3);
    for (const { file, ref } of images) {
      if (ref.startsWith('data:')) continue;
      expect(ref, `${file}: ${ref}`).toMatch(/^\/assets\/[^/]+$/);
      expect(existsSync(path.join(DIST, ref)), `${file}: ${ref}`).toBe(true);
    }
  });

  it('serves the three link icons byte for byte as they are in the source', () => {
    const assets = readdirSync(path.join(DIST, 'assets'));
    const icons = path.join(WEB, 'src/cards/icons');
    for (const name of readdirSync(icons)) {
      const [stem, ext] = name.split('.');
      const built = assets.filter((f) => f.startsWith(`${stem}-`) && f.endsWith(`.${ext}`));
      expect(built, name).toHaveLength(1);
      expect(readFileSync(path.join(DIST, 'assets', built[0]!)).equals(readFileSync(path.join(icons, name))), name).toBe(true);
    }
  });

  it('holds no trace of the dev-only stress switch or its label', () => {
    for (const file of distFiles().filter((f) => isText(readFileSync(f)))) {
      const text = read(file);
      expect(text.toLowerCase().includes('stress'), file).toBe(false);
      expect(text.includes('sample bodies repeated'), file).toBe(false);
    }
  });

  it('holds no trace of the dev-only replay switch, its label or its surging and turned ranks', () => {
    for (const file of distFiles().filter((f) => isText(readFileSync(f)))) {
      const text = read(file);
      for (const mark of ['replaySample', 'launches replayed', 'drawn surging', 'ranks turned', 'development only']) expect(text.includes(mark), `${file}: ${mark}`).toBe(false);
    }
  });

  it('the source reaches three.js only through the renderer, which only SkyView loads, on demand', () => {
    const src = path.join(WEB, 'src');
    const rel = (f: string): string => path.relative(src, f).split(path.sep).join('/');
    const sources = walk(src).filter((f) => /\.tsx?$/.test(f));
    // three.js by name only, and only from the files of scene/render/.
    const three = sources.filter((f) => /from\s+'three[^']*'|import\(\s*'three/.test(read(f)));
    expect(three.length).toBeGreaterThan(0);
    for (const f of three) {
      expect(rel(f), rel(f)).toMatch(/^scene\/render\//);
      expect(read(f), rel(f)).not.toMatch(/'three\/[^']*'/);
    }
    // Nothing outside scene/render/ imports from it, except SkyView's one dynamic import of the renderer.
    const reach = (f: string): string[] => [...read(f).matchAll(/(import\s*\(|from)\s*'([^']*render\/[^']*)'/g)].map((m) => `${m[1]!.startsWith('import') ? 'dynamic' : 'static'} ${m[2]}`);
    const outside = sources.filter((f) => !rel(f).startsWith('scene/render/') && reach(f).length > 0);
    expect(outside.map(rel)).toEqual(['scene/SkyView.tsx']);
    expect(reach(outside[0]!)).toEqual(['dynamic ./render/renderer.js']);
    // SkyView itself is reached only by the page's one dynamic import of it, never statically.
    const users = sources.filter((f) => /SkyView\.js'/.test(read(f)));
    expect(users.map(rel)).toEqual(['App.tsx']);
    expect([...read(users[0]!).matchAll(/SkyView\.js'/g)]).toHaveLength(1);
    expect(read(users[0]!)).toMatch(/=>\s*import\('\.\/scene\/SkyView\.js'\)/);
    // The compass strip is drawn by the sky alone, so it is in the sky's chunk.
    expect(sources.filter((f) => /Compass\.js'/.test(read(f))).map(rel)).toEqual(['scene/SkyView.tsx']);
  });

  it('in web/intro/ only realsky.ts reaches the site\'s drawing code', () => {
    const intro = path.join(WEB, 'intro');
    const reaching = walk(intro)
      .filter((f) => /\.(ts|html)$/.test(f))
      .filter((f) => /(?:from\s*|import\s*\(\s*)'[^']*src\/scene\/render\//.test(read(f)))
      .map((f) => path.relative(intro, f).split(path.sep).join('/'));
    expect(reaching).toEqual(['realsky.ts']);
  });

  it('the built site holds no part of the intro', () => {
    expect(distFiles().some((f) => /intro/i.test(path.relative(DIST, f)))).toBe(false);
    for (const file of distFiles().filter((f) => isText(readFileSync(f)))) {
      for (const mark of ['__intro', 'drawCommercial', 'Launch drawn from', 'In a world', 'super-inu']) expect(read(file).includes(mark), `${file}: ${mark}`).toBe(false);
    }
  });

  it('no text file has a raw control, bidi or zero-width character', () => {
    const text = distFiles().filter((f) => isText(readFileSync(f)));
    for (const file of text) {
      expect(read(file), file).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u2028\u2029]/);
    }
  });

  it('every file in web/dist passes findSensitive', () => {
    // Binary files (the fonts) are skipped, as scripts/check-sensitive.mjs skips them.
    const text = distFiles().filter((f) => isText(readFileSync(f)));
    expect(text.length).toBeGreaterThan(0);
    for (const file of text) expect(findSensitive(read(file)), file).toEqual([]);
  });
});
