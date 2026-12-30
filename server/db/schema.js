import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

import { config } from '../config.js';

export const DEFAULT_DB_PATH = config.dbPath;

export function openDatabase(dbPath = DEFAULT_DB_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  return db;
}

function ensureColumn(db, tableName, colName, colDef) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!cols.some((c) => c.name === colName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef};`);
  }
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS amcs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      short_name TEXT NOT NULL,
      aliases TEXT NOT NULL DEFAULT '[]',
      sebi_registered INTEGER NOT NULL DEFAULT 1,
      has_source_file INTEGER NOT NULL DEFAULT 0,
      last_updated TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS source_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amc_id INTEGER REFERENCES amcs(id) ON DELETE SET NULL,
      filename TEXT NOT NULL,
      filepath TEXT NOT NULL,
      file_type TEXT NOT NULL,
      file_size INTEGER,
      file_hash TEXT,
      status TEXT NOT NULL DEFAULT 'PROCESSED',
      error_message TEXT,
      records_extracted INTEGER NOT NULL DEFAULT 0,
      extracted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(filepath)
    );

    CREATE TABLE IF NOT EXISTS brokerage_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amc_id INTEGER NOT NULL REFERENCES amcs(id) ON DELETE CASCADE,
      source_file_id INTEGER REFERENCES source_files(id) ON DELETE SET NULL,
      scheme_name TEXT NOT NULL,
      normalized_scheme TEXT NOT NULL,
      category TEXT,
      year_label TEXT NOT NULL,
      year_type TEXT NOT NULL DEFAULT 'CALENDAR',
      effective_period TEXT,
      -- GST-inclusive percentage (explicit or assumed when unmentioned; NULL / '—' when not provided)
      rate_incl_gst REAL,
      rate_incl_gst_display TEXT NOT NULL DEFAULT '—',
      -- GST-exclusive percentage (when explicitly provided; NULL / '—' when not provided)
      rate_excl_gst REAL,
      rate_excl_gst_display TEXT NOT NULL DEFAULT '—',
      incl_gst_assumed INTEGER NOT NULL DEFAULT 0,
      -- Multi-tenure breakdowns
      tenure_rates_json TEXT NOT NULL DEFAULT '{}',
      tenure_excl_rates_json TEXT NOT NULL DEFAULT '{}',
      gst_status TEXT NOT NULL DEFAULT 'EXCL_ONLY', -- BOTH | INCL_ONLY | EXCL_ONLY | ASSUMED_INCL | NEEDS_VERIFICATION
      gst_reason TEXT,
      needs_verification INTEGER NOT NULL DEFAULT 0,
      verification_reason TEXT,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      has_conflict INTEGER NOT NULL DEFAULT 0,
      conflict_details TEXT,
      source_filename TEXT NOT NULL,
      source_location TEXT NOT NULL,
      notes TEXT,
      -- 0 = current update, 1 = replaced within its own quarter, 2 = final data of a past quarter
      is_archived INTEGER NOT NULL DEFAULT 0,
      quarter_id INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_records_amc_active ON brokerage_records(amc_id, is_archived);
    CREATE INDEX IF NOT EXISTS idx_records_year ON brokerage_records(year_label);
    CREATE INDEX IF NOT EXISTS idx_records_scheme ON brokerage_records(normalized_scheme);

    CREATE TABLE IF NOT EXISTS staging_batches (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      summary_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS staging_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT NOT NULL REFERENCES staging_batches(id) ON DELETE CASCADE,
      amc_id INTEGER REFERENCES amcs(id) ON DELETE SET NULL,
      detected_amc_name TEXT NOT NULL,
      scheme_name TEXT NOT NULL,
      normalized_scheme TEXT NOT NULL,
      category TEXT,
      year_label TEXT NOT NULL,
      year_type TEXT NOT NULL DEFAULT 'CALENDAR',
      effective_period TEXT,
      rate_incl_gst REAL,
      rate_incl_gst_display TEXT NOT NULL DEFAULT '—',
      rate_excl_gst REAL,
      rate_excl_gst_display TEXT NOT NULL DEFAULT '—',
      incl_gst_assumed INTEGER NOT NULL DEFAULT 0,
      tenure_rates_json TEXT NOT NULL DEFAULT '{}',
      tenure_excl_rates_json TEXT NOT NULL DEFAULT '{}',
      gst_status TEXT NOT NULL DEFAULT 'EXCL_ONLY',
      gst_reason TEXT,
      needs_verification INTEGER NOT NULL DEFAULT 0,
      verification_reason TEXT,
      will_overwrite INTEGER NOT NULL DEFAULT 0,
      existing_rate_display TEXT,
      has_conflict INTEGER NOT NULL DEFAULT 0,
      conflict_details TEXT,
      source_filename TEXT NOT NULL,
      source_filepath TEXT NOT NULL,
      source_location TEXT NOT NULL,
      notes TEXT
    );

    -- One row per quarterly update; the newest row is the current quarter
    CREATE TABLE IF NOT EXISTS quarters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_label TEXT NOT NULL,
      is_live INTEGER NOT NULL DEFAULT 0, -- past quarter also shown on the main page
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trigger_type TEXT NOT NULL,
      data_month TEXT,
      status TEXT NOT NULL,
      files_checked INTEGER NOT NULL DEFAULT 0,
      files_new_or_changed INTEGER NOT NULL DEFAULT 0,
      records_inserted INTEGER NOT NULL DEFAULT 0,
      records_archived INTEGER NOT NULL DEFAULT 0,
      records_skipped INTEGER NOT NULL DEFAULT 0,
      flagged_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      email_status TEXT NOT NULL DEFAULT 'SKIPPED',
      summary_message TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Seed default Data Month label only if not already stored
  db.prepare(`INSERT OR IGNORE INTO app_meta (key, value) VALUES ('data_month', ?)`).run(
    config.defaultDataMonth
  );

  // Safe migrations for existing DBs
  ensureColumn(db, 'brokerage_records', 'rate_excl_gst', 'REAL');
  ensureColumn(db, 'brokerage_records', 'rate_excl_gst_display', "TEXT NOT NULL DEFAULT '—'");
  ensureColumn(db, 'brokerage_records', 'incl_gst_assumed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'brokerage_records', 'tenure_excl_rates_json', "TEXT NOT NULL DEFAULT '{}'");

  ensureColumn(db, 'brokerage_records', 'quarter_id', 'INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_records_quarter ON brokerage_records(quarter_id, is_archived);');

  // Data stored before quarters existed becomes the first quarter
  const hasQuarter = db.prepare('SELECT 1 FROM quarters LIMIT 1').get();
  const hasRecords = db.prepare('SELECT 1 FROM brokerage_records WHERE is_archived = 0 LIMIT 1').get();
  if (!hasQuarter && hasRecords) {
    const info = db.prepare('INSERT INTO quarters (date_label) VALUES (?)').run(getMeta(db, 'data_month', config.defaultDataMonth));
    db.prepare('UPDATE brokerage_records SET quarter_id = ? WHERE is_archived = 0').run(info.lastInsertRowid);
  }

  ensureColumn(db, 'staging_records', 'rate_excl_gst', 'REAL');
  ensureColumn(db, 'staging_records', 'rate_excl_gst_display', "TEXT NOT NULL DEFAULT '—'");
  ensureColumn(db, 'staging_records', 'incl_gst_assumed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'staging_records', 'tenure_excl_rates_json', "TEXT NOT NULL DEFAULT '{}'");
}

export function getMeta(db, key, fallback = null) {
  const row = db.prepare(`SELECT value FROM app_meta WHERE key = ?`).get(key);
  return row ? row.value : fallback;
}

export function setMeta(db, key, value) {
  db.prepare(`
    INSERT INTO app_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value ?? ''));
}
