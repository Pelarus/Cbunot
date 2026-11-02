'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { flash, safeNext } = require('../lib/middleware');
const { limiter } = require('../lib/rateLimit');
const { clean } = require('../lib/util');

const USERNAME_RE = /^[a-zA-Z0-9_.]{3,24}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Pre-computed hash used to keep login timing constant for unknown users.
const DUMMY_HASH = bcrypt.hashSync('timing-safe-dummy-password', 10);

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Şifre en az 8 karakter olmalı.';
  if (pw.length > 72) return 'Şifre en fazla 72 karakter olabilir.';
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(pw) || !/\d/.test(pw)) return 'Şifre en az bir harf ve bir rakam içermeli.';
  return null;
}

module.exports = function authRoutes(app) {
  const { db, config } = app.locals;
  const router = express.Router();
  const authLimiter = limiter(app, { windowMs: 15 * 60 * 1000, limit: 20, message: 'Çok fazla deneme yaptın. 15 dakika sonra tekrar dene.' });

  const departmentsStmt = db.prepare(`
    SELECT d.id, d.name, f.name AS faculty_name FROM departments d
    JOIN faculties f ON f.id = d.faculty_id ORDER BY f.sort_order, f.name, d.name`);

  function regenerate(req, userId) {
    return new Promise((resolve, reject) => {
      req.session.regenerate((err) => {
        if (err) return reject(err);
        req.session.userId = userId;
        resolve();
      });
    });
  }

  router.get('/kayit', (req, res) => {
    if (req.user) return res.redirect('/');
    res.render('register', { title: 'Kayıt ol', form: {}, errors: [], departments: departmentsStmt.all(), allowedDomains: config.allowedEmailDomains });
  });

  router.post('/kayit', authLimiter, async (req, res, next) => {
    try {
      if (req.user) return res.redirect('/');
      const form = {
        username: clean(req.body.username, 24),
        email: clean(req.body.email, 120).toLowerCase(),
        full_name: clean(req.body.full_name, 80),
        department_id: Number.parseInt(req.body.department_id, 10) || null,
      };
      const password = String(req.body.password || '');
      const errors = [];
      if (!USERNAME_RE.test(form.username)) errors.push('Kullanıcı adı 3-24 karakter olmalı; harf, rakam, nokta ve alt çizgi içerebilir.');
      if (!EMAIL_RE.test(form.email)) errors.push('Geçerli bir e-posta adresi gir.');
      const domains = config.allowedEmailDomains || [];
      if (domains.length && EMAIL_RE.test(form.email)) {
        const domain = form.email.split('@')[1];
        if (!domains.some((d) => domain === d || domain.endsWith(`.${d}`))) {
          errors.push(`Yalnızca şu uzantılı e-postalar kabul ediliyor: ${domains.join(', ')}`);
        }
      }
      const pwErr = validatePassword(password);
      if (pwErr) errors.push(pwErr);
      if (password !== String(req.body.password2 || '')) errors.push('Şifreler eşleşmiyor.');
      if (!req.body.terms) errors.push('Kullanım koşullarını kabul etmelisin.');
      if (form.department_id && !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(form.department_id)) form.department_id = null;
      if (!errors.length) {
        if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(form.username)) errors.push('Bu kullanıcı adı alınmış.');
        if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(form.email)) errors.push('Bu e-posta ile kayıtlı bir hesap var.');
      }
      if (errors.length) {
        return res.status(422).render('register', { title: 'Kayıt ol', form, errors, departments: departmentsStmt.all(), allowedDomains: domains });
      }
      const hash = await bcrypt.hash(password, 12);
      // The very first account becomes admin so a fresh install can be managed.
      const isFirst = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
      const { lastInsertRowid } = db
        .prepare('INSERT INTO users (username, email, password_hash, full_name, department_id, role) VALUES (?, ?, ?, ?, ?, ?)')
        .run(form.username, form.email, hash, form.full_name || null, form.department_id, isFirst ? 'admin' : 'user');
      await regenerate(req, Number(lastInsertRowid));
      flash(req, 'success', `Hoş geldin ${form.username}! İlk notunu paylaşmaya ne dersin?`);
      res.redirect('/');
    } catch (err) {
      next(err);
    }
  });

  router.get('/giris', (req, res) => {
    if (req.user) return res.redirect('/');
    res.render('login', { title: 'Giriş yap', login: '', next: safeNext(req.query.next, ''), error: null });
  });

  router.post('/giris', authLimiter, async (req, res, next) => {
    try {
      const login = clean(req.body.login, 120);
      const password = String(req.body.password || '');
      const nextUrl = safeNext(req.body.next, '/');
      const user = db.prepare('SELECT id, password_hash, banned FROM users WHERE username = ? OR email = ?').get(login, login.toLowerCase());
      const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
      if (!user || !ok) {
        return res.status(401).render('login', { title: 'Giriş yap', login, next: nextUrl, error: 'Kullanıcı adı / e-posta veya şifre hatalı.' });
      }
      if (user.banned) {
        return res.status(403).render('login', { title: 'Giriş yap', login, next: nextUrl, error: 'Hesabın askıya alınmış.' });
      }
      await regenerate(req, user.id);
      res.redirect(nextUrl);
    } catch (err) {
      next(err);
    }
  });

  router.post('/cikis', (req, res, next) => {
    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie('cbunot.sid');
      res.redirect('/');
    });
  });

  return router;
};

module.exports.validatePassword = validatePassword;
