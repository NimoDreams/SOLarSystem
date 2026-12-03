import Database from 'better-sqlite3';

export type Db = Database.Database;

const SCHEMA_VERSION = '1';

/** Creates every table the recorder needs. Later tasks extend this function. */
function setupSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_calls (day TEXT PRIMARY KEY, calls INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
  `);
  db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)').run('schema_version', SCHEMA_VERSION);
}

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  setupSchema(db);
  return db;
}
