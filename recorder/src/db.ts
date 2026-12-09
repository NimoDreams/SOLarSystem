import Database from 'better-sqlite3';

export type Db = Database.Database;

const SCHEMA_VERSION = 2;

/** Creates every table the recorder needs. */
function setupSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_calls (day TEXT PRIMARY KEY, calls INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY, symbol TEXT, name TEXT, asset_type TEXT,
      unlisted INTEGER NOT NULL DEFAULT 0, has_solana INTEGER NOT NULL DEFAULT 0,
      price_usd REAL, market_cap_usd REAL, volume_usd REAL,
      markets_updated_at INTEGER, tokens_fetched_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS company_tokens (
      mint TEXT PRIMARY KEY, company_id TEXT NOT NULL, token_id TEXT, symbol TEXT,
      issuer_id TEXT, issuer_name TEXT
    );
    CREATE TABLE IF NOT EXISTS pools (
      address TEXT PRIMARY KEY, base_mint TEXT NOT NULL, quote_mint TEXT NOT NULL, dex TEXT,
      created_at INTEGER, first_seen_at INTEGER NOT NULL,
      liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, updated_at INTEGER NOT NULL,
      liquidity_read_at INTEGER, price_change_24h_pct REAL,
      -- NULL: first stored from the main listing; 'wide': first stored by the wider collection. Each zeroes only its own.
      source TEXT, market_cap_usd REAL, fdv_usd REAL
    );
    CREATE INDEX IF NOT EXISTS pools_base_quote ON pools (base_mint, quote_mint);
    CREATE TABLE IF NOT EXISTS memecoins (
      mint TEXT NOT NULL, company_id TEXT NOT NULL, name TEXT, symbol TEXT, origin_dex TEXT,
      first_pool_created_at INTEGER, last_active_at INTEGER,
      liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL,
      tier TEXT NOT NULL, tier_since INTEGER NOT NULL, low_liquidity_streak INTEGER NOT NULL DEFAULT 0, last_check_sweep INTEGER, price_change_24h_pct REAL, market_cap_usd REAL, fdv_usd REAL,
      PRIMARY KEY (mint, company_id)
    );
    CREATE INDEX IF NOT EXISTS memecoins_company ON memecoins (company_id);
    CREATE INDEX IF NOT EXISTS memecoins_tier ON memecoins (tier);
    CREATE TABLE IF NOT EXISTS observations (
      mint TEXT NOT NULL, company_id TEXT NOT NULL, observed_at INTEGER NOT NULL,
      liquidity_usd REAL, volume_24h_usd REAL, price_usd REAL, tier TEXT NOT NULL,
      reconstructed INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS observations_series ON observations (company_id, mint, observed_at);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, mint TEXT NOT NULL,
      company_id TEXT NOT NULL, rule_id TEXT, detail_json TEXT
    );
    CREATE INDEX IF NOT EXISTS events_memecoin ON events (company_id, mint, kind);
    CREATE TABLE IF NOT EXISTS stock_tokens (
      mint TEXT PRIMARY KEY, price_usd REAL, liquidity_usd REAL, volume_24h_usd REAL,
      price_change_24h_pct REAL, fetched_at INTEGER NOT NULL
    );
    -- fetched_at: when the stored values were read (NULL: never); checked_at: when they were last asked for, answered or not.
    CREATE TABLE IF NOT EXISTS token_details (
      mint TEXT PRIMARY KEY, holders INTEGER, top10_pct REAL, mint_authority INTEGER, freeze_authority INTEGER,
      fetched_at INTEGER, checked_at INTEGER NOT NULL
    );
    -- The wider collection, per stock token: the starts of its last two passes that read the token to its natural end.
    CREATE TABLE IF NOT EXISTS wide_tokens (
      mint TEXT PRIMARY KEY, last_complete_start INTEGER, prev_complete_start INTEGER
    );
    CREATE TABLE IF NOT EXISTS pool_details (
      address TEXT PRIMARY KEY, locked_liquidity_pct REAL, fetched_at INTEGER, checked_at INTEGER NOT NULL
    );
  `);
  // A pools table created by an earlier build lacks this column; its rows stay NULL until really read.
  const poolColumns = db.prepare('SELECT name FROM pragma_table_info(?)').all('pools') as Array<{ name: string }>;
  if (!poolColumns.some((c) => c.name === 'liquidity_read_at')) db.exec('ALTER TABLE pools ADD COLUMN liquidity_read_at INTEGER');
  // Tables created by an earlier build lack the 24h change; its rows stay NULL until a pool reports one. Added at the end, so an older recorder still opens the file.
  if (!poolColumns.some((c) => c.name === 'price_change_24h_pct')) db.exec('ALTER TABLE pools ADD COLUMN price_change_24h_pct REAL');
  // Pools stored before the wider collection all came from the main listing: NULL is their mark. Added last, as above.
  if (!poolColumns.some((c) => c.name === 'source')) db.exec('ALTER TABLE pools ADD COLUMN source TEXT');
  // Market cap and FDV of the base token, added last in the same way.
  if (!poolColumns.some((c) => c.name === 'market_cap_usd')) db.exec('ALTER TABLE pools ADD COLUMN market_cap_usd REAL');
  if (!poolColumns.some((c) => c.name === 'fdv_usd')) db.exec('ALTER TABLE pools ADD COLUMN fdv_usd REAL');
  const memecoinColumns = db.prepare('SELECT name FROM pragma_table_info(?)').all('memecoins') as Array<{ name: string }>;
  if (!memecoinColumns.some((c) => c.name === 'price_change_24h_pct')) db.exec('ALTER TABLE memecoins ADD COLUMN price_change_24h_pct REAL');
  if (!memecoinColumns.some((c) => c.name === 'market_cap_usd')) db.exec('ALTER TABLE memecoins ADD COLUMN market_cap_usd REAL');
  if (!memecoinColumns.some((c) => c.name === 'fdv_usd')) db.exec('ALTER TABLE memecoins ADD COLUMN fdv_usd REAL');
}

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  // Refuse a database written by a newer recorder before creating or altering anything in it.
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as { value: string | null } | undefined;
  const stored = row?.value == null ? NaN : Number(row.value);
  if (Number.isFinite(stored) && stored > SCHEMA_VERSION) {
    db.close();
    throw new Error(`database schema ${stored} is newer than this recorder (${SCHEMA_VERSION})`);
  }
  setupSchema(db);
  // a missing or non-numeric stored value counts as older
  if (!(stored >= SCHEMA_VERSION)) {
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('schema_version', String(SCHEMA_VERSION));
  }
  return db;
}

/** Opens an existing database for reading only. Throws if the file is missing, or was written by a newer recorder. Never creates or alters anything. */
export function openDbReadOnly(path: string): Db {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as { value: string | null } | undefined;
    const stored = row?.value == null ? NaN : Number(row.value);
    if (Number.isFinite(stored) && stored > SCHEMA_VERSION) {
      throw new Error(`database schema ${stored} is newer than this recorder (${SCHEMA_VERSION})`);
    }
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}
