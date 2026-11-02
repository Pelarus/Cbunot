'use strict';

const { rateLimit } = require('express-rate-limit');

/** Creates a rate limiter that renders a friendly Turkish error page. */
function limiter(app, { windowMs, limit, message, keyByUser = false }) {
  if (app.locals.config.disableRateLimit) return (req, res, next) => next();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: keyByUser ? (req, res) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`) : undefined,
    validate: keyByUser ? { keyGeneratorIpFallback: false } : undefined,
    handler: (req, res) => {
      res.status(429).render('error', { title: 'Çok fazla istek', status: 429, message: message || 'Çok fazla istek gönderdin. Biraz bekleyip tekrar dene.' });
    },
  });
}

module.exports = { limiter };
