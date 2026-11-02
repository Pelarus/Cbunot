'use strict';

const { SORTS } = require('./constants');

const NOTE_SELECT = `
  SELECT n.id, n.title, n.type, n.term, n.instructor, n.ext, n.size, n.downloads, n.views, n.score,
         n.created_at, n.hidden,
         c.id AS course_id, c.name AS course_name, c.code AS course_code,
         d.id AS department_id, d.name AS department_name, d.slug AS department_slug,
         f.id AS faculty_id, f.name AS faculty_name, f.slug AS faculty_slug, f.icon AS faculty_icon,
         u.username,
         (SELECT COUNT(*) FROM comments cm WHERE cm.note_id = n.id) AS comment_count
  FROM notes n
  JOIN courses c     ON c.id = n.course_id
  JOIN departments d ON d.id = c.department_id
  JOIN faculties f   ON f.id = d.faculty_id
  JOIN users u       ON u.id = n.user_id`;

const NOTE_FROM = `
  FROM notes n
  JOIN courses c     ON c.id = n.course_id
  JOIN departments d ON d.id = c.department_id
  JOIN faculties f   ON f.id = d.faculty_id
  JOIN users u       ON u.id = n.user_id`;

/**
 * Paginated note listing.
 * @param {import('better-sqlite3').Database} db
 * @param {{ where?: string[], params?: any[], sort?: string, page?: number, perPage?: number, includeHidden?: boolean }} o
 */
function listNotes(db, o = {}) {
  const where = [...(o.where || [])];
  const params = [...(o.params || [])];
  if (!o.includeHidden) where.push('n.hidden = 0');
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sort = SORTS[o.sort] ? o.sort : 'yeni';
  const perPage = o.perPage || 20;
  const total = db.prepare(`SELECT COUNT(*) AS n ${NOTE_FROM} ${whereSql}`).get(...params).n;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(1, o.page || 1), pages);
  const items = db
    .prepare(`${NOTE_SELECT} ${whereSql} ORDER BY ${SORTS[sort].sql} LIMIT ? OFFSET ?`)
    .all(...params, perPage, (page - 1) * perPage);
  return { items, total, page, pages, perPage, sort };
}

function siteStats(db) {
  return db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM notes WHERE hidden = 0) AS notes,
              (SELECT COUNT(*) FROM courses) AS courses,
              (SELECT COUNT(*) FROM users) AS users,
              (SELECT COALESCE(SUM(downloads), 0) FROM notes WHERE hidden = 0) AS downloads`
    )
    .get();
}

function topContributors(db, limit = 10, sinceDays = null) {
  const since = sinceDays ? `AND n.created_at >= datetime('now', ?)` : '';
  const params = sinceDays ? [`-${sinceDays} days`, limit] : [limit];
  return db
    .prepare(
      `SELECT u.username, COUNT(n.id) AS note_count, COALESCE(SUM(n.downloads), 0) AS downloads, COALESCE(SUM(n.score), 0) AS score
       FROM users u JOIN notes n ON n.user_id = u.id AND n.hidden = 0 ${since}
       WHERE u.banned = 0
       GROUP BY u.id ORDER BY (COUNT(n.id) * 10 + COALESCE(SUM(n.score), 0) * 3 + COALESCE(SUM(n.downloads), 0)) DESC, u.username
       LIMIT ?`
    )
    .all(...params);
}

/** Builds a ?query string preserving current params with overrides. */
function qs(current, overrides = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...overrides })) {
    if (v !== undefined && v !== null && v !== '' && !(k === 'sayfa' && Number(v) === 1)) p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

module.exports = { NOTE_SELECT, NOTE_FROM, listNotes, siteStats, topContributors, qs };
