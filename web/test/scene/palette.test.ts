import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PALETTE } from '../../src/scene/palette.js';
import { read, WEB } from '../helpers.js';

/** Every custom property of tokens.css whose value is a colour (hex or rgba). */
function cssColours(): Map<string, string> {
  const css = read(path.join(WEB, 'src/theme/tokens.css'));
  const out = new Map<string, string>();
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const value = m[2]!.trim();
    if (/^#[0-9a-f]{3,8}$/i.test(value) || /^rgba?\(/i.test(value)) out.set(m[1]!, value);
  }
  return out;
}

describe('PALETTE', () => {
  it('holds every colour of tokens.css with the same value, and nothing else', () => {
    const css = cssColours();
    expect(css.size).toBeGreaterThan(20);
    expect(css.get('--gold')).toBe('#d0a95c');
    expect(Object.keys(PALETTE).sort()).toEqual([...css.keys()].sort());
    for (const [name, value] of css) expect(PALETTE[name as keyof typeof PALETTE], name).toBe(value);
  });
});
