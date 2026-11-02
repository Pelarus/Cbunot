'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

/** Returns SESSION_SECRET or a random one persisted in the data directory. */
function sessionSecret(dataDir) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Üretim ortamında SESSION_SECRET ortam değişkeni zorunludur.');
  }
  const file = path.join(dataDir, '.session-secret');
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

function parseTrustProxy(v) {
  if (v === undefined || v === '') return 'loopback';
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

function loadConfig() {
  loadDotEnv();
  const dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data');
  return {
    port: Number(process.env.PORT) || 3000,
    host: process.env.HOST || '0.0.0.0',
    dbPath: path.resolve(ROOT, process.env.DATABASE_PATH || path.join(dataDir, 'cbunot.db')),
    uploadDir: path.resolve(ROOT, process.env.UPLOAD_DIR || path.join(dataDir, 'uploads')),
    sessionSecret: sessionSecret(dataDir),
    secureCookies: process.env.SECURE_COOKIES === 'true',
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 25,
    allowedEmailDomains: (process.env.ALLOWED_EMAIL_DOMAINS || '')
      .split(',')
      .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean),
    siteName: process.env.SITE_NAME || 'CBÜ Not',
  };
}

module.exports = { loadConfig, ROOT };
