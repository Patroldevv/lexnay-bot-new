# Lexnay Yapılacaklar

- [x] [SİSTEM 1] Temel Altyapı & Bot Çekirdeği
- [ ] [SİSTEM 2] Bot Sahibi Özel Sunucu Yönetim & Arama Paneli (yapımda)
- [ ] [SISTEM 3] Moderasyon Sistemleri
- [x] [SISTEM 4] Koruma Sistemleri (Tamamlandı: Link, Spam, Büyük Harf, Emoji, Mention, Webhook, Everyone, Yönetici Bildirim ve Anti-Nuke)
- [x] [SISTEM 5] HoneyPot Sistemi (Tamamlandı: AI tuzak kartı, Components V2 paneli, otomatik kanal kurulumu, ceza infazı ve testleri)
- [ ] [SISTEM 6] Kayıt Sistemi
- [ ] [SISTEM 7] Ekonomi Sistemi
- [x] [SISTEM 8] Seviye Sistemi (uygulama/test/build tamamlandı; canlı Discord kabulü açık)
- [ ] [SISTEM 9] Partnerlik Sistemi
- [ ] [SISTEM 10] Özel Oda Sistemi
- [x] [SISTEM 11] Destek (Ticket) Sistemi (Tamamlandı: Çoklu kategori, bilet içi kontroller, Discord dark mode HTML transcript, DM memnuniyet anketi, hibrit komutlar ve testleri)
- [x] [SISTEM 12] Çekiliş Sistemi (çalışıyor; detaylı şart/shard testleri takipte)
- [ ] [SISTEM 13] Sunucu Yedekleme Sistemi
- [ ] [SISTEM 14] Sosyal Medya Bildirimleri
- [x] [SISTEM 15] Oto-Cevap Sistemi (Tamamlandı: Components V2 yönetim paneli, modal formlar, 4 eşleşme türü, değişkenler, cooldown, testleri ve build)
- [ ] [SISTEM 16] Yardımcı & Diğer Modüller
- [ ] [SISTEM 17] Normal Log Sistemi
- [ ] [SISTEM 18] Global Log Sistemi
- [ ] [SISTEM 19] Neden Sistemi

## SİSTEM 1 Alt İşleri

- [x] TypeScript proje iskeleti
- [x] Discord.js v14 client temeli
- [x] Sharding giriş noktası
- [x] `.env` ve `src/config.ts` ayrımı
- [x] Drizzle ORM ve SQLite bağlantı temeli
- [x] Commands/events/loaders/utils klasörleri
- [x] Slash tabanlı `/yardım` komutu
- [x] Components V2 panelli `/ping` komutu
- [x] Components V2 panelli prefix `ping` komutu
- [x] Prefix ayarı: `!`
- [x] Prefix tabanlı `!yardım` komutu
- [x] Slash/prefix bağımsız hibrit komut altyapısı
- [x] Config üzerinden bot oynuyor/durum ayarı
- [x] 4 metinli, aç/kapatılabilir, 30 saniyelik presence rotasyonu
- [x] `src/config.ts` içinde `clientId` alanı
- [x] `src/config.ts` içinde `ownerIds` alanı
- [x] Gerçek bot Client ID değeri girilecek
- [x] Gerçek bot sahibi ID değeri girilecek
- [x] TypeScript derleme kontrolü

## SİSTEM 2 Alt İşleri

- [x] Owner-only `/sunucular` slash komutu
- [x] Owner-only prefix `sunucular` komutu
- [x] Sunucu adı/ID arama
- [x] Üye sayısına göre azalan/artan sıralama
- [x] İsme göre A-Z sıralama
- [x] Sayfa başı 5 sunucu listeleme
- [x] Components V2 panel
- [x] Sayfalama butonları
- [x] Panelden anlık davet linki oluşturma
- [x] Panelden botu sunucudan çıkarma
- [ ] Canlı Discord buton testi

## SİSTEM 3 Moderasyon Sistemi Kapsamlı Plan

(Durum notu:
- Çekiliş sistemi temel ve canlı akışta çalıştığı için sıradaki ana geliştirme moderasyon sistemidir.
- Moderasyon sistemi guild bazlı çalışacak; her sunucunun ceza ayarları, log kanalları, yetkili rolleri ve ceza geçmişi SQLite üzerinde tutulacak.
- Komutlar slash ve prefix destekli hazırlanacak; yönetim panellerinde mümkün olan yerlerde Components V2 kullanılacak.
- Yetki kontrolleri Discord izinleri, rol hiyerarşisi, bot rol hiyerarşisi ve bot sahibi bypass kurallarıyla güvenli hale getirilecek.)

### Genel Hedef

- [ ] Moderasyon sistemi sunucu bazlı ayarlanabilir olacak.
- [ ] Ceza işlemleri tek tek komutlarla ve merkezi moderasyon paneliyle yönetilecek.
- [ ] Tüm cezalar kalıcı sicile yazılacak.
- [ ] Her ceza için benzersiz ceza ID oluşturulacak.
- [x] Ceza ID sunucu bazlı tutulacak; ayrıca Lexnay geneli `Global ID` ayrı sayaç olarak kaydedilecek.
- [ ] Yetkili, hedef kullanıcı, sebep, süre, kanal, mesaj ve zaman bilgisi kaydedilecek.
- [ ] Ceza logları ayarlanan moderasyon log kanalına gönderilecek.
- [ ] Bot yeniden başlatılsa bile süreli cezalar kaldığı yerden devam edecek.
- [ ] Shard uyumlu olacak; süreli ceza bitirme ve log akışları çift işlem üretmeyecek.
- [ ] Gereksiz RAM state tutulmayacak; aktif süreli cezalar DB üzerinden kontrol edilecek.
- [ ] Neden sistemi moderasyon sicili, audit log ve sunucu ayrılma kayıtlarıyla bağlantılı çalışacak.

### Yetki ve Güvenlik Mantığı

- [x] Komutları kullanacak roller `/yetkili-ayarla` panelinden ayarlanabilecek.
- [ ] Discord native izinleri desteklenecek: `Administrator`, `ManageGuild`, `ManageMessages`, `ModerateMembers`, `KickMembers`, `BanMembers`.
- [ ] Sunucu sahibi her zaman yetkili sayılacak.
- [ ] Bot sahibi global bypass kullanabilecek.
- [ ] Yetkili kullanıcı kendi üstündeki veya eşit roldeki kullanıcıya işlem yapamayacak.
- [ ] Bot kendi rolünün üstündeki veya eşit roldeki kullanıcıya işlem yapamayacak.
- [ ] Bot kendisine, sunucu sahibine ve ownerlara ceza uygulamayacak.
- [ ] Yetkisiz denemeler ephemeral hata paneliyle bildirilecek.
- [ ] Kritik işlemler için onay paneli kullanılacak: toplu mesaj silme, toplu ban, toplu ceza kaldırma ve sicil temizleme.

### Moderasyon Paneli

- [ ] Prefix komutu: `{prefix}mod`
- [ ] Slash komutu: `/mod`
- [ ] Ana panel Components V2 olacak.
- [ ] Ana panelde moderasyon log kanalı, yetkili rol sayısı, aktif timeout/mute sayısı, son 24 saat ceza sayısı ve otomod durumu gösterilecek.
- [ ] Panel seçenekleri: Ceza işlemleri, Sicil sorgula, Aktif cezalar, Moderasyon ayarları, Otomod ayarları, Log ayarları.
- [ ] Paneli açan kullanıcıya kilitlenecek.
- [ ] Panel yenileme butonu olacak.

### Temel Ceza Komutları

