# CBÜ Not 📚

**Manisa Celal Bayar Üniversitesi** öğrencileri için ders notu, özet, slayt ve çıkmış soru paylaşım platformu.
Benzer sitelerden (ör. dokuzeylul.net) esinlenildi; CBÜ'ye göre ve daha kapsamlı olacak şekilde sıfırdan yazıldı.

> Öğrenci girişimidir, üniversitenin resmi sitesi değildir.

## Özellikler

| | |
|---|---|
| 🏛️ **Fakülte → Bölüm → Ders** | CBÜ fakülte ve bölümleri hazır gelir. Öğrenciler eksik dersleri kendisi ekleyebilir (ders kodu ve sınıf bilgisiyle). |
| 📤 **Not yükleme** | PDF, Word, PowerPoint, Excel, JPG/PNG/WEBP, TXT/MD. Sürükle-bırak, en fazla 25 MB (ayarlanabilir). |
| 🏷️ **Not türleri** | Ders notu, özet, slayt, vize/final/bütünleme soruları, soru çözümü, ödev, laboratuvar… Dönem ve öğretim üyesi bilgisi. |
| 👀 **Önizleme** | PDF ve görseller indirmeden sayfada açılır. |
| 🔍 **Türkçe-dostu arama** | "isletme" yazınca "İşletme" bulunur. Fakülte ve türe göre filtreleme, sıralama (yeni, beğenilen, indirilen). |
| ▲ **Oylama, favori, yorum** | En faydalı notlar öne çıkar. Favoriler listesi. |
| 🏆 **Liderlik tablosu** | Tüm zamanlar ve son 30 gün. |
| 🚩 **Şikayet ve moderasyon** | Telif, yanlış ders, bozuk dosya gibi bildirimler. Yönetim panelinde not gizleme, kullanıcı askıya alma, yönetici atama, fakülte/bölüm/ders düzenleme. |
| 🌓 **Açık/koyu tema, mobil uyumlu** | JavaScript kapalıyken de bütün işlevler çalışır. |

## Güvenlik

- Şifreler **bcrypt** ile saklanır. Giriş zamanlaması sabittir (kullanıcı adı tahmini yapılamaz).
- Tüm formlarda **CSRF** koruması, `SameSite=Lax` ve `HttpOnly` oturum çerezi, girişte oturum yenileme.
- **Helmet** ile sıkı Content-Security-Policy (satır içi script yok).
- Dosyalar uzantının yanında **içerik imzasıyla (magic bytes)** da doğrulanır. `.pdf` adı verilmiş bir `.exe` yüklenemez.
- Dosyalar rastgele adla saklanır. Önizlemede görseller `sandbox` CSP ile izole edilir, indirme her zaman `attachment` olarak yapılır.
- Aynı dosyanın aynı derse tekrar yüklenmesi SHA-256 ile engellenir.
- Giriş/kayıt, yükleme, yorum ve oylamada **hız sınırlama** var.
- `?next=` ile açık yönlendirme yapılamaz. Arama girdisindeki `%` ve `_` karakterleri kaçışlanır.
- Hesap silindiğinde kullanıcının bütün verileri ve dosyaları silinir (KVKK).

## Kurulum

Gereksinim: **Node.js 22+**

```bash
git clone https://github.com/pelarus/cbunot.git
cd cbunot
npm install
npm start            # http://localhost:3000
```

**İlk kayıt olan hesap otomatik olarak yönetici olur.** Siteyi yayına aldıktan sonra ilk kaydı kendin yap.
Sonradan yönetici eklemek için:

```bash
npm run make-admin -- kullanici_adi
```

Geliştirme modu (dosya değişince yeniden başlar): `npm run dev`
Testler: `npm test`

### Ayarlar

`.env.example` dosyasını `.env` olarak kopyala:

| Değişken | Açıklama |
|---|---|
| `SESSION_SECRET` | **Üretimde zorunlu.** Uzun, rastgele bir değer. |
| `SECURE_COOKIES` | HTTPS'te `true` yap. |
| `TRUST_PROXY` | Nginx/Render/Railway gibi bir proxy arkasındaysan `1`. |
| `DATA_DIR` | Veritabanı (`cbunot.db`) ve `uploads/` klasörünün yeri. Varsayılan `data/`. |
| `MAX_UPLOAD_MB` | En büyük dosya boyutu. Varsayılan 25. |
| `ALLOWED_EMAIL_DOMAINS` | Kaydı yalnızca okul e-postalarına açmak için, ör. `ogr.mcbu.edu.tr` |

### Docker ile yayına alma

```bash
docker build -t cbunot .
docker run -d -p 3000:3000 -v cbunot-data:/app/data \
  -e SESSION_SECRET="$(openssl rand -hex 48)" -e SECURE_COOKIES=true -e TRUST_PROXY=1 cbunot
```

`data/` klasörünü (veritabanı ve yüklenen dosyalar) düzenli olarak yedekle.

## Fakülte / bölüm listesi

Başlangıç listesi `src/data/cbu.js` dosyasındadır ve yalnızca ilk çalıştırmada veritabanına yazılır.
Üniversitenin akademik yapısı değişebildiği için listeyi **YÖK Atlas** veya **mcbu.edu.tr** ile karşılaştırıp
**Yönetim paneli → Fakülte & bölümler** ekranından düzenle (ekle, yeniden adlandır, sil).

## Teknoloji

Node.js · Express · SQLite (better-sqlite3) · EJS · saf CSS/JS. Derleme adımı ya da harici CDN yoktur.

```
src/
  app.js            Express uygulaması
  db.js             Şema ve ilk veriler
  data/cbu.js       CBÜ fakülte/bölüm listesi
  routes/           auth, browse, notes, account, admin, api
  lib/              yardımcılar (dosya doğrulama, oturum deposu, CSRF…)
views/              EJS şablonları
public/             CSS, JS, ikon
test/               node:test + supertest testleri
```

## Lisans

MIT
