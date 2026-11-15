# Otorol (Otomatik Rol) Sistemi Tasarımı

Durum: Onaylandı, plana geçiliyor.

## Amaç

Sunucuya katılan üyelere otomatik olarak yapılandırılmış roller verilir. Yetkili panelden rolleri, insan/bot filtresini, gecikmeyi ve log kanalını ayarlar.

## Kararlar

- Guild başına bağımsız, varsayılan kapalı ayarlar. Aynı `settingsJson + revision` deseni.
- En fazla 10 otorol; managed, everyone ve botun üstündeki roller filtre dışı.
- `humanOnly` filtresi: varsayılan true, botlara da vermek opsiyonel.
- `delaySeconds`: 0–300 arası isteğe bağlı gecikme (bot roller, doğrulama vb. için).
- `logChannelId`: Rol verme işlemlerinin loglandığı kanal; Components V2 info panel formatında.
- `guildMemberAdd` event'inde çağrılır; jail aktifse atlanır (jail kendi rollerini yönetir).
- Rol verilemeyen durumlar (yetki, hiyerarşi) sessizce loglanır, diğer roller denenir.
- Components V2 paneli: toggle, rol ekleme/çıkarma (multi-select, sayfalı), gecikme modalı, log kanal seçimi, insan/bot filtresi.

## Yaklaşımlar

1. **Panel tabanlı yönetim** (seçilen): Tüm diğer Lexnay sistemleriyle tutarlı, aynı Components V2 pattern.
2. Slash command argümanları: Tek seferlik hızlı ama kısıtlı, rollerin yönetimi zorlaşır.

## Kapsam

- SQLite şeması ve servis (`autoRoleService.ts`).
- `guildMemberAdd` event entegrasyonu.
- Components V2 yönetim paneli (`autoRolePanel.ts`) ve `otorol` komutu.
- Log desteği: her rol verme/başarısızlık kaydı.
- Testler: servis katmanı (veritabanı, rol verme, filtreler) ve panel etkileşimleri.

## Sınırlar

- Giriş doğrulama (verification gate) veya CAPTCHA sistemi değil.
- Mevcut üyelere toplu rol verme yapmaz; yalnızca yeni katılanlara.
- Gecikme süresinde ayrılan üye için işlem iptal edilir.
