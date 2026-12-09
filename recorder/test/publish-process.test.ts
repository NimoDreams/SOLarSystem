import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { ingestPools } from '../src/ingest.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'recorder', 'dist', 'publish.js');
const T = Math.floor(Date.now() / 1000);

let dir: string;
let dbFile: string;
let out: string;
beforeAll(() => {
  // The process runs from the built output: build it here so the test never runs against a stale or missing dist.
  execFileSync('npm', ['run', 'build', '--workspace', 'recorder'], { cwd: root, stdio: 'pipe' });
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'publish-proc-'));
  dbFile = join(dir, 'rec.db');
  out = join(dir, 'out');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(args: string[], env: Record<string, string>) {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith('SOLARSYSTEM_') && !k.startsWith('AWS_')) clean[k] = v;
  }
  return spawnSync(process.execPath, [dist, ...args], { env: { ...clean, ...env }, encoding: 'utf8', timeout: 30_000 });
}
function seed(): void {
  const db = openDb(dbFile);
  ingestPools(db, [{
    address: 'P1', createdAt: T - 600, dex: 'pump-fun', baseMint: 'M1', baseSymbol: 'MEME', baseName: 'Meme Coin',
    quoteMint: 'Q1', quoteSymbol: 'TSLAx', liquidityUsd: 3000, volume24hUsd: 50, priceUsd: 0.5, change24hPct: null, marketCapUsd: null, fdvUsd: null,
  }], { now: T - 10, sweep: 'partial' });
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();
}

describe('publisher process', () => {
  it('--once with a directory writes the files and exits 0', () => {
    seed();
    const r = run(['--once'], { SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out });
    expect(r.status, r.stderr).toBe(0);
    const meta = JSON.parse(readFileSync(join(out, 'data/v1/meta.json'), 'utf8')) as {
      version: number; files: { planets: Record<string, string>; replay: { state: string; builtAt: number } | null };
    };
    expect(meta.version).toBe(1);
    expect(Object.keys(meta.files.planets)).toEqual(['unlisted:Q1']);
    expect(existsSync(join(out, 'data/v1/system.json'))).toBe(true);
    expect(existsSync(join(out, 'data/v1/planets/unlisted~3aQ1.json'))).toBe(true);
    const replay = readFileSync(join(out, 'data/v1/replay/state.json'));
    expect(meta.files.replay?.state).toBe(createHash('sha256').update(replay).digest('hex').slice(0, 16));
    expect(JSON.parse(replay.toString())).toMatchObject({ version: 1, companies: [], coins: [] });
    expect(r.stdout).toMatch(/replay state: 0 coins, 0 steps, \d+ bytes gzipped, \d+ ms/);
    expect(existsSync(join(dir, 'publisher.db'))).toBe(true);
    expect(r.stdout).toMatch(/published \d+ files, \d+ unchanged, \d+ ms/);
    expect(r.stdout + r.stderr).not.toContain(out);
  });

  it('--once on a recorder-v4 database (no new tables, no change columns) publishes without details and exits 0', () => {
    seed();
    const raw = new Database(dbFile);
    raw.exec('DROP TABLE stock_tokens; DROP TABLE token_details; DROP TABLE pool_details');
    raw.exec('ALTER TABLE pools DROP COLUMN price_change_24h_pct; ALTER TABLE memecoins DROP COLUMN price_change_24h_pct');
    raw.pragma('wal_checkpoint(TRUNCATE)');
    raw.close();
    const r = run(['--once'], { SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out });
    expect(r.status, r.stderr).toBe(0);
    const planet = JSON.parse(readFileSync(join(out, 'data/v1/planets/unlisted~3aQ1.json'), 'utf8')) as { memecoins: Array<{ details: unknown; change24hPct: unknown }> };
    expect(planet.memecoins[0]).toMatchObject({ details: null, change24hPct: null });
    expect(existsSync(join(out, 'data/v1/moons.json'))).toBe(true);
    const tables = (): string[] => {
      const d = new Database(dbFile, { readonly: true });
      try {
        return (d.prepare('select name from sqlite_master order by name').all() as Array<{ name: string }>).map((x) => x.name);
      } finally {
        d.close();
      }
    };
    expect(tables()).not.toContain('stock_tokens');
  });

  it('--once with no database exits 1 and creates nothing', () => {
    const r = run(['--once'], { SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out });
    expect(r.status).toBe(1);
    expect(existsSync(dbFile)).toBe(false);
    expect(existsSync(out)).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('--once with an empty database file exits 1 and leaves it empty', () => {
    new Database(dbFile).close();
    const r = run(['--once'], { SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out });
    expect(r.status).toBe(1);
    expect(statSync(dbFile).size).toBe(0);
    expect(existsSync(out)).toBe(false);
  });

  it('both or neither destination is a usage error, exit 2', () => {
    seed();
    expect(run(['--once'], { SOLARSYSTEM_DB: dbFile }).status).toBe(2);
    expect(run(['--once'], { SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out, SOLARSYSTEM_PUBLISH_BUCKET: 'b' }).status).toBe(2);
    expect(run(['--bogus'], { SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out }).status).toBe(2);
    expect(existsSync(out)).toBe(false);
  });

  it('does not create or change the recorder database file', () => {
    seed();
    const before = statSync(dbFile);
    const tables = (): string[] => {
      const d = new Database(dbFile, { readonly: true });
      try {
        return (d.prepare("select name from sqlite_master order by name").all() as Array<{ name: string }>).map((r) => r.name);
      } finally {
        d.close();
      }
    };
    const tablesBefore = tables();
    const r = run(['--once'], { SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out });
    expect(r.status, r.stderr).toBe(0);
    const after = statSync(dbFile);
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(tables()).toEqual(tablesBefore);
  });

  it('SIGTERM during the wait between cycles, and during the wait for a database, exits 0 promptly', async () => {
    // The signal goes only after the process has logged `ready`: its handlers are installed before its first log
    // line, so a loaded machine cannot turn the test into a race against start-up. A 5 s guard kills a hung process.
    const stopWith = async (env: Record<string, string>, ready: RegExp): Promise<number | null> => {
      const child = spawn(process.execPath, [dist], { env: { PATH: process.env['PATH'] ?? '', ...env }, stdio: ['ignore', 'pipe', 'ignore'] });
      const exited = new Promise<number | null>((res) => child.on('exit', (code) => res(code)));
      let seen = '';
      const logged = new Promise<boolean>((res) => {
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
          seen += chunk;
          if (ready.test(seen)) res(true);
        });
        child.on('exit', () => res(false));
      });
      let timer: NodeJS.Timeout | undefined;
      const guard = new Promise<null>((r) => { timer = setTimeout(() => { child.kill('SIGKILL'); r(null); }, 5000); });
      try {
        if ((await Promise.race([logged, guard])) !== true) return null;
        child.kill('SIGTERM');
        return await Promise.race([exited, guard]);
      } finally {
        clearTimeout(timer);
      }
    };
    seed();
    expect(await stopWith({ SOLARSYSTEM_DB: dbFile, SOLARSYSTEM_PUBLISH_DIR: out }, /published \d+ files/)).toBe(0);
    expect(await stopWith({ SOLARSYSTEM_DB: join(dir, 'later.db'), SOLARSYSTEM_PUBLISH_DIR: out }, /retrying every 30 s/)).toBe(0);
  }, 20_000);
});
