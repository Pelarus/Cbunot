'use strict';

const express = require('express');
const { listNotes, siteStats, topContributors, qs } = require('../lib/queries');
const { NOTE_TYPES, SORTS } = require('../lib/constants');
const { toInt, fold, likeEscape, clean, slugify } = require('../lib/util');
const { requireAuth, flash } = require('../lib/middleware');
const { courseSearchText } = require('../db');
const { limiter } = require('../lib/rateLimit');

function notFound(res, message = 'Aradığın sayfa bulunamadı.') {
  return res.status(404).render('error', { title: 'Bulunamadı', status: 404, message });
}

module.exports = function browseRoutes(app) {
  const { db } = app.locals;
  const router = express.Router();
  const createLimiter = limiter(app, { windowMs: 60 * 60 * 1000, limit: 30, keyByUser: true, message: 'Bir saatte en fazla 30 ders ekleyebilirsin.' });

  const facultiesWithCounts = db.prepare(`
    SELECT f.*,
      (SELECT COUNT(*) FROM departments d WHERE d.faculty_id = f.id) AS dept_count,
      (SELECT COUNT(*) FROM notes n JOIN courses c ON c.id = n.course_id JOIN departments d ON d.id = c.department_id
        WHERE d.faculty_id = f.id AND n.hidden = 0) AS note_count
    FROM faculties f ORDER BY f.sort_order, f.name`);

  router.get('/', (req, res) => {
    const recent = listNotes(db, { sort: 'yeni', perPage: 8 }).items;
    const popular = listNotes(db, { sort: 'populer', perPage: 6, where: ["n.created_at >= datetime('now', '-30 days')"] }).items;
    res.render('home', {
      title: null,
      stats: siteStats(db),
      faculties: facultiesWithCounts.all(),
      recent,
      popular,
      contributors: topContributors(db, 5, 30),
    });
  });

  router.get('/fakulteler', (req, res) => {
    res.render('faculties', { title: 'Fakülteler', faculties: facultiesWithCounts.all() });
  });

  router.get('/fakulte/:fslug', (req, res) => {
    const faculty = db.prepare('SELECT * FROM faculties WHERE slug = ?').get(req.params.fslug);
    if (!faculty) return notFound(res, 'Fakülte bulunamadı.');
    const departments = db
      .prepare(
        `SELECT d.*, (SELECT COUNT(*) FROM courses c WHERE c.department_id = d.id) AS course_count,
          (SELECT COUNT(*) FROM notes n JOIN courses c ON c.id = n.course_id WHERE c.department_id = d.id AND n.hidden = 0) AS note_count
         FROM departments d WHERE d.faculty_id = ? ORDER BY d.name`
      )
      .all(faculty.id);
    const recent = listNotes(db, { where: ['f.id = ?'], params: [faculty.id], perPage: 6 }).items;
    res.render('faculty', { title: faculty.name, faculty, departments, recent });
  });

  router.get('/fakulte/:fslug/:dslug', (req, res) => {
    const department = db
      .prepare(
        `SELECT d.*, f.name AS faculty_name, f.slug AS faculty_slug, f.icon AS faculty_icon
         FROM departments d JOIN faculties f ON f.id = d.faculty_id WHERE f.slug = ? AND d.slug = ?`
      )
      .get(req.params.fslug, req.params.dslug);
    if (!department) return notFound(res, 'Bölüm bulunamadı.');
    const courses = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM notes n WHERE n.course_id = c.id AND n.hidden = 0) AS note_count,
           (SELECT MAX(n.created_at) FROM notes n WHERE n.course_id = c.id AND n.hidden = 0) AS last_note_at
         FROM courses c WHERE c.department_id = ? ORDER BY COALESCE(c.year, 99), c.name`
      )
      .all(department.id);
    const byYear = new Map();
    for (const c of courses) {
      const key = c.year ? `${c.year}. Sınıf` : 'Sınıf belirtilmemiş';
      if (!byYear.has(key)) byYear.set(key, []);
      byYear.get(key).push(c);
    }
    const recent = listNotes(db, { where: ['d.id = ?'], params: [department.id], perPage: 6 }).items;
    res.render('department', { title: department.name, department, groups: [...byYear.entries()], courseCount: courses.length, recent });
  });

  router.post('/bolum/:id/ders', requireAuth, createLimiter, (req, res) => {
    const department = db
      .prepare('SELECT d.*, f.slug AS faculty_slug FROM departments d JOIN faculties f ON f.id = d.faculty_id WHERE d.id = ?')
      .get(toInt(req.params.id));
    if (!department) return notFound(res, 'Bölüm bulunamadı.');
    const result = createCourse(db, department.id, req.body, req.user.id);
    const deptUrl = `/fakulte/${department.faculty_slug}/${department.slug}`;
    if (result.error) {
      flash(req, 'error', result.error);
      return res.redirect(deptUrl);
    }
    if (result.existing) flash(req, 'info', 'Bu ders zaten vardı, seni ders sayfasına yönlendirdik.');
    else flash(req, 'success', 'Ders eklendi. Şimdi ilk notu sen yükle!');
    res.redirect(`/ders/${result.id}`);
  });

  router.get('/ders/:id', (req, res) => {
    const course = db
      .prepare(
        `SELECT c.*, d.name AS department_name, d.slug AS department_slug, f.name AS faculty_name, f.slug AS faculty_slug, f.icon AS faculty_icon
         FROM courses c JOIN departments d ON d.id = c.department_id JOIN faculties f ON f.id = d.faculty_id WHERE c.id = ?`
      )
      .get(toInt(req.params.id));
    if (!course) return notFound(res, 'Ders bulunamadı.');
    const where = ['c.id = ?'];
    const params = [course.id];
    const tur = NOTE_TYPES[req.query.tur] ? req.query.tur : '';
    if (tur) {
      where.push('n.type = ?');
      params.push(tur);
    }
    const donem = clean(req.query.donem, 40);
    if (donem) {
      where.push('n.term = ?');
      params.push(donem);
    }
    const result = listNotes(db, { where, params, sort: req.query.sirala, page: toInt(req.query.sayfa, 1), perPage: 20 });
    const typeCounts = db
      .prepare('SELECT type, COUNT(*) AS n FROM notes WHERE course_id = ? AND hidden = 0 GROUP BY type')
      .all(course.id)
      .reduce((acc, r) => ({ ...acc, [r.type]: r.n }), {});
    const terms = db
      .prepare('SELECT DISTINCT term FROM notes WHERE course_id = ? AND hidden = 0 AND term IS NOT NULL ORDER BY term DESC')
      .all(course.id)
      .map((r) => r.term);
    res.render('course', {
      title: course.code ? `${course.code} – ${course.name}` : course.name,
      course,
      result,
      filters: { tur, donem, sirala: result.sort },
      typeCounts,
      terms,
      SORTS,
      qs,
    });
  });

  router.get('/ara', (req, res) => {
    const q = clean(req.query.q, 100);
    const terms = fold(q).split(' ').filter(Boolean).slice(0, 8);
    const fakulte = toInt(req.query.fakulte);
    const tur = NOTE_TYPES[req.query.tur] ? req.query.tur : '';
    const where = [];
    const params = [];
    for (const t of terms) {
      where.push("n.search_text LIKE ? ESCAPE '\\'");
      params.push(`%${likeEscape(t)}%`);
    }
    if (fakulte) {
      where.push('f.id = ?');
      params.push(fakulte);
    }
    if (tur) {
      where.push('n.type = ?');
      params.push(tur);
    }
    const hasQuery = terms.length > 0 || fakulte || tur;
    const result = hasQuery
      ? listNotes(db, { where, params, sort: req.query.sirala || 'populer', page: toInt(req.query.sayfa, 1) })
      : { items: [], total: 0, page: 1, pages: 1, sort: 'populer' };

    let courses = [];
    if (terms.length) {
      const cw = terms.map(() => "c.search_text LIKE ? ESCAPE '\\'");
      const cp = terms.map((t) => `%${likeEscape(t)}%`);
      if (fakulte) {
        cw.push('d.faculty_id = ?');
        cp.push(fakulte);
      }
      courses = db
        .prepare(
          `SELECT c.id, c.name, c.code, d.name AS department_name, f.icon AS faculty_icon,
             (SELECT COUNT(*) FROM notes n WHERE n.course_id = c.id AND n.hidden = 0) AS note_count
           FROM courses c JOIN departments d ON d.id = c.department_id JOIN faculties f ON f.id = d.faculty_id
           WHERE ${cw.join(' AND ')} ORDER BY note_count DESC, c.name LIMIT 12`
        )
        .all(...cp);
    }
    res.render('search', {
      title: q ? `"${q}" araması` : 'Ara',
      q,
      result,
      courses,
      hasQuery,
      filters: { q, fakulte: fakulte || '', tur, sirala: result.sort },
      faculties: db.prepare('SELECT id, name FROM faculties ORDER BY sort_order, name').all(),
      SORTS,
      qs,
    });
  });

  router.get('/liderlik', (req, res) => {
    res.render('leaderboard', {
      title: 'Liderlik tablosu',
      allTime: topContributors(db, 25),
      month: topContributors(db, 10, 30),
    });
  });

  router.get('/hakkinda', (req, res) => res.render('about', { title: 'Hakkında', stats: siteStats(db) }));
  router.get('/kurallar', (req, res) => res.render('rules', { title: 'Kurallar ve gizlilik' }));

  return router;
};

/**
 * Creates (or finds) a course in a department.
 * @returns {{ id?: number, existing?: boolean, error?: string }}
 */
function createCourse(db, departmentId, body, userId) {
  const name = clean(body.course_name ?? body.name, 120);
  const code = clean(body.course_code ?? body.code, 20).toLocaleUpperCase('tr-TR') || null;
  const yearRaw = toInt(body.course_year ?? body.year);
  const year = yearRaw && yearRaw >= 1 && yearRaw <= 6 ? yearRaw : null;
  if (name.length < 2) return { error: 'Ders adı en az 2 karakter olmalı.' };
  if (code && !/^[A-ZÇĞİÖŞÜ0-9 .\-]{2,20}$/.test(code)) return { error: 'Ders kodu yalnızca harf, rakam, boşluk ve tire içerebilir.' };
  const slug = slugify(name);
  const existing = db.prepare('SELECT id FROM courses WHERE department_id = ? AND slug = ?').get(departmentId, slug);
  if (existing) return { id: existing.id, existing: true };
  const { lastInsertRowid } = db
    .prepare('INSERT INTO courses (department_id, code, name, slug, year, search_text, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(departmentId, code, name, slug, year, courseSearchText({ code, name }), userId);
  return { id: Number(lastInsertRowid), existing: false };
}

module.exports.createCourse = createCourse;
