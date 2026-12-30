import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Zero-dependency .env file loader.
 * Loads KEY=VALUE pairs from <cwd>/.env without overriding variables
 * already provided by the hosting platform or shell.
 */
function loadDotEnv(envPath = path.resolve(process.cwd(), '.env')) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    if (!key || Object.prototype.hasOwnProperty.call(process.env, key)) continue;
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadDotEnv();

const isProd = process.env.NODE_ENV === 'production';

// Ephemeral fallback only if SESSION_SECRET is unset (sessions reset on restart)
const generatedSessionSecret = crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) {
  console.warn('[BrokeUp] WARNING: SESSION_SECRET is not set. Using a temporary secret (users will need to sign in again after restart).');
}

export const config = {
  isProd,
  port: Number(process.env.PORT || 3456),
  host: process.env.HOST || (isProd ? '0.0.0.0' : '127.0.0.1'),
  dataDir: path.resolve(process.env.DATA_DIR || path.resolve(process.cwd(), 'data')),
  dbPath: process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.resolve(process.env.DATA_DIR || path.resolve(process.cwd(), 'data'), 'brokeup.db'),
  defaultDataMonth: process.env.DEFAULT_DATA_MONTH || 'December 2026',

  // Auth IDs (accept either pre-hashed scrypt strings OR plain env vars hashed in memory)
  adminId: process.env.ADMIN_ID || '',
  adminIdHash: process.env.ADMIN_ID_HASH || '',
  userId: process.env.USER_ID || '',
  userIdHash: process.env.USER_ID_HASH || '',
  sessionSecret: process.env.SESSION_SECRET || generatedSessionSecret,
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 12),
  cookieSecureMode: (process.env.COOKIE_SECURE || 'auto').toLowerCase(), // auto | true | false

  // CORS (leave blank for strict same-origin in production)
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  // Online Postgres database that keeps the data safe when a free host restarts
  databaseUrl: process.env.DATABASE_URL || '',
  // Secret that encrypts the data before it is sent to that database
  dataKey: process.env.DATA_KEY || '',
};

export function isAuthConfigured() {
  const hasAdmin = Boolean(config.adminIdHash || config.adminId);
  const hasUser = Boolean(config.userIdHash || config.userId);
  return hasAdmin && hasUser;
}
