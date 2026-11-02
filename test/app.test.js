'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PDF2 = Buffer.from('%PDF-1.4\n% second file\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

let tmp;
let app;
let db;

function csrfFrom(html) {
  const m = html.match(/name="_csrf" value="([a-f0-9]+)"/);
  assert.ok(m, 'csrf token bulunamadı');
  return m[1];
}

async function csrf(agent, url = '/') {
  const res = await agent.get(url);
  return csrfFrom(res.text);
}

async function register(username, password = 'gizli1234') {
  const agent = request.agent(app);
  const token = await csrf(agent, '/kayit');
  const res = await agent.post('/kayit').type('form').send({
    _csrf: token,
    username,
    email: `${username}@ogr.example.edu.tr`,
    password,
    password2: password,
    terms: '1',
  });
  assert.equal(res.status, 302, res.text);
  return agent;
}

function departmentId(name) {
  return db.prepare('SELECT id FROM departments WHERE name = ?').get(name).id;
}

async function upload(agent, fields, file, filename) {
  const token = await csrf(agent, '/yukle');
  let req = agent.post('/yukle').field('_csrf', token);
  for (const [k, v] of Object.entries(fields)) req = req.field(k, String(v));
  if (file) req = req.attach('file', file, filename);
  return req;
}

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cbunot-test-'));
  app = createApp({
    dbPath: path.join(tmp, 'test.db'),
    uploadDir: path.join(tmp, 'uploads'),
    sessionSecret: 'test-secret',
    disableRateLimit: true,
  });
  db = app.locals.db;
});

