import { readdirSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

// The placeholder page in infra/site/ is uploaded to the bucket's site/ prefix and served under the
// distribution's Content-Security-Policy: no inline script or style, nothing from another host.
const siteDir = new URL('../site/', import.meta.url);
const siteFiles = (): string[] => readdirSync(siteDir).sort();
const site = (name: string): string => readFileSync(new URL(name, siteDir), 'utf8');
const htmlFiles = (): string[] => siteFiles().filter((f) => f.endsWith('.html'));

type Status = { line: string; tone: 'live' | 'stale' | 'paused' | 'ended' | 'unavailable'; counts: string | null };
type StatusApi = { describeStatus: (meta: unknown, nowSec: number) => Status };

/** Runs status.js with no document (as under a test), which makes it expose its rendering function. */
function loadStatus(): StatusApi {
  const sandbox: Record<string, unknown> = {};
  runInNewContext(site('status.js'), sandbox);
  const api = sandbox.solarSystemStatus as StatusApi | undefined;
  if (!api) throw new Error('status.js did not expose solarSystemStatus without a document');
  return api;
}

const NOW = 1_765_000_000;
const meta = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  version: 1,
  generatedAt: NOW - 42,
  state: 'live',
  recordingStartedAt: NOW - 86_400,
  recordingEndedAt: null,
  lastRecordedAt: NOW - 50,
  counts: { pools: 7000, companies: 1100, planets: 45, stars: 1055, memecoins: { moon: 22, asteroid: 1700, dust: 4100, faded: 800 } },
  rules: {},
  files: { system: 'a', arrivals: 'b', planets: {}, tables: null },
  ...over,
});

describe('placeholder site files', () => {
  it('has the page, its stylesheet and script, and the 404 page the distribution needs', () => {
    expect(siteFiles()).toEqual(['404.html', 'index.html', 'site.css', 'status.js']);
  });

  it('HTML has no inline script, no inline style and no URL with a host', () => {
    for (const name of htmlFiles()) {
      const html = site(name);
      for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        expect(m[2]!.trim(), `${name}: inline script`).toBe('');
        expect(m[1], `${name}: script without src`).toMatch(/\ssrc="\/[^"/][^"]*"/);
      }
      expect(html, `${name}: style element`).not.toMatch(/<style\b/i);
      expect(html, `${name}: style attribute`).not.toMatch(/\sstyle\s*=/i);
      expect(html, `${name}: event handler attribute`).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html, `${name}: URL with a scheme`).not.toMatch(/[a-z][a-z0-9+.-]*:\/\//i);
      expect(html, `${name}: protocol-relative URL`).not.toMatch(/(?:src|href)\s*=\s*"\/\//i);
      expect(html, `${name}: javascript: URL`).not.toMatch(/javascript:/i);
    }
  });

  it('the stylesheet loads nothing from elsewhere', () => {
    const css = site('site.css');
    expect(css).not.toMatch(/@import/i);
    expect(css).not.toMatch(/url\s*\(/i);
  });

  it('index.html carries the name, the attribution and the two disclaimers as static text', () => {
    const html = site('index.html');
    expect(html).toContain('SOLarSystem');
    expect(html).toContain('Data by CoinGecko API');
    expect(html).toContain('not affiliated with or endorsed by CoinGecko');
    expect(html).toContain('Nothing here is financial advice');
    expect(html).toContain('<script src="/status.js" defer></script>');
    expect(html).toContain('<link rel="stylesheet" href="/site.css">');
  });

  it('404.html names the site and links home', () => {
    const html = site('404.html');
    expect(html).toContain('SOLarSystem');
    expect(html).toContain('href="/"');
  });

  it('status.js writes text only and fetches only meta.json', () => {
    const js = site('status.js');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'Function(', 'XMLHttpRequest', 'import(', '.style']) {
      expect(js, banned).not.toContain(banned);
    }
    expect(js).not.toMatch(/[a-z][a-z0-9+.-]*:\/\//i);
    const fetches = [...js.matchAll(/\bfetch\s*\(([^,)]*)/g)].map((m) => m[1]!.trim());
    expect(fetches).toEqual(["'/data/v1/meta.json'"]);
  });

  it('every file passes the sensitive-data check', async () => {
    const mod = (await import(new URL('../../scripts/check-sensitive.mjs', import.meta.url).href)) as {
      findSensitive: (text: string, allow?: string[]) => { kind: string; match: string }[];
    };
    for (const name of siteFiles()) expect(mod.findSensitive(site(name), []), name).toEqual([]);
  });

  it('has no raw control, bidi or zero-width characters', () => {
    for (const name of siteFiles()) {
      expect(site(name), name).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u2028\u2029]/);
    }
  });
});

