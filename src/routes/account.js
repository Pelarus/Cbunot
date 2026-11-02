'use strict';

const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { requireAuth, flash } = require('../lib/middleware');
const { listNotes, qs } = require('../lib/queries');
const { toInt, clean, cleanMultiline } = require('../lib/util');
const { validatePassword } = require('./auth');
const { unlinkQuiet } = require('../lib/files');

module.exports = function accountRoutes(app) {
  const { db, config } = app.locals;
  const router = express.Router();

  const departments = () =>
    db
      .prepare('SELECT d.id, d.name, f.name AS faculty_name FROM departments d JOIN faculties f ON f.id = d.faculty_id ORDER BY f.sort_order, f.name, d.name')
      .all();

  router.get('/u/:username', (req, res) => {
    const profile = db
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.bio, u.role, u.banned, u.created_at, d.name AS department_name, f.name AS faculty_name
         FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN faculties f ON f.id = d.faculty_id
         WHERE u.username = ?`
      )
      .get(req.params.username);
    if (!profile) return res.status(404).render('error', { title: 'Kullanıcı bulunamadı', status: 404, message: 'Böyle bir kullanıcı yok.' });
    const isSelf = req.user && req.user.id === profile.id;
    const isAdmin = req.user && req.user.role === 'admin';
    const result = listNotes(db, {
      where: ['n.user_id = ?'],
      params: [profile.id],
      sort: req.query.sirala,
      page: toInt(req.query.sayfa, 1),
      includeHidden: isSelf || isAdmin,
    });
    const stats = db
      .prepare(
        `SELECT COUNT(*) AS notes, COALESCE(SUM(downloads), 0) AS downloads, COALESCE(SUM(score), 0) AS score, COALESCE(SUM(views), 0) AS views
         FROM notes WHERE user_id = ? AND hidden = 0`
      )
      .get(profile.id);
    res.render('profile', { title: profile.username, profile, result, stats, isSelf, qs, filters: { sirala: result.sort } });
  });

  router.get('/favorilerim', requireAuth, (req, res) => {
    const result = listNotes(db, {
      where: ['n.id IN (SELECT note_id FROM favorites WHERE user_id = ?)'],
      params: [req.user.id],
      sort: req.query.sirala,
      page: toInt(req.query.sayfa, 1),
    });
    res.render('favorites', { title: 'Favorilerim', result, qs, filters: { sirala: result.sort } });
  });

  function renderSettings(req, res, extra = {}, status = 200) {
    const me = db.prepare('SELECT id, username, email, full_name, bio, department_id FROM users WHERE id = ?').get(req.user.id);
    res.status(status).render('settings', { title: 'Hesap ayarları', me, departments: departments(), errors: [], pwErrors: [], ...extra });
  }

  router.get('/hesap', requireAuth, (req, res) => renderSettings(req, res));

  router.post('/hesap/profil', requireAuth, (req, res) => {
    const full_name = clean(req.body.full_name, 80) || null;
    const bio = cleanMultiline(req.body.bio, 300) || null;
    let department_id = toInt(req.body.department_id);
    if (department_id && !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(department_id)) department_id = null;
    db.prepare('UPDATE users SET full_name = ?, bio = ?, department_id = ? WHERE id = ?').run(full_name, bio, department_id || null, req.user.id);
    flash(req, 'success', 'Profilin güncellendi.');
    res.redirect('/hesap');
  });

  router.post('/hesap/sifre', requireAuth, async (req, res, next) => {
    try {
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
      const pwErrors = [];
      if (!(await bcrypt.compare(String(req.body.current || ''), row.password_hash))) pwErrors.push('Mevcut şifren hatalı.');
      const err = validatePassword(req.body.password);
      if (err) pwErrors.push(err);
      if (req.body.password !== req.body.password2) pwErrors.push('Yeni şifreler eşleşmiyor.');
      if (pwErrors.length) return renderSettings(req, res, { pwErrors }, 422);
      const hash = await bcrypt.hash(req.body.password, 12);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, req.user.id);
      // Log out other sessions of this user.
      db.prepare("DELETE FROM sessions WHERE sid != ? AND json_extract(sess, '$.userId') = ?").run(req.sessionID, req.user.id);
      flash(req, 'success', 'Şifren değiştirildi.');
      res.redirect('/hesap');
    } catch (e) {
      next(e);
    }
  });

  router.post('/hesap/sil', requireAuth, async (req, res, next) => {
    try {
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
      if (!(await bcrypt.compare(String(req.body.password || ''), row.password_hash))) {
        flash(req, 'error', 'Şifre hatalı; hesap silinmedi.');
        return res.redirect('/hesap');
      }
      const files = db.prepare('SELECT stored_name FROM notes WHERE user_id = ?').all(req.user.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
      db.prepare("DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ?").run(req.user.id);
      for (const f of files) unlinkQuiet(path.join(config.uploadDir, f.stored_name));
      req.session.destroy(() => {
        res.clearCookie('cbunot.sid');
        res.redirect('/');
      });
    } catch (e) {
      next(e);
    }
  });

  return router;
};
