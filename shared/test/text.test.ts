import { describe, expect, it } from 'vitest';
import { cleanText } from '../src/text.js';

const cp = String.fromCodePoint;

describe('cleanText', () => {
  it('trims and keeps ordinary text', () => {
    expect(cleanText('  Meme Coin ')).toBe('Meme Coin');
  });
  it('returns null for empty or non-string input', () => {
    expect(cleanText('')).toBeNull();
    expect(cleanText('   ')).toBeNull();
    expect(cleanText(null)).toBeNull();
    expect(cleanText(42)).toBeNull();
    expect(cleanText('\u200B\u202E')).toBeNull();
  });
  it('removes bidi and zero-width characters', () => {
    expect(cleanText('a\u202Eb\u200Bc\u2066d\uFEFFe')).toBe('abcde');
  });
  it('removes controls and turns newlines and tabs into one space', () => {
    expect(cleanText('a\u0000b\u0007c\nd')).toBe('abc d');
    expect(cleanText('a\t\n  b')).toBe('a b');
    expect(cleanText('a\u0085b\u009Fc')).toBe('abc');
  });
  it('removes lone surrogates and keeps real pairs', () => {
    expect(cleanText('x\uD800y')).toBe('xy');
    expect(cleanText('x\uDC00y')).toBe('xy');
    expect(cleanText('😀ok')).toBe('😀ok');
  });
  it('keeps markup as plain text', () => {
    expect(cleanText('<b onload=x>')).toBe('<b onload=x>');
  });
  it('caps by code point', () => {
    expect([...cleanText('é'.repeat(200))!].length).toBe(80);
    expect([...cleanText('😀'.repeat(200), 5)!].length).toBe(5);
  });
  it('produces text that survives JSON', () => {
    expect(JSON.parse(JSON.stringify(cleanText('\u2028"\\')))).toBe('"\\');
  });
  it('removes a surrogate before invisible characters, so a split pair cannot fuse', () => {
    expect(cleanText('a' + cp(0xd83d) + cp(0x200b) + cp(0xde00) + 'b')).toBe('ab');
  });
  it('removes soft hyphen, Arabic letter mark, Mongolian vowel separator and interlinear annotation marks', () => {
    expect(cleanText('a' + cp(0xad) + cp(0x61c) + cp(0x180e) + cp(0xfff9) + cp(0xfffa) + cp(0xfffb) + 'b')).toBe('ab');
  });
  it('removes tag characters', () => {
    expect(cleanText('a' + cp(0xe0041) + cp(0xe007f) + cp(0xe0000) + 'b')).toBe('ab');
  });
  it('cuts very long input before further work', () => {
    expect(cleanText('x'.repeat(100000))!.length).toBe(80);
    expect(cleanText('x'.repeat(100000), 5)).toBe('xxxxx');
  });
  it('removes blank-rendering fillers and format controls', () => {
    const all = [0x34f, 0x115f, 0x1160, 0x2800, 0x3164, 0xffa0, 0x206a, 0x206f, 0x1d173, 0x1d17a];
    for (const c of all) expect(cleanText('a' + cp(c) + 'b')).toBe('ab');
  });
  it('gives null for a name made only of Hangul fillers', () => {
    expect(cleanText(cp(0x3164) + cp(0x115f) + cp(0x1160) + cp(0xffa0))).toBeNull();
  });
  it('keeps an emoji with its variation selector', () => {
    const s = cp(0x2764) + cp(0xfe0f);
    expect(cleanText(s)).toBe(s);
  });
});