after(() => {
  app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('genel sayfalar', () => {
  test('ana sayfa ve fakülteler render olur', async () => {
    const res = await request(app).get('/');
    assert.equal(res.status, 200);
    assert.match(res.text, /CBÜ Not/);
    assert.match(res.text, /Mühendislik ve Doğa Bilimleri Fakültesi/);
    const f = await request(app).get('/fakulte/fen-edebiyat-fakultesi');
    assert.equal(f.status, 200);
    assert.match(f.text, /Matematik/);
    const d = await request(app).get('/fakulte/fen-edebiyat-fakultesi/matematik');
    assert.equal(d.status, 200);
  });

  test('güvenlik başlıkları mevcut', async () => {
    const res = await request(app).get('/');
    assert.ok(res.headers['content-security-policy']);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-powered-by'], undefined);
  });

  test('bilinmeyen sayfa 404', async () => {
    const res = await request(app).get('/yok-boyle-bir-sayfa');
    assert.equal(res.status, 404);
    assert.match(res.text, /Sayfa bulunamadı/);
  });

  test('api bölüm ve ders listesi', async () => {
    const fid = db.prepare("SELECT id FROM faculties WHERE slug = 'fen-edebiyat-fakultesi'").get().id;
    const res = await request(app).get(`/api/bolumler?fakulte=${fid}`);
    assert.equal(res.status, 200);
    assert.ok(res.body.some((d) => d.name === 'Matematik'));
    assert.equal((await request(app).get('/api/dersler')).status, 400);
  });
});

describe('kimlik doğrulama', () => {
  test('ilk kullanıcı yönetici olur, sonrakiler olmaz', async () => {
    await register('yonetici');
    await register('ogrenci1');
    assert.equal(db.prepare("SELECT role FROM users WHERE username = 'yonetici'").get().role, 'admin');
    assert.equal(db.prepare("SELECT role FROM users WHERE username = 'ogrenci1'").get().role, 'user');
  });

  test('zayıf şifre ve tekrar eden kullanıcı adı reddedilir', async () => {
    const agent = request.agent(app);
    const token = await csrf(agent, '/kayit');
    const weak = await agent.post('/kayit').type('form').send({ _csrf: token, username: 'zayif', email: 'z@x.com', password: 'abc', password2: 'abc', terms: '1' });
    assert.equal(weak.status, 422);
    assert.match(weak.text, /en az 8 karakter/);
    const dup = await agent
      .post('/kayit')
      .type('form')
      .send({ _csrf: token, username: 'OGRENCI1', email: 'baska@x.com', password: 'gizli1234', password2: 'gizli1234', terms: '1' });
    assert.equal(dup.status, 422);
    assert.match(dup.text, /kullanıcı adı alınmış/);
  });

  test('yanlış şifre ile giriş yapılamaz, doğru şifre ile yapılır', async () => {
    const agent = request.agent(app);
    let token = await csrf(agent, '/giris');
    const bad = await agent.post('/giris').type('form').send({ _csrf: token, login: 'ogrenci1', password: 'yanlis123' });
    assert.equal(bad.status, 401);
    token = await csrf(agent, '/giris');
    const ok = await agent.post('/giris').type('form').send({ _csrf: token, login: 'ogrenci1@ogr.example.edu.tr', password: 'gizli1234', next: '/liderlik' });
    assert.equal(ok.status, 302);
    assert.equal(ok.headers.location, '/liderlik');
  });

  test('açık yönlendirme engellenir', async () => {
    const agent = request.agent(app);
    const token = await csrf(agent, '/giris');
    const res = await agent.post('/giris').type('form').send({ _csrf: token, login: 'ogrenci1', password: 'gizli1234', next: '//evil.example.com' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/');
  });

  test('CSRF token olmadan POST reddedilir', async () => {
    const agent = await register('csrftest');
    const res = await agent.post('/hesap/profil').type('form').send({ full_name: 'Hacker' });
    assert.equal(res.status, 403);
    assert.equal(db.prepare("SELECT full_name FROM users WHERE username = 'csrftest'").get().full_name, null);
  });

  test('giriş yapmadan yükleme sayfası girişe yönlendirir', async () => {
    const res = await request(app).get('/yukle');
    assert.equal(res.status, 302);
    assert.match(res.headers.location, /^\/giris\?next=/);
  });
});

describe('not yükleme ve etkileşim', () => {
  let alice;
  let bob;
  let admin;
  let noteId;

  before(async () => {
    alice = await register('alice');
    bob = await register('bob');
    admin = request.agent(app);
    const token = await csrf(admin, '/giris');
    await admin.post('/giris').type('form').send({ _csrf: token, login: 'yonetici', password: 'gizli1234' });
  });

  test('yeni ders ile PDF yüklenir', async () => {
    const res = await upload(
      alice,
      { department_id: departmentId('İktisat'), course_name: 'İşletme Matematiği', course_code: 'isl 101', course_year: 1, title: 'Vize Özeti', type: 'ozet', term: '' },
      PDF,
      'Vize_Özeti_Şubat.pdf'
    );
    assert.equal(res.status, 302, res.text);
    const m = res.headers.location.match(/^\/not\/(\d+)$/);
    assert.ok(m);
    noteId = Number(m[1]);
    const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId);
    assert.equal(note.original_name, 'Vize_Özeti_Şubat.pdf');
    assert.equal(note.ext, 'pdf');
    assert.ok(fs.existsSync(path.join(app.locals.config.uploadDir, note.stored_name)));
    const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(note.course_id);
    assert.equal(course.code, 'İSL 101', 'Türkçe büyük harf kuralı (i → İ)');
  });

  test('not sayfası, önizleme ve indirme çalışır', async () => {
    const page = await request(app).get(`/not/${noteId}`);
    assert.equal(page.status, 200);
    assert.match(page.text, /Vize Özeti/);

    const prev = await request(app).get(`/not/${noteId}/onizle`);
    assert.equal(prev.status, 200);
    assert.equal(prev.headers['content-type'], 'application/pdf');
    assert.match(prev.headers['content-disposition'], /^inline/);

    const agent = request.agent(app);
    const d1 = await agent.get(`/not/${noteId}/indir`).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(d1.status, 200);
    assert.match(d1.headers['content-disposition'], /^attachment/);
    assert.match(d1.headers['content-disposition'], /filename\*=UTF-8''Vize_%C3%96zeti_%C5%9Eubat\.pdf/);
    assert.deepEqual(d1.body, PDF);
    await agent.get(`/not/${noteId}/indir`);
    assert.equal(db.prepare('SELECT downloads FROM notes WHERE id = ?').get(noteId).downloads, 1, 'aynı oturumda tekrar indirme sayılmamalı');
  });

  test('içerik uzantıyla uyuşmazsa reddedilir', async () => {
    const res = await upload(alice, { department_id: departmentId('İktisat'), course_name: 'Mikro İktisat', title: 'Sahte PDF', type: 'ders_notu' }, Buffer.from('MZ\x90\x00 not a pdf'), 'virus.pdf');
    assert.equal(res.status, 422);
    assert.match(res.text, /uyuşmuyor/);
  });

  test('desteklenmeyen uzantı reddedilir ve geçici dosya silinir', async () => {
    const res = await upload(alice, { department_id: departmentId('İktisat'), course_name: 'Mikro İktisat', title: 'Program', type: 'diger' }, Buffer.from('MZ'), 'setup.exe');
    assert.equal(res.status, 422);
    assert.match(res.text, /desteklenmiyor/);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(fs.readdirSync(path.join(app.locals.config.uploadDir, 'tmp')), []);
  });

  test('aynı dosya aynı derse ikinci kez yüklenemez', async () => {
    const courseId = db.prepare('SELECT course_id FROM notes WHERE id = ?').get(noteId).course_id;
    const res = await upload(bob, { department_id: departmentId('İktisat'), course_id: courseId, title: 'Kopya', type: 'ozet' }, PDF, 'kopya.pdf');
    assert.equal(res.status, 409);
    assert.match(res.text, /zaten paylaşılmış/);
  });

  test('başka bölümün dersi seçilemez', async () => {
    const courseId = db.prepare('SELECT course_id FROM notes WHERE id = ?').get(noteId).course_id;
    const res = await upload(bob, { department_id: departmentId('Matematik'), course_id: courseId, title: 'Yanlış', type: 'ozet' }, PDF2, 'a.pdf');
    assert.equal(res.status, 422);
  });

  test('CSRF olmadan çok parçalı yükleme reddedilir', async () => {
    const res = await bob
      .post('/yukle')
      .field('department_id', departmentId('İktisat'))
      .field('course_name', 'X Dersi')
      .field('title', 'Deneme')
      .field('type', 'ozet')
      .attach('file', PDF2, 'x.pdf');
    assert.equal(res.status, 403);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notes WHERE title = 'Deneme'").get().n, 0);
  });

  test('görsel yüklenir ve sıkı CSP ile önizlenir', async () => {
    const res = await upload(bob, { department_id: departmentId('Matematik'), course_name: 'Analiz I', title: 'Tahta fotoğrafı', type: 'ders_notu' }, PNG, 'tahta.png');
    assert.equal(res.status, 302, res.text);
    const id = res.headers.location.split('/').pop();
    const prev = await request(app).get(`/not/${id}/onizle`);
    assert.equal(prev.headers['content-type'], 'image/png');
    assert.match(prev.headers['content-security-policy'], /sandbox/);
  });

  test('Türkçe karakter olmadan arama bulur', async () => {
    const res = await request(app).get('/ara?q=isletme+matematigi');
    assert.equal(res.status, 200);
    assert.match(res.text, /Vize Özeti/);
    const none = await request(app).get('/ara?q=kuantum');
    assert.match(none.text, /Sonuç bulunamadı/);
    const like = await request(app).get('/ara?q=%25');
    assert.equal(like.status, 200);
    assert.doesNotMatch(like.text, /Vize Özeti/, '% karakteri joker olarak yorumlanmamalı');
  });

  test('oy, favori, yorum ve şikayet', async () => {
    let token = await csrf(bob, `/not/${noteId}`);
    const v = await bob.post(`/not/${noteId}/oy`).set('Accept', 'application/json').type('form').send({ _csrf: token, value: 1 });
    assert.deepEqual(v.body, { score: 1, myVote: 1 });
    const v2 = await bob.post(`/not/${noteId}/oy`).set('Accept', 'application/json').type('form').send({ _csrf: token, value: 1 });
    assert.equal(v2.body.score, 1, 'aynı kullanıcı iki kez oy veremez');
    const v3 = await bob.post(`/not/${noteId}/oy`).set('Accept', 'application/json').type('form').send({ _csrf: token, value: 5 });
    assert.equal(v3.status, 400);

    const f = await bob.post(`/not/${noteId}/favori`).set('Accept', 'application/json').type('form').send({ _csrf: token });
    assert.deepEqual(f.body, { favorite: true, favCount: 1 });
    const favPage = await bob.get('/favorilerim');
    assert.match(favPage.text, /Vize Özeti/);

    const c = await bob.post(`/not/${noteId}/yorum`).type('form').send({ _csrf: token, body: '<script>alert(1)</script> Teşekkürler!' });
    assert.equal(c.status, 302);
    const page = await request(app).get(`/not/${noteId}`);
    assert.match(page.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt; Teşekkürler!/);
    assert.doesNotMatch(page.text, /<script>alert\(1\)<\/script>/);

    token = await csrf(bob, `/not/${noteId}`);
    const r = await bob.post(`/not/${noteId}/sikayet`).type('form').send({ _csrf: token, reason: 'yanlis' });
    assert.equal(r.status, 302);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reports WHERE note_id = ?').get(noteId).n, 1);
  });

  test('başkasının notu düzenlenemez/silinemez', async () => {
    const token = await csrf(bob, `/not/${noteId}`);
    assert.equal((await bob.get(`/not/${noteId}/duzenle`)).status, 404);
    assert.equal((await bob.post(`/not/${noteId}/sil`).type('form').send({ _csrf: token })).status, 404);
    assert.equal((await bob.post(`/not/${noteId}/duzenle`).type('form').send({ _csrf: token, title: 'Hack', type: 'ozet' })).status, 404);
    assert.ok(db.prepare('SELECT 1 FROM notes WHERE id = ?').get(noteId));
  });

  test('sahibi notu düzenleyebilir', async () => {
    const token = await csrf(alice, `/not/${noteId}/duzenle`);
    const res = await alice.post(`/not/${noteId}/duzenle`).type('form').send({ _csrf: token, title: 'Vize Özeti (güncel)', type: 'ozet', instructor: 'Dr. Öğretim Üyesi' });
    assert.equal(res.status, 302);
    assert.equal(db.prepare('SELECT title FROM notes WHERE id = ?').get(noteId).title, 'Vize Özeti (güncel)');
    const s = await request(app).get('/ara?q=ogretim');
    assert.match(s.text, /Vize Özeti \(güncel\)/);
  });

  test('normal kullanıcı yönetim paneline giremez', async () => {
    assert.equal((await bob.get('/admin')).status, 404);
    const token = await csrf(bob, '/');
    assert.equal((await bob.post(`/admin/not/${noteId}/gizle`).type('form').send({ _csrf: token })).status, 404);
  });

  test('yönetici şikayeti görür ve notu gizler; gizli not herkese kapalı', async () => {
    const dash = await admin.get('/admin');
    assert.equal(dash.status, 200);
    assert.match(dash.text, /Yanlış ders/);
    const token = csrfFrom(dash.text);
    await admin.post(`/admin/not/${noteId}/gizle`).type('form').send({ _csrf: token });
    assert.equal((await request(app).get(`/not/${noteId}`)).status, 404);
    assert.equal((await request(app).get(`/not/${noteId}/indir`)).status, 404);
    assert.equal((await alice.get(`/not/${noteId}`)).status, 200, 'sahibi kendi gizli notunu görebilir');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reports WHERE resolved = 0').get().n, 0);
    await admin.post(`/admin/not/${noteId}/gizle`).type('form').send({ _csrf: token });
    assert.equal((await request(app).get(`/not/${noteId}`)).status, 200);
  });

  test('yönetici kullanıcıyı askıya alır, oturumu düşer', async () => {
    const token = csrfFrom((await admin.get('/admin/kullanicilar')).text);
    const bobId = db.prepare("SELECT id FROM users WHERE username = 'bob'").get().id;
    await admin.post(`/admin/kullanici/${bobId}/yasakla`).type('form').send({ _csrf: token });
    const res = await bob.get('/yukle');
    assert.equal(res.status, 302);
    assert.match(res.headers.location, /^\/giris/);
    await admin.post(`/admin/kullanici/${bobId}/yasakla`).type('form').send({ _csrf: token });
  });

  test('yönetici bölüm ekler; dersi olan bölüm silinemez', async () => {
    const token = csrfFrom((await admin.get('/admin/yapi')).text);
    const fid = db.prepare("SELECT id FROM faculties WHERE slug = 'fen-edebiyat-fakultesi'").get().id;
    await admin.post('/admin/bolum').type('form').send({ _csrf: token, faculty_id: fid, name: 'Arkeoloji' });
    assert.ok(db.prepare("SELECT 1 FROM departments WHERE name = 'Arkeoloji'").get());
    await admin.post(`/admin/bolum/${departmentId('İktisat')}/sil`).type('form').send({ _csrf: token });
    assert.ok(db.prepare("SELECT 1 FROM departments WHERE name = 'İktisat'").get());
  });

  test('ders sayfası filtreleri çalışır', async () => {
    const courseId = db.prepare('SELECT course_id FROM notes WHERE id = ?').get(noteId).course_id;
    const all = await request(app).get(`/ders/${courseId}`);
    assert.equal(all.status, 200);
    assert.match(all.text, /Vize Özeti/);
    const filtered = await request(app).get(`/ders/${courseId}?tur=final`);
    assert.match(filtered.text, /eşleşen not yok/);
  });

  test('hesap silinince notlar ve dosyaları silinir', async () => {
    const stored = db.prepare('SELECT stored_name FROM notes WHERE id = ?').get(noteId).stored_name;
    const token = await csrf(alice, '/hesap');
    const wrong = await alice.post('/hesap/sil').type('form').send({ _csrf: token, password: 'yanlis999' });
    assert.equal(wrong.status, 302);
    assert.ok(db.prepare("SELECT 1 FROM users WHERE username = 'alice'").get());
    await alice.post('/hesap/sil').type('form').send({ _csrf: token, password: 'gizli1234' });
    assert.equal(db.prepare("SELECT 1 FROM users WHERE username = 'alice'").get(), undefined);
    assert.equal(db.prepare('SELECT 1 FROM notes WHERE id = ?').get(noteId), undefined);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(fs.existsSync(path.join(app.locals.config.uploadDir, stored)), false);
  });
});
