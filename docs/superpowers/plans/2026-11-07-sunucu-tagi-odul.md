# Sunucu Tagı Ödülü Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Sunucu tagını gösteren üyeye ayarlı rolü ve/veya V2 duyurusunu ver; tag kalkınca botun verdiği rolü kaldır.
**Architecture:** Guild bazlı SQLite ayar/atama/state tabloları, taze `primaryGuild` okuyan servis, üye eventleri ve V2 yönetim paneli.
**Tech Stack:** TypeScript, discord.js v14, Node SQLite, Drizzle, Components V2.
**Spec:** docs/superpowers/specs/2026-11-07-sunucu-tagi-odul-design.md

## Global Constraints
- Emoji ekleme; mevcut `src/emojiler.ts` ikonlarını kullan.
- Guild verisi izole, varsayılan kapalı, her panel işleminde yetki doğrula.
- Rol/kanal ID'sini elle girdirme; Discord select menülerini kullan.
- Sadece botun verdiği ve DB'de izlenen rolü tag kalkınca kaldır.

## Review Focus
- Aynı tag metnine sahip başka guild: `identityGuildId` eşleşmeden ödül yok.
- Yinelenen event: ikinci rol/mesaj üretimi yok.
- Elle önceden sahip olunan rol: tag kaldırılırken korunur.
- Tag kalkması/özelliğin kapanması: izlenen bot rolü temizlenir.
- Yetkisiz/eski V2 panel etkileşimi: ayar değişmez.

### Task 1: Tag state service and database

**Files:** `src/database/schema/tagRewards.ts`, schema index, database migrations, `src/utils/tagRewardService.ts`, `tests/tagRewards.test.mjs`.
- [x] Test defaults, matching by identityGuildId, idempotent assignment, matched transition, and safe removal of only tracked role.
- [x] Run test and confirm expected missing-module failures.
- [x] Add tables and service methods `getTagRewardSettings`, `saveTagRewardSettings`, `reconcileGuildTag(member)`.
- [x] Run focused tests.

### Task 2: Member events

**Files:** `src/events/guildMemberUpdate.ts`, `src/events/guildMemberAdd.ts`, `tests/tagRewards.test.mjs`.
- [x] Test updated tag awards once, removed tag removes only tracked role, and current tagged member is reconciled on join.
- [x] Implement event routing with isolated error logging; retain existing log/jail/invite flows.
- [x] Run tag service tests.

### Task 3: Components V2 settings panel

**Files:** `src/utils/tagRewardPanel.ts`, `src/events/interactionCreate.ts`, command in `src/commands/`, `tests/tagRewardPanel.test.mjs`.
- [x] Test V2 payload, independent master/role/message toggles, role/channel selection, modal template, owner/guild/message/revision checks and fresh authorization.
- [x] Implement prefix/slash panel command and native role/channel selectors; validate role hierarchy and SendMessages/ViewChannel permissions.
- [x] Run panel tests.

### Task 4: Verification and docs

**Files:** README and `chatgpt` tracking documents.
- [x] Run all tests, typecheck, build, and `git diff --check`.
- [x] Document command, behavior, limits, and live Discord acceptance status.

Son kontrol tamamlandı: 309/309 test, typecheck, build ve diff kontrolü başarılı. UserUpdate/cache dışı üye olayları, başarısız profil isteğinde rol koruma, bağımsız rol/mesaj hataları, sınırlı restart/tekrar deneme kontrolü ve jail izolasyonu doğrulandı. Slash deploy ve canlı Discord kabulü açık.
