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
    for (const f of readdirSync(path.join(DIST, 'assets'))) expect(f, f).toMatch(/\.(?:js|css|woff2)$/);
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

  it('the built script names no host but the fixed link patterns, and opens no other kind of connection', () => {
    // React's error-page link and the SVG namespace are inert strings; the rest are the patterns in shared/src/links.ts.
    const allowed = ['pump.fun', 'raydium.io', 'react.dev', 'solscan.io', 'www.geckoterminal.com', 'www.w3.org'];
    const scripts = distFiles().filter((f) => f.endsWith('.js'));
    expect(scripts.length).toBe(1);
    for (const file of scripts) {
      const js = read(file);
      const hosts = new Set([...js.matchAll(/[a-z][a-z0-9+.-]*:\/\/([a-z0-9.-]+)/gi)].map((m) => (m[1] ?? '').toLowerCase()));
      expect([...hosts].filter((h) => !allowed.includes(h)), file).toEqual([]);
      for (const api of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'localStorage']) expect(js.includes(api), `${file}: ${api}`).toBe(false);
      // No dynamic import and no Function constructor at all (React's bundle needs neither).
      expect(js, `${file}: import(`).not.toMatch(/\bimport\s*\(/);
      expect(js, `${file}: Function(`).not.toMatch(/\bFunction\s*\(/);
    }
  });

  it('keeps three.js out of the entry script', () => {
    // The sky is mounted only in a dev build for now (web/src/main.tsx), so no built file may hold three.js at all.
    // When the gate goes (plan 4, task 5) this becomes: the entry script does not, another chunk under assets/ does.
    const html = read(path.join(DIST, 'index.html'));
    const entry = /<script[^>]*\ssrc="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(entry).toBeDefined();
    expect(read(path.join(DIST, entry!)).includes('WebGLRenderer')).toBe(false);
    for (const file of distFiles()) {
      const text = readFileSync(file).toString('latin1');
      for (const mark of ['WebGLRenderer', 'gl_PointSize', 'sky-layer']) expect(text.includes(mark), `${file}: ${mark}`).toBe(false);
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
    // SkyView itself is reached only by a dynamic import behind the dev-build gate.
    const users = sources.filter((f) => /SkyView\.js'/.test(read(f)));
    expect(users.map(rel)).toEqual(['main.tsx']);
    expect(read(users[0]!)).toMatch(/import\.meta\.env\.DEV\s*&&[^;{]*\)\s*\{?\s*(?:void\s+)?import\('\.\/scene\/SkyView\.js'\)/);
    expect(read(users[0]!)).not.toMatch(/from\s+'\.\/scene\/SkyView\.js'/);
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
