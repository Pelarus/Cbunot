'use strict';

const TR_MAP = { ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', Ö: 'o', Ş: 's', Ü: 'u', â: 'a', î: 'i', û: 'u' };

function slugify(str) {
  return String(str || '')
    .replace(/[çğıİöşüÇĞÖŞÜâîû]/g, (ch) => TR_MAP[ch] || ch)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'x';
}

/** Lowercase + Turkish→ASCII folding for search ("İşletme" → "isletme"). */
function fold(str) {
  return String(str || '')
    .replace(/[çğıİöşüÇĞÖŞÜâîû]/g, (ch) => TR_MAP[ch] || ch)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const rtf = new Intl.RelativeTimeFormat('tr', { numeric: 'auto' });
function timeAgo(isoOrSql) {
  const date = parseDbDate(isoOrSql);
  if (!date) return '';
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return 'az önce';
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(diffSec / (86400 * 30)), 'month');
  return rtf.format(Math.round(diffSec / (86400 * 365)), 'year');
}

function parseDbDate(v) {
  if (!v) return null;
  // SQLite CURRENT_TIMESTAMP → "YYYY-MM-DD HH:MM:SS" (UTC)
  const s = typeof v === 'string' && !v.includes('T') ? `${v.replace(' ', 'T')}Z` : v;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(v) {
  const d = parseDbDate(v);
  return d ? d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
}

function toInt(v, def = null) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}

function clean(v, max = 500) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMultiline(v, max = 2000) {
  return String(v ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

/** Escape special LIKE characters so user input is matched literally. */
function likeEscape(s) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Turkish-aware lowercase used for search normalisation. */
function trLower(s) {
  return String(s || '').toLocaleLowerCase('tr-TR');
}

/** Current academic term label, e.g. "2026-2027 Güz". */
function currentTerm(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth() + 1; // 1-12
  if (m >= 9) return `${y}-${y + 1} Güz`;
  if (m === 1) return `${y - 1}-${y} Güz`;
  if (m <= 6) return `${y - 1}-${y} Bahar`;
  return `${y - 1}-${y} Yaz`;
}

function termOptions(now = new Date()) {
  const y = now.getFullYear();
  const out = [];
  for (let start = y; start >= y - 6; start -= 1) {
    out.push(`${start}-${start + 1} Bahar`, `${start}-${start + 1} Güz`, `${start}-${start + 1} Yaz`);
  }
  // Keep only terms that have started.
  const cur = currentTerm(now);
  const order = (t) => {
    const [range, kind] = t.split(' ');
    const start = Number(range.split('-')[0]);
    return start * 10 + ({ Güz: 1, Bahar: 2, Yaz: 3 }[kind] || 0);
  };
  const curOrder = order(cur);
  return out.filter((t) => order(t) <= curOrder).sort((a, b) => order(b) - order(a));
}

module.exports = { slugify, fold, formatSize, timeAgo, formatDate, toInt, clean, cleanMultiline, likeEscape, trLower, currentTerm, termOptions, parseDbDate };
