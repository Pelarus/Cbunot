'use strict';

const crypto = require('crypto');

function flash(req, type, message) {
  if (!req.session) return;
  req.session.flash = req.session.flash || [];
  req.session.flash.push({ type, message });
}

/** Loads the current user (if any) into req.user / res.locals.user. */
function loadUser(db) {
  const stmt = db.prepare('SELECT id, username, email, full_name, role, banned, department_id FROM users WHERE id = ?');
  return (req, res, next) => {
    req.user = null;
    if (req.session && req.session.userId) {
      const u = stmt.get(req.session.userId);
      if (u && !u.banned) {
        req.user = u;
      } else {
        delete req.session.userId;
        if (u && u.banned) flash(req, 'error', 'Hesabınız askıya alınmış.');
      }
    }
    res.locals.user = req.user;
    next();
  };
}

function ensureCsrfToken(req) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  return req.session.csrf;
}

/** Exposes the token to views. */
function csrfToken(req, res, next) {
  res.locals.csrf = ensureCsrfToken(req);
  next();
}

function tokensEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function isValidCsrf(req) {
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
  return tokensEqual(sent, req.session && req.session.csrf);
}

/**
 * Rejects state-changing requests without a valid token. Multipart requests are
 * skipped here and validated after multer parsed the body (see upload route).
 */
function csrfProtect(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.is('multipart/form-data')) return next();
  if (isValidCsrf(req)) return next();
  return res.status(403).render('error', { title: 'Güvenlik hatası', status: 403, message: 'Oturum doğrulaması başarısız oldu. Sayfayı yenileyip tekrar deneyin.' });
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  if (req.method === 'GET') {
    flash(req, 'info', 'Devam etmek için giriş yapmalısın.');
    return res.redirect(`/giris?next=${encodeURIComponent(req.originalUrl)}`);
  }
  return res.status(401).render('error', { title: 'Giriş gerekli', status: 401, message: 'Bu işlem için giriş yapmalısın.' });
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  return res.status(404).render('error', { title: 'Sayfa bulunamadı', status: 404, message: 'Aradığın sayfa bulunamadı.' });
}

/** Only allow local redirects (prevents open-redirect via ?next=). */
function safeNext(next, fallback = '/') {
  if (typeof next !== 'string') return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  return next;
}

/** Redirect back to the referring page of the same origin, or fallback. */
function back(req, fallback = '/') {
  const ref = req.get('referer');
  if (!ref) return fallback;
  try {
    const u = new URL(ref);
    if (u.host !== req.get('host')) return fallback;
    return safeNext(u.pathname + u.search, fallback);
  } catch {
    return fallback;
  }
}

module.exports = { flash, loadUser, csrfToken, csrfProtect, isValidCsrf, requireAuth, requireAdmin, safeNext, back };
