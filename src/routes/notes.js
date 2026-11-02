'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');

const { requireAuth, flash, isValidCsrf, back } = require('../lib/middleware');
const { limiter } = require('../lib/rateLimit');
const { NOTE_TYPES, REPORT_REASONS } = require('../lib/constants');
const { TYPES, ACCEPT_ATTR, validateFile, sha256File, safeOriginalName, unlinkQuiet } = require('../lib/files');
const { toInt, clean, cleanMultiline, termOptions, currentTerm } = require('../lib/util');
const { listNotes } = require('../lib/queries');
const { noteSearchText } = require('../db');
const { createCourse } = require('./browse');

function notFound(res) {
  return res.status(404).render('error', { title: 'Not bulunamadı', status: 404, message: 'Bu not kaldırılmış ya da hiç var olmamış olabilir.' });
}

/** Remember ids in the session so refreshes don't inflate counters. */
function firstTimeInSession(req, key, id) {
  const list = Array.isArray(req.session[key]) ? req.session[key] : [];
  if (list.includes(id)) return false;
  list.push(id);
  req.session[key] = list.slice(-300);
  return true;
}

function contentDisposition(type, filename) {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

module.exports = function noteRoutes(app) {
  const { db, config } = app.locals;
  const router = express.Router();
  const uploadDir = config.uploadDir;
  const tmpDir = path.join(uploadDir, 'tmp');

  const uploadLimiter = limiter(app, { windowMs: 60 * 60 * 1000, limit: 30, keyByUser: true, message: 'Bir saatte en fazla 30 dosya yükleyebilirsin.' });
  const actionLimiter = limiter(app, { windowMs: 10 * 60 * 1000, limit: 120, keyByUser: true });
  const commentLimiter = limiter(app, { windowMs: 10 * 60 * 1000, limit: 20, keyByUser: true, message: 'Çok hızlı yorum yapıyorsun. Biraz bekle.' });

  const upload = multer({
    storage: multer.diskStorage({
      destination: tmpDir,
      filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.part`),
    }),
    limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1, fields: 30, fieldSize: 64 * 1024 },
  });

  const getNote = db.prepare(`
    SELECT n.*, u.username, u.id AS owner_id,
           c.name AS course_name, c.code AS course_code, c.id AS course_id,
           d.id AS department_id, d.name AS department_name, d.slug AS department_slug,
           f.id AS faculty_id, f.name AS faculty_name, f.slug AS faculty_slug, f.icon AS faculty_icon
    FROM notes n JOIN users u ON u.id = n.user_id JOIN courses c ON c.id = n.course_id
    JOIN departments d ON d.id = c.department_id JOIN faculties f ON f.id = d.faculty_id
    WHERE n.id = ?`);

  function loadNote(req) {
    const note = getNote.get(toInt(req.params.id));
    if (!note) return null;
    const canSeeHidden = req.user && (req.user.role === 'admin' || req.user.id === note.user_id);
    if (note.hidden && !canSeeHidden) return null;
    return note;
  }

  const canManage = (req, note) => req.user && (req.user.role === 'admin' || req.user.id === note.user_id);

  function uploadFormData(req, form = {}, errors = []) {
    return {
      title: 'Not yükle',
      form: { term: currentTerm(), ...form },
      errors,
      departments: db
        .prepare('SELECT d.id, d.name, f.name AS faculty_name FROM departments d JOIN faculties f ON f.id = d.faculty_id ORDER BY f.sort_order, f.name, d.name')
        .all(),
      courses: form.department_id
        ? db.prepare('SELECT id, name, code FROM courses WHERE department_id = ? ORDER BY COALESCE(year, 99), name').all(form.department_id)
        : [],
      terms: termOptions(),
      accept: ACCEPT_ATTR,
      maxUploadMb: config.maxUploadMb,
    };
  }

  // ---------------------------------------------------------------- upload
  router.get('/yukle', requireAuth, (req, res) => {
    const form = {};
    const courseId = toInt(req.query.ders);
    if (courseId) {
      const c = db
        .prepare('SELECT c.id, c.department_id, d.faculty_id FROM courses c JOIN departments d ON d.id = c.department_id WHERE c.id = ?')
        .get(courseId);
      if (c) Object.assign(form, { course_id: c.id, department_id: c.department_id, faculty_id: c.faculty_id });
    }
    res.render('upload', uploadFormData(req, form));
  });

  router.post('/yukle', requireAuth, uploadLimiter, (req, res, next) => {
    upload.single('file')(req, res, async (err) => {
      const tmpFile = req.file && req.file.path;
      const fail = (status, errors, form) => {
        if (tmpFile) unlinkQuiet(tmpFile);
        res.status(status).render('upload', uploadFormData(req, form, errors));
      };
      try {
        if (err) {
          const msg =
            err.code === 'LIMIT_FILE_SIZE'
              ? `Dosya en fazla ${config.maxUploadMb} MB olabilir.`
              : err.code === 'LIMIT_UNEXPECTED_FILE'
                ? 'Tek seferde yalnızca bir dosya yükleyebilirsin.'
                : 'Dosya yüklenemedi.';
          return fail(400, [msg], req.body || {});
        }
        if (!isValidCsrf(req)) {
          return fail(403, ['Oturum doğrulaması başarısız. Sayfayı yenileyip tekrar dene.'], {});
        }
        const b = req.body;
        const form = {
          title: clean(b.title, 120),
          description: cleanMultiline(b.description, 2000),
          type: NOTE_TYPES[b.type] ? b.type : '',
          term: termOptions().includes(b.term) ? b.term : '',
          instructor: clean(b.instructor, 80),
          faculty_id: toInt(b.faculty_id),
          department_id: toInt(b.department_id),
          course_id: toInt(b.course_id),
          course_name: clean(b.course_name, 120),
          course_code: clean(b.course_code, 20),
          course_year: toInt(b.course_year),
        };
        const errors = [];
        if (form.title.length < 3) errors.push('Başlık en az 3 karakter olmalı.');
        if (!form.type) errors.push('Not türünü seç.');
        if (!req.file) errors.push('Bir dosya seç.');

        const department = form.department_id
          ? db.prepare('SELECT id, faculty_id FROM departments WHERE id = ?').get(form.department_id)
          : null;
        if (!department) errors.push('Bölüm seç.');
        let course = null;
        if (department && form.course_id) {
          course = db.prepare('SELECT * FROM courses WHERE id = ? AND department_id = ?').get(form.course_id, department.id);
          if (!course) errors.push('Seçilen ders bu bölüme ait değil.');
        } else if (department && !form.course_name) {
          errors.push('Ders seç ya da yeni ders adı yaz.');
        }

        let check = null;
        if (req.file) {
          check = await validateFile(tmpFile, safeOriginalName(req.file.originalname));
          if (!check.ok) errors.push(check.error);
        }
        if (errors.length) return fail(422, errors, form);

        if (!course) {
          const created = createCourse(db, department.id, form, req.user.id);
          if (created.error) return fail(422, [created.error], form);
          course = db.prepare('SELECT * FROM courses WHERE id = ?').get(created.id);
        }

        const sha256 = await sha256File(tmpFile);
        const dup = db.prepare('SELECT id FROM notes WHERE sha256 = ? AND course_id = ? AND hidden = 0').get(sha256, course.id);
        if (dup) {
          return fail(409, [`Bu dosya bu derste zaten paylaşılmış (Not #${dup.id}).`], { ...form, course_id: course.id, course_name: '' });
        }

        const storedName = `${crypto.randomUUID()}.${check.ext}`;
        await fs.promises.rename(tmpFile, path.join(uploadDir, storedName));
        const originalName = safeOriginalName(req.file.originalname);
        const note = { title: form.title, description: form.description || null, instructor: form.instructor || null, term: form.term || null };
        const { lastInsertRowid } = db
          .prepare(
            `INSERT INTO notes (user_id, course_id, title, description, type, term, instructor, stored_name, original_name, mime, ext, size, sha256, search_text)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            req.user.id,
            course.id,
            note.title,
            note.description,
            form.type,
            note.term,
            note.instructor,
            storedName,
            originalName,
            check.type.mime,
            check.ext,
            req.file.size,
            sha256,
            noteSearchText(note, course)
          );
        flash(req, 'success', 'Notun yayında. Paylaştığın için teşekkürler! 🎉');
        res.redirect(`/not/${lastInsertRowid}`);
      } catch (e) {
        if (tmpFile) unlinkQuiet(tmpFile);
        next(e);
      }
    });
  });

  // ---------------------------------------------------------------- detail
  router.get('/not/:id', (req, res) => {
    const note = loadNote(req);
    if (!note) return notFound(res);
    if (firstTimeInSession(req, 'viewed', note.id)) {
      db.prepare('UPDATE notes SET views = views + 1 WHERE id = ?').run(note.id);
      note.views += 1;
    }
    let myVote = 0;
    let isFavorite = false;
    let reported = false;
    if (req.user) {
      myVote = (db.prepare('SELECT value FROM votes WHERE user_id = ? AND note_id = ?').get(req.user.id, note.id) || {}).value || 0;
      isFavorite = !!db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND note_id = ?').get(req.user.id, note.id);
      reported = !!db.prepare('SELECT 1 FROM reports WHERE user_id = ? AND note_id = ?').get(req.user.id, note.id);
    }
    const comments = db
      .prepare(
        `SELECT cm.id, cm.body, cm.created_at, cm.user_id, u.username FROM comments cm JOIN users u ON u.id = cm.user_id
         WHERE cm.note_id = ? ORDER BY cm.created_at ASC, cm.id ASC`
      )
      .all(note.id);
    const related = listNotes(db, { where: ['c.id = ?', 'n.id != ?'], params: [note.course_id, note.id], sort: 'populer', perPage: 5 }).items;
    const favCount = db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE note_id = ?').get(note.id).n;
    res.render('note', {
      title: note.title,
      note,
      fileType: TYPES[note.ext] || { label: note.ext.toUpperCase() },
      comments,
      related,
      myVote,
      isFavorite,
      favCount,
      reported,
      canManage: canManage(req, note),
      REPORT_REASONS,
    });
  });

  router.get('/not/:id/onizle', (req, res, next) => {
    const note = loadNote(req);
    if (!note) return notFound(res);
    const t = TYPES[note.ext];
    if (!t || !t.preview) return res.redirect(`/not/${note.id}`);
    if (t.preview === 'image') {
      // Isolate the file: no scripts, cannot navigate the parent.
      res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox");
    } else {
      // Browsers' built-in PDF viewers break under a restrictive CSP/sandbox; they run PDF
      // content in their own isolated viewer instead. Framing stays same-origin only.
      res.removeHeader('Content-Security-Policy');
      res.set('Content-Security-Policy', "frame-ancestors 'self'");
    }
    res.set('Content-Disposition', contentDisposition('inline', note.original_name));
    res.set('Cache-Control', 'private, max-age=3600');
    res.type(t.mime);
    res.sendFile(path.join(uploadDir, note.stored_name), (err) => {
      if (err && !res.headersSent) next(err);
    });
  });

  router.get('/not/:id/indir', (req, res, next) => {
    const note = loadNote(req);
    if (!note) return notFound(res);
    const filePath = path.join(uploadDir, note.stored_name);
    if (!fs.existsSync(filePath)) {
      return res.status(410).render('error', { title: 'Dosya yok', status: 410, message: 'Bu notun dosyasına ulaşılamıyor.' });
    }
    if (firstTimeInSession(req, 'downloaded', note.id)) {
      db.prepare('UPDATE notes SET downloads = downloads + 1 WHERE id = ?').run(note.id);
    }
    res.set('Content-Disposition', contentDisposition('attachment', note.original_name));
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.type((TYPES[note.ext] || {}).mime || 'application/octet-stream');
    res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) next(err);
    });
  });

  // ---------------------------------------------------------------- edit / delete
  router.get('/not/:id/duzenle', requireAuth, (req, res) => {
    const note = loadNote(req);
    if (!note || !canManage(req, note)) return notFound(res);
    res.render('note-edit', { title: 'Notu düzenle', note, form: note, errors: [], terms: termOptions() });
  });

  router.post('/not/:id/duzenle', requireAuth, (req, res) => {
    const note = loadNote(req);
    if (!note || !canManage(req, note)) return notFound(res);
    const form = {
      title: clean(req.body.title, 120),
      description: cleanMultiline(req.body.description, 2000),
      type: NOTE_TYPES[req.body.type] ? req.body.type : '',
      term: termOptions().includes(req.body.term) ? req.body.term : '',
      instructor: clean(req.body.instructor, 80),
    };
    const errors = [];
    if (form.title.length < 3) errors.push('Başlık en az 3 karakter olmalı.');
    if (!form.type) errors.push('Not türünü seç.');
    if (errors.length) return res.status(422).render('note-edit', { title: 'Notu düzenle', note, form, errors, terms: termOptions() });
    const course = { code: note.course_code, name: note.course_name };
    db.prepare(
      `UPDATE notes SET title = ?, description = ?, type = ?, term = ?, instructor = ?, search_text = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).run(form.title, form.description || null, form.type, form.term || null, form.instructor || null, noteSearchText(form, course), note.id);
    flash(req, 'success', 'Not güncellendi.');
    res.redirect(`/not/${note.id}`);
  });

  router.post('/not/:id/sil', requireAuth, (req, res) => {
    const note = loadNote(req);
    if (!note || !canManage(req, note)) return notFound(res);
    deleteNote(db, uploadDir, note);
    flash(req, 'success', 'Not silindi.');
    res.redirect(req.user.role === 'admin' && req.user.id !== note.user_id ? '/admin' : `/u/${req.user.username}`);
  });

  // ---------------------------------------------------------------- interactions
  router.post('/not/:id/oy', requireAuth, actionLimiter, (req, res) => {
    const note = loadNote(req);
    if (!note) return notFound(res);
    const value = toInt(req.body.value, 0);
    if (![1, -1, 0].includes(value)) return res.status(400).json({ error: 'Geçersiz oy.' });
    db.transaction(() => {
      if (value === 0) db.prepare('DELETE FROM votes WHERE user_id = ? AND note_id = ?').run(req.user.id, note.id);
      else
        db.prepare('INSERT INTO votes (user_id, note_id, value) VALUES (?, ?, ?) ON CONFLICT(user_id, note_id) DO UPDATE SET value = excluded.value').run(
          req.user.id,
          note.id,
          value
        );
      db.prepare('UPDATE notes SET score = (SELECT COALESCE(SUM(value), 0) FROM votes WHERE note_id = ?) WHERE id = ?').run(note.id, note.id);
    })();
    const score = db.prepare('SELECT score FROM notes WHERE id = ?').get(note.id).score;
    if (req.accepts(['html', 'json']) === 'json') return res.json({ score, myVote: value });
    res.redirect(`/not/${note.id}`);
  });

  router.post('/not/:id/favori', requireAuth, actionLimiter, (req, res) => {
    const note = loadNote(req);
    if (!note) return notFound(res);
    const exists = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND note_id = ?').get(req.user.id, note.id);
    if (exists) db.prepare('DELETE FROM favorites WHERE user_id = ? AND note_id = ?').run(req.user.id, note.id);
    else db.prepare('INSERT INTO favorites (user_id, note_id) VALUES (?, ?)').run(req.user.id, note.id);
    const favCount = db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE note_id = ?').get(note.id).n;
    if (req.accepts(['html', 'json']) === 'json') return res.json({ favorite: !exists, favCount });
    res.redirect(`/not/${note.id}`);
  });

  router.post('/not/:id/yorum', requireAuth, commentLimiter, (req, res) => {
    const note = loadNote(req);
    if (!note) return notFound(res);
    const body = cleanMultiline(req.body.body, 1000);
    if (body.length < 2) {
      flash(req, 'error', 'Yorum çok kısa.');
      return res.redirect(`/not/${note.id}#yorumlar`);
    }
    const { lastInsertRowid } = db.prepare('INSERT INTO comments (note_id, user_id, body) VALUES (?, ?, ?)').run(note.id, req.user.id, body);
    res.redirect(`/not/${note.id}#yorum-${lastInsertRowid}`);
  });

  router.post('/yorum/:id/sil', requireAuth, (req, res) => {
    const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(toInt(req.params.id));
    if (!c) return notFound(res);
    if (c.user_id !== req.user.id && req.user.role !== 'admin') return notFound(res);
    db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
    flash(req, 'success', 'Yorum silindi.');
    res.redirect(`/not/${c.note_id}#yorumlar`);
  });

  router.post('/not/:id/sikayet', requireAuth, actionLimiter, (req, res) => {
    const note = loadNote(req);
    if (!note) return notFound(res);
    const reason = REPORT_REASONS[req.body.reason] ? req.body.reason : null;
    if (!reason) {
      flash(req, 'error', 'Şikayet nedenini seç.');
      return res.redirect(back(req, `/not/${note.id}`));
    }
    const r = db
      .prepare('INSERT OR IGNORE INTO reports (note_id, user_id, reason, details) VALUES (?, ?, ?, ?)')
      .run(note.id, req.user.id, reason, cleanMultiline(req.body.details, 500) || null);
    flash(req, r.changes ? 'success' : 'info', r.changes ? 'Bildirimin alındı, teşekkürler. Moderatörler inceleyecek.' : 'Bu notu zaten bildirmiştin.');
    res.redirect(`/not/${note.id}`);
  });

  return router;
};

function deleteNote(db, uploadDir, note) {
  db.prepare('DELETE FROM notes WHERE id = ?').run(note.id);
  unlinkQuiet(path.join(uploadDir, note.stored_name));
}

module.exports.deleteNote = deleteNote;
