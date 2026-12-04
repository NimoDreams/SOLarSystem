import { describe, expect, it } from 'vitest';
import { publishText } from '../src/publish/text.js';

describe('publishText', () => {
  it('trims and keeps ordinary text', () => {
    expect(publishText('  Meme Coin ')).toBe('Meme Coin');
  });
  it('returns null for empty or non-string input', () => {
    expect(publishText('')).toBeNull();
    expect(publishText('   ')).toBeNull();
    expect(publishText(null)).toBeNull();
    expect(publishText(42)).toBeNull();
    expect(publishText('\u200B\u202E')).toBeNull();
  });
  it('removes bidi and zero-width characters', () => {
    expect(publishText('a\u202Eb\u200Bc\u2066d\uFEFFe')).toBe('abcde');
  });
  it('removes controls and turns newlines and tabs into one space', () => {
    expect(publishText('a\u0000b\u0007c\nd')).toBe('abc d');
    expect(publishText('a\t\n  b')).toBe('a b');
    expect(publishText('a\u0085b\u009Fc')).toBe('abc');
  });
  it('removes lone surrogates and keeps real pairs', () => {
    expect(publishText('x\uD800y')).toBe('xy');
    expect(publishText('x\uDC00y')).toBe('xy');
    expect(publishText('😀ok')).toBe('😀ok');
  });
  it('keeps markup as plain text', () => {
    expect(publishText('<b onload=x>')).toBe('<b onload=x>');
  });
  it('caps by code point', () => {
    expect([...publishText('é'.repeat(200))!].length).toBe(80);
    expect([...publishText('😀'.repeat(200), 5)!].length).toBe(5);
  });
  it('produces text that survives JSON', () => {
    expect(JSON.parse(JSON.stringify(publishText('\u2028"\\')))).toBe('"\\');
  });
});
