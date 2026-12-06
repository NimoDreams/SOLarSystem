import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureSample } from './capture-sample.mjs';

const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);
const quiet = () => {};
// Built at run time so this file holds no literal that the sensitive scan would flag.
const EMAIL = ['someone', 'example.org'].join('@');
const TWELVE = '1'.repeat(12);

let tmp;
let pub;
let out;
beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), 'capture-sample-'));
  pub = path.join(tmp, 'published');
  out = path.join(tmp, 'out');
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

function put(rel, text) {
  const file = path.join(pub, 'data/v1', rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return hash(Buffer.from(text));
}

/** A tiny published folder: meta with correct hashes, one planet, one table chunk. */
function build(over = {}) {
  const files = {
    system: put('system.json', over.system ?? '{"version":1,"planets":[]}'),
    arrivals: put('arrivals.json', '{"version":1,"rows":[]}'),
    moons: put('moons.json', '{"version":1,"moons":[]}'),
    planets: { nvidia: put('planets/nvidia.json', over.planet ?? '{"id":"nvidia"}') },
    tables: { version: 7, chunks: 1 },
  };
  if (over.replay !== undefined) files.replay = { state: put('replay/state.json', over.replay), builtAt: 1796342340 };
  put('tables/7/memecoins-0.json', '{"rows":[]}');
  const meta = { version: 1, generatedAt: 1796342400, files };
  writeFileSync(path.join(pub, 'data/v1/meta.json'), JSON.stringify(meta));
  return meta;
}

describe('captureSample', () => {
  it('writes every named file gzipped, and a README with the capture date', async () => {
    build();
    const r = await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    for (const rel of ['meta.json', 'system.json', 'arrivals.json', 'moons.json', 'planets/nvidia.json', 'tables/7/memecoins-0.json']) {
      const gz = path.join(out, 'data/v1', `${rel}.gz`);
      expect(existsSync(gz)).toBe(true);
      expect(gunzipSync(readFileSync(gz))).toEqual(readFileSync(path.join(pub, 'data/v1', rel)));
    }
    expect(r.files).toHaveLength(6);
    const readme = readFileSync(path.join(out, 'README.md'), 'utf8');
    expect(readme).toContain('2026-12-04');
    expect(readme).toContain('not live');
    expect(readme).not.toContain(tmp);
  });

  it('copies the replay state file meta names, checked against its hash', async () => {
    build({ replay: '{"version":1,"coins":[]}' });
    const r = await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    expect(r.files).toHaveLength(7);
    const gz = path.join(out, 'data/v1/replay/state.json.gz');
    expect(gunzipSync(readFileSync(gz))).toEqual(readFileSync(path.join(pub, 'data/v1/replay/state.json')));
    // A state file that is not the one meta names is not captured.
    writeFileSync(path.join(pub, 'data/v1/replay/state.json'), '{"version":1,"coins":[1]}');
    await expect(captureSample({ publishedDir: pub, outDir: out, log: quiet })).rejects.toThrow(/hash mismatch: replay\/state\.json/);
  });

  it('copies no replay state file when meta names none, even if one lies in the folder', async () => {
    build();
    put('replay/state.json', '{"version":1,"coins":[]}');
    const r = await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    expect(r.files).toHaveLength(6);
    expect(existsSync(path.join(out, 'data/v1/replay'))).toBe(false);
  });

  it('fails on a content hash that does not match', async () => {
    const meta = build();
    meta.files.system = '0000000000000000';
    writeFileSync(path.join(pub, 'data/v1/meta.json'), JSON.stringify(meta));
    await expect(captureSample({ publishedDir: pub, outDir: out, log: quiet })).rejects.toThrow(/hash mismatch: system\.json/);
    expect(existsSync(path.join(out, 'data'))).toBe(false);
  });

  it('fails on a missing planet file', async () => {
    build();
    rmSync(path.join(pub, 'data/v1/planets/nvidia.json'));
    await expect(captureSample({ publishedDir: pub, outDir: out, log: quiet })).rejects.toThrow(/planets\/nvidia\.json/);
  });

  it('fails on a missing table chunk', async () => {
    build();
    rmSync(path.join(pub, 'data/v1/tables/7/memecoins-0.json'));
    await expect(captureSample({ publishedDir: pub, outDir: out, log: quiet })).rejects.toThrow(/memecoins-0/);
  });

  it('fails when a file holds an email address, without printing it', async () => {
    const text = `{"note":"write to ${EMAIL}"}`;
    build({ planet: text });
    const err = await captureSample({ publishedDir: pub, outDir: out, log: quiet }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toMatch(/email/);
    expect(err.message).not.toContain(EMAIL);
  });

  it('passes a file holding a 12-digit number, and counts it', async () => {
    build({ system: `{"volume":${TWELVE}}` });
    const r = await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    expect(r.ignored).toBe(1);
  });

  it('replaces a previous capture', async () => {
    build();
    await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    mkdirSync(path.join(out, 'data/v1/planets'), { recursive: true });
    writeFileSync(path.join(out, 'data/v1/planets/old.json.gz'), 'x');
    await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    expect(existsSync(path.join(out, 'data/v1/planets/old.json.gz'))).toBe(false);
    expect(existsSync(path.join(out, 'data/v1/planets/nvidia.json.gz'))).toBe(true);
  });

  it('prints one line per file and a total, never contents', async () => {
    build({ planet: '{"secret-looking":"CONTENT_MARKER"}' });
    const lines = [];
    await captureSample({ publishedDir: pub, outDir: out, log: (l) => lines.push(l) });
    const text = lines.join('\n');
    expect(text).toContain('planets/nvidia.json');
    expect(text).toMatch(/total/i);
    expect(text).not.toContain('CONTENT_MARKER');
  });

  for (const [label, tables] of [
    ['a version that is a path', { version: '../../x', chunks: 1 }],
    ['a huge chunk count', { version: 7, chunks: 1e9 }],
    ['a chunk count that is a string', { version: 7, chunks: '2' }],
  ]) {
    it(`fails on meta.tables with ${label}, writing nothing`, async () => {
      const meta = build();
      meta.files.tables = tables;
      writeFileSync(path.join(pub, 'data/v1/meta.json'), JSON.stringify(meta));
      await expect(captureSample({ publishedDir: pub, outDir: out, log: quiet })).rejects.toThrow(/files\.tables/);
      expect(existsSync(out)).toBe(false);
    });
  }

  it('allows tables: null (no chunks)', async () => {
    const meta = build();
    meta.files.tables = null;
    writeFileSync(path.join(pub, 'data/v1/meta.json'), JSON.stringify(meta));
    const r = await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    expect(r.files).toHaveLength(5);
  });

  it('says so when meta names no moons file, not "hash mismatch"', async () => {
    const meta = build();
    delete meta.files.moons;
    writeFileSync(path.join(pub, 'data/v1/meta.json'), JSON.stringify(meta));
    await expect(captureSample({ publishedDir: pub, outDir: out, log: quiet })).rejects.toThrow(
      'meta.json names no moons file: capture from a recorder-v5 or later publisher',
    );
  });

  it('refuses an empty output folder and the repository root', async () => {
    build();
    await expect(captureSample({ publishedDir: pub, outDir: '', log: quiet })).rejects.toThrow(/empty/);
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    await expect(captureSample({ publishedDir: pub, outDir: root, log: quiet })).rejects.toThrow(/repository root/);
  });

  it('keeps the previous sample when a later capture fails', async () => {
    build();
    await captureSample({ publishedDir: pub, outDir: out, log: quiet });
    rmSync(path.join(pub, 'data/v1/planets/nvidia.json'));
    await expect(captureSample({ publishedDir: pub, outDir: out, log: quiet })).rejects.toThrow();
    expect(existsSync(path.join(out, 'data/v1/planets/nvidia.json.gz'))).toBe(true);
    expect(readdirSync(out).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});
