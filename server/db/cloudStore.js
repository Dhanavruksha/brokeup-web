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
 * Without DATABASE_URL (e.g. on a laptop) the local file is the only copy and this is a no-op.
 */
const KEEP_COPIES = 15;

export function isCloudStoreEnabled() {
  return Boolean(config.databaseUrl);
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
  const row = await withRetries(() =>
    withClient(async (client) => {
      const res = await client.query('SELECT sha256, data FROM brokeup_snapshots ORDER BY id DESC LIMIT 1');
      return res.rows[0] || null;
    })
  );
  if (!row) return false;

  const raw = zlib.gunzipSync(row.data);
  if (sha256(raw) !== row.sha256) throw new Error('The saved online copy is damaged (checksum mismatch).');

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

  await withRetries(() =>
    withClient(async (client) => {
      await client.query('INSERT INTO brokeup_snapshots (sha256, data) VALUES ($1, $2)', [
        sha256(raw),
        zlib.gzipSync(raw),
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
