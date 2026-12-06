// Captures a real snapshot of the published data for local development and tests.
//   node scripts/capture-sample.mjs <publishedDir> <outDir>
// <publishedDir> is the folder a local publisher wrote (it holds data/v1/meta.json). Exactly the files
// meta.json names (the replay state file among them, when it names one) are copied, each gzipped, to
// <outDir>/data/v1/<same path>.gz. A file is checked against its content hash in meta.json before anything
// is written, so a half-written snapshot is never captured.
// Contents are never printed.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { findSensitive } from './check-sensitive.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const DATA = 'data/v1';
/** Market figures (volumes, liquidity) can be 12 digits long; this is the only rule the scan lets through. */
const IGNORED_KIND = 'aws-account-id';

/** Same algorithm as contentHash in recorder/src/publish/build.ts. */
const contentHash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

async function loadKeys() {
  const dist = path.resolve(here, '../shared/dist/index.js');
  if (!existsSync(dist)) throw new Error('shared/dist/index.js is missing: run npm run build first');
  return (await import(pathToFileURL(dist).href)).keys;
}

/** The path joined under base, or an error when it would leave base. */
function inside(base, rel) {
  const target = path.resolve(base, rel);
  if (target !== base && !target.startsWith(base + path.sep)) throw new Error(`refusing a path outside ${path.basename(base)}: ${rel}`);
  return target;
}

function checkTables(t) {
  if (t === null) return;
  const ok = t && typeof t === 'object' && Number.isSafeInteger(t.version) && t.version >= 0 && Number.isInteger(t.chunks) && t.chunks >= 1 && t.chunks <= 1000;
  if (!ok) throw new Error('meta.json files.tables is not { version: a non-negative integer, chunks: an integer from 1 to 1000 }');
}

function readmeText(generatedAt) {
  const date = new Date(generatedAt * 1000).toISOString().slice(0, 10);
  return [
    '# Sample data',
    '',
    `A real snapshot of the published data, captured on ${date} (UTC). It is real data, not live.`,
    '',
    'It is used for local development and tests and is never deployed. Each file is gzipped and keeps',
    'its published name under `data/v1/`, with `.gz` added.',
    '',
  ].join('\n');
}

/** @returns {Promise<{files: {name: string, raw: number, gz: number}[], rawTotal: number, gzTotal: number, ignored: number}>} */
export async function captureSample({ publishedDir, outDir, log = console.log }) {
  if (typeof outDir !== 'string' || outDir.trim() === '') throw new Error('refusing an empty output folder');
  const outRoot = path.resolve(outDir);
  if (outRoot === repoRoot) throw new Error('refusing to write into the repository root');
  const keys = await loadKeys();
  const base = path.resolve(publishedDir, DATA);
  const read = async (rel) => {
    try {
      return await readFile(inside(base, rel));
    } catch {
      throw new Error(`missing file: ${rel}`);
    }
  };

  const metaBytes = await read(keys.meta);
  const meta = JSON.parse(metaBytes.toString('utf8'));
  const f = meta.files;
  checkTables(f.tables ?? null);
  const hashOf = (name, h) => {
    if (typeof h === 'string' && /^[0-9a-f]{16}$/.test(h)) return h;
    if (name === keys.moons) throw new Error('meta.json names no moons file: capture from a recorder-v5 or later publisher');
    throw new Error(`meta.json names no content hash for ${name}`);
  };
  // name -> expected hash (null where meta has none)
  const wanted = [
    [keys.meta, null],
    [keys.system, hashOf(keys.system, f.system)],
    [keys.arrivals, hashOf(keys.arrivals, f.arrivals)],
    [keys.moons, hashOf(keys.moons, f.moons)],
    ...Object.entries(f.planets ?? {}).map(([id, h]) => [keys.planet(id), hashOf(keys.planet(id), h)]),
  ];
  if (f.tables) for (let i = 0; i < f.tables.chunks; i++) wanted.push([keys.table(f.tables.version, i), null]);
  // recorder-v6 and older name no replay state file; a newer one names it with its hash.
  if (f.replay !== null && f.replay !== undefined) wanted.push([keys.replayState, hashOf(keys.replayState, f.replay.state)]);

  const loaded = [];
  let ignored = 0;
  for (const [name, expected] of wanted) {
    const bytes = name === keys.meta ? metaBytes : await read(name);
    if (expected !== null && contentHash(bytes) !== expected) throw new Error(`content hash mismatch: ${name}`);
    const hits = findSensitive(bytes.toString('utf8'));
    const bad = hits.filter((h) => h.kind !== IGNORED_KIND);
    if (bad.length > 0) {
      const kinds = [...new Set(bad.map((h) => h.kind))].join(', ');
      throw new Error(`${name}: ${bad.length} sensitive match(es) (${kinds}); nothing was captured`);
    }
    ignored += hits.length - bad.length;
    loaded.push({ name, bytes, gz: gzipSync(bytes, { level: 9 }) });
  }

  // Everything checked: write into a temporary sibling folder, then swap it in, so a failure
  // part way leaves the previous sample as it was.
  const dataOut = path.join(outRoot, 'data');
  const tmpOut = path.join(outRoot, `.data-${randomBytes(6).toString('hex')}.tmp`);
  try {
    for (const { name, bytes, gz } of loaded) {
      if (!gunzipSync(gz).equals(bytes)) throw new Error(`gzip round trip failed: ${name}`);
      const target = inside(tmpOut, path.join('v1', `${name}.gz`));
      inside(dataOut, path.join('v1', `${name}.gz`));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, gz);
    }
    await writeFile(path.join(outRoot, 'README.md'), readmeText(meta.generatedAt));
    await rm(dataOut, { recursive: true, force: true });
    await rename(tmpOut, dataOut);
  } finally {
    await rm(tmpOut, { recursive: true, force: true });
  }

  const files = loaded.map((l) => ({ name: l.name, raw: l.bytes.length, gz: l.gz.length }));
  const rawTotal = files.reduce((n, x) => n + x.raw, 0);
  const gzTotal = files.reduce((n, x) => n + x.gz, 0);
  for (const x of files) log(`${x.name}  ${x.raw} bytes  ${x.gz} gzipped`);
  log(`total: ${files.length} files, ${rawTotal} bytes, ${gzTotal} gzipped`);
  log(`ignored 12-digit matches: ${ignored}`);
  return { files, rawTotal, gzTotal, ignored };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [publishedDir, outDir] = process.argv.slice(2);
  if (!publishedDir || !outDir) {
    console.error('usage: node scripts/capture-sample.mjs <publishedDir> <outDir>');
    process.exit(2);
  }
  captureSample({ publishedDir, outDir }).catch((e) => {
    console.error(`capture-sample: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
