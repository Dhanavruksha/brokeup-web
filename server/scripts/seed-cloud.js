// Run ONCE from the laptop to copy the starting data (data/brokeup.db) into the online database.
// Needs DATABASE_URL and DATA_KEY in .env. Refuses to overwrite existing online data unless --replace is given.
import pg from 'pg';
import { config } from '../config.js';
import { openDatabase } from '../db/schema.js';
import { saveToCloud, isCloudStoreEnabled, getDataKey } from '../db/cloudStore.js';

if (!isCloudStoreEnabled()) {
  console.error('DATABASE_URL is missing. Add it to the .env file first.');
  process.exit(1);
}

try {
  getDataKey();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const client = new pg.Client({ connectionString: config.databaseUrl });
await client.connect();
const { rows } = await client.query("SELECT to_regclass('brokeup_snapshots') IS NOT NULL AS present");
const existing = rows[0].present
  ? Number((await client.query('SELECT COUNT(*) AS n FROM brokeup_snapshots')).rows[0].n)
  : 0;
await client.end();

if (existing > 0 && !process.argv.includes('--replace')) {
  console.error('The online database already has BrokeUp data. Nothing was changed.');
  process.exit(1);
}

const db = openDatabase(config.dbPath);
const count = db.prepare('SELECT COUNT(*) AS n FROM brokerage_records WHERE is_archived = 0').get().n;
if (count === 0) {
  console.error('The local database has no brokerage records. Nothing was uploaded.');
  process.exit(1);
}
await saveToCloud(db);
db.close();
console.log(`Done. ${count} brokerage records are now stored online, encrypted.`);
