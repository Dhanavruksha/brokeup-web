import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { config, isAuthConfigured } from './config.js';
import { openDatabase } from './db/schema.js';
import { seedAmcDirectory } from './db/amcDirectory.js';
import { runInitialSourceExtraction } from './db/repository.js';
import { createApiRouter } from './routes/api.js';
import { isCloudStoreEnabled, restoreFromCloud } from './db/cloudStore.js';

const app = express();

// Trust single reverse proxy (the hosting service) for HTTPS detection & rate limiting
app.set('trust proxy', 1);

// Basic privacy & security headers (prevent search engine indexing & clickjacking)
app.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Strict same-origin CORS unless explicit origins are configured
if (config.allowedOrigins.length > 0) {
  app.use(
    cors({
      origin: config.allowedOrigins,
      credentials: true,
    })
  );
} else if (!config.isProd) {
  app.use(cors({ origin: true, credentials: true }));
}

app.use(express.json({ limit: '5mb' }));

// Block search engine crawlers
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send('User-agent: *\nDisallow: /\n');
});

// If the online copy cannot be read, stop here instead of starting with missing data
if (isCloudStoreEnabled()) {
  const restored = await restoreFromCloud(config.dbPath);
  console.log(restored ? '[BrokeUp] Data restored from the online database.' : '[BrokeUp] The online database is empty.');
} else if (config.isProd) {
  console.warn('[BrokeUp] WARNING: DATABASE_URL is not set. Updates are lost if this host wipes its disk.');
}

const db = openDatabase(config.dbPath);
seedAmcDirectory(db);

// Only run initial local extraction if explicitly booting an empty dev DB with source folder available
const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM source_files').get()?.cnt || 0;
if (existingCount === 0 && !config.isProd) {
  console.log('[BrokeUp] Empty database detected — attempting initial extraction from local source folder...');
  try {
    await runInitialSourceExtraction(db);
  } catch (err) {
    console.warn('[BrokeUp] Skipped initial local extraction:', err.message);
  }
}

app.use('/api', createApiRouter(db));

// Serve built React frontend
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(config.port, config.host, () => {
  console.log(`[BrokeUp] Server running at http://${config.host}:${config.port}`);
  console.log(`[BrokeUp] Auth configured: ${isAuthConfigured() ? 'YES' : 'NO (set ADMIN_ID & USER_ID in .env)'}`);
  console.log(`[BrokeUp] Permanent online storage: ${isCloudStoreEnabled() ? 'ON' : 'OFF (local file only)'}`);
});
