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
