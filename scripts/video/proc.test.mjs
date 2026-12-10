import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseCues, realInside, startError } from './proc.mjs';

// Temporary folders inside the repository's git-ignored .superpowers/, never outside the repository.
const SUPER = fileURLToPath(new URL('../../.superpowers/', import.meta.url));
let tmp;
let root;
let elsewhere;
beforeEach(() => {
  mkdirSync(SUPER, { recursive: true });
  tmp = mkdtempSync(path.join(SUPER, 'proc-test-'));
  root = path.join(tmp, 'video');
  elsewhere = path.join(tmp, 'elsewhere');
  mkdirSync(path.join(root, 'audio'), { recursive: true });
  mkdirSync(elsewhere, { recursive: true });
  symlinkSync(elsewhere, path.join(root, 'out'));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('realInside', () => {
  it('refuses an output whose folder is a symlink pointing outside the video folder', () => {
    expect(() => realInside(path.join(root, 'out', 'intro.mp4'), root)).toThrow(/outside \.superpowers\/video/);
    expect(() => realInside(path.join(root, 'out'), root)).toThrow(/outside \.superpowers\/video/);
  });
  it('refuses an input file that is a symlink pointing outside', () => {
    writeFileSync(path.join(elsewhere, 'x.wav'), 'x');
    symlinkSync(path.join(elsewhere, 'x.wav'), path.join(root, 'audio', 'music.wav'));
    expect(() => realInside(path.join(root, 'audio', 'music.wav'), root)).toThrow(/music\.wav.*outside/);
  });
  it('accepts a real file, or a file not yet written, in a real folder inside', () => {
    writeFileSync(path.join(root, 'audio', 'a.wav'), 'a');
    expect(realInside(path.join(root, 'audio', 'a.wav'), root)).toBe(path.join(root, 'audio', 'a.wav'));
    expect(() => realInside(path.join(root, 'audio', 'new.wav'), root)).not.toThrow();
  });
});

describe('plain sentences', () => {
  it('names a tool that is not installed', () => {
    const e = Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' });
    expect(startError('ffmpeg', e).message).toMatch(/^ffmpeg was not found/);
  });
  it('refuses cues.json that is not an object of names to seconds', () => {
    for (const bad of ['null', '[]', '[1]', '"x"', '3', 'not json']) expect(() => parseCues(bad, 'takes/cues.json')).toThrow(/takes\/cues\.json/);
    expect(parseCues('{ "voice-01.wav": 27.5 }', 'c')).toEqual({ 'voice-01.wav': 27.5 });
  });
});
