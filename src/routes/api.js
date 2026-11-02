'use strict';

const express = require('express');
const { toInt } = require('../lib/util');

module.exports = function apiRoutes(app) {
  const { db } = app.locals;
  const router = express.Router();

  router.get('/bolumler', (req, res) => {
    const facultyId = toInt(req.query.fakulte);
    if (!facultyId) return res.status(400).json({ error: 'fakulte parametresi gerekli' });
    res.json(db.prepare('SELECT id, name FROM departments WHERE faculty_id = ? ORDER BY name').all(facultyId));
  });

  router.get('/dersler', (req, res) => {
    const departmentId = toInt(req.query.bolum);
    if (!departmentId) return res.status(400).json({ error: 'bolum parametresi gerekli' });
    res.json(
      db
        .prepare(
          `SELECT c.id, c.name, c.code, c.year, (SELECT COUNT(*) FROM notes n WHERE n.course_id = c.id AND n.hidden = 0) AS note_count
           FROM courses c WHERE c.department_id = ? ORDER BY COALESCE(c.year, 99), c.name`
        )
        .all(departmentId)
    );
  });

  return router;
};
