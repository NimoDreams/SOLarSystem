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

  it('every file in web/dist passes findSensitive', () => {
    // Binary files (the fonts) are skipped, as scripts/check-sensitive.mjs skips them.
    const text = distFiles().filter((f) => isText(readFileSync(f)));
    expect(text.length).toBeGreaterThan(0);
    for (const file of text) expect(findSensitive(read(file)), file).toEqual([]);
  });
});
