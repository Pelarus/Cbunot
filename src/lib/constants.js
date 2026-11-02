'use strict';

const NOTE_TYPES = {
  ders_notu: { label: 'Ders Notu', icon: '📝' },
  ozet: { label: 'Özet', icon: '📌' },
  slayt: { label: 'Slayt', icon: '📊' },
  vize: { label: 'Vize Sorusu', icon: '❓' },
  final: { label: 'Final Sorusu', icon: '🎯' },
  but: { label: 'Bütünleme Sorusu', icon: '🔁' },
  cozum: { label: 'Soru Çözümü', icon: '✅' },
  odev: { label: 'Ödev / Proje', icon: '📂' },
  lab: { label: 'Laboratuvar', icon: '🧪' },
  diger: { label: 'Diğer', icon: '📎' },
};

const REPORT_REASONS = {
  telif: 'Telif hakkı ihlali',
  yanlis: 'Yanlış ders / kategori',
  bozuk: 'Bozuk / açılmayan dosya',
  uygunsuz: 'Uygunsuz içerik',
  spam: 'Spam / reklam',
  kopya: 'Aynı dosyanın kopyası',
  diger: 'Diğer',
};

const SORTS = {
  yeni: { label: 'En yeni', sql: 'n.created_at DESC, n.id DESC' },
  populer: { label: 'En beğenilen', sql: 'n.score DESC, n.downloads DESC, n.id DESC' },
  indirilen: { label: 'En çok indirilen', sql: 'n.downloads DESC, n.id DESC' },
  eski: { label: 'En eski', sql: 'n.created_at ASC, n.id ASC' },
};

module.exports = { NOTE_TYPES, REPORT_REASONS, SORTS };
