'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fold, slugify, currentTerm, termOptions, formatSize } = require('../src/lib/util');
const { safeOriginalName, matchesMagic } = require('../src/lib/files');

test('fold Türkçe karakterleri sadeleştirir', () => {
  assert.equal(fold('İŞLETME Çalışması'), 'isletme calismasi');
  assert.equal(fold('Iğdır ılık'), 'igdir ilik');
});

test('slugify', () => {
  assert.equal(slugify('Güzel Sanatlar, Tasarım ve Mimarlık Fakültesi'), 'guzel-sanatlar-tasarim-ve-mimarlik-fakultesi');
  assert.equal(slugify('!!!'), 'x');
});

test('dönem hesabı', () => {
  assert.equal(currentTerm(new Date(2026, 10, 2)), '2026-2027 Güz');
  assert.equal(currentTerm(new Date(2027, 0, 15)), '2026-2027 Güz');
  assert.equal(currentTerm(new Date(2027, 2, 1)), '2026-2027 Bahar');
  assert.equal(currentTerm(new Date(2027, 7, 1)), '2026-2027 Yaz');
  const opts = termOptions(new Date(2026, 10, 2));
  assert.equal(opts[0], '2026-2027 Güz');
  assert.ok(!opts.includes('2026-2027 Bahar'), 'gelecek dönem listelenmemeli');
});

test('formatSize', () => {
  assert.equal(formatSize(500), '500 B');
  assert.equal(formatSize(2048), '2.0 KB');
  assert.equal(formatSize(5 * 1024 * 1024), '5.0 MB');
});

test('safeOriginalName latin1 bozulmasını düzeltir, düzgün UTF-8’e dokunmaz', () => {
  const mangled = Buffer.from('Özet_şık.pdf', 'utf8').toString('latin1');
  assert.equal(safeOriginalName(mangled), 'Özet_şık.pdf');
  assert.equal(safeOriginalName('Özet_şık.pdf'), 'Özet_şık.pdf');
  assert.equal(safeOriginalName('../../etc/passwd'), 'passwd');
  assert.equal(safeOriginalName('a"b<c>.pdf'), 'a_b_c_.pdf');
});

test('matchesMagic', () => {
  assert.ok(matchesMagic(Buffer.from('%PDF-1.7'), 'pdf'));
  assert.ok(!matchesMagic(Buffer.from('MZ'), 'pdf'));
  assert.ok(matchesMagic(Buffer.from('Merhaba dünya'), 'text'));
  assert.ok(!matchesMagic(Buffer.from([0x00, 0x01]), 'text'));
});
