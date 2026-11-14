# Rol Panelleri Uygulama Planı

**Goal:** Kalıcı Components V2 menü/buton rol panelleri, kullanışlı yönetim ve kullanıcıya özel sayfalama.
**Architecture:** SQLite taslak/yayın kayıtları, ortak rol motoru, ayrı yönetim ve üye sunumları.
**Spec:** docs/superpowers/specs/2026-11-07-rol-panelleri-design.md
**Constraints:** Özel ikonlar, guild izolasyonu, taze yetki/rol kontrolü, önceki çalışma değişikliklerini koruma.

## Dosyalar ve görevler

- [x] `src/database/schema/rolePanels.ts`, schema index ve yerel migration: panel ve işlem kayıtları.
- [x] `src/utils/rolePanelService.ts`: `createRolePanel`, `getRolePanel`, `listRolePanels`, `saveRolePanel`, `publishRolePanel`, `setRolePanelActive`, `deleteRolePanel`, `applySelfRoles`. Taslak/yayın ayrımı, CAS, izin ve rol sınırları.
- [x] `tests/rolePanels.test.mjs`: modlar, min/max, önkoşul, jail, tehlikeli rol, stale yayın, çift etkileşim ve kısmi API başarısı testleri.
- [x] `src/utils/rolePanelPublic.ts`: kalıcı public custom ID, kullanıcıya özel 60/20 rollük sayfalar, yenile/temizle ve role changes; başka mesaj/oturum sahibini reddet.
- [x] `src/utils/rolePanelAdmin.ts`: panel listesi/oluştur/düzenle, temel bilgiler ve limit formları, dört dropdown × 15 seçim sayfaları, kanal/log, önizle/yayınla/durdur/sil.
- [x] `src/commands/Yardımcı/rol-panel.ts`, interactionCreate yönlendirmesi: prefix ve slash girişleri.
- [x] `tests/rolePanelUi.test.mjs`: V2 layout, büyük listeler, seçim koruma, stale ve yetkisiz kontroller, üye görünümü ve restart custom ID akışı.
- [x] Typecheck/build ve regresyon testleri. README/chatgpt dokümantasyon ve canlı kabul açık durumu.

## İnceleme odağı

Taslak değişirken public mesaj geçerliliği; rolün sonradan yetki kazanması; partial role API failure; farklı panel/grup rol sınırları; üye oturum sahipliği ve restart.

## Son durum

Yerel uygulama tamamlandı. 329/329 test, typecheck, build ve diff kontrolü başarılı.

- [ ] Slash deploy ve gerçek Discord masaüstü/mobil, rol hiyerarşisi ve restart kabulü.

## 8 Kasım 2026 Hata Taraması

- [x] Düşürülen üst sınırdan kademeli rol azaltarak çıkış; sınır üstünde yeni rol eklemeyi reddet.
- [x] Rol/kanal önkoşulunu mutasyondan önce doğrula; işlemin kendi önkoşul rolünü kaldırdığı tek rol geçişini tamamla.
- [x] Yönetici yetkisi kaybında yayınlama ve başka işlemden durdurma sonrası yanlış aktifleşmeyi engelle.
- [x] Başarılı rol değişikliğinin sonucunu ekran hatasında koru; güvenli Yenile ve sınırlı oturum saklama.
- [x] Başarısız Discord onayında busy kilidini bırak; yönetim buton/dropdown onayını REST isteklerinden önce yap.
- [x] 20 odak testi, tüm paket 337/337; typecheck/build ve diff kontrolü başarılı.
