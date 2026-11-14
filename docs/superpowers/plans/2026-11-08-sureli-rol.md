# Süreli Rol Uygulama Planı

**Goal:** Kalıcı, restart sonrası toparlanan süreli rol verme ve geri alma.
**Architecture:** SQLite durum makinesi (adding/active/removing), kayıt başına kilit, açılış + 30 saniye scheduler; ayrı V2 panel ve hibrit komut.
**Tech Stack:** TypeScript, Discord.js, Node SQLite, mevcut özel ikonlar.
**Spec:** docs/superpowers/specs/2026-11-08-sureli-rol-design.md

## Kısıtlar ve inceleme odağı

365 gün üst sınır. Aktör ve bot ManageRoles/hiyerarşi kontrolü; mevcut role sahip üyeyi reddet. Bot kapalıyken dolan süre, API yanıtı kaybı, izin kaybı, olmayan üye/rol ve aynı kayda eşzamanlı müdahale test edilir. Aktif kaydı kapatmak rolü kaldırır; kalıcılaştırma ayrı kapsamdır.

- [x] `src/database/schema/timedRoles.ts`, schema/index ve local migration: guild/user/role anahtarlı niyet ve hata kayıtları.
- [x] `src/utils/timedRoleService.ts`: giveTimedRole, updateTimedRole, endTimedRole, listTimedRoles, sweepTimedRoles; taze izin/hiyerarşi, aynı anahtarda seri işlemler, yarım API işlemi uzlaştırma.
- [x] `tests/timedRoles.test.mjs`: mevcut rol, süre sınırları, verme/güncelleme/kaldırma, restart niyeti, hata/yeniden deneme, guild ayrımı ve çakışan işlemler.
- [x] `src/utils/timedRolePanel.ts`: sahip/guild/mesaj/TTL/revizyon/busy kontrolleri; komutta etiket/ID ile sabit hedef, dört adet 15 rol seçeneği, süre modalı; aktif kayıt sayfalama ve erken sonlandırma.
- [x] `src/commands/Moderasyon +/sureli-rol.ts`: slash/prefix; `src/events/interactionCreate.ts` panel rotası, `src/events/ready.ts` scheduler.
- [x] İlgili testler, typecheck/build/diff; README ve chatgpt durumlarını güncelle. Canlı kabul ayrıca açık kalır.

## Doğrulama

12 süreli rol testi + 6 Ceza DM paneli + 8 rol paneli regresyonu başarılı. Typecheck/build/diff kontrolü başarılı. Son incelemede rol/bot verisinin tazelenmesi ve UUID sürümü ile eski panelden değişmiş kayda müdahalenin engellenmesi eklendi. INSERT açık kolon listesi kullanır. Canlı kabul ve slash deploy yapılmadı.

## Son denetim — 8 Kasım 2026

- [x] Üye dropdown’ı kaldırıldı; prefix etiket/ID ile hedef paneli, slash panel hedef seçeneği ve üye varlığı kontrolü eklendi.
- [x] Panel rol listesi bot bilgisini de zorunlu tazeler.
- [x] Servis, DB/migration, restart niyetleri, scheduler, yetki/hiyerarşi, eski kayıt sürümü, panel mesaj/sahiplik ve komut yolları incelendi. Yeni engelleyici mantık hatası bulunmadı.
- [x] Kaldırmada yanıt kaybı sonrası uzlaştırma, taze izin/rol sorguları ve etiket/ID hedef paneli regresyonlarıyla toplam 15 süreli rol + 14 ilgili panel testi başarılı; typecheck/build/diff temiz.
- [ ] Canlı Discord ve slash deploy kabulü.
