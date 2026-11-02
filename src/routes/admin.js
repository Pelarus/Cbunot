'use strict';

const express = require('express');
const { requireAdmin, flash, back } = require('../lib/middleware');
const { toInt, clean, slugify, likeEscape } = require('../lib/util');
const { listNotes, siteStats } = require('../lib/queries');
const { REPORT_REASONS } = require('../lib/constants');
const { courseSearchText, noteSearchText } = require('../db');

module.exports = function adminRoutes(app) {
  const { db } = app.locals;
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => {
    const reports = db
      .prepare(
        `SELECT r.id, r.reason, r.details, r.created_at, r.note_id, n.title AS note_title, n.hidden, u.username AS reporter
         FROM reports r JOIN notes n ON n.id = r.note_id JOIN users u ON u.id = r.user_id
         WHERE r.resolved = 0 ORDER BY r.created_at ASC LIMIT 100`
      )
      .all();
    const recentUsers = db.prepare('SELECT id, username, email, created_at, role, banned FROM users ORDER BY id DESC LIMIT 10').all();
    const recent = listNotes(db, { perPage: 15, includeHidden: true }).items;
    const hidden = listNotes(db, { where: ['n.hidden = 1'], perPage: 50, includeHidden: true }).items;
    res.render('admin/dashboard', { title: 'Yönetim paneli', stats: siteStats(db), reports, recentUsers, recent, hidden, REPORT_REASONS });
  });

  router.post('/rapor/:id/coz', (req, res) => {
    db.prepare('UPDATE reports SET resolved = 1 WHERE id = ?').run(toInt(req.params.id));
    flash(req, 'success', 'Şikayet kapatıldı.');
    res.redirect(back(req, '/admin'));
  });

  router.post('/not/:id/gizle', (req, res) => {
    const id = toInt(req.params.id);
    const note = db.prepare('SELECT id, hidden FROM notes WHERE id = ?').get(id);
    if (!note) return res.redirect('/admin');
    db.prepare('UPDATE notes SET hidden = ? WHERE id = ?').run(note.hidden ? 0 : 1, id);
    if (!note.hidden) db.prepare('UPDATE reports SET resolved = 1 WHERE note_id = ?').run(id);
    flash(req, 'success', note.hidden ? 'Not tekrar yayında.' : 'Not gizlendi.');
    res.redirect(back(req, '/admin'));
  });

  // ------------------------------------------------------------- users
  router.get('/kullanicilar', (req, res) => {
    const q = clean(req.query.q, 60);
    const where = q ? "WHERE u.username LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\'" : '';
    const params = q ? [`%${likeEscape(q)}%`, `%${likeEscape(q)}%`] : [];
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.email, u.role, u.banned, u.created_at,
           (SELECT COUNT(*) FROM notes n WHERE n.user_id = u.id) AS note_count
         FROM users u ${where} ORDER BY u.id DESC LIMIT 200`
      )
      .all(...params);
    res.render('admin/users', { title: 'Kullanıcılar', users, q });
  });

  router.post('/kullanici/:id/yasakla', (req, res) => {
    const id = toInt(req.params.id);
    if (id === req.user.id) {
      flash(req, 'error', 'Kendini yasaklayamazsın.');
      return res.redirect(back(req, '/admin/kullanicilar'));
    }
    const u = db.prepare('SELECT banned, username FROM users WHERE id = ?').get(id);
    if (u) {
      db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(u.banned ? 0 : 1, id);
      if (!u.banned) db.prepare("DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ?").run(id);
      flash(req, 'success', u.banned ? `${u.username} yasağı kaldırıldı.` : `${u.username} yasaklandı.`);
    }
    res.redirect(back(req, '/admin/kullanicilar'));
  });

  router.post('/kullanici/:id/rol', (req, res) => {
    const id = toInt(req.params.id);
    if (id === req.user.id) {
      flash(req, 'error', 'Kendi rolünü değiştiremezsin.');
      return res.redirect(back(req, '/admin/kullanicilar'));
    }
    const u = db.prepare('SELECT role, username FROM users WHERE id = ?').get(id);
    if (u) {
      const role = u.role === 'admin' ? 'user' : 'admin';
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
      flash(req, 'success', `${u.username} artık ${role === 'admin' ? 'yönetici' : 'normal kullanıcı'}.`);
    }
    res.redirect(back(req, '/admin/kullanicilar'));
  });

  // ------------------------------------------------------------- structure
  router.get('/yapi', (req, res) => {
    const faculties = db.prepare('SELECT * FROM faculties ORDER BY sort_order, name').all();
    const depts = db
      .prepare(
        `SELECT d.*, (SELECT COUNT(*) FROM courses c WHERE c.department_id = d.id) AS course_count FROM departments d ORDER BY d.name`
      )
      .all();
    for (const f of faculties) f.departments = depts.filter((d) => d.faculty_id === f.id);
    res.render('admin/structure', { title: 'Fakülte ve bölümler', faculties });
  });

  function uniqueFacultySlug(name, exceptId = 0) {
    const slug = slugify(name);
    const clash = db.prepare('SELECT 1 FROM faculties WHERE (slug = ? OR name = ?) AND id != ?').get(slug, name, exceptId);
    return clash ? null : slug;
  }

  router.post('/fakulte', (req, res) => {
    const name = clean(req.body.name, 100);
    const icon = clean(req.body.icon, 8) || '🎓';
    if (name.length < 3) flash(req, 'error', 'Fakülte adı çok kısa.');
    else {
      const slug = uniqueFacultySlug(name);
      if (!slug) flash(req, 'error', 'Bu isimde bir fakülte zaten var.');
      else {
        const order = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM faculties').get().n;
        db.prepare('INSERT INTO faculties (name, slug, icon, sort_order) VALUES (?, ?, ?, ?)').run(name, slug, icon, order);
        flash(req, 'success', 'Fakülte eklendi.');
      }
    }
    res.redirect('/admin/yapi');
  });

  router.post('/fakulte/:id', (req, res) => {
    const id = toInt(req.params.id);
    const name = clean(req.body.name, 100);
    const icon = clean(req.body.icon, 8) || '🎓';
    const order = toInt(req.body.sort_order, 0);
    if (name.length < 3) flash(req, 'error', 'Fakülte adı çok kısa.');
    else {
      const slug = uniqueFacultySlug(name, id);
      if (!slug) flash(req, 'error', 'Bu isimde bir fakülte zaten var.');
      else {
        db.prepare('UPDATE faculties SET name = ?, slug = ?, icon = ?, sort_order = ? WHERE id = ?').run(name, slug, icon, order, id);
        flash(req, 'success', 'Fakülte güncellendi.');
      }
    }
    res.redirect('/admin/yapi');
  });

  router.post('/fakulte/:id/sil', (req, res) => {
    const id = toInt(req.params.id);
    const hasCourses = db.prepare('SELECT 1 FROM courses c JOIN departments d ON d.id = c.department_id WHERE d.faculty_id = ? LIMIT 1').get(id);
    if (hasCourses) flash(req, 'error', 'İçinde ders bulunan fakülte silinemez. Önce dersleri taşı veya sil.');
    else {
      db.prepare('DELETE FROM faculties WHERE id = ?').run(id);
      flash(req, 'success', 'Fakülte silindi.');
    }
    res.redirect('/admin/yapi');
  });

  router.post('/bolum', (req, res) => {
    const facultyId = toInt(req.body.faculty_id);
    const name = clean(req.body.name, 100);
    if (!db.prepare('SELECT 1 FROM faculties WHERE id = ?').get(facultyId)) flash(req, 'error', 'Fakülte bulunamadı.');
    else if (name.length < 2) flash(req, 'error', 'Bölüm adı çok kısa.');
    else {
      const r = db.prepare('INSERT OR IGNORE INTO departments (faculty_id, name, slug) VALUES (?, ?, ?)').run(facultyId, name, slugify(name));
      flash(req, r.changes ? 'success' : 'error', r.changes ? 'Bölüm eklendi.' : 'Bu fakültede aynı isimde bölüm var.');
    }
    res.redirect('/admin/yapi');
  });

  router.post('/bolum/:id', (req, res) => {
    const id = toInt(req.params.id);
    const name = clean(req.body.name, 100);
    const d = db.prepare('SELECT faculty_id FROM departments WHERE id = ?').get(id);
    if (!d || name.length < 2) flash(req, 'error', 'Geçersiz bölüm adı.');
    else if (db.prepare('SELECT 1 FROM departments WHERE faculty_id = ? AND slug = ? AND id != ?').get(d.faculty_id, slugify(name), id))
      flash(req, 'error', 'Bu fakültede aynı isimde bölüm var.');
    else {
      db.prepare('UPDATE departments SET name = ?, slug = ? WHERE id = ?').run(name, slugify(name), id);
      flash(req, 'success', 'Bölüm güncellendi.');
    }
    res.redirect('/admin/yapi');
  });

  router.post('/bolum/:id/sil', (req, res) => {
    const id = toInt(req.params.id);
    if (db.prepare('SELECT 1 FROM courses WHERE department_id = ? LIMIT 1').get(id)) {
      flash(req, 'error', 'İçinde ders bulunan bölüm silinemez.');
    } else {
      db.prepare('DELETE FROM departments WHERE id = ?').run(id);
      flash(req, 'success', 'Bölüm silindi.');
    }
    res.redirect('/admin/yapi');
  });

  // ------------------------------------------------------------- courses
  router.post('/ders/:id', (req, res) => {
    const id = toInt(req.params.id);
    const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
    if (!course) return res.redirect('/admin');
    const name = clean(req.body.name, 120);
    const code = clean(req.body.code, 20).toLocaleUpperCase('tr-TR') || null;
    const yearRaw = toInt(req.body.year);
    const year = yearRaw >= 1 && yearRaw <= 6 ? yearRaw : null;
    const slug = slugify(name);
    if (name.length < 2) flash(req, 'error', 'Ders adı çok kısa.');
    else if (db.prepare('SELECT 1 FROM courses WHERE department_id = ? AND slug = ? AND id != ?').get(course.department_id, slug, id))
      flash(req, 'error', 'Bu bölümde aynı isimde ders var.');
    else {
      db.transaction(() => {
        db.prepare('UPDATE courses SET name = ?, code = ?, year = ?, slug = ?, search_text = ? WHERE id = ?').run(
          name,
          code,
          year,
          slug,
          courseSearchText({ name, code }),
          id
        );
        // Keep note search text in sync with the course name/code.
        const notes = db.prepare('SELECT id, title, description, instructor, term FROM notes WHERE course_id = ?').all(id);
        const upd = db.prepare('UPDATE notes SET search_text = ? WHERE id = ?');
        for (const n of notes) upd.run(noteSearchText(n, { name, code }), n.id);
      })();
      flash(req, 'success', 'Ders güncellendi.');
    }
    res.redirect(`/ders/${id}`);
  });

  router.post('/ders/:id/sil', (req, res) => {
    const id = toInt(req.params.id);
    const course = db
      .prepare('SELECT c.id, d.slug AS dslug, f.slug AS fslug FROM courses c JOIN departments d ON d.id = c.department_id JOIN faculties f ON f.id = d.faculty_id WHERE c.id = ?')
      .get(id);
    if (!course) return res.redirect('/admin');
    if (db.prepare('SELECT 1 FROM notes WHERE course_id = ? LIMIT 1').get(id)) {
      flash(req, 'error', 'İçinde not bulunan ders silinemez. Önce notları sil.');
      return res.redirect(`/ders/${id}`);
    }
    db.prepare('DELETE FROM courses WHERE id = ?').run(id);
    flash(req, 'success', 'Ders silindi.');
    res.redirect(`/fakulte/${course.fslug}/${course.dslug}`);
  });

  return router;
};
