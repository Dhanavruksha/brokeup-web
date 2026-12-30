import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import pg from 'pg';
import { config } from '../config.js';

/**
 * Permanent storage for free hosting.
 *
 * Free hosts wipe their disk on every restart. BrokeUp therefore keeps working on a fast
 * local SQLite file, and stores a full compressed copy of it in an online Postgres database
 * after every admin change. On startup the newest copy is restored.
 *
 * Each copy is encrypted here with DATA_KEY before it is sent, so the online database only
 * ever holds unreadable data. Without the same key a copy cannot be opened by anyone.
 *
 * Without DATABASE_URL (e.g. on a laptop) the local file is the only copy and this is a no-op.
 */
const KEEP_COPIES = 15;

export function isCloudStoreEnabled() {
  return Boolean(config.databaseUrl);
}

const FORMAT = Buffer.from('BUE1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MIN_KEY_LENGTH = 32;
let cachedKey = null;

/** Refuses to work without a proper key, so data can never be sent online unencrypted. */
export function getDataKey() {
  if (config.dataKey.length < MIN_KEY_LENGTH) {
    throw new Error(`DATA_KEY is missing or shorter than ${MIN_KEY_LENGTH} characters. It is required when DATABASE_URL is set.`);
  }
  cachedKey ||= crypto.scryptSync(config.dataKey, 'brokeup-online-copy', 32);
  return cachedKey;
}

function encrypt(plain) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', getDataKey(), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([FORMAT, iv, cipher.getAuthTag(), body]);
}

function decrypt(stored) {
  const ivEnd = FORMAT.length + IV_BYTES;
  const tagEnd = ivEnd + TAG_BYTES;
  if (stored.length < tagEnd || !stored.subarray(0, FORMAT.length).equals(FORMAT)) {
    throw new Error('The saved online copy is not in the expected encrypted format.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getDataKey(), stored.subarray(FORMAT.length, ivEnd), { authTagLength: TAG_BYTES });
  decipher.setAuthTag(stored.subarray(ivEnd, tagEnd));
  try {
    return Buffer.concat([decipher.update(stored.subarray(tagEnd)), decipher.final()]);
  } catch {
    throw new Error('The saved online copy could not be opened. DATA_KEY is not the one it was saved with, or the copy is damaged.');
  }
}

async function withClient(fn) {
  const client = new pg.Client({
    connectionString: config.databaseUrl,
    connectionTimeoutMillis: 20000,
    query_timeout: 60000,
  });
  // Without a listener, a dropped connection would crash the whole server
  client.on('error', (err) => console.warn('[BrokeUp] Online database connection dropped:', err.message));
  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS brokeup_snapshots (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        sha256 TEXT NOT NULL,
        data BYTEA NOT NULL
      )
    `);
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

async function withRetries(fn, attempts = 3) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, i * 1500));
    }
  }
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** Restore the newest saved copy. Returns false when nothing has been saved online yet. */
export async function restoreFromCloud(dbPath) {
  if (!isCloudStoreEnabled()) return false;
  getDataKey();
  const row = await withRetries(() =>
    withClient(async (client) => {
      const res = await client.query('SELECT sha256, data FROM brokeup_snapshots ORDER BY id DESC LIMIT 1');
      return res.rows[0] || null;
    })
  );
  if (!row) return false;

  if (sha256(row.data) !== row.sha256) throw new Error('The saved online copy is damaged (checksum mismatch).');
  const raw = zlib.gunzipSync(decrypt(row.data));

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  for (const suffix of ['-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
  fs.writeFileSync(dbPath, raw);
  return true;
}

async function saveOnce(db) {
  const tmp = path.join(os.tmpdir(), `brokeup-copy-${crypto.randomUUID()}.db`);
  let raw;
  try {
    db.prepare('VACUUM INTO ?').run(tmp);
    raw = fs.readFileSync(tmp);
  } finally {
    fs.rmSync(tmp, { force: true });
  }

  const data = encrypt(zlib.gzipSync(raw));
  await withRetries(() =>
    withClient(async (client) => {
      await client.query('INSERT INTO brokeup_snapshots (sha256, data) VALUES ($1, $2)', [
        sha256(data),
        data,
      ]);
      await client.query(
        `DELETE FROM brokeup_snapshots WHERE id NOT IN (
           SELECT id FROM brokeup_snapshots ORDER BY id DESC LIMIT ${KEEP_COPIES}
         )`
      );
    })
  );
}

// Saves run strictly one after another so an older copy can never land on top of a newer one
let queue = Promise.resolve();

/** Save the current database online. Resolves once it is stored, rejects if it could not be. */
export function saveToCloud(db) {
  if (!isCloudStoreEnabled()) return Promise.resolve();
  const run = queue.then(() => saveOnce(db));
  queue = run.catch(() => {});
  return run;
}
