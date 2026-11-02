'use strict';

/**
 * Manisa Celal Bayar Üniversitesi — başlangıç fakülte / bölüm listesi.
 *
 * Bu liste yalnızca ilk kurulumda veritabanına yazılır. Üniversitenin
 * akademik yapısı zamanla değiştiği için güncel listeyi YÖK Atlas veya
 * mcbu.edu.tr üzerinden kontrol edip Yönetim Paneli > Fakülteler ekranından
 * ekleme / düzenleme / silme yapabilirsiniz.
 */
module.exports = [
  {
    name: 'Ortak Dersler',
    icon: '📚',
    departments: ['Ortak Zorunlu Dersler', 'Seçmeli Ortak Dersler', 'Yabancı Diller Hazırlık'],
  },
  { name: 'Tıp Fakültesi', icon: '🩺', departments: ['Tıp'] },
  { name: 'Diş Hekimliği Fakültesi', icon: '🦷', departments: ['Diş Hekimliği'] },
  {
    name: 'Mühendislik ve Doğa Bilimleri Fakültesi',
    icon: '⚙️',
    departments: [
      'Bilgisayar Mühendisliği',
      'Elektrik-Elektronik Mühendisliği',
      'Makine Mühendisliği',
      'İnşaat Mühendisliği',
      'Gıda Mühendisliği',
      'Biyomühendislik',
      'Malzeme Bilimi ve Mühendisliği',
    ],
  },
  {
    name: 'Hasan Ferdi Turgutlu Teknoloji Fakültesi',
    icon: '🔧',
    departments: ['Mekatronik Mühendisliği', 'Enerji Sistemleri Mühendisliği', 'Yazılım Mühendisliği'],
  },
  {
    name: 'Fen Edebiyat Fakültesi',
    icon: '🔬',
    departments: [
      'Biyoloji',
      'Fizik',
      'Kimya',
      'Matematik',
      'Moleküler Biyoloji ve Genetik',
      'Psikoloji',
      'Sosyoloji',
      'Tarih',
      'Türk Dili ve Edebiyatı',
    ],
  },
  {
    name: 'İktisadi ve İdari Bilimler Fakültesi',
    icon: '📈',
    departments: ['İktisat', 'İşletme', 'Maliye', 'Ekonometri', 'Siyaset Bilimi ve Kamu Yönetimi'],
  },
  {
    name: 'Eğitim Fakültesi',
    icon: '🍎',
    departments: [
      'Sınıf Öğretmenliği',
      'Okul Öncesi Öğretmenliği',
      'Türkçe Öğretmenliği',
      'Sosyal Bilgiler Öğretmenliği',
      'İlköğretim Matematik Öğretmenliği',
      'Fen Bilgisi Öğretmenliği',
      'Rehberlik ve Psikolojik Danışmanlık',
      'Özel Eğitim Öğretmenliği',
    ],
  },
  { name: 'Hukuk Fakültesi', icon: '⚖️', departments: ['Hukuk'] },
  { name: 'İlahiyat Fakültesi', icon: '🕌', departments: ['İlahiyat'] },
  {
    name: 'Sağlık Bilimleri Fakültesi',
    icon: '💉',
    departments: ['Hemşirelik', 'Ebelik', 'Fizyoterapi ve Rehabilitasyon'],
  },
  {
    name: 'Spor Bilimleri Fakültesi',
    icon: '🏃',
    departments: ['Beden Eğitimi ve Spor Öğretmenliği', 'Spor Yöneticiliği', 'Antrenörlük Eğitimi', 'Rekreasyon'],
  },
  {
    name: 'İşletme Fakültesi',
    icon: '💼',
    departments: ['İşletme', 'Ekonomi ve Finans', 'Uluslararası Lojistik'],
  },
  {
    name: 'Uygulamalı Bilimler Fakültesi',
    icon: '🏦',
    departments: ['Uluslararası Ticaret ve İşletmecilik', 'Bankacılık ve Finans'],
  },
  {
    name: 'Turizm Fakültesi',
    icon: '🧳',
    departments: ['Turizm İşletmeciliği', 'Gastronomi ve Mutfak Sanatları', 'Turizm Rehberliği'],
  },
  {
    name: 'Güzel Sanatlar, Tasarım ve Mimarlık Fakültesi',
    icon: '🎨',
    departments: ['Mimarlık', 'Görsel İletişim Tasarımı'],
  },
  { name: 'İletişim Fakültesi', icon: '📰', departments: ['Gazetecilik', 'Halkla İlişkiler ve Tanıtım'] },
  { name: 'Bilgisayar ve Bilişim Bilimleri Fakültesi', icon: '💻', departments: ['Genel'] },
  { name: 'Meslek Yüksekokulları', icon: '🏫', departments: ['Önlisans Programları'] },
];
