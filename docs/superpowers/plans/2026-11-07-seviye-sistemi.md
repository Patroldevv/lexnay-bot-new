# Seviye Sistemi Implementation Plan

> **For agentic workers:** Use executing-plans for integration and dispatching-parallel-agents for independently owned modules.

**Goal:** Guild bazlı XP, rank, sıralama, V2 yönetim, ses XP ve rol ödülleri.
**Architecture:** Atomik SQLite XP servisi; V2 komut/panel katmanı; kalıcı uygun ses oturumları.
**Tech Stack:** TypeScript, Discord.js 14, Node SQLite, Drizzle.
**Spec:** docs/superpowers/specs/2026-11-07-seviye-sistemi-design.md

## Global Constraints
- Unicode emoji kullanılmaz; src/emojiler.ts Discord ikonları kullanılır.
- V2 mesajlar, guild izolasyonu, her etkileşimde taze yetki kontrolü.
- Mevcut çalışma ağacındaki değişiklikler korunur; deploy yapılmaz.

## Review Focus
- Cooldown yarışları ve negatif XP.
- Panel yetkisinin sonradan kaybı.
- Ses kanalında tek kişi ve restart boşluğu.
- Rol hiyerarşisi ve başarısız API işlemleri.
- Eski çekilişlerin geçiş davranışı.

## Task 1: XP veri modeli ve servis
- [x] Geçici SQLite testleri: eşik, guild izolasyonu, eşzamanlı cooldown, manuel değişim/audit.
- [x] levels.ts şeması, migration ve levelService.ts: settings/profile/awardText/adjust/rewards/leaderboard.
- [x] İlgili testleri ve typecheck çalıştır.

## Task 2: V2 komutları ve panel
- [x] rank/top/seviye hibrit komutları ve levelPanel.ts.
- [x] Her component kullanıcı/mesaj/guild/TTL ve taze yetki kontrolü; onaylı XP/reset.
- [x] V2 payload/Unicode yokluğu ve yetkisiz etkileşim testleri.

## Task 3: Ses, olaylar ve çekiliş
- [x] Kalıcı ses uygunluk oturumları ve sınırlı periyodik kontrol; restart aralığı puanlanmaz.
- [x] Message XP koruma sonrasında; ready/voice etkileşim yönlendirmeleri.
- [x] Yeni çekilişlerde gerçek profil seviyesini kullan; eski çekilişleri metadata ile ayır.
- [x] Ses tek kişi/iki kişi/ayrılma testleri ve entegrasyon testleri.

## Task 4: Kontrol ve devir
- [x] Typecheck/build ve tüm otomatik testler; bulguları düzelt.
- [x] README ve chatgpt ilerleme notları; canlı kabul gereksinimlerini açık tut.
- [x] Canvas rank kartı ve kullanılabilirlik düzeltmeleri.

Uygulama tamamlandı. Yerel doğrulama: 295 otomatik test, typecheck ve build başarılı. Slash deploy ile gerçek Discord masaüstü/mobil, izin/hiyerarşi, çoklu shard/restart ve yoğun ses kabulü yayın öncesi açık. Çalışma dalı codex/level-system; önceki değişiklikler korunmuştur.
