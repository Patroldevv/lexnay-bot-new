Discord.js v14, TypeScript ve SQLite (Drizzle ORM + Node yerlesik `node:sqlite`) kullanarak "Lexnay" adinda; tamamen PUBLIC (her sunucunun ayarlari `guild_id` bazli bagimsiz), Sharding altyapisina sahip ve asiri agresif RAM optimizasyonuna sahip bir Discord Botu yazilacak.

## Arayuz Standardi

- Botun gonderecegi tum mesajlar, paneller, bildirimler, menuler ve butonlar Discord Components V2 mimarisi ile tasarlanacak.
- Klasik Embed kullanilmayacak.

## Yonetim ve Config / Env Ayrimi

- `.env`: `DISCORD_TOKEN` ve harici API anahtarlari gibi gizli degerleri icerir. SQLite dosya yolu gerekirse `SQLITE_PATH` ile degistirilir.
- `src/config.ts`: `OWNER_IDS`, `CLIENT_ID`, varsayilan tema ve genel bot parametrelerini icerir.
- Bot sahibi veritabani uzerindeki sunucu verilerini, global istatistikleri ve bot ayarlarini kontrol edebilir.

## Ilerleme Protokolu

- Her sisteme gecmeden once onay alinacak.
- Her modul oncesinde Slash komut mu Prefix/Mesaj komut mu olacagi sorulacak.
- Bir sistem yuzde yuz bitmeden sonraki sisteme gecilmeyecek.
- Komut klasorleri durum gostergesiyle adlandirilacak:
  - Baslanmamis: `Sistem -`
  - Yapimda: `Sistem +`
  - Tamamlanmis: `Sistem`

## RAM ve Performans Ilkeleri

- Message cache sifir tutulacak.
- Pasif cache verileri agresif sweeper ayarlariyla temizlenecek.
- Presence intent kapali tutulacak.
- State veritabanindan okunacak; RAM'de uzun sure tutulmayacak.
- Toplu islemlerde queue ve delay yapilari kullanilacak.