- [x] Sıradaki moderasyon önceliği 1: `/warn` ve prefix `warn`; kategori/sebep seçimi, DM bildirimi, aktif uyarı sayacı ve ceza sicil kaydı kod tarafında tamamlandı.
- [x] Sıradaki moderasyon önceliği 2: `/unwarn` ve prefix `unwarn`; ceza ID veya kullanıcı ile uyarı pasife alma, yetkili/log/sicil kaydı kod tarafında tamamlandı.
- [x] Sıradaki moderasyon önceliği 3: `/mod-sicil` ve prefix `sicil`; kullanıcı ceza geçmişini Components V2 ile sayfalı gösterme kod tarafında tamamlandı.
- [x] Sıradaki moderasyon önceliği 4: `/ceza-bilgi` ve prefix `ceza`; tek ceza kaydını detaylı gösterme, Global ID/Ceza ID/işlem geçmişi kod tarafında tamamlandı.
- [x] Sıradaki moderasyon önceliği 5: seçmeli ceza kategorileri ve ceza katlanma sistemi; warn/sicil tamamlandıktan sonra tüm ceza komutlarına bağlandı. (Geliştirildi: 11 kategori, 3 şablon [standart, katı, hafif], 10dk spam timeout'u, detay kartı, autocomplete ve servis entegrasyonları tamamlandı.)
- [ ] Moderasyon kalite işi: mevcut ban/unban/kick/timeout/mute/clear/lock/nick/tempban/jail komutlarının canlı Discord test matrisi ve edge-case notları.
- [x] `/sunucu-saglik` ve prefix `saglik/sağlık/health`: son 24 saat sağlık paneli, koruma/ceza/üye/karantina özeti, yoğun kanal/kullanıcı ve ayar durumu.
- [x] `/ban` ve prefix `ban`: kullanıcı seçimi veya ID ile banlama, opsiyonel süre, sebep, mesaj silme ayarı, onay paneli ve ceza sicili.
- [x] `/unban` ve prefix `unban`: kullanıcı seçimi veya ID ile ban kaldırma, sebep kaydı, onay paneli ve ceza sicili.
- [x] `/kick` ve prefix `kick`: kullanıcı seçimi veya ID ile kullanıcı atma, sebep kaydı, onay paneli ve ceza sicili.
- [x] `/timeout` ve prefix `timeout`: Discord native timeout, esnek süre parser desteği (`10dk`, `1 saat`, `2 gün 5 saat`), Discord süre sınırı kontrolü, onay paneli ve ceza sicili.
- [x] `/untimeout` ve prefix `untimeout`: timeout kaldırma, sebep kaydı, onay paneli ve ceza sicili.
- [x] `/mute` ve prefix `mute`: rol tabanlı mute, mute rolü seçimi, süreli/süresiz mute.
- [x] `/unmute` ve prefix `unmute`: rol mute kaldırma.
- [x] `/warn` ve prefix `warn`: kullanıcı uyarma, sebep kaydı, aktif uyarı sayısı takibi ve ceza siciline kaydetme.
- [x] `/unwarn` ve prefix `unwarn`: ceza ID veya kullanıcı mention/ID ile uyarı pasife alma (`status: revoked`), log ve sicil kaydı.
- [x] `/clear` ve prefix `clear`: mesaj silme, kullanıcı filtresi, bot mesajı filtresi, link/içerik filtresi, 14 gün sınırı bildirimi ve ceza sicili.
- [x] `/slowmode` ve prefix `slowmode`: kanal yavaş mod ayarlama/kapatma, sebep kaydı ve ceza sicili.
- [x] `/lock` ve prefix `lock`: kanal yazma kilidi, sebep kaydı ve ceza sicili.
- [x] `/unlock` ve prefix `unlock`: kanal kilidini kaldırma, sebep kaydı ve ceza sicili.
- [x] `/nick` ve prefix `nick`: kullanıcı takma adı değiştirme, kendinde `Takma Ad Değiştir`, başkasında `Takma Adları Yönet`/moderasyon rolü ve rol hiyerarşisi kontrolü.
- [x] `/tempban` ve prefix `tempban`: süreli ban, sebep, mesaj silme ayarı, onay paneli, sicil kaydı ve süre bitince otomatik unban.
- [x] `/mod-sicil` ve prefix `sicil`: kullanıcının ceza geçmişini Components V2 ile sayfalı görüntüleme, filtreleme ve ceza ID kopyalama.
- [x] `/ceza-bilgi` ve prefix `ceza`: tek ceza kaydının detayını görüntüleme, Global ID ve sunucu Ceza ID desteği, Components V2, işlem geçmişi logları ve tek tıkla hedef sicilini açma.

### Neden Sistemi

- [x] `/neden` yardım paneli: tüm neden komutlarını listeler, tamamlanmayanların yanında `(yakında)` gösterir.
- [x] `/neden komut:Neden yasaklandım` ve prefix `neden yasaklandım`: kullanıcının botun görebildiği sunucularda neden yasaklandığını sebepleriyle listeler veya belirli sunucu ID için kontrol yapar.
- [x] `/sunucular-yasaklandığım`: eski liste akışı; Neden Sistemi içine dahil edildi.
- [x] `/neden-aramızda-değil` ve prefix `nedenaramızdadeğil`: üyenin sunucudan ayrılma sebebini gösterir.
- [x] Ayrılma sebebi türleri ayrılacak: kendi ayrıldı, atıldı, yasaklandı, bilinmiyor.
- [x] Kick/ban işlemleri moderation sicili ve Discord audit log ile eşleştirilecek.
- [ ] `/neden-ceza-yedim` ve prefix `nedencezayedim`: kullanıcının katıldığı tarihten itibaren timeout dahil yediği cezaları listeler.
- [ ] Ceza listesinde sunucu ID, ceza türü, yetkili, tarih, süre ve sebep bilgileri gösterilecek.
- [x] Neden panelleri sayfalı olacak ve mümkün olan yerlerde Components V2 kullanılacak.
- [x] Kullanıcı kendisini sorguluyorsa özel cevapla görebilecek; başka birini sorguluyorsa moderasyon yetkisi gerekecek.

### Gelişmiş Ceza Akışları

- [x] Geçici ban sistemi: `/tempban`, süre bitince otomatik unban, bot kapalıyken dolan tüm cezaları açılışta batch halinde toparlama.
- [x] Jail sistemi: `/jail`, `/unjail`, `/jail-ayar` ve prefix karşılıkları; yetkili/üye/jail rolü seçimi, otomatik özel kategori/kanal kurulumu, süreli/süresiz ceza, sicil, log ve rol iadesi.
- [x] Jail güvenliği: sunucu bazlı işlem kilidi, panel sahibi/mesaj/revizyon/yetki kontrolü, kişisel kanal izinlerinin yedeği, metin/ses izolasyonu, aktif cezalarda yetkili listesi güncelleme, süre bitimi/restart/yeniden katılım toparlama.
- [x] Jail panel ve kurulum kalitesi: Components V2 kompakt panel, 3 x 25 rol/kanal sayfalaması, eksik üye/yetkili rolü uyarısı, normal rol/bot hiyerarşisi kontrolü ve onaylı sıfırlama.
- [x] Jail yeni hesap karantinası: varsayılan 30 gün, 1-365 gün ayarı, kalıcı katılım kuyruğu, bot kapalıyken katılım taraması, mevcut unjail ile kaldırma ve yeniden katılımda kalıcı yetkili onayı.
- [ ] Karantina canlı kabulü: yeni hesabın gerçek katılımı, rolü olmayan üyenin rol iadesi/erişimi, bot kapalıyken katılım, eşzamanlı katılım ve unjail sonrası tekrar giriş.
- [ ] Jail canlı kabul testi: test sunucusunda slash deploy, masaüstü/mobil panel, 200+ rol/kanal sayfalaması ve dropdown seçimleri, otomatik kurulum, gerçek kanal/kişisel izinler, ses koparma, yeniden katılım, bot kapalıyken süre dolması ve rol iadesi. Otomatik testler geçici SQLite ve Discord taklitleri kullanıyor.
- [x] Süreli rol sistemi: süreli rol verme, süre güncelleme, erken geri alma, süre dolumu ve restart sonrası DB'den toparlama. V2 panel ve hibrit komut eklendi; son yerel denetim tamamlandı (15 + 14 regresyon). Hedef etiket/ID ile alınır; üye dropdown’ı yoktur. Geçici rol alma/sonradan iade bu kapsamda değil; canlı kabul ayrıca açık.
- [ ] Toplu rol sistemi: seçilen role, tüm üyelere, botlara veya filtrelenen üyelere toplu rol verme/alma; rate-limit kuyruğu ve onay paneliyle çalışacak.
- [ ] Kara liste sistemi: sunucu içi blacklist, sebep kaydı ve blacklist kaldırma.
- [ ] Ceza puanı sistemi: warn, mute, timeout, kick ve ban için puan karşılıkları.
- [ ] Tekrarlı ihlal otomasyonu: 3 uyarı timeout, 5 uyarı mute/jail, 8 uyarı ban önerisi veya otomatik ban.
- [ ] Otomatik ceza eşikleri panelden değiştirilecek.
- [x] Seçmeli ceza sebebi/kategori sistemi: sunucu sahibi panelden ceza kategorileri oluşturabilecek; örnek `Reklam`, `Spam ve Flood`, `NSFW İçerikleri`, `Ayrımcılık`.
- [x] Ceza komutu sebep yazılmadan kullanılırsa yetkiliye Components V2 seçim paneli açılacak; seçilen kategori ceza sebebi olarak kaydedilecek.
- [x] Her kategori için sunucu sahibi özel ceza zinciri belirleyebilecek; örnek `1. ihlal warn`, `2. ihlal 10dk mute`, `3. ihlal 1 saat timeout`, `4. ihlal ban`.
- [x] Aynı kategori/sebep tekrarlandıkça ceza otomatik katlanacak; hesaplama kullanıcı + sunucu + kategori bazlı yapılacak.
- [x] Ceza katlanma sistemi warn, mute, timeout, kick, ban ve ileride jail/tempban akışlarına bağlanacak.
- [x] Ceza kategori panelinde kategori ekleme/silme, sıra değiştirme, ceza zinciri düzenleme, süre ayarı ve aktif/pasif kontrolü olacak.
- [x] Kategori seçimi ve otomatik katlanan ceza sonucu moderation siciline kategori ID, kategori adı, ihlal sayısı ve uygulanan eşik olarak kaydedilecek.
- [x] Manuel sebep girilirse kategori zorunlu olmayacak; ayardan `kategori seçimi zorunlu` yapılabilirse her cezada kategori seçimi istenecek.

### Otomoderasyon

- [ ] Küfür filtresi: aç/kapat, kelime listesi ekleme/silme, bypass rol/kanal ayarı.
- [ ] Link reklam filtresi: tüm linkleri engelleme, Discord invite engelleme, domain whitelist.
- [ ] Spam filtresi: kısa sürede mesaj sayısı, tekrar eden mesaj, caps lock oranı, emoji/mention spam.
- [ ] Mention spam koruması: maksimum kullanıcı mention ve rol mention sayısı.
- [ ] Flood koruması: kanal bazlı sayaç, kullanıcı bazlı sayaç, uyarı/timeout/mute aksiyonu.
- [ ] Yeni hesap koruması: minimum hesap yaşı ve yeni hesaplara otomatik işlem.
- [ ] Otomod aksiyonları: mesaj sil, uyar, timeout at, mute at, logla.
- [ ] Otomod logları ayrı kanal veya moderasyon log kanalına gönderilecek.
- [x] Sunucu Sağlık Paneli: koruma ihlalleri, yeni üye ve karantina olayları için kalıcı `guild_health_events` sayaçları; moderasyon sayıları mevcut sicilden okunur.
- [ ] Sunucu Sağlık Paneli canlı kabulü: gerçek koruma ihlali, üye girişi, karantina, mobil görünüm ve yoğun trafik altında sayaçların doğru arttığı test edilecek.

### Log Sistemi

- [ ] Moderasyon log kanalı panelden ayarlanacak.
- [x] Bot sahibi global moderasyon log forumu `/sahip log` panelinden ayarlanacak.
- [x] Global moderasyon logları forum içinde işlem türüne göre ayrı gönderilere yazılacak.
- [ ] Log türleri ayrı ayrı aç/kapat yapılabilecek: ban/unban, kick, timeout/untimeout, mute/unmute, warn/unwarn, clear, lock/unlock, nick değişimi ve otomod işlemleri.
- [ ] Log mesajında Global ID, Ceza ID, işlem türü, yetkili, hedef kullanıcı, sebep, süre, kanal ve tarih gösterilecek.
- [ ] Log mesajında hızlı butonlar olacak: Ceza ID kopyala, Kullanıcı ID kopyala, Sicili görüntüle, Cezayı geri al.

### DM Bildirimleri

**Tamamlandı — kaynak ve yerel test denetimi: 8 Kasım 2026.** `/ceza-dm` / prefix `ceza-dm`: V2 ayar paneli, ceza panellerinden özel kısayol, şablon/önizleme/kendine test, kalıcı teslimat kaydı ve mevcut Moderasyon kanalına hata logu. Denetimde yeni hata bulunmadı; 9 ilgili test dosyasında 116 senaryo başarılı. Canlı Discord kabulü ve slash deploy açık.

- [x] Ceza alan kullanıcıya DM gönderme ayarı olacak.
- [x] DM mesajı sunucu bazlı özelleştirilebilecek.
- [x] DM gönderilemezse logda belirtilecek.
- [x] Ban/kick gibi işlemden önce DM gönderilecek.
- [x] Timeout/mute/warn sonrası DM gönderilecek.

### Veritabanı Planı

- [ ] `moderation_settings`: `guild_id`, `manager_role_ids_json`, `log_channel_id`, `mute_role_id`, `jail_role_id`, `dm_enabled`, `require_reason`, `automod_json`, `punishment_thresholds_json`.
  - [x] `guild_id`, `manager_role_ids`, `updated_at` temel moderasyon yetkili rol kaydı eklendi.
  - [x] `mute_mode`, `mute_role_id`, `mute_base_role_id` mute ayar kayıtları eklendi.
- [x] `moderation_cases`: `id`, `guild_id`, `case_number`, `global_case_number`, `type`, `target_id`, `moderator_id`, `reason`, `duration_ms`, `status`, `created_at`, `expires_at`, `revoked_at`, `revoked_by`, `metadata_json`.
- [x] `moderation_case_logs`: `id`, `case_id`, `guild_id`, `action`, `actor_id`, `data_json`, `created_at`.
- [x] `member_leave_logs`: `id`, `guild_id`, `user_id`, `user_tag`, `user_avatar_url`, `reason_type`, `reason`, `moderator_id`, `case_id`, `case_number`, `audit_entry_id`, `has_audit_permission`, `joined_at`, `left_at`, `metadata_json`.
- [ ] `automod_events`: `id`, `guild_id`, `user_id`, `channel_id`, `rule_type`, `message_id`, `action`, `created_at`.

### Zamanlayıcı ve Dayanıklılık

- [x] Bot açılışında aktif süreli ban cezaları DB'den kontrol edilecek.
- [ ] 30 saniyelik moderasyon scheduler eklenecek.
- [x] 30 saniyelik temel moderasyon scheduler eklendi.
- [ ] Süresi dolan timeout/mute/jail/tempban cezaları otomatik kaldırılacak.
  - [x] Süreli ban süresi dolunca otomatik unban akışı eklendi.
  - [x] Süreli role mute kayıtları süresi dolunca 30 saniyelik scheduler ile otomatik kaldırılacak.
  - [x] Süreli jail kayıtları süresi dolunca jail rolünü indirip uygun eski rolleri iade edecek.
- [ ] Bot kapalıyken süresi dolan cezalar açılışta toparlanacak.
  - [x] Süresi dolmuş `ban/tempban` kayıtları açılışta 100'lük batch döngüsüyle tamamı bitene kadar kontrol edilecek.
  - [x] Süresi dolmuş `jail` kayıtları açılışta ve 30 saniyelik kontrolde `releasing` durumuna alınacak; üye yoksa iade dönüşe kadar beklenecek.
  - [x] Moderasyon sweep'i üst üste binmeyecek şekilde runtime kilidine alınacak.
- [ ] Aynı cezayı iki shardın aynı anda bitirmemesi için status geçişi DB üzerinden kilitlenecek.
- [ ] Discord API hataları loglanacak ve kullanıcıya anlaşılır hata dönecek.
- [ ] Rate-limit riskli işlemler küçük kuyrukla yapılacak.

### UI ve Kullanıcı Deneyimi

- [ ] Tüm panel metinleri Türkçe olacak.
- [ ] Başarılı/hatalı işlemler ephemeral Components V2 paneliyle dönecek.
- [ ] Ceza komutları işlem sonucu public veya ephemeral ayarına göre cevap verecek.
- [ ] Sayfalı sicil görünümü olacak.
- [ ] Aktif cezalar listesi sayfalı olacak.
- [ ] Butonlar sadece işlemi yapan yetkiliye veya gerekli yetkiye sahip kişilere açık olacak.
- [ ] Kritik işlemlerde `Onayla` / `Vazgeç` butonları kullanılacak.
- [ ] Yetki hatalarında hangi izin veya rolün eksik olduğu yazacak.
  - [x] Jail panelinde sahiplik/revizyon kilidi, işlem sırasında kontrolleri kaldırma, eksik kurulum alanı ve rol hiyerarşisi uyarıları eklendi.

### Test ve Tamamlanma Kriterleri

- [ ] `npm run typecheck` başarılı olacak.
- [ ] `npm run build` başarılı olacak.
- [x] Slash komut deploy kontrolü yapılacak.
- [ ] Ban/unban canlı Discord üzerinde test edilecek.
- [ ] Kick canlı Discord üzerinde test edilecek.
- [ ] Timeout/untimeout canlı Discord üzerinde test edilecek.
- [ ] Neden yasaklandım paneli canlı Discord üzerinde test edilecek.
- [ ] Neden aramızda değil paneli kick/ban/kendi ayrılma senaryolarıyla test edilecek.
- [ ] Neden ceza yedim paneli timeout dahil ceza geçmişiyle test edilecek.
- [ ] Mute/unmute canlı Discord üzerinde test edilecek.
  - [x] Kod tarafı, ayar paneli, rol mute, süreli/süresiz akış ve scheduler derleme kontrolünden geçti.
  - [x] Çok rollü sunucular için sayfa başına 75 rol gösteren dropdown sistemi kod tarafında eklendi.
  - [x] Mute ayar panelinde duplicate `custom_id` hatası düzeltilip build/typecheck kontrol edildi.
  - [ ] Canlı Discord üzerinde başka kullanıcıyla panel buton kilidi test edilecek.
  - [ ] Canlı Discord üzerinde 100+ rol bulunan sunucuda sayfalı dropdown akışı test edilecek.
- [ ] Warn/unwarn ve sicil canlı Discord üzerinde test edilecek.
- [ ] Süreli rol canlı Discord üzerinde süre dolumu ve restart senaryosuyla test edilecek.
- [ ] Toplu rol canlı Discord üzerinde rate-limit kuyruğu ve yetki kontrolüyle test edilecek.
- [ ] Clear komutu 14 gün sınırıyla test edilecek.
- [ ] Lock/unlock komutları kanal izinleriyle test edilecek.
- [ ] Nick komutu canlı Discord üzerinde kendi nicki, başkasının nicki, yetkisiz kullanıcı ve rol hiyerarşisi senaryolarıyla test edilecek.
- [ ] Tempban komutu canlı Discord üzerinde süre dolumu, bot restart sonrası toparlama, zaten banlı kullanıcı ve manuel unban senaryolarıyla test edilecek.
- [ ] Otomod küfür/link/spam kuralları test edilecek.
- [ ] Süreli ceza bot restart sonrası kaldığı yerden devam edecek.
- [ ] Shardlı çalışmada aynı süreli ceza çift kez kaldırılmayacak.
- [ ] Log mesajları doğru kanala ve doğru bilgilerle düşecek.
- [ ] DM kapalı kullanıcıda işlem hata vermeden loglanacak.

## SİSTEM 4 Koruma Sistemleri

- [x] `/koruma` slash komutu ve prefix `koruma` genel paneli eklendi.
- [x] Koruma genel durum paneli klasik embed ve select menü ile hazırlandı.
- [x] Panel seçenekleri eklendi: Link Engel, Spam Engel, Büyük Harf, Emoji Spam, Mention Spam, Webhook Engel, @everyone/@here Engel, Anti-Nuke, Yönetici Bildirim ve Log Kanalı.
- [x] Dropdown seçimleri paneli açan kullanıcıya kilitlendi.
- [x] Koruma genel paneli gerçek çalışan Link Engel ve Mention Spam durumlarını gösterecek şekilde güncellendi.
- [x] Koruma panelini açma ve panel buton/modal kullanımı bot owner, sunucu sahibi, admin veya `Sunucuyu Yönet` yetkisiyle sınırlandırıldı.
- [x] Link engel sistemi aktif edildi.
- [x] Link Engel modları eklendi: `all` tüm linkleri, `discord` Discord davet/linklerini engeller.
- [x] Link Engel aksiyonları eklendi: `delete`, `warn`, `timeout`.
- [x] Spam engel sistemi aktif edildi.
- [x] Spam Engel ayarları eklendi: mesaj limiti, zaman penceresi, aynı mesaj tekrar limiti, `delete`/`warn`/`timeout` aksiyonları ve timeout süresi.
- [x] Büyük harf engel sistemi aktif edildi.
- [x] Büyük Harf ayarları eklendi: büyük harf oranı, minimum harf sayısı, `delete`/`warn`/`timeout` aksiyonları ve timeout süresi.
- [x] Emoji Spam motoru ve panel ayarları eklendi: mesaj başına limit, kullanıcı/kanal bazlı toplam limit ve zaman aralığı, silme/uyarı/timeout.
- [x] Unicode/birleşik/hareketli özel emoji sayımı, edit/tekrar kontrolü, yetki ve eski panel güvenliği, eski SQLite şemasından geçiş ve eşzamanlı shard açılışı test edildi.
- [x] Mention spam engel sistemi aktif edildi.
- [x] Mention Spam ayarları eklendi: mention limiti, `delete`/`warn`/`timeout` aksiyonları ve timeout süresi.
- [x] Webhook engel sistemi aktif edildi.
- [x] Webhook Engel ayarları eklendi: `strict`/`suspicious` modları, `delete`/`warn`/`timeout` aksiyonları, timeout süresi ve yeni webhook zaman penceresi.
- [x] @everyone/@here engel sistemi aktif edildi.
- [x] @everyone/@here Engel webhook mesajlarını da kapsayacak şekilde ayarlandı; webhook üzerinden toplu bildirim atılırsa mesaj ve webhook temizlenebilir.
- [x] Link, Spam, Büyük Harf, Emoji, Mention ve @everyone/@here için bağımsız muaf rol listeleri; aranabilir rol ekleme, 25'li kaldırma sayfaları, sistem başına 100 rol ve onaylı temizleme.
- [x] Muaf rollerin SQLite kalıcılığı, güncel üye rolü, değişen yetki/eski seçim, 220 rollü sunucu, silinen/yeniden adlandırılan roller ve muaf olaydan yönetici DM'si üretilmemesi test edildi. Webhooklar ve manuel müdahaleler bu muafiyetten etkilenmez.
- [ ] Muaf rol ekleme/kaldırma ve büyük rol listelerinde arama/sayfalama görünümünü canlı Discord masaüstü/mobil istemcilerinde doğrula.
- [x] Anti-Nuke & Sunucu Baskını Koruması tamamlandı (`l!koruma` paneli, `/antinuke`, `l!antinuke`).
- [x] Anti-Nuke kapsamı: rol/kanal silme, rol/kanal oluşturma spamı, toplu ban/kick, tehlikeli yönetici yetkisi verme, webhook saldırısı, yetkisiz bot ekleme ve sunucu ayarı değişiklikleri.
- [x] Anti-Nuke ayarları: güvenli liste (whitelist kullanıcılar/roller), olay başına limit, kayan zaman penceresi (sliding window), uygulanacak ceza (Rolleri Al/Jail/Ban/Kick), geri alma (yetkisiz botu banla / yetkileri çek), yönetici DM alarmları ve log kanalı.
- [x] Anti-Nuke güvenliği: sunucu sahibi politikası (tam muaf), bot rol hiyerarşisi kontrolü, audit log eşleştirmesi, aynı olaya çift ceza engelleme ve acil durum yönetici bildirimleri.
- [x] Yönetici bildirim sistemi: sunucu sahibi/admin DM'leri, kalıcı olay gruplama, bildirim aralığı ve Test DM, teslim durumu.
- [x] DM'den onaylı timeout ve webhook silme: güncel yetki/rol sırası, alıcı/mesaj/olay bağlama, revizyon, tekil işlem kaydı, shard yönlendirmesi ve restart kontrolü.
- [ ] Yönetici bildirimlerini canlı Discord'da DM kapalı alıcı, farklı shard, timeout hiyerarşisi ve gerçek webhook ile doğrula.
- [x] Koruma log kanalı panelden ayarlanacak.
- [x] Koruma ayarları SQLite üzerinde guild bazlı saklanacak.
- [x] Koruma olayları normal sunucu log sistemine bağlandı.
- [x] Yedi koruma için ortak panel akışı: Türkçe mod/işlem menüleri, sayısal süre/limit formu, gerçek yardım, yenileme, hazır olmayan sistemlerde Yakında durumu.
- [x] Panel oturumu mesaj/sunucu/kullanıcıya bağlandı; taze yetki, eski revizyon, eşzamanlı işlem ve eski formun farklı panel ayarlarını ezmesi engellendi.
- [x] Mesaj düzenleme atlatması, kesintisiz spam, boş metinli mesaj sayımı, URL alan adı doğrulaması, caps eşiği ve birden fazla ihlalin ortak işlemleri düzeltildi.
- [x] Webhook kanal izinleri/thread desteği, doğru hedefe audit eşleştirmesi, uygulama/follower ayrımı, başarılı/başarısız silme bildirimi ve uyarı yoğunluğu kontrolü test edildi.
- [x] Emoji sayımı için 7, koruma için 55, log/kurulum için 41 ve yönetici bildirimi için 23 test başarılı (toplam 126); SQLite restart kalıcılığı test edildi.
- [ ] Anti-Nuke harici koruma sistemleri için canlı Discord kabul testi yapılacak: masaüstü panel görünümü, mobil panel görünümü, gerçek rol muafiyeti, webhook silme, @everyone webhook mesajı, yönetici DM ve DM'den müdahale.
- [ ] Canlı testte koruma ayarlarının bot restart sonrası sıfırlanmadığı; muaf roller, log kanalı, yönetici bildirim aralığı ve sistem aktifliklerinin SQLite'tan korunduğu doğrulanacak.
- [ ] Koruma olaylarının owner global log sistemine bağlantısı genişletilecek.
- [ ] Canlı Discord üzerinde `!koruma` paneli, Link Engel, Spam Engel, Büyük Harf, Emoji Spam, Mention Spam, Webhook Engel ve @everyone/@here Engel akışı test edilecek.

## SİSTEM 17 Normal Log Sistemi

- [x] Sunucu bazlı normal log kanalı koruma paneli ve `log-ayar` komutundan ayarlanıyor.
- [x] Moderasyon işlemleri normal log kanalına sunucu içi `Ceza ID` ile düşüyor.
- [x] Çekiliş işlemleri normal log kanalına okunur olay özetiyle düşüyor.
- [x] 11 log türü ayrı ayrı açılıp kapatılabilir ve türe özel kanal atanabilir.
- [x] Kanal seçiminde dört dropdown / 100 kanal ve sayfalama var; menüler aynı mesajı düzenliyor.
- [x] Panel sahipliği, güncel yetki, eski etkileşim, eşzamanlı işlem ve kanal izinleri kontrol ediliyor.
- [x] Mesaj silme/düzenleme/toplu silme, ses giriş/çıkış/taşıma/durum, üye giriş/çıkış/güncelleme, kanal/konu/rol/sunucu değişimleri bağlandı.
- [x] Mesaj içeriği, yazar ve ek bağlantıları SQLite arşivinde saklanıyor; restart sonrası kayıtlar okunabiliyor.
- [x] Açılışta/ilk kurulumda ve `Geçmişi Tara` ile kanal/aktif konu başına son 100 mevcut mesaj taranıyor.
- [x] 30 gün saklama, sunucu başına 20.000 / toplam 100.000 mesaj temizliği, sınırlı gönderim kuyruğu ve yoğunluk bildirimi eklendi.
- [x] Normal log gönderiminde ve arşiv sorgusunda guild sınırı doğrulanıyor; mention bildirimleri kapalı.
- [x] Gerçek denetim kaydındaki yetkili ayrı gösteriliyor; silinen tekil mesaja tahmini silen kişi atanmıyor.
- [x] Kaçırılan/geciken silme denetim eventleri REST ile kontrol ediliyor; aynı audit ID'sindeki sayaç artışı ve event/REST çift kayıt engeli test edildi.
- [x] Otomatik log kurulumu: en altta kategori, 11 özel kanal, kapalı varsayılan erişim, önizleme/onay, kalıcı adım kaydı, tekrar kurulumda eksik tamamlama ve işlem sırasında panel kilidi.
- [ ] Otomatik kurulumu canlı Discord'da doğrula: kategori sırası, özel erişim, eksik kanal onarımı ve API kesintisi sonrası yeniden deneme.
- [ ] Yeni `/log-ayar` slash komutu Discord'a kaydedilecek; mevcut koruma menüsü ve prefix erişimi hazır.
- [ ] Canlı Discord'da tüm log türleri, mobil embed görünümü, yoğun trafik ve shard yeniden başlatma akışı doğrulanacak.

## SİSTEM 18 Global Log Sistemi

- [x] Bot sahibi `/sahip log` paneli global log ayarlarını yönetecek.
- [x] Çekiliş global logları için forum kanalı ayarı eklendi.
- [x] Moderasyon global logları için forum kanalı ayarı eklendi.
- [x] Global log forumları otomatik kurulurken çekiliş ve moderasyon için hazır forum gönderileri oluşturuluyor.
- [x] Moderasyon kayıtlarında Lexnay geneli `Global ID` tutuluyor.
- [x] Moderasyon global logları işlem türüne göre forum gönderilerine ayrılıyor.
- [x] Çekiliş global logları işlem türüne göre forum gönderilerine ayrılıyor.
- [x] Çekiliş şart işlemleri tek `Şart İşlemleri` gönderisinde toplanıyor.
- [x] Çekiliş logları ham database/data dökümü yerine okunur olay özeti olarak gönderiliyor.
- [ ] Global log ayarlarında log türü bazlı aç/kapat seçenekleri eklenecek.
- [ ] Global log forum gönderileri canlı Discord üzerinde test edilecek.
- [ ] Global log mesajlarına gerekirse ilgili mesaj/kanal linki ve hızlı kopyalama butonları genişletilecek.

## SİSTEM 19 Neden Sistemi

- [ ] Neden sistemi moderasyon altında çalışacak; komutlar kullanıcıya geçmiş işlem sebebini anlaşılır Components V2 panelleriyle gösterecek.
- [x] `Neden yasaklandım`:
  - [x] Kullanıcının botun görebildiği sunucularda yasaklı olduğu yerler listelenecek.
  - [x] Yasak sebebi moderation sicili ve mümkünse Discord ban/audit log bilgisiyle gösterilecek.
  - [x] Belirli sunucu ID sorgusunda Lexnay sunucuda değilse veya kullanıcı yasaklı değilse ayrı cevap dönecek.
  - [x] Mevcut `sunucular-yasaklandığım` akışı bu sistemin parçası olarak değerlendirilecek.
- [x] `Neden aramızda değil`:
  - [x] Üyenin sunucudan ayrılma sebebi gösterilecek.
  - [x] Sebep türleri ayrılacak: atıldı, yasaklandı, kendi ayrıldı, bilinmiyor.
  - [x] Kick/ban işlemleri moderation sicili ve audit log kayıtlarıyla eşleştirilecek.
- [ ] `Neden ceza yedim`:
  - [ ] Sunucu ID ile kullanıcının katıldığı tarihten itibaren yediği cezalar listelenecek.
  - [ ] Timeout dahil tüm ceza türleri, yetkili, tarih, süre ve sebep bilgileriyle gösterilecek.
  - [ ] Liste sayfalı olacak ve ceza kayıtları sunucu bazlı `Ceza ID`, bot geneli `Global ID` bilgisiyle gösterilecek.
- [ ] Gerekli eksik data:
  - [x] Üye ayrılma olayları için `member_leave_logs` tablosu tamamlanacak.
  - [x] Guild member leave event ile ayrılma sebebi tahmini/audit log eşleştirmesi yapılacak.
  - [ ] Neden panelleri canlı Discord üzerinde test edilecek.

## SİSTEM 12 Çekiliş Sistemi Kapsamlı Plan

(Durum notu:
- Çekiliş yetkilisi rol sistemi tamamlandı; yetkili rol ekleme, kaldırma ve listeleme paneli eklendi.
- Ana panele `Çekiliş Yetkilileri`, `Şart Şablonları` ve `Paneli Yenile` seçenekleri eklendi.
- Taslaklardan şart şablonu kaydetme, şablon uygulama ve şablon silme akışı eklendi.
- Düzenleme tarafında katılım butonu etiketi ve çekiliş bitince duyuru kanalı ayarı eklendi.
- Çekiliş oluşturma önizleme paneli ve iptal butonu tamamlandı.
- Katılımdan çıkma aynı katılım butonuna ikinci basışla çalışıyor.
- Yeni çekilişlerde seviye şartı gerçek `level_profiles` seviyesini okur; önceden oluşturulmuş çekilişler eski sayaç davranışını korur.
- Çekiliş Boost sistemi server/rol/davet/mesaj/ses kat sayılarıyla aktif edildi.
- Aktif çekilişler paneline katılımcı sayısı, katılımcıları görüntüle butonu ve sayfalama eklendi.
- Kazanan seçimi bitirme anında şart kontrolünden tekrar geçiriliyor; şartı sonradan kaybeden veya geçersizleşen katılımcılar eleniyor.
- Rate-limit güvenliği için çekiliş mesajı düzenleme ve duyuru işlemlerine küçük kuyruk/delay sistemi eklendi.
- Node yerleşik SQLite sürücüsüne geçildi; `sql.js` bellek kopyası kaynaklı çoklu shard veri tutarsızlığı riski kaldırıldı.
- Canlı Discord üzerinde tüm Components V2 buton, dropdown, modal, otomatik bitirme, shard ve yeniden çek akışları test edilecek.)

### Genel Hedef

- [x] Prefix çekiliş komutu ile Components V2 tabanlı çekiliş yönetim paneli açılacak.
- [x] Panel hangi kanalda kullanıldıysa yeni çekiliş varsayılan olarak o kanalda başlatılacak.
- [x] Klasik embed kullanılmayacak; tüm ana panel, aktif çekiliş listesi, çekiliş mesajı, düzenleme ekranı, şart ekranı, bitirme/onay ekranı ve yeniden çek ekranı Components V2 ile hazırlanacak.
- [x] Çekiliş sistemi guild bazlı public çalışacak; her sunucunun ayarları ve çekilişleri `guild_id` üzerinden bağımsız tutulacak.
- [x] RAM'de kalıcı state tutulmayacak; aktif çekilişler, katılımcılar, şartlar, boost kayıtları ve yetkili ayarları veritabanından okunup işlem sonrası serbest bırakılacak.
- [x] Taslaklar kişiye özel kaydedilecek; kullanıcı başına maksimum 3 taslak tutulacak.
- [x] Şart şablonları kişiye özel kaydedilecek, çekilişe uygulanabilecek ve silinebilecek.
- [x] Sharding uyumlu olacak; çekiliş bitirme, katılım ve yeniden çekme işlemleri shard fark etmeksizin güvenli çalışacak.

### Komutlar ve Yetki Mantığı

- [x] Prefix komutu: `{prefix}çekiliş`
- [x] Slash komutu gerekiyorsa sonraki onayda ayrıca `/çekiliş` olarak eklenecek.
- [x] Komut ilk açıldığında "Çekiliş Yönetim Paneli" gösterilecek.
- [x] Paneli açabilmek için sunucu sahibi, yönetici, `ManageGuild` yetkisi veya ayarlanmış çekiliş yetkilisi rolü gerekli olacak.
- [x] Çekiliş yetkilisi ayarı eklenecek:
  - [x] Yetkili rol ekleme
  - [x] Yetkili rol kaldırma
  - [x] Yetkili rolleri listeleme
  - [x] Yetkili olmayan kullanıcıya Components V2 hata paneli gösterme

### Ana Panel Akışı

- [x] Ana panel başlığı: `Çekiliş Yönetim Paneli`
- [x] Aktif çekiliş sayısı gösterilecek.
- [x] Panelde seçim menüsü olacak:
  - [x] `Yeni Çekiliş Başlat`
  - [x] `Aktif Çekilişleri Yönet`
  - [x] `Taslakları Yönet`
  - [x] `Şart Şablonları`
- [x] Referans görseldeki gibi alt aksiyon butonları olacak:
  - [x] Yeni çekiliş oluştur
  - [x] Aktif çekilişleri görüntüle
  - [x] Ana panele dön
- [x] Kullanılacak emojiler:
  - [x] Hediye: `<:deaktif_cekilis:1271705936616231054>`
  - [x] Reddetme: `<:reddetmek:1255465799343144992>`
  - [x] Kullanıcı: `<:kullanici:1271512462184808530>`
  - [x] Liste: `<:liste:1255470686743433246>`
  - [x] Güncelleme/Yeniden çek: `<:songuncelleme:1255594202750910464>`
  - [x] Başarılı/düşük ping yerine uygun onay: `<:aktif:1271789124604661790>`

### Yeni Çekiliş Oluşturma

- [x] "Yeni Çekiliş Başlat" seçilince modal veya adımlı Components V2 paneli açılacak.
- [x] Oluşturma alanları:
  - [x] Ödül adı
  - [x] Kazanan sayısı
  - [x] Süre
  - [x] Açıklama
  - [x] Başlatılacak kanal
  - [x] Katılım butonu etiketi
  - [x] Çekiliş bitince duyuru kanalı
- [x] Kanal seçilmezse panelin kullanıldığı kanal varsayılan alınacak.
- [x] Süre formatları desteklenecek: `10m`, `1h`, `1d`, `1w`
- [x] Oluşturma sonrası düzenleme/önizleme paneli gösterilecek:
  - [x] Ödül
  - [x] Süre
  - [x] Kazanan sayısı
  - [x] Katılım şartları
  - [x] Boost etkisi
  - [x] Başlat butonu
- [x] Başlat onayı verilmeden çekiliş mesajı gönderilmeyecek.
- [x] Taslak listesi kişiye özel çalışacak ve her taslak için işlemler dropdown/select menüsünden yapılacak.

### Çekiliş Mesajı

- [x] Çekiliş mesajı Components V2 container ile gönderilecek.
- [x] Mesaj içeriği:
  - [x] Ödül adı
  - [x] Kalan süre / bitiş zamanı
  - [x] Kazanan sayısı
  - [x] Katılımcı sayısı
  - [x] Şart özeti
  - [x] Boost oranı özeti
- [x] Katılım butonu olacak.
- [x] Aktif/önizleme çekilişte kapalı hediye kutusu, bitmiş/iptal edilmiş çekilişte açılmış hediye kutusu sağ üstte gösterilecek.
- [x] Katılımdan çıkma davranışı belirlenecek:
  - [x] Aynı butona ikinci kez basınca katılımdan çıkma
  - [x] Ayrı `Katılımı İptal Et` butonu eklenmeyecek; aynı buton toggle davranışıyla çalışacak.
- [x] Şartı sağlamayan kullanıcıya ephemeral Components V2 hata paneli gösterilecek.
- [x] Şartı sağlayan kullanıcıya ephemeral başarı paneli gösterilecek.

### Şart Sistemi

- [x] Tag alma zorunluluğu:
  - [x] Yeni Discord guild tag sistemi baz alınacak.
  - [x] Çekiliş hangi sunucuda başlatıldıysa o sunucunun guild tagı geçerli sayılacak.
  - [x] Tag şartı açılırken kullanıcıdan tag metni istenmeyecek.
  - [x] Kullanıcının `primaryGuild.identityGuildId` değeri çekiliş sunucusuyla eşleşecek.
  - [x] Kullanıcı adı/global ad içinden eski metin arama mantığı kullanılmayacak.
- [x] Davet zorunluluğu:
  - [x] Gerekli davet sayısı ayarlanacak.
  - [x] Davet verisi çekiliş başladıktan sonra minimal invite snapshot mantığıyla takip edilecek.
- [x] Mesaj zorunluluğu:
  - [x] Gerekli mesaj sayısı ayarlanacak.
  - [x] Tüm sunucu mesajları çekiliş başladıktan sonra sayılacak.
- [x] Rol zorunluluğu:
  - [x] Bir veya birden fazla rol şartı seçilecek.
  - [x] Şimdilik `herhangi biri yeterli` modu çalışacak.
- [x] Boost zorunluluğu:
  - [x] Kullanıcının sunucuyu boostlayıp boostlamadığı kontrol edilecek.
- [x] Durum zorunluluğu:
  - [x] Kullanıcı durumunda belirli metin/link/tag arama şartı olacak.
  - [x] Presence intent durum şartı için açıldı; Developer Portal tarafında da açık olmalı.
- [x] Seviye şartı:
  - [x] Yeni çekilişler gerçek seviye profilini kullanır; eski çekilişlerde geriye uyumlu sayaç davranışı korunur.
  - [x] Veritabanı alanı ve UI yeri hazırlandı.
- [x] Seste aktiflik zorunluluğu:
  - [x] Belirli süre ses kanalında aktif kalma şartı olacak.
  - [x] Voice state takibi minimum session map + DB sayaç mantığıyla kurulacak.
- [x] Minimum katılımcı şartı:
  - [x] Minimum katılımcı sayısı panelden ayarlanacak.
  - [x] Çekiliş bittiğinde minimum sağlanmazsa çekiliş iptal edilecek.
  - [x] Çekiliş mesajı ve duyuru kanalı iptal sebebiyle bilgilendirilecek.

### Çekiliş Boost Sistemi

- [x] "Çekiliş Boost" kazanma ağırlığı sistemi eklenecek.
- [x] Boost türleri:
  - [x] Sunucu boost yapanlara ekstra hak
  - [x] Belirli rollere sahip olanlara ekstra hak
  - [x] Davet sayısına göre ekstra hak
  - [x] Mesaj sayısına göre ekstra hak
  - [x] Seste aktiflik süresine göre ekstra hak
- [x] Boost oranı kat sayı olarak ayarlanabilecek.
- [x] Rol boost birden fazla rol destekleyecek ve her rolün katsayısı ayrı ayrı düzenlenebilecek.
- [x] Çekiliş mesajında boost özeti gösterilecek.
- [x] Kazanan seçimi weighted random mantığıyla yapılacak.
- [x] Aynı kullanıcının birden fazla kez kazanması engellenecek.

### Aktif Çekilişleri Yönetme

- [x] "Aktif Çekilişleri Yönet" ekranı referans görseldeki gibi aktif çekilişleri listeleyecek.
- [x] Her çekiliş kartında gösterilecek bilgiler:
  - [x] Ödül
  - [x] Katılımcı sayısı
  - [x] Kazanan sayısı
  - [x] Kalan süre
  - [x] Kanal
- [x] Her aktif çekiliş için butonlar:
  - [x] Çekilişi düzenle
  - [x] Bitir
  - [x] Yeniden çek
  - [x] Katılımcıları görüntüle
  - [x] Ana panele dön
- [x] Çok fazla aktif çekiliş varsa sayfalama eklenecek.

### Çekilişi Sonradan Düzenleme

- [x] Ödül adı düzenlenebilecek.
- [x] Kazanan sayısı düzenlenebilecek.
- [x] Süre uzatılabilecek veya kısaltılabilecek.
- [x] Şartlar eklenip kaldırılabilecek.
- [x] Boost ağırlıkları düzenlenebilecek.
- [x] Düzenleme panelindeki aksiyonlar dropdown/select menüsünden yönetilecek.
- [x] Kanal bilgisi düzenleme sırasında değiştirilmez; gerekirse yeni mesaj taşıma ayrı onaya bırakılacak.
- [x] Düzenleme sonrası çekiliş mesajı Components V2 olarak güncellenecek.
- [x] Düzenleme işlemi loglanacak.

### Çekilişi Bitirme ve Yeniden Çekme

- [x] Süresi dolan çekiliş otomatik bitirilecek.
- [x] Yetkili butonla çekilişi erken bitirebilecek.
- [x] Kazanan seçimi şart kontrolünden son kez geçirilecek.
- [x] Geçersiz katılımcılar elenecek.
- [x] Kazanan duyurusu çekiliş kanalında Components V2 ile yapılacak.
- [x] "Yeniden Çek" butonu mevcut katılımcılar arasından yeni kazanan seçecek.
- [x] Önceki kazananlar yeniden çekilişte hariç tutulabilecek.
- [x] Katılımcı yoksa uygun hata paneli gösterilecek.

### Veritabanı Planı

- [x] `giveaway_settings`
  - [x] `guild_id`
  - [x] `manager_role_ids`
  - [x] varsayılan kanal/tema ayarları
- [x] `giveaways`
  - [x] `id`
  - [x] `guild_id`
  - [x] `channel_id`
  - [x] `message_id`
  - [x] `created_by`
  - [x] `prize`
  - [x] `winner_count`
  - [x] `starts_at`
  - [x] `ends_at`
  - [x] `status`
  - [x] `requirements_json`
  - [x] `boost_rules_json`
- [x] `giveaway_entries`
  - [x] `giveaway_id`
  - [x] `user_id`
  - [x] `weight`
  - [x] `joined_at`
  - [x] `left_at`
- [x] `giveaway_winners`
  - [x] `giveaway_id`
  - [x] `user_id`
  - [x] `drawn_at`
  - [x] `reroll_index`
- [x] `giveaway_logs`
  - [x] işlem türü, yetkili, eski/yeni değer ve zaman bilgisi

### Zamanlayıcı ve Performans

- [x] Bot açıldığında aktif çekilişler DB'den okunacak.
- [x] RAM'de büyük çekiliş listesi tutulmayacak.
- [x] Süresi gelen çekilişler kısa aralıklarla DB sorgusuyla bulunacak.
- [x] Aynı çekilişin iki shard tarafından aynı anda bitirilmemesi için DB tabanlı lock/status geçişi yapılacak.
- [x] Rate-limit için mesaj düzenleme ve duyuru işlemlerinde küçük kuyruk/delay kullanılacak.

### Test ve Tamamlanma Kriterleri

- [x] `{prefix}çekiliş` paneli açılıyor.
- [x] Panel kullanılan kanalda çekiliş başlatıyor.
- [x] Şartsız çekiliş oluşturuluyor, katılım alıyor, süresi bitince kazanan seçiyor.
- [ ] Her şart türü canlı Discord üzerinde ayrı ayrı test edilecek.
- [ ] Boost ağırlığının kazanan seçimindeki etkisi canlı Discord üzerinde doğrulanacak.
- [x] Çekiliş sonradan düzenleniyor ve mesaj güncelleniyor.
- [x] Erken bitirme çalışıyor.
- [x] Yeniden çek çalışıyor.
- [x] Yetkisiz kullanıcı paneli kullanamıyor.
- [ ] Canlı sharding testinde aynı çekilişin çift kez bitmediği doğrulanacak.
- [x] `npm run typecheck` başarılı.
- [x] `npm run build` başarılı.
- [x] Temel canlı Discord Components V2 çekiliş akışı başarılı.
- [ ] Tüm şart/boost/shard senaryolarıyla geniş canlı Discord testi tamamlanacak.

## SİSTEM 8 Seviye / Rank Sistemi

- [x] Rank komutu: seviye, metin/ses XP, sıralama ve ilerleme bilgisi; Components V2 ve merkezi Discord ikonları.
- [x] Sunucu sıralaması, sayfalama ve üyelik kontrolü.
- [x] Atomik cooldown'lu metin XP ve kalıcı oturumlu ses XP; günlük ses tavanı, hariç kanal/roller.
- [x] V2 yönetim paneli; XP aralığı, eğri, cooldown, ses tavanı, yönetici rolleri ve bildirim şablonu.
- [x] Seviye rol ödülleri, birikimli/en yüksek mod, eski ödülü kaldırma ve kalıcı yeniden deneme.
- [x] Güncel yetkili kontrolü ve tek kullanımlık onayla XP ekleme/çıkarma ve profil sıfırlama.
- [x] Yeni çekilişlerde seviye şartı gerçek profil verisine bağlandı; eski çekiliş davranışı korunuyor.
- [x] Canvas rank kartı: 1200×500 PNG, avatar/baş harf, Türkçe font, XP barı ve V2 Media Gallery; yenilemede ek değişimi, sıralamada temizleme ve metin görünümüne hata dönüşü.
- [ ] Slash deploy ve canlı Discord masaüstü/mobil, gerçek rol hiyerarşisi, çoklu shard/restart ve yoğun ses trafiği kabulü (yayın öncesi dış ortam doğrulaması).

## SİSTEM 9 Davet Takibi

- [ ] Sunucu davetleri DB tabanlı takip edilecek.
- [ ] Kullanıcının yaptığı toplam, gerçek, ayrılan ve fake davet sayıları tutulacak.
- [ ] Davet eden kişi üye girişinde loglanacak.
- [ ] Davet sıralaması/top listesi eklenecek.
- [ ] Davet ödül rol sistemi panelden ayarlanabilecek.
- [ ] Çekiliş davet şartı ve davet boost'u bu sistem tamamlanınca kalıcı davet verisine bağlanacak.
- [ ] Shard/restart sonrası davet cache'i güvenli şekilde yenilenecek.

## SİSTEM 16 Yardımcı & Diğer Modüller

- [x] AFK (Klavyeden Uzakta) Sistemi: `/afk [sebep]` ve `l!afk [sebep]` hibrit komutları, global AFK kalıcılığı (`afk_users`), Components V2 giriş/dönüş/etiket kartları.
- [x] AFK takma ad yönetimi: `[AFK]` ön eki ekleme (32 karakter sınırına uygun kesme), yetki/hiyerarşi koruması ve dönüşte orijinal ada iade.
- [x] AFK'dan çıkış koruması: 5 saniyelik minimum koruma süresi (`AFK_GRACE_PERIOD_MS`), `l!afk` komutuyla bozulmama ve 8 saniyede otomatik silinen hoş geldin kartı.
- [x] AFK etiketleme bildirimi: Etiketlenen AFK üyenin sebebi ve süresini bildirme, 8 saniyede otomatik silme ve 10 saniyelik kanal+kullanıcı cooldown koruması.
- [x] `tests/afk.test.mjs` (9/9 test), `typecheck` ve `build` tam başarı.
- [ ] Doğum günü sistemi eklenecek; kullanıcı doğum günü tarihi kaydı, listeleme, yaklaşan doğum günleri ve kutlama kanalı ayarı olacak.
- [ ] Not sistemi eklenecek; kişisel veya sunucu bazlı not ekleme, silme, listeleme ve arama desteklenecek.
- [ ] Hatırlatıcı sistemi eklenecek; tek seferlik ve tekrarlı hatırlatıcılar DB'de tutulup zamanı gelince kullanıcıya veya kanala bildirilecek.
- [ ] Sunucu istatistik sistemi eklenecek; üye, bot, kanal, rol, boost, mesaj/ses aktivitesi gibi özetler panelde gösterilecek.
- [x] Sunucu Tagı ödülü: üye profilindeki `identityGuildId` bu sunucuyla eşleşince seçili rol ve/veya mesaj verilir; tag kalkınca yalnızca botun verdiği rol kaldırılır. V2 panelden sistem/rol/mesaj aç-kapat, rol/kanal seçimi ve mesaj şablonu ayarlanır.
- [x] Menü rol sistemi: kalıcı V2 mesajı, 4×15 seçim, kişisel sayfalama ve grup bazlı rol alma/kaldırma.
- [x] Buton rol sistemi: 20 rol/sayfa, kişisel rol durumu, al/kaldır ve tek rol davranışı.
- [x] Menü/buton rol yönetimi: 25 panel/sunucu, 100 rol/panel, taslak/yayın ayrımı, modlar, min/max seçim, gerekli/yasaklı roller, log, önizleme, durdurma ve onaylı silme.
- [ ] Rol panelleri slash deploy ve gerçek Discord masaüstü/mobil, izin/hiyerarşi ve restart kabulü.
- [ ] Yardımcı modüller sunucu bazlı ayarlanacak; her modül ayrı aç/kapat ayarına sahip olacak.

## SİSTEM 15 Oto-Cevap & Özel Tetikleyiciler

- [x] `!oto-cevap` ve `/oto-cevap` ile Components V2 Master Yönetim Paneli.
- [x] Modal form ile yeni oto-cevap ekleme (`lexnay-ar:open-add-modal`).
- [x] Sayfalı oto-cevap listeleme ve StringSelectMenu ile detay/düzenleme/silme.
- [x] 4 farklı eşleşme türü: Tam Eşleşme (`exact`), İçerir (`contains`), İle Başlar (`startsWith`), İle Biter (`endsWith`).
- [x] Dinamik değişken şablonları: `{user}`, `{user.name}`, `{guild.name}`, `{guild.memberCount}`, `{channel}`, `{prefix}`.
- [x] Yanıt modları: Mesaja Yanıt (`reply`), Kanala Gönder (`send`), Özel Mesaj (`dm`).
- [x] Tetikleyici mesajı otomatik silme seçeneği (`deleteTrigger`).
- [x] Spam önleme ve cooldown motoru (sunucu + kullanıcı + tetikleyici bazlı bellek içi sayaç).
- [x] Muaf kanal ve muaf rol filtreleri.
- [x] Hızlı ayarlar paneli: Cooldown döndürme, varsayılan yanıt modu, mesaj silme toggle.
- [x] Hibrit CLI komutları: `!oto-cevap ekle`, `!oto-cevap sil`, `!oto-cevap liste`, `!oto-cevap aç/kapat`.
- [x] `tests/autoResponder.test.mjs` (8/8 test), `typecheck` ve `build` tam başarı.

## Gelişmiş Yardım — 8 Kasım 2026

- [x] V2 dinamik yardım, kategori/sistem/bilgi menüleri, arama, komut detayları ve özel ikonlar tamamlandı. Son kaynak/yerel denetimi tamamlandı: 16 yardım + 29 ilgili regresyon başarılı; arama, gerçek ephemeral kontrolü ve hata metni sınırı düzeltildi.
- [ ] Slash arama alanı deploy ve canlı Discord masaüstü/mobil kabulü.

## Karşılama — 8 Kasım 2026

- [x] V2 karşılama/ayrılma/DM paneli, kalıcı ayarlar, şablon/görünüm/kanal seçimi, güvenli önizleme/deneme ve kalıcı idempotent teslimat tamamlandı.
- [x] Son tam denetim tamamlandı: 27 karşılama + 131 regresyon (158 senaryo), typecheck/build/diff başarılı. Bekleyen leave→rejoin bildirimi düzeltildi; iki mesaj biçimi, eski ayar uyumluluğu ve panel yarışları doğrulandı.
- [ ] Slash deploy ve canlı Discord giriş/ayrılma/DM, masaüstü/mobil kabulü.