describe('status line', () => {
  it('live and fresh: seconds since the last update, with the counts', () => {
    const s = loadStatus().describeStatus(meta(), NOW);
    expect(s.line).toBe('LIVE, updated 42 seconds ago');
    expect(s.tone).toBe('live');
    expect(s.counts).toBe('45 planets, 1,055 stars, 6,622 memecoins, 22 moons');
  });

  it('live, one second and a clock slightly ahead of the browser', () => {
    const api = loadStatus();
    expect(api.describeStatus(meta({ generatedAt: NOW - 1 }), NOW).line).toBe('LIVE, updated 1 second ago');
    expect(api.describeStatus(meta({ generatedAt: NOW + 5 }), NOW).line).toBe('LIVE, updated 0 seconds ago');
  });

  it('live but 180 seconds or older reads as stale, in minutes', () => {
    const api = loadStatus();
    expect(api.describeStatus(meta({ generatedAt: NOW - 179 }), NOW).line).toBe('LIVE, updated 179 seconds ago');
    const stale = api.describeStatus(meta({ generatedAt: NOW - 180 }), NOW);
    expect(stale.line).toBe('Stale: last update 3 minutes ago');
    expect(stale.tone).toBe('stale');
    expect(api.describeStatus(meta({ generatedAt: NOW - 7_250 }), NOW).line).toBe('Stale: last update 120 minutes ago');
  });

  it('paused', () => {
    const s = loadStatus().describeStatus(meta({ state: 'paused' }), NOW);
    expect(s.line).toBe('Paused');
    expect(s.tone).toBe('paused');
    expect(s.counts).toBe('45 planets, 1,055 stars, 6,622 memecoins, 22 moons');
  });

  it('ended: the UTC date of recordingEndedAt', () => {
    // 2026-12-20T23:30:00Z: still the 20th in UTC whatever the reader's time zone.
    const s = loadStatus().describeStatus(meta({ state: 'ended', recordingEndedAt: 1_797_809_400 }), NOW);
    expect(s.line).toBe('Recording ended on 2026-12-20');
    expect(s.tone).toBe('ended');
  });

  it('malformed bodies read as unavailable', () => {
    const api = loadStatus();
    const bad: unknown[] = [
      null,
      'live',
      42,
      [],
      {},
      meta({ state: 'LIVE' }),
      meta({ state: 'unknown' }),
      meta({ generatedAt: 'soon' }),
      meta({ generatedAt: null }),
      meta({ generatedAt: Number.NaN }),
      meta({ state: 'ended', recordingEndedAt: null }),
      meta({ state: 'ended', recordingEndedAt: 1e20 }),
    ];
    for (const m of bad) {
      const s = api.describeStatus(m, NOW);
      expect(s.line, JSON.stringify(m)).toBe('Status unavailable');
      expect(s.tone).toBe('unavailable');
      expect(s.counts).toBeNull();
    }
  });

  it('counts that are missing or not numbers are left out, and the state still shows', () => {
    const api = loadStatus();
    expect(api.describeStatus(meta({ counts: null }), NOW)).toEqual({ line: 'LIVE, updated 42 seconds ago', tone: 'live', counts: null });
    const odd = meta({ counts: { planets: '45', stars: 'x', memecoins: { moon: 1, asteroid: 2, dust: 3, faded: 4 } } });
    expect(api.describeStatus(odd, NOW).counts).toBeNull();
    const text = meta({ counts: { planets: 2, stars: 3, memecoins: { moon: '<b>1</b>', asteroid: 0, dust: 0, faded: 0 } } });
    expect(api.describeStatus(text, NOW).counts).toBeNull();
  });
});
