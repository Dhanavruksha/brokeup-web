import crypto from 'node:crypto';
import express from 'express';
import { config, isAuthConfigured } from './config.js';
import { getMeta, setMeta } from './db/schema.js';
import { saveToCloud } from './db/cloudStore.js';

const COOKIE_NAME = 'brokeup_session';
const SCRYPT_KEYLEN = 64;

// Pre-compute scrypt hashes once at startup for fast, constant-time checks
function buildVerifier(plainValue, existingHash) {
  if (existingHash && existingHash.startsWith('scrypt$')) {
    const parts = existingHash.split('$');
    if (parts.length === 3) {
      return {
        saltHex: parts[1],
        hashBuf: Buffer.from(parts[2], 'hex'),
      };
    }
    throw new Error('Invalid scrypt hash format. Expected: scrypt$<saltHex>$<hashHex>');
  }
  if (!plainValue) return null;
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashBuf = crypto.scryptSync(plainValue, saltHex, SCRYPT_KEYLEN);
  return { saltHex, hashBuf };
}

export function hashAccessId(plainValue) {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashBuf = crypto.scryptSync(plainValue, saltHex, SCRYPT_KEYLEN);
  return `scrypt$${saltHex}$${hashBuf.toString('hex')}`;
}

function verifyAgainst(input, verifier) {
  if (!verifier || typeof input !== 'string' || input.length === 0) return false;
  const candidate = crypto.scryptSync(input, verifier.saltHex, verifier.hashBuf.length);
  if (candidate.length !== verifier.hashBuf.length) return false;
  return crypto.timingSafeEqual(candidate, verifier.hashBuf);
}

// The IDs from the hosting settings, used until the admin changes them on the Control page
const settingsVerifiers = {
  admin: buildVerifier(config.adminId, config.adminIdHash),
  user: buildVerifier(config.userId, config.userIdHash),
};
const active = {
  admin: { verifier: settingsVerifiers.admin, version: 'settings' },
  user: { verifier: settingsVerifiers.user, version: 'settings' },
};

function settingsValue(role) {
  return role === 'admin' ? config.adminIdHash || config.adminId : config.userIdHash || config.userId;
}

function activate(role, storedHash) {
  const verifier = buildVerifier('', storedHash);
  // The version is part of every session, so changing an ID signs out everyone who used the old one
  active[role] = { verifier, version: verifier.saltHex };
}

/**
 * Loads IDs changed on the Control page. Only scrypt hashes are stored, never the IDs themselves.
 * Each is kept with a hash of the hosting setting it replaced: if that setting is edited later,
 * the setting wins. That is the way back in when a changed ID is forgotten.
 */
export function loadChangedIds(db) {
  for (const role of ['admin', 'user']) {
    const saved = JSON.parse(getMeta(db, `access_id_${role}`, 'null'));
    if (saved && verifyAgainst(settingsValue(role), buildVerifier('', saved.replaces))) activate(role, saved.hash);
  }
}

if (!isAuthConfigured()) {
  console.warn(
    '[BrokeUp] WARNING: ADMIN_ID/ADMIN_ID_HASH and/or USER_ID/USER_ID_HASH are not configured. Login will be disabled until both are set in .env or environment variables.'
  );
} else if (config.adminId && config.userId && config.adminId === config.userId) {
  console.warn('[BrokeUp] WARNING: ADMIN_ID and USER_ID must be different values!');
}

function base64UrlEncode(bufOrStr) {
  return Buffer.from(bufOrStr)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64');
}

function signSession(role) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + Math.max(1, config.sessionTtlHours) * 3600;
  const payload = base64UrlEncode(JSON.stringify({ role, v: active[role].version, iat: now, exp }));
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', config.sessionSecret).update(payload).digest()
  );
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;

  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', config.sessionSecret).update(payload).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const data = JSON.parse(base64UrlDecode(payload).toString('utf8'));
    if (!data || (data.role !== 'admin' && data.role !== 'user')) return null;
    if (data.v !== active[data.role].version) return null;
    if (typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) return null;
    return { role: data.role, iat: data.iat, exp: data.exp };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function shouldUseSecureCookie(req) {
  if (config.cookieSecureMode === 'true') return true;
  if (config.cookieSecureMode === 'false') return false;
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

function setSessionCookie(req, res, token) {
  const maxAge = Math.max(1, config.sessionTtlHours) * 3600;
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function attachSession(req, _res, next) {
  const cookies = parseCookies(req.headers.cookie);
  req.session = verifySessionToken(cookies[COOKIE_NAME]);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.session) {
    return res.status(401).json({ error: 'Authentication required. Please enter your Access ID.' });
  }
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.session) {
    return res.status(401).json({ error: 'Authentication required. Please enter your Access ID.' });
  }
  if (req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  next();
}

// Simple in-memory login rate limiter (per IP, 10 failed attempts per 15 minutes)
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 10;
const failedAttempts = new Map();

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (now - entry.windowStart > RATE_WINDOW_MS) {
    failedAttempts.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    const retryMinutes = Math.ceil((RATE_WINDOW_MS - (now - entry.windowStart)) / 60000);
    return { allowed: false, retryMinutes };
  }
  return { allowed: true };
}

