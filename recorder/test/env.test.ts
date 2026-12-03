import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadApiKey } from '../src/env.js';

function tmp(content: string): string {
  const p = join(mkdtempSync(join(tmpdir(), 'ss-env-')), 'envfile');
  writeFileSync(p, content);
  return p;
}

describe('loadApiKey', () => {
  it('prefers the environment variable', () => {
    expect(loadApiKey({ env: { COINGECKO_API_KEY: 'k1' } })).toBe('k1');
  });
  it('reads the hyphenated name, quotes and comments from a file', () => {
    expect(loadApiKey({ env: {}, envFile: tmp('COINGECKO-API-KEY="k2"\n# c\n') })).toBe('k2');
  });
  it('reads the underscore name with single quotes and blank lines', () => {
    expect(loadApiKey({ env: {}, envFile: tmp("\n# x\n\nCOINGECKO_API_KEY='k3'\n") })).toBe('k3');
  });
  it('reads unquoted values', () => {
    expect(loadApiKey({ env: {}, envFile: tmp('COINGECKO_API_KEY=k4\n') })).toBe('k4');
  });
  it('uses SOLARSYSTEM_ENV_FILE when no envFile is given', () => {
    const f = tmp('COINGECKO_API_KEY=k5\n');
    expect(loadApiKey({ env: { SOLARSYSTEM_ENV_FILE: f } })).toBe('k5');
  });
  it('throws without leaking file contents', () => {
    expect(() => loadApiKey({ env: {}, envFile: '/nonexistent' })).toThrow('CoinGecko key not found');
    const f = tmp('OTHER=SECRET-FILE-CONTENT\n');
    try {
      loadApiKey({ env: {}, envFile: f });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toBe('CoinGecko key not found');
    }
  });
});
