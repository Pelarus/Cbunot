'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Allowed upload types. The extension decides the expected type and the file's
 * first bytes ("magic number") must match it, so a renamed .exe cannot pass.
 */
const TYPES = {
  pdf: { mime: 'application/pdf', label: 'PDF', magic: 'pdf', preview: 'pdf' },
  png: { mime: 'image/png', label: 'PNG', magic: 'png', preview: 'image' },
  jpg: { mime: 'image/jpeg', label: 'JPG', magic: 'jpg', preview: 'image' },
  jpeg: { mime: 'image/jpeg', label: 'JPG', magic: 'jpg', preview: 'image' },
  webp: { mime: 'image/webp', label: 'WEBP', magic: 'webp', preview: 'image' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word', magic: 'zip' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint', magic: 'zip' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'Excel', magic: 'zip' },
  doc: { mime: 'application/msword', label: 'Word', magic: 'ole' },
  ppt: { mime: 'application/vnd.ms-powerpoint', label: 'PowerPoint', magic: 'ole' },
  xls: { mime: 'application/vnd.ms-excel', label: 'Excel', magic: 'ole' },
  txt: { mime: 'text/plain; charset=utf-8', label: 'Metin', magic: 'text' },
  md: { mime: 'text/markdown; charset=utf-8', label: 'Markdown', magic: 'text' },
};

const ACCEPT_ATTR = Object.keys(TYPES).map((e) => `.${e}`).join(',');

function startsWith(buf, bytes) {
  if (buf.length < bytes.length) return false;
  return bytes.every((b, i) => buf[i] === b);
}

function matchesMagic(buf, kind) {
  switch (kind) {
    case 'pdf':
      // %PDF- may be preceded by a few junk bytes in some generators.
      return buf.subarray(0, 1024).includes(Buffer.from('%PDF-'));
    case 'png':
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpg':
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case 'webp':
      return startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && buf.subarray(8, 12).toString('ascii') === 'WEBP';
    case 'zip':
      return startsWith(buf, [0x50, 0x4b, 0x03, 0x04]);
    case 'ole':
      return startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case 'text': {
      if (buf.includes(0x00)) return false;
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(buf);
        return true;
      } catch {
        // A multi-byte char may be cut at the end of the sample; retry without the last 3 bytes.
        try {
          new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, Math.max(0, buf.length - 3)));
          return true;
        } catch {
          return false;
        }
      }
    }
    default:
      return false;
  }
}

function extOf(filename) {
  return path.extname(String(filename || '')).slice(1).toLowerCase();
}

/**
 * Validates a file on disk. Returns { ok: true, ext, type } or { ok: false, error }.
 */
async function validateFile(filePath, originalName) {
  const ext = extOf(originalName);
  const type = TYPES[ext];
  if (!type) return { ok: false, error: 'Bu dosya türü desteklenmiyor.' };
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    if (bytesRead === 0) return { ok: false, error: 'Dosya boş.' };
    if (!matchesMagic(buf.subarray(0, bytesRead), type.magic)) {
      return { ok: false, error: `Dosya içeriği .${ext} uzantısıyla uyuşmuyor.` };
    }
  } finally {
    await fh.close();
  }
  return { ok: true, ext, type };
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(filePath)
      .on('error', reject)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/** Make the user-provided filename safe for display / Content-Disposition. */
function safeOriginalName(name) {
  // multer gives latin1-decoded names; recover UTF-8 (e.g. Turkish characters).
  let n = String(name || 'dosya');
  // Only attempt the latin1→utf8 repair when the string could be latin1 (all code points ≤ 0xFF)
  // and actually contains non-ASCII bytes; otherwise it is already proper Unicode.
  if (/[\u0080-ÿ]/.test(n) && !/[^\u0000-ÿ]/.test(n)) {
    const decoded = Buffer.from(n, 'latin1').toString('utf8');
    if (!decoded.includes('�')) n = decoded;
  }
  n = path.basename(n).replace(/[\u0000-\u001f\u007f"\\/<>:|?*]/g, '_').trim();
  return (n || 'dosya').slice(0, 150);
}

function unlinkQuiet(p) {
  fs.promises.unlink(p).catch(() => {});
}

module.exports = { TYPES, ACCEPT_ATTR, validateFile, sha256File, safeOriginalName, extOf, unlinkQuiet, matchesMagic };