function recordFailedAttempt(ip) {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    failedAttempts.set(ip, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

const MIN_ID_LENGTH = 8;
const MAX_ID_LENGTH = 64;
let changingId = false;

/** Control page: change the Admin ID or the User ID. The current Admin ID must be typed again. */
export function changeAccessIdHandler(db) {
  return async (req, res) => {
    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    const role = req.body?.role;
    const newId = text(req.body?.newId);
    if (role !== 'admin' && role !== 'user') return res.status(400).json({ error: 'Please choose which ID to change.' });
    if (newId.length < MIN_ID_LENGTH || newId.length > MAX_ID_LENGTH) {
      return res.status(400).json({ error: `The new ID must have ${MIN_ID_LENGTH} to ${MAX_ID_LENGTH} characters.` });
    }

    const attemptKey = `control:${getClientIp(req)}`;
    const limit = checkRateLimit(attemptKey);
    if (!limit.allowed) {
      return res.status(429).json({ error: `Too many wrong attempts. Please wait ${limit.retryMinutes} minute(s) and try again.` });
    }
    if (!verifyAgainst(text(req.body?.currentAdminId), active.admin.verifier)) {
      recordFailedAttempt(attemptKey);
      return res.status(403).json({ error: 'The current Admin ID is not correct.' });
    }
    failedAttempts.delete(attemptKey);

    if (verifyAgainst(newId, active[role].verifier)) return res.status(400).json({ error: 'This is already the current ID.' });
    if (verifyAgainst(newId, active[role === 'admin' ? 'user' : 'admin'].verifier)) {
      return res.status(400).json({ error: 'The Admin ID and the User ID must be different.' });
    }

    if (changingId) return res.status(409).json({ error: 'Another ID change is being saved. Please try again in a moment.' });
    changingId = true;
    const key = `access_id_${role}`;
    const before = getMeta(db, key, 'null');
    const hash = hashAccessId(newId);
    try {
      setMeta(db, key, JSON.stringify({ hash, replaces: hashAccessId(settingsValue(role)) }));
      await saveToCloud(db);
    } catch (err) {
      // An ID that would be lost at the next restart must not be handed out, so keep the old one
      console.error('[BrokeUp] ID change could not be saved:', err.message);
      setMeta(db, key, before);
      saveToCloud(db).catch(() => {});
      return res.status(503).json({ error: 'The ID was not changed because it could not be saved. The old ID still works. Please try again in a few minutes.' });
    } finally {
      changingId = false;
    }
    activate(role, hash);
    if (role === 'admin') setSessionCookie(req, res, signSession('admin'));
    return res.json({ ok: true });
  };
}

export function createAuthRouter() {
  const router = express.Router();

  router.get('/me', (req, res) => {
    const configured = isAuthConfigured();
    if (!req.session) {
      return res.json({ authenticated: false, role: null, authConfigured: configured });
    }
    return res.json({
      authenticated: true,
      role: req.session.role,
      authConfigured: configured,
    });
  });

  router.post('/login', (req, res) => {
    if (!isAuthConfigured()) {
      return res.status(503).json({
        error: 'Access IDs are not configured on the server yet. Please set ADMIN_ID and USER_ID in the server .env file.',
      });
    }

    const ip = getClientIp(req);
    const limit = checkRateLimit(ip);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `Too many invalid attempts. Please wait ${limit.retryMinutes} minute(s) and try again.`,
      });
    }

    const submittedId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    if (!submittedId) {
      return res.status(400).json({ error: 'Please enter your Access ID.' });
    }

    let role = null;
    if (verifyAgainst(submittedId, active.admin.verifier)) {
      role = 'admin';
    } else if (verifyAgainst(submittedId, active.user.verifier)) {
      role = 'user';
    }

    if (!role) {
      recordFailedAttempt(ip);
      return res.status(401).json({ error: 'Invalid Access ID. Please check your ID and try again.' });
    }

    failedAttempts.delete(ip);
    const token = signSession(role);
    setSessionCookie(req, res, token);
    return res.json({ ok: true, role });
  });

  router.post('/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  return router;
}
