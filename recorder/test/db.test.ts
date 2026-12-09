import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';

const version = (db: Database.Database) =>
  (db.prepare("select value from meta where key = 'schema_version'").get() as { value: string } | undefined)?.value;

/** A file database that holds only a meta table with the given schema_version. */
function withStoredVersion(value: string, check: (file: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'db-'));
  const file = join(dir, 'r.db');
  try {
    const raw = new Database(file);
    raw.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
    raw.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?)").run(value);
    raw.close();
    check(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('openDb schema version guard', () => {
  it('refuses a database written by a newer recorder before creating or altering anything', () => {
    withStoredVersion('3', (file) => {
      expect(() => openDb(file)).toThrow('database schema 3 is newer than this recorder (2)');
      const raw = new Database(file, { readonly: true });
      expect(raw.prepare('select type, name, sql from sqlite_master').all()).toEqual([
        { type: 'table', name: 'meta', sql: 'CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)' },
        { type: 'index', name: 'sqlite_autoindex_meta_1', sql: null },
      ]);
      expect(version(raw)).toBe('3');
      raw.close();
    });
  });

  it('raises an older stored version to the current one', () => {
    withStoredVersion('1', (file) => {
      const db = openDb(file);
      expect(version(db)).toBe('2');
      db.close();
    });
  });

  it('treats a non-numeric stored version as older', () => {
    withStoredVersion('abc', (file) => {
      const db = openDb(file);
      expect(version(db)).toBe('2');
      db.close();
    });
  });

  it('writes the current version into a fresh database', () => {
    expect(version(openDb(':memory:'))).toBe('2');
  });
});

describe('the 24h change columns', () => {
  const columns = (db: Database.Database, table: string) =>
    (db.prepare('SELECT name FROM pragma_table_info(?)').all(table) as Array<{ name: string }>).map((c) => c.name);

  it('adds the change columns to a database made before them, keeping its rows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'db-'));
    const file = join(dir, 'r.db');
    try {
      const raw = new Database(file);
      // the recorder-v4 tables, as they were before the change columns
      raw.exec(`
        CREATE TABLE pools (
          address TEXT PRIMARY KEY, base_mint TEXT NOT NULL, quote_mint TEXT NOT NULL, dex TEXT,
          created_at INTEGER, first_seen_at INTEGER NOT NULL,
          liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, updated_at INTEGER NOT NULL,
          liquidity_read_at INTEGER
        );
        CREATE TABLE memecoins (
          mint TEXT NOT NULL, company_id TEXT NOT NULL, name TEXT, symbol TEXT, origin_dex TEXT,
          first_pool_created_at INTEGER, last_active_at INTEGER,
          liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL,
          tier TEXT NOT NULL, tier_since INTEGER NOT NULL, low_liquidity_streak INTEGER NOT NULL DEFAULT 0, last_check_sweep INTEGER,
          PRIMARY KEY (mint, company_id)
        );
      `);
      raw.prepare("INSERT INTO pools (address, base_mint, quote_mint, first_seen_at, updated_at) VALUES ('P','M','Q',1,2)").run();
      raw.prepare("INSERT INTO memecoins (mint, company_id, tier, tier_since) VALUES ('M','c','dust',1)").run();
      raw.close();
      const db = openDb(file);
      expect(columns(db, 'pools')).toContain('price_change_24h_pct');
      expect(columns(db, 'memecoins')).toContain('price_change_24h_pct');
      expect(db.prepare('SELECT address, price_change_24h_pct c FROM pools').all()).toEqual([{ address: 'P', c: null }]);
      expect(db.prepare('SELECT mint, price_change_24h_pct c FROM memecoins').all()).toEqual([{ mint: 'M', c: null }]);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('puts the change columns in a new database, after every existing column', () => {
    const db = openDb(':memory:');
    expect(columns(db, 'pools').at(-4)).toBe('price_change_24h_pct');
    expect(columns(db, 'memecoins').at(-3)).toBe('price_change_24h_pct');
  });

  it('leaves schema_version at 2', () => {
    expect(version(openDb(':memory:'))).toBe('2');
  });
});

describe('the pool source column', () => {
  const columns = (db: Database.Database, table: string) =>
    (db.prepare('SELECT name FROM pragma_table_info(?)').all(table) as Array<{ name: string }>).map((c) => c.name);

  it('adds pools.source to a database made before it, keeping its rows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'db-'));
    const file = join(dir, 'r.db');
    try {
      const raw = new Database(file);
      // the recorder-v5 pools table, as it was before the source column
      raw.exec(`
        CREATE TABLE pools (
          address TEXT PRIMARY KEY, base_mint TEXT NOT NULL, quote_mint TEXT NOT NULL, dex TEXT,
          created_at INTEGER, first_seen_at INTEGER NOT NULL,
          liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, updated_at INTEGER NOT NULL,
          liquidity_read_at INTEGER, price_change_24h_pct REAL
        );
      `);
      raw.prepare("INSERT INTO pools (address, base_mint, quote_mint, first_seen_at, updated_at, volume_24h_usd) VALUES ('P','M','Q',1,2,40)").run();
      raw.close();
      const db = openDb(file);
      expect(columns(db, 'pools').at(-3)).toBe('source');
      expect(db.prepare('SELECT address, volume_24h_usd v, source FROM pools').all()).toEqual([{ address: 'P', v: 40, source: null }]);
      expect(version(db)).toBe('2');
      db.close();
      // opening it again changes nothing
      const again = openDb(file);
      expect(columns(again, 'pools').filter((c) => c === 'source')).toHaveLength(1);
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('puts the source column before the market cap columns in a new database', () => {
    expect(columns(openDb(':memory:'), 'pools').at(-3)).toBe('source');
  });
});

describe('the market cap and FDV columns', () => {
  const columns = (db: Database.Database, table: string) =>
    (db.prepare('SELECT name FROM pragma_table_info(?)').all(table) as Array<{ name: string }>).map((c) => c.name);

  it('adds all four to a database made before them, keeping its rows, and opening twice is harmless', () => {
    const dir = mkdtempSync(join(tmpdir(), 'db-'));
    const file = join(dir, 'r.db');
    try {
      const raw = new Database(file);
      // the recorder-v7 tables, as they were before the market cap columns
      raw.exec(`
        CREATE TABLE pools (
          address TEXT PRIMARY KEY, base_mint TEXT NOT NULL, quote_mint TEXT NOT NULL, dex TEXT,
          created_at INTEGER, first_seen_at INTEGER NOT NULL,
          liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, updated_at INTEGER NOT NULL,
          liquidity_read_at INTEGER, price_change_24h_pct REAL, source TEXT
        );
        CREATE TABLE memecoins (
          mint TEXT NOT NULL, company_id TEXT NOT NULL, name TEXT, symbol TEXT, origin_dex TEXT,
          first_pool_created_at INTEGER, last_active_at INTEGER,
          liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL,
          tier TEXT NOT NULL, tier_since INTEGER NOT NULL, low_liquidity_streak INTEGER NOT NULL DEFAULT 0, last_check_sweep INTEGER, price_change_24h_pct REAL,
          PRIMARY KEY (mint, company_id)
        );
      `);
      raw.prepare("INSERT INTO pools (address, base_mint, quote_mint, first_seen_at, updated_at) VALUES ('P','M','Q',1,2)").run();
      raw.prepare("INSERT INTO memecoins (mint, company_id, tier, tier_since) VALUES ('M','c','dust',1)").run();
      raw.close();
      const db = openDb(file);
      for (const t of ['pools', 'memecoins']) {
        expect(columns(db, t)).toContain('market_cap_usd');
        expect(columns(db, t)).toContain('fdv_usd');
      }
      expect(db.prepare('SELECT address, market_cap_usd m, fdv_usd f FROM pools').all()).toEqual([{ address: 'P', m: null, f: null }]);
      expect(db.prepare('SELECT mint, market_cap_usd m, fdv_usd f FROM memecoins').all()).toEqual([{ mint: 'M', m: null, f: null }]);
      expect(version(db)).toBe('2');
      db.close();
      const again = openDb(file);
      for (const t of ['pools', 'memecoins']) {
        expect(columns(again, t).filter((c) => c === 'market_cap_usd')).toHaveLength(1);
        expect(columns(again, t).filter((c) => c === 'fdv_usd')).toHaveLength(1);
      }
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('has them last in a new database', () => {
    const db = openDb(':memory:');
    expect(columns(db, 'pools').slice(-2)).toEqual(['market_cap_usd', 'fdv_usd']);
    expect(columns(db, 'memecoins').slice(-2)).toEqual(['market_cap_usd', 'fdv_usd']);
  });
});
