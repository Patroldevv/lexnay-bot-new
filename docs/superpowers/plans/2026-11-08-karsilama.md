# Karşılama Uygulama Planı

**Goal:** Kalıcı ayarları olan V2 karşılama/ayrılma/DM sistemi ve yönetim paneli.
**Architecture:** SQLite JSON ayar + CAS; üye oturumu ve idempotent olay/teslimat kayıtları. Ayrı servis, panel, komut ve üye olay entegrasyonu.
**Tech Stack:** TypeScript, Discord.js, Node SQLite; mevcut özel ikonlar, yeni bağımlılık yok.
**Spec:** docs/superpowers/specs/2026-11-08-karsilama-design.md

## Kısıtlar ve inceleme odağı

İlk kurulum kapalı; üç bildirim ayrı; 1200 karakter/tek geçişli şablon; bot hariç; yalnız hedef join mention isteğe bağlı. Public kanalda sadece güncel üye/izin doğrulanınca mesaj. DM hatası diğer akışları durdurmaz. Belirsiz yanıt otomatik yeniden gönderilmez. Kaçan olay backfill yok. Rejoin ayrı oturum; duplicate olay bastırılır. Sunucu/üye/mesaj/revizyon/TTL/busy ve CAS kontrolleri. Kayıtlar 90 gün sınırlı turlarla temizlenir.

- [x] `schema/welcome.ts`, schema/index ve local migration: ayar, üye oturumu ve teslimat kayıtları.
- [x] `utils/welcomeService.ts`: ayar doğrulama/CAS, şablon/render, uygun kanal kontrolü, gerçek olay ve deneme teslimatları, cooldown/temizlik.
- [x] `utils/welcomePanel.ts`: V2 ana/giriş/ayrılma/DM/görünüm/test/sıfırla; 4×15 kanal seçimi, modal/önizleme, güncel yetki/CAS ve oturum korumaları.
- [x] `commands/Karşılama +/karsilama.ts`, interactionCreate, guildMemberAdd/Remove entegrasyonu ve yardım rehberi.
- [x] `tests/welcome.test.mjs`: bot/kapalı/bağımsız hedefler, DM/API hataları, partial/rejoin/duplicate, izin/kanal, şablon/CAS, panel sayfalama/modal/TTL/yetki ve test cooldown.
- [x] İlgili regresyonlar, typecheck/build/diff ve son bağımsız inceleme; README/chatgpt belgeleri. Canlı kabul/deploy açık.

## Sonuç ve inceleme

21 karşılama + 131 ilgili regresyon senaryosu başarılı. Typecheck/build/diff temiz. Son bağımsız incelemede:

- Giriş/DM gönderiminden hemen önce güncel üye oturumu ve present yeniden kontrol edildi.
- Gönderim aşamasında belirsiz ağ hatası pending tutuldu; doğrulama/lookup ve kesin Discord reddi failed kalır.
- Timestamp'siz eski leave mevcut üyeliği bozamaz; eski oturum ayrılması atlanır, offline kaçırılmış rejoin sonrası yeni canlı ayrılma kabul edilir.
- Olay claim'i üye durumunu değiştirmeden önce yapılır; duplicate eski join ayrılmış üyeyi present yapmaz.
- Panel edit hatası sonrası ayar CAS ve kullanılabilir Yenile yolu korunur.

- [ ] Slash deploy ve gerçek Discord masaüstü/mobil, giriş/ayrılma, bot filtresi ve DM kabulü.

## Görünüm düzenlemesi — 8 Kasım 2026

- [x] Avatar kaynaklı mesaj/bilgi boşluğu tek section metniyle giderildi.
- [x] Ortak ve kalıcı `format: card | text` ayarı; varsayılan kart, ayrı biçim butonları. Metin yalnız şablonu gönderir, 2000 karakteri aşmaz.
- [x] Metin önizlemesinde yalnız ephemeral bayrağı; kartta V2 + ephemeral.
- [x] 24 karşılama testi, typecheck/build/diff başarılı.

## Son tam denetim — 8 Kasım 2026

- [x] Servis, DB/migration, panel, iki çıktı biçimi, şablon/mention kuralları, komut/yardım ve üye olay entegrasyonları yeniden incelendi.
- [x] Bekleyen ayrılma bildirimi sırasında yeniden katılım olursa eski Güle Güle mesajının yeni karşılamadan sonra gitmesi düzeltildi. Önce başarısız, sonra başarılı regresyon görüldü.
- [x] Tüm gerçek teslimatlar için oturum ve beklenen present durumu gönderim öncesi kontrol edilir: join/DM present, leave absent olmalıdır.
- [x] Eski JSON ayarında format alanı yokken kart varsayılanı, metin biçiminde kanal/ayrılma/DM, concurrent panel ve stale modal/CAS regresyonları eklendi.
- [x] 27 karşılama + 131 ilgili regresyon = 158 başarılı senaryo; typecheck/build/diff temiz. Yerel denetim tamamlandı; incelenen akışlarda açık hata kalmadı.
- [ ] Gerçek Discord giriş/ayrılma/DM, masaüstü/mobil görünüm ve slash deploy kabulü.
