// The demo storyboard as a cue sheet (plan 13, task 6): the shape of design 7.1, the facts the old storyboard
// recorded, the intro's labelled reconstruction, the take names the join reads, and no address.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const doc = readFileSync(new URL('../docs/demo-script.md', import.meta.url), 'utf8');

const sec = (mss) => {
  const [m, s] = mss.split(':').map(Number);
  return m * 60 + s;
};

/** The timing table's rows: a first cell of the form "m:ss–m:ss". */
const RANGE_ROW = /^\| (\d:\d\d)\u2013(\d:\d\d) \|(.*)$/;
const rows = doc
  .split('\n')
  .map((line) => RANGE_ROW.exec(line))
  .filter((m) => m !== null)
  .map((m) => ({ start: sec(m[1]), end: sec(m[2]), rest: m[3] }));

const DEMO_TAKES = ['demo-1-landing', 'demo-2-super-inu', 'demo-3-burst', 'demo-4-promotion', 'demo-5-tables', 'demo-6-close'];
const VOICE_TAKES = ['voice-1', 'voice-2', 'voice-3', 'voice-4', 'voice-5', 'voice-6'];

/** The cues.json example: the first fenced json block. */
function cues() {
  const m = /```json\n([\s\S]*?)\n```/.exec(doc);
  expect(m).not.toBeNull();
  return JSON.parse(m[1]);
}

describe('docs/demo-script.md', () => {
  it('has the seven parts of the approved table, in order, adding up to no more than 180 seconds', () => {
    expect(rows).toHaveLength(7);
    expect(rows[0].start).toBe(0);
    expect(rows[0].end).toBe(27);
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i].start).toBe(rows[i - 1].end);
      expect(rows[i].end).toBeGreaterThan(rows[i].start);
    }
    expect(rows.at(-1).end).toBeLessThanOrEqual(180);
    // Design 7.1's seconds, exactly.
    expect(rows.map((r) => r.end)).toEqual([27, 47, 72, 107, 132, 152, 172]);
  });

  it('names each demo take and voice take on its own row, in order', () => {
    rows.slice(1).forEach((r, i) => {
      expect(r.rest).toContain(DEMO_TAKES[i]);
      expect(r.rest).toContain(VOICE_TAKES[i]);
    });
  });

  it('gives a cues.json example with one start per voice take, inside its part and after the intro', () => {
    const c = cues();
    expect(Object.keys(c)).toEqual(VOICE_TAKES.map((v) => `${v}.wav`));
    rows.slice(1).forEach((r, i) => {
      const start = c[`${VOICE_TAKES[i]}.wav`];
      expect(typeof start).toBe('number');
      expect(start).toBeGreaterThan(r.start);
      expect(start).toBeLessThan(r.end);
    });
  });

  it('keeps every recorded fact the old storyboard had', () => {
    for (const f of ['188', '97', '1 Dec 2026', '5 Dec 2026, 16:00 UTC', '1600', '900']) expect(doc).toContain(f);
    for (const f of ['1 Dec 2026, 23:00 UTC', '2 Dec 2026, 01:00 UTC', '5 Dec 2026, 15:00 UTC', '16:56:59 UTC', '3 Dec 2026 at 23:42 UTC', '4 Dec 2026, 17:00 UTC']) {
      expect(doc).toContain(f);
    }
    expect(doc).toContain('Keep the address out of the recording');
  });

  it("says the intro's launch is a reconstruction and gives no promotion time for Super Inu", () => {
    expect(doc).toContain("Launch drawn from CoinGecko's pool creation time");
    for (const line of doc.split('\n').filter((l) => l.includes('Super Inu'))) expect(line).not.toMatch(/\b\d\d:\d\d\b/);
  });

  it("marks every draft of the owner's words, and the close carries the attribution and the not-affiliated line", () => {
    expect(doc.split('draft: say it your way').length - 1).toBe(6);
    expect(doc).toContain('Data by CoinGecko');
    expect(doc).toMatch(/not affiliated with or endorsed by the companies and launchpads shown/);
  });

  it('says the close is recorded only after the domain is public, and Super Inu is checked before recording', () => {
    expect(doc).toMatch(/demo-6-close[^\n]*only after the owner has said the domain is public/);
    expect(doc).toContain('## Before recording');
    expect(doc).toContain('## How to record');
  });

  it('knows no belt shot or time-skip words in the intro', () => {
    expect(doc).not.toMatch(/September \u2192 December|belt shot|time skip/i);
  });

  it('holds no address', () => {
    expect(doc).not.toMatch(/https?:\/\/(?!superteam|docs\.|help\.)/);
    expect(doc).not.toMatch(/cloudfront/i);
    expect(doc).not.toMatch(/www\./i);
  });

  it('holds no raw control, bidi or zero-width character', () => {
    expect(doc).not.toMatch(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/);
  });
});
