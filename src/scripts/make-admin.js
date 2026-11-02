'use strict';

// Kullanım: npm run make-admin -- <kullanici_adi>
const { loadConfig } = require('../config');
const { openDb } = require('../db');

const username = process.argv[2];
if (!username) {
  console.error('Kullanım: npm run make-admin -- <kullanici_adi>');
  process.exit(1);
}
const db = openDb(loadConfig().dbPath);
const r = db.prepare("UPDATE users SET role = 'admin' WHERE username = ?").run(username);
console.log(r.changes ? `${username} artık yönetici.` : `Kullanıcı bulunamadı: ${username}`);
db.close();
process.exit(r.changes ? 0 : 1);
