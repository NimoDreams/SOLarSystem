import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Source-level checks of rules jsdom cannot lay out: what they protect is measured in a real browser.
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const css = (file: string): string => readFileSync(join(src, file), 'utf8');
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The declarations of every top-level rule whose selector is exactly `selector`, in source order. */
const rules = (text: string, selector: string): string[] =>
  [...text.matchAll(new RegExp(`(?:^|[}\\n])\\s*${escape(selector)}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]!);
const declares = (body: string, property: string, value: string): boolean =>
  new RegExp(`(?:^|[;{\\s])${escape(property)}\\s*:\\s*${escape(value)}\\s*(?:;|$)`).test(body);

describe('stylesheets', () => {
  it('positions every scroll container that holds visually hidden text, so the hidden spans cannot stretch the page', () => {
    for (const [file, selector] of [
      ['cards/cards.css', '.feed-list'],
      ['cards/cards.css', '.side-panel'],
      ['table/table.css', '.table-scroll'],
      ['how/how.css', '.how-table-wrap'],
    ] as const) {
      expect(rules(css(file), selector).some((b) => declares(b, 'position', 'relative')), selector).toBe(true);
    }
    // The How it works sheet is fixed, which positions it already.
    expect(rules(css('how/how.css'), '.how').some((b) => declares(b, 'position', 'fixed'))).toBe(true);
  });

  it('hides the skip link until it has the focus', () => {
    const base = css('theme/base.css');
    expect(rules(base, '.skip-link').some((b) => declares(b, 'clip-path', 'inset(50%)'))).toBe(true);
    expect(rules(base, '.skip-link:focus').some((b) => declares(b, 'clip-path', 'none'))).toBe(true);
  });

  it('draws the faded badge and the filter placeholder in ink at 55%, not 35%', () => {
    const badge = rules(css('cards/cards.css'), '.tier-badge.tier-faded').join('');
    expect(declares(badge, 'color', 'var(--ink-55)')).toBe(true);
    const placeholder = rules(css('table/table.css'), '.filter input::placeholder').join('');
    expect(declares(placeholder, 'color', 'var(--ink-55)')).toBe(true);
  });

  it('asks for dark scrollbars and controls, and a frame as tall as the dynamic viewport', () => {
    expect(rules(css('theme/base.css'), ':root').some((b) => declares(b, 'color-scheme', 'dark'))).toBe(true);
    const frame = rules(css('theme/base.css'), '.frame').join('');
    // The dvh height comes second, so browsers without it keep the vh one.
    expect(frame.indexOf('height: 100vh')).toBeGreaterThanOrEqual(0);
    expect(frame.indexOf('height: 100dvh')).toBeGreaterThan(frame.indexOf('height: 100vh'));
  });
});
