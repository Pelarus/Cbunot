'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');

const { openDb } = require('./db');
const SqliteStore = require('./lib/sessionStore');
const { loadUser, csrfToken, csrfProtect } = require('./lib/middleware');
const util = require('./lib/util');
const { TYPES } = require('./lib/files');
const { NOTE_TYPES, SORTS } = require('./lib/constants');
const { qs } = require('./lib/queries');

/**
 * Builds the Express application.
 * @param {object} opts
 * @param {string} opts.dbPath      SQLite file path (or ':memory:')
 * @param {string} opts.uploadDir   Directory where uploaded files are stored
 * @param {string} opts.sessionSecret
 * @param {boolean} [opts.secureCookies]
 * @param {boolean} [opts.disableRateLimit]
 * @param {string[]} [opts.allowedEmailDomains]
 * @param {number} [opts.maxUploadMb]
 */
function createApp(opts) {
  const config = {
    maxUploadMb: 25,
    allowedEmailDomains: [],
    secureCookies: false,
    disableRateLimit: false,
    siteName: 'CBÜ Not',
    ...opts,
  };
  if (!config.sessionSecret) throw new Error('sessionSecret gerekli');

  fs.mkdirSync(path.join(config.uploadDir, 'tmp'), { recursive: true });
  const db = openDb(config.dbPath);
  const store = new SqliteStore(db);

  const app = express();
  app.locals.db = db;
  app.locals.config = config;
  app.set('views', path.join(__dirname, '..', 'views'));
  app.set('view engine', 'ejs');
  app.set('trust proxy', config.trustProxy ?? 'loopback');
  app.disable('x-powered-by');

  // Template helpers
  Object.assign(app.locals, {
    siteName: config.siteName,
    fmt: util,
    NOTE_TYPES,
    SORTS,
    qs,
    FILE_TYPES: TYPES,
    year: new Date().getFullYear(),
  });

  // Safe defaults so templates (e.g. error pages) render even if a later middleware fails.
  app.use((req, res, next) => {
    Object.assign(res.locals, { user: null, csrf: '', flash: [], path: req.path, query: req.query });
    next();
  });

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameSrc: ["'self'"],
          frameAncestors: ["'self'"],
          formAction: ["'self'"],
          baseUri: ["'self'"],
          upgradeInsecureRequests: config.secureCookies ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    '/static',
    express.static(path.join(__dirname, '..', 'public'), { maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0 })
  );
  app.get('/favicon.ico', (req, res) => res.redirect(301, '/static/favicon.svg'));
  app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /admin\nDisallow: /hesap\n'));

  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.json({ limit: '100kb' }));

  app.use(
    session({
      name: 'cbunot.sid',
      secret: config.sessionSecret,
      store,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 1000 * 60 * 60 * 24 * 30 },
    })
  );

  app.use(loadUser(db));
  app.use(csrfToken);
  app.use((req, res, next) => {
    res.locals.flash = req.session.flash || [];
    delete req.session.flash;
    res.locals.path = req.path;
    res.locals.query = req.query;
    next();
  });
  app.use(csrfProtect);

  app.use(require('./routes/auth')(app));
  app.use(require('./routes/browse')(app));
  app.use(require('./routes/notes')(app));
  app.use(require('./routes/account')(app));
  app.use('/admin', require('./routes/admin')(app));
  app.use('/api', require('./routes/api')(app));

  app.use((req, res) => {
    res.status(404).render('error', { title: 'Sayfa bulunamadı', status: 404, message: 'Aradığın sayfa taşınmış ya da hiç var olmamış olabilir.' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    if (res.headersSent) return;
    const message = status >= 500 ? 'Beklenmeyen bir hata oluştu. Lütfen daha sonra tekrar dene.' : err.expose ? err.message : 'İstek işlenemedi.';
    res.status(status).render('error', { title: 'Hata', status, message });
  });

  app.close = () => {
    store.close();
    db.close();
  };
  return app;
}

module.exports = { createApp };
