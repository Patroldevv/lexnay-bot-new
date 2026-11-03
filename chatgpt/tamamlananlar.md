# Tamamlanan Sistemler

## 3 Kasım 2026 Seçmeli Ceza Kategorileri & Otomatik Katlanan Ceza Zinciri Sistemi

- [x] `/ceza-kategori` slash ve `ceza-kategori`, `cezakategori`, `kategori-ayar`, `ceza-zinciri`, `cezazinciri` prefix komutları oluşturuldu.
- [x] `/ceza-uygula` slash ve `ceza-uygula`, `cezauygula`, `cezalandır`, `cezalandir`, `inflict`, `punish`, `ceza-kes` prefix komutları oluşturuldu.
- [x] Components V2 Ceza Kategori Yönetim Paneli:
  - Sunucuya özel tanımlı kategorileri, durumlarını ve ceza zinciri adımlarını listeler.
  - `Varsayılanları Yükle` butonu ile 5 standart hazır şablonu (Reklam, Küfür, Spam, Troll, Dini-Milli) tek tıkla yükler.
  - `Zorunluluğu Aç / Kapat` butonu ile ceza verirken kategori seçimini zorunlu veya serbest kılar.
  - `Yenile` ve sayfalı navigasyon butonları (`src/emojiler.ts` Discord ikonları).
- [x] Gelişmiş Ceza Zinciri (Escalation Ladder) Motoru (`src/utils/punishmentCategories.ts`):
  - Esnek metin ve süre parser'ı (`warn, timeout:10dk, timeout:1st, ban`, vb.).
  - Kullanıcının sunucudaki o kategorideki aktif/kaldırılmamış önceki ihlal sayısını dinamik hesaplama.
  - Sıradaki yaptırımı (`warn`, `timeout`, `mute`, `kick`, `jail`, `tempban`, `ban`) ve süresini otomatik belirleme.
  - Zincirin son adımını aşan tekrarlarda en üst yaptırımı güvenle sabitleme.
- [x] Components V2 Canlı Önizlemeli Kategori Seçim Menüsü:
  - `/ceza-uygula` komutunda kategori girilmezse yetkiliye hedefin o kategorideki mevcut ihlal sayısını ve alacağı sıradaki yaptırımı canlı gösteren interaktif String Select Menu açılır.
- [x] Ceza İnfaz Onay Paneli ve Güvenlik:
  - Hedef kullanıcı, kategori adı, kaçıncı ihlal olduğu, otomatik belirlenen ceza ve ek sebep bilgisiyle onay paneli.
  - Yetki kontrolü (`ModerateMembers`, `Administrator` veya moderatör rolleri), sunucu sahibi/bot koruması ve rol hiyerarşisi denetimi.
  - Ceza onaylandığında infaz edilir, DM bildirimi iletilir, `moderation_cases` metadata'sına (`categoryId`, `categoryName`, `infractionCount`, `ladderStep`) işlenir ve global moderasyon loguna yazılır.
- [x] `/ceza-bilgi` ve `/mod-sicil` panellerine kategori ve ihlal sayısı rozeti (`● Kategori: Reklam ve Tanıtım (2. İhlal)`) entegre edildi.
- [x] 5 otomatik test (`tests/punishmentCategories.test.mjs`), `npm run typecheck` ve `npm run build` hatasız başarılı (Toplam test sayısı: 221/221).

## 23 Ekim 2026 Ceza Detay / Bilgi (Ceza-Bilgi) Sistemi

- [x] `/ceza-bilgi` slash komutu ve `ceza-bilgi`, `ceza`, `cezabilgi`, `ceza-detay`, `cezabilgisi` prefix aliasları eklendi.
- [x] Ceza ID (#5) veya Global ID (g:100, global:100, global 100) üzerinden dinamik sorgulama motoru geliştirildi.
- [x] Components V2 mimarisi ve Discord custom ikonları (`src/emojiler.ts`) ile modern kart görünümü:
  - Hedef kullanıcı avatar thumbnail'i ve kullanıcı adı / ID'si.
  - İşlem türü rozeti (`emojiler.protection.warning`, `shield`, `approve`, `time`, vb.) ve ceza durumu rozeti (`active`, `revoked`, `expired`, `completed`).
  - Yetkili, sunucu (mevcut sunucu veya farklı sunucu), işlem tarihi, ceza süresi, bitiş tarihi, kaldırılma tarihi ve kaldıran yetkili bilgileri.
  - Kod bloğu içerisinde tam ceza sebebi.
  - `moderation_case_logs` tablosundan çekilen zaman sıralı Ceza İşlem Geçmişi (Action Timeline).
  - Tek tıkla kopyalanabilir Ceza ID, Global ID, Hedef Kullanıcı ID, Yetkili ID ve DB UUID bloğu.
- [x] Etkileşimli Butonlar:
  - `Sicili Görüntüle`: Tek tıkla hedef kullanıcının `/mod-sicil` geçmişini açar.
  - `Yenile`: Paneli en güncel durumla tazeler.
- [x] Yetki ve Gizlilik Mantığı: Kullanıcı kendi ceza detayını serbestçe ve gizli (ephemeral) olarak görebilir; başkasına ait cezayı görmek için `ModerateMembers` yetkisi veya moderasyon yöneticisi rolü aranır.
- [x] 5 otomatik test (`tests/cezaBilgi.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 23 Ekim 2026 Moderasyon Sicil (Mod-Sicil) Sistemi ve Discord İkon Standardizasyonu

- [x] Unicode emojiler yerine `src/emojiler.ts` içindeki Discord özel ikonları (`emojiMention(...)` / `emojiObject(...)`) standartlaştırıldı.
- [x] `/mod-sicil` slash komutu ve `mod-sicil`, `sicil`, `ceza-sicil`, `cezasicili`, `sicilsorgula` prefix aliasları eklendi.
- [x] Components V2 mimarisiyle hazırlandı: Üye avatar thumbnail'i, kullanıcı bilgisi, sunucu adı ve ceza özeti istatistikleri (Toplam Ceza, Aktif Ceza, Uyarı, Mute, Timeout, Jail, Ban).
- [x] Sayfalı yapı: Sayfa başı 4 kayıt, İlk / Önceki / Sayfa Göstergesi / Sonraki / Son butonlarıyla hızlı navigasyon.
- [x] Ceza Türü Filtreleme: String Select Menu ile Tüm Cezalar, Aktif Cezalar, Uyarılar, Susturmalar, Timeoutlar, Jail ve Yasaklamalar arasında anında geçiş.
- [x] Ceza Detayı ve ID Kopyalama: Sayfadaki cezaları listeleyen hızlı seçim menüsüyle tek tıkla Ceza ID, Global ID, yetkili, tarih, süre ve sebep kod bloğu olarak ephemeral döndürülür.
- [x] Yetki ve Gizlilik Koruması: Kullanıcı kendi ceza geçmişini serbestçe ve gizli (ephemeral) olarak görüntüleyebilir; başka bir üyenin sicilini sorgulamak için `ModerateMembers` yetkisi veya moderasyon yöneticisi rolü zorunludur.
- [x] Panel Güvenliği: Oturum bazlı kilitleme (paneli açan kullanıcıya kilitli), revizyon takibi ve 10 dakikalık zaman aşımı ile çift tıklama koruması.
- [x] 4 otomatik test (`tests/modSicil.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 22 Ekim 2026 Uyarı Kaldırma (Unwarn) Sistemi

- [x] `/unwarn` slash komutu ve `unwarn`, `uyarıkaldır`, `uyarikaldir`, `uyarısil`, `uyarisil` prefix aliasları eklendi.
- [x] Ceza ID (`ceza_id`, örn: `5` veya `#5`) veya kullanıcı mention/ID (`kullanıcı`, `@üye`) ile esnek hedef belirleme desteği. Ceza ID girilmezse kullanıcının en son aktif uyarısı otomatik hedeflenir.
- [x] `ModerateMembers` veya ayarlı moderasyon yetkilisi rolü kontrol edilir; botun, sunucunun ve yetkilinin rol hiyerarşisi denetlenir. Sunucu sahibi, bot sahibi ve yetkilinin kendi uyarısını kaldırması engellenir.
- [x] Onay paneli yeşil (#2ecc71) renkte açılarak hedefin mevcut aktif uyarı sayısını, işlem sonrası kalacak uyarı sayısını, Ceza ID'yi ve orijinal uyarı sebebini gösterir.
- [x] İşlem onaylandığında hedef kullanıcının ilgili warn kaydı `status: "revoked"`, `revoked_at` ve `revoked_by` ile pasife alınır.
- [x] Kullanıcıya DM üzerinden bilgilendirme embed'i (`${guild.name} Sunucusundaki Uyarın Kaldırıldı`) iletilir; DM kapalıysa hata verilmeden akış sürdürülür.
- [x] `moderation_cases` tablosuna `type: "unwarn"`, `status: "revoked"` olarak yeni işlem kaydı yazılır; hem yeni kayıt hem de orijinal warn kaydı için `moderation_case_logs` logları üretilir.
- [x] Eşzamanlı çift tıklama veya önceden kaldırılmış uyarının tekrar kaldırılması engellenir.
- [x] 5 otomatik test (`tests/unwarn.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 22 Ekim 2026 Uyarı (Warn) Sistemi

- [x] `/warn` slash komutu ve `warn`, `uyar`, `uyarı`, `uyari` prefix aliasları eklendi.
- [x] Kullanıcı mention veya ID ile hedef alma desteği; opsiyonel veya zorunlu sebep girişi.
- [x] `ModerateMembers` veya ayarlı moderasyon yetkilisi rolü kontrol edilir; botun, sunucunun ve yetkilinin rol hiyerarşisi denetlenir. Sunucu sahibi, bot sahibi, botun kendisi veya yetkilinin kendisini uyarması engellenir.
- [x] Klasik amber (#f1c40f) renkli Onay Paneli (Evet/Hayır butonları) ile işlem teyidi; hedef kullanıcının aktif uyarı sayısı önceden sorgulanıp onay panelinde gösterilir.
- [x] İşlem onaylandığında kullanıcıya DM üzerinden bilgilendirme embed'i (`${guild.name} Sunucusunda Uyarıldın`) iletilir; kapalı DM'ler hata vermeden güvenle yakalanır.
- [x] `moderation_cases` tablosuna `type: "warn"`, `status: "active"`, sunucuya özel `case_number` ve bot geneli `global_case_number` ile yazılır; metadata içinde toplam uyarı sayısı (`warnCount`) saklanır.
- [x] `moderation_case_logs` tablosuna işlem logu kaydedilir ve ayarlı global moderasyon log kanalına iletilir.
- [x] 5 otomatik test (`tests/warn.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 8 Eylül 2026 Sunucu Sağlık Paneli

- [x] `/sunucu-saglik` slash komutu ve `saglik/sağlık/health` prefixleri eklendi. Sunucuyu Yönet veya Yönetici izni ister.
- [x] Components V2 panelde Genel, Koruma, Cezalar ve Üyeler görünümleri; panel sahibi/mesaj/revizyon kontrolü ve yenileme var.
- [x] `guild_health_events` tablosu koruma ihlali, yeni üye ve karantina uygulamalarını 30 gün tutulan hafif sayaç olarak saklar. Moderasyon sayıları mevcut sicilden okunur.
- [x] Son 24 saat şüpheli hareket, link/spam/caps/emoji/mention/webhook/@everyone dağılımı, yeni üye, karantina, aktif ceza, yoğun kanal/kullanıcı ve ayar durumu gösterilir.

## 8 Eylül 2026 Jail

- [x] Yeni hesap karantinası: Components V2 ayar bölümü, varsayılan kapalı/30 gün, 1-365 günlük eşik, yeni katılımda otomatik süresiz jail, yetkili unjail onayının kalıcı muafiyeti, bot kapalıyken katılım taraması ve hata sonrası tekrar deneme. 67 jail testi dahil 193/193 entegrasyon testi ve build başarılı; canlı kabul ayrı.

- [x] Slash/prefix jail, unjail ve jail-ayar; prefix jail-setup aliası, ilk kullanım kurulum ve sonraki kullanım yardım akışı.
- [x] Yöneticiye özel kompakt Components V2 paneli; sayfa başına 3 x 25 rol/kanal seçeneği, sayfalar arasında korunan en fazla 25 yetkili rolü, bildirim/sebep/görsel ayarı, beş kayıtlık ceza sayfaları.
- [x] Onaylı otomatik Jailed/Jail/jail-sohbet/jail-log kurulumu, kanal/rol ID'lerinden tekrar devam etme, izinleri onarma ve kurulum hatasında kapalı kalma.
- [x] Tüm metin/ses/kategori kanallarında jail rolü erişim engeli; jail sohbetine yazma, özel log, yeni kanal/rol/kişisel izin değişimi kontrolü ve ses bağlantısını kesme.
- [x] SQLite işlem günlüğü: Discord değişikliğinden önce rol ve kişisel izin yedekleri, süre dolması/açılış/30 saniyelik kontrol, sunucuya yeniden giriş, ayrılmış üyede bekleyen rol iadesi.
- [x] Panel sahipliği, eski/eşzamanlı tıklama, gerçek izin/rol hiyerarşisi, tekrar ceza, aktif mute ve yükseltilmiş rol izinleri kontrolleri.
- [x] Onaylı jail sıfırlama: botun oluşturduğu kaynakların kalıcı takibi, manuel kaynakları koruma, aktif/bekleyen cezada engelleme, yarım temizlikten devam, ceza sicilini koruma.
- [x] Otomatik kurulum ön koşulları net: üye rolü ve jail yetkili rolü seçilmeden kaynak oluşturulmaz; jail/üye rolü normal sunucu rolü ve bot rolünün altında olmalıdır.
- [x] 54 jail testi, 180/180 geniş entegrasyon testi ve derleme başarılı. Canlı Discord kabul testi yapılacaklarda.

- [x] [SİSTEM 1] Temel Altyapı & Bot Çekirdeği
  - Discord.js v14 + TypeScript proje iskeleti kuruldu.
  - Sharding prod/dev ayrımı yapıldı.
  - Dev mode watch olarak ayarlandı.
  - `.env` ve `src/config.ts` ayrımı yapıldı.
  - Client ID, owner ID ve prefix `src/config.ts` içinde yönetiliyor.
  - Drizzle ORM + SQLite bağlantı temeli eklendi.
  - RAM optimizasyonlu cache/sweeper ayarları eklendi.
  - Slash/prefix hibrit komut altyapısı eklendi.
  - Components V2 panelli `/yardım` ve `/ping` komutları eklendi.
  - Bot presence rotasyonu config üzerinden yönetiliyor.
  - `npm run typecheck` ve `npm run build` başarılı.

## Tamamlanan Alt İş Notları

- [x] [SİSTEM 3] Ban/unban temel moderasyon akışı kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/ban`, prefix `ban`, `/unban` ve prefix `unban` komutları eklendi.
  - Ban ve unban işlemleri ID tabanlı çalışır.
  - Sebep desteği, klasik embed onay paneli ve Evet/Hayır butonları eklendi.
  - `onay`, `carpi`, `icons_uptime`, `ca_mesaj` ve `kullanici` emojileri kullanıldı.
  - Yetki, bot yetkisi, rol hiyerarşisi, sunucu sahibi, bot sahibi, botun kendisi ve kendine işlem korumaları eklendi.
  - Zaten banlı kullanıcıya ban ve banlı olmayan kullanıcıya unban paneli açılması engellendi.
  - Unban embedinde sunucu katılım tarihi kaldırıldı; ban durumu ve mevcut ban sebebi gösterilecek şekilde düzenlendi.
  - Hatalı kullanım, yetki hatası, süresi dolan buton ve Discord API hata cevapları embed'e taşındı.
  - `moderation_cases` ve `moderation_case_logs` SQLite tabloları eklendi; ban/unban işlemleri sicile yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Timeout temel moderasyon akışı kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/timeout`, prefix `timeout`, `zamanaşımı` ve `zamanasimi` aliasları eklendi.
  - Timeout işlemi ID tabanlı çalışır ve hedef kullanıcının sunucuda bulunmasını zorunlu tutar.
  - Esnek süre parser desteği eklendi: `10dk`, `1 saat`, `2 gün 5 saat`, `5sn 10dk` gibi parçalı formatlar desteklenir.
  - Discord native timeout sınırı olan maksimum 28 gün kontrol edilir.
  - Kullanıcı zaten timeoutluysa yeni timeout paneli açılmaz.
  - Timeout işlemi klasik embed onay paneliyle Evet/Hayır akışına bağlandı.
  - `ModerateMembers` yetkisi, bot yetkisi, rol hiyerarşisi, sunucu sahibi, bot sahibi, botun kendisi ve kendine işlem korumaları eklendi.
  - Timeout süresi, bitiş zamanı, hedef kullanıcı ve sebep ceza siciline yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Kanal moderasyon komutları kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/slowmode`, prefix `slowmode`, `yavaşmod` ve `yavasmod` komutları eklendi.
  - `/lock`, prefix `lock` ve `kilit` komutları eklendi.
  - `/unlock`, prefix `unlock`, `kilitaç` ve `kilitac` komutları eklendi.
  - Slowmode süresi `10sn`, `5dk`, `1 saat`, `0` ve `kapat` gibi formatlarla ayarlanabilir.
  - Kanal seçilmezse komutun kullanıldığı kanal hedef alınır.
  - Bot için `Kanalları Yönet`, kullanıcı için `Kanalları Yönet` veya ayarlı moderasyon rolü kontrol edilir.
  - Zaten kilitli kanala tekrar lock, açık kanala tekrar unlock ve aynı slowmode değeri tekrar verilirse işlem yapılmaz; gereksiz sicil/log üretilmez.
  - `duzenle` ve `kanal` emojileri merkezi emoji dosyasına eklendi ve kanal moderasyon cevaplarında kullanıldı.
  - Kanal işlemleri `moderation_cases`, `moderation_case_logs` ve global moderasyon log forumuna yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Mute/unmute temel moderasyon akışı kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/mute`, prefix `mute`, `/unmute`, prefix `unmute` ve `/mute-ayar` / prefix `mute-ayar` komutları eklendi.
  - İlk prefix `mute` kullanımı hedef verilmezse Components V2 mute ayar panelini açar.
  - Mute ayar panelinden manuel mute rolü seçilebilir veya otomatik mute rolü kurulabilir.
  - Mute ayar panelindeki roller çok rollü sunucular için sayfalı string select yapısına taşındı; her sayfada 3 dropdown ile 75 rol gösterilir.
  - Panel butonları kullanıcıya kilitlidir; işlem sırasında eski buton/dropdownlar kaldırılıp geçici işlem ekranı gösterilir.
  - Duplicate `custom_id` riskleri için sayfa göstergesi, yenile, önceki ve sonraki butonları ayrı aksiyon ID'leri kullanır.
  - Bot restart sonrası mute ayarı okunurken rol listesi taze çekilir; silinmiş mute/referans rol kayıtları SQLite içinden temizlenir.
  - Otomatik kurulum seçilen referans rolün üstüne `Muted` rolü açar ve kanallarda mesaj/thread/tepki/ses konuşma izinlerini kapatmaya çalışır.
  - Rol mute süresiz veya süreli çalışır; timeout için ayrı `/timeout` ve prefix `timeout` komutları kullanılır.
  - Unmute komutu kullanıcıdaki rol mute durumunu temizler.
  - Süreli mute kayıtları bot açılışında ve 30 saniyelik moderasyon scheduler içinde kontrol edilip otomatik kaldırılır.
  - Mute/unmute işlemleri `moderation_cases`, `moderation_case_logs` ve global moderasyon log forumuna yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Nick moderasyon komutu kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/nick`, prefix `nick`, `isim`, `takmaad` ve `takma-ad` aliasları eklendi.
  - Slash komutta kullanıcı seçimi veya ID desteği vardır; prefix kullanımında sadece ID/mention ve takma ad alınır.
  - Kendi takma adını değiştiren kullanıcı için `Takma Ad Değiştir` yetkisi kontrol edilir.
  - Başka kullanıcının takma adını değiştirmek için `Takma Adları Yönet` yetkisi veya ayarlı moderasyon rolü gerekir.
  - Botun `Takma Adları Yönet` yetkisi, bot rol hiyerarşisi ve yetkili rol hiyerarşisi kontrol edilir.
  - Hedefin sunucuda olması, bot/sunucu sahibi/owner koruması ve 32 karakter takma ad sınırı uygulanır.
  - İşlem klasik onay panelinden sonra yapılır; eski/yeni takma ad metadata olarak sicile ve global moderasyon loguna yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Tempban moderasyon komutu kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/tempban`, prefix `tempban`, `geçiciban`, `geciciban`, `süreliban` ve `sureliban` aliasları eklendi.
  - Süre zorunludur; `10dk`, `1 saat`, `7 gün` gibi esnek süre formatlarını destekler.
  - Slash komutta kullanıcı seçimi veya ID desteği vardır; prefix kullanımında mention/ID, süre ve opsiyonel sebep alınır.
  - Mesaj silme ayarı ban komutuyla aynı seçenekleri destekler.
  - İşlem klasik onay panelinden sonra uygulanır ve `tempban` tipiyle sicile yazılır.
  - Süresi dolan `ban` ve `tempban` kayıtları bot açılışında ve 30 saniyelik scheduler içinde otomatik unban edilir.
  - Bot kapalıyken biriken süresi dolmuş kayıtlar 100'lük batch döngüsüyle tamamı bitene kadar kontrol edilir.
  - Moderasyon sweep'i üst üste binmeyecek şekilde runtime kilidine alındı.
  - Owner global moderasyon log forumu için `tempban` log grubu eklendi.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 4] Koruma genel paneli kod tarafında eklendi; koruma motorları sonraki adımlarda bağlanacak.
  - `/koruma` slash komutu ve prefix `koruma`, `protection` aliası eklendi.
  - Genel durum klasik embed ile gösterilir; altına koruma sistemi seçme dropdown'ı gelir.
  - Link Engel, Spam Engel, Büyük Harf, Emoji Spam, Mention Spam, Webhook Engel, @everyone/@here Engel, Anti-Nuke, Yönetici Bildirim ve Log Kanalı seçenekleri eklendi.
  - Panelde `ca_mesaj`, `uyari`, `link`, `sistem` ve `dt_koruma` custom emojileri kullanıldı.
  - Seçilen sistem aynı mesaj üzerinde detay paneline döner; tüm seçenekler şimdilik `Kapalı` ve motor bekliyor olarak gösterilir.
  - Dropdown paneli açan kullanıcıya kilitlendi.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 4] Link Engel, Spam Engel, Büyük Harf, Mention Spam, Webhook Engel ve @everyone/@here Engel koruma motorları kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - 6 Eylül son kontrolü: yeni/düzenlenen mesajlar, kesintisiz spam, birden fazla ihlalde ortak işlemler ve uzun timeout'u koruma düzeltildi.
  - Mod/işlem seçimi Türkçe menülere alındı; sayısal formlar, gerçek yardım, yenileme ve oturum güvenliği eklendi. Hazır olmayan sistemler Yakında olarak ayrıldı.
  - Webhook audit hedefi, kanal bazlı izinler, thread, application/follower ayrımı ve gerçek silme sonucu kontrolleri eklendi. Koruma/log paketleri toplam 69 otomatik testle doğrulandı.
  - Link Engel `all` ve `discord` modlarıyla çalışır.
  - Link Engel aksiyonları `delete`, `warn` ve `timeout` olarak ayarlanabilir.
  - Link Engel aktif/pasif butonu duruma göre gri/yeşil görünür.
  - Link Engel uyarı mesajı düz yazı yerine klasik embed olarak gönderilir ve kısa süre sonra silinir.
  - Spam Engel kısa süreli mesaj yoğunluğunu ve aynı mesaj tekrarını kullanıcı + kanal bazlı takip eder.
  - Spam Engel için mesaj limiti, zaman penceresi, aynı mesaj tekrar limiti, `delete`/`warn`/`timeout` aksiyonları ve timeout süresi ayarlanabilir.
  - Büyük Harf Engel mesajdaki harf oranını analiz eder; link, mention ve custom emoji parçalarını oran dışı bırakır.
  - Büyük Harf Engel için oran, minimum harf sayısı, `delete`/`warn`/`timeout` aksiyonları ve timeout süresi ayarlanabilir.
  - Mention Spam için mention limiti, aksiyonlar ve timeout süresi ayarlanabilir.
  - Webhook Engel `webhooksUpdate` eventi ve webhook mesaj akışı üzerinden çalışır; sunucu sahibi/yönetici olsa bile şüpheli webhook oluşturma, düzenleme ve webhook mesajlarını temizleyebilir.
  - Webhook Engel için `strict`/`suspicious` modları, `delete`/`warn`/`timeout` aksiyonları, timeout süresi ve yeni webhook zaman penceresi ayarlanabilir.
  - @everyone/@here Engel normal mesajlarda toplu bildirim etiketlerini yakalar; sunucu sahibi/yönetici olsa bile sistem açıksa politika uygulanır.
  - @everyone/@here Engel webhook mesajlarına da uygulanır; webhook üzerinden toplu bildirim atılırsa mesajı ve webhook'u temizlemeye çalışır.
  - Mention sayımı ham mesajdaki kullanıcı/rol mention tokenlarını sayar; aynı kullanıcıyı tekrar tekrar etiketleme limite dahil edilir.
  - Koruma ayarları `protection_settings` SQLite tablosunda guild bazlı tutulur ve bot restart sonrası sıfırlanmaz.
  - Prefix `koruma` dahil paneli açma ve panel buton/modal kullanımı bot owner, sunucu sahibi, admin veya `Sunucuyu Yönet` yetkisiyle sınırlandırıldı.
  - `npm run typecheck`, `npm run build` ve `git diff --check` başarılı.

- [x] [SİSTEM 4] Emoji Spam kod tarafında tamamlandı (7 Eylül 2026); canlı Discord testi bekliyor.
  - Koruma menüsünden aktif/pasif durum, silme/uyarı/timeout ve sayısal limitler ayarlanır. Varsayılan: 10 emoji/mesaj, 20 emoji/5 saniye; ilk kurulumda kapalıdır.
  - Unicode, ten rengi, bayrak, birleşik diziler ve hareketli/statik özel emojiler sayılır. Düzenleme ve tekrar teslim edilen olaylar toplamı şişirmez; kısa süreli sayaç kullanıcı/kanal/sunucu bazlıdır.
  - Yetkili, bot ve webhook muafiyetleri mevcut mesaj filtreleriyle uyumludur. Ortak aksiyon sistemi tek silme/uyarı ve en uzun timeout uygular; hata durumunda silindi denmez.
  - Eski ayarlar korunarak SQLite sütunları eklenir; eşzamanlı shard açılışı transaction ile güvence altına alınır. Ayarlar restart sonrası korunur.
  - 85 otomatik test, typecheck ve build başarılı; testler geçici veritabanı ve sahte Discord nesneleri kullanır.

- [x] [SİSTEM 4] Yönetici Bildirim kod tarafında tamamlandı (7 Eylül 2026); canlı Discord testi bekliyor.
  - Sunucu sahibi ve admin DM'leri, bildirim aralığı, Test DM, teslim sonucu ve 25 olaylık seçim menüsü eklendi.
  - DM üzerinden süre seçimi ve onaylı timeout; webhook için ayrı silme onayı. Güncel yetki/hiyerarşi, mesaj/alıcı/olay bağı, revizyon ve çift işlem denetimleri uygulanır.
  - Ayarlar, DM yetkilendirmeleri ve işlem rezervasyonları kalıcıdır; 30 saniyelik kontrol bekleyen bildirimleri ve restart sonrası yarım müdahaleleri kontrol eder. Belirsiz sonuçlar tekrar cezaya dönüştürülmez.
  - Shard yönlendirmesi, bildirim yoğunluğu, kapalı DM, 1000'den fazla üye, rol/yetki kaybı, onay atlatma ve yeniden açılan sistemde eski DM denemeleri test edildi.
  - 22 yeni yönetici bildirimi testi dahil toplam 107 test başarılı; typecheck, build ve diff kontrolü geçti. Canlı botta DM gönderilmedi, slash kayıt şeması değişmedi.

- [x] [SİSTEM 4] Sistem bazlı muaf roller eklendi (8 Eylül 2026); canlı Discord testi bekliyor.
  - `koruma > ilgili sistem > Muaf Roller`: Link, Spam, Büyük Harf, Emoji, Mention ve @everyone/@here için bağımsız, kalıcı listeler. Webhooklar ve manuel moderasyon kapsam dışıdır; mevcut yetkili muafiyetleri korunur.
  - Aranabilir native rol menüsüyle 25'er ekleme, toplam 100 rol, 25'li kaldırma sayfaları, silinen rol temizliği ve tümünü kaldırmadan önce onay var. Yenile güncel rol adlarını alır; işlem sırasında kontroller kaldırılır.
  - Muaf trafik sayaçlara katılmaz veya yönetici DM'si üretmez. Yeni rol/ayar değişimi işlem öncesinde yeniden kontrol edilir; başka sistemin muafiyeti ortak timeout süresini etkilemez. Yetki kaybı, eski panel/seçim, eşzamanlı tıklama ve @everyone seçimi engellenir.
  - 19 yeni test dahil 126/126 test ve build başarılı. Testler geçici SQLite ve sahte Discord nesneleriyle çalıştı; eski şema, ikinci süreçte kalıcılık ve eşzamanlı shard açılışı doğrulandı.

- [x] [SİSTEM 4] Anti-Nuke sonraki aşamaya net şekilde alındı (8 Eylül 2026).
  - Koruma panelinde aktif sistem gibi görünmemesi için genel durum ve detay metni `Planlandı` olarak güncellendi.
  - Yapılacaklara rol/kanal silme, toplu ban/kick, webhook, bot ekleme, yetki yükseltme, güvenli liste, limit, geri alma ve restart dayanıklılığı kapsamları yazıldı.

- [x] [SİSTEM 17] Normal log sistemi kod tarafında tamamlandı; kapsamlı canlı Discord testi bekliyor.
  - Koruma panelindeki Log Kanalı ve `log-ayar` komutu, genel/türe özel kanal ve olay aç/kapat ayarlarına bağlandı.
  - Mesaj, ses, üye, moderasyon, rol, kanal/konu, sunucu, koruma ve çekiliş logları eklendi.
  - Kanal seçimi dört menü / 100 kanal sayfalı çalışır; etkileşimler panel sahibine kilitli ve işlem sırasında kaldırılır.
  - Otomatik Kur önizleme/onay akışı, en altta özel kategori ve 11 ayrı log kanalı eklendi. Kalıcı kurulum kaydıyla yeniden denemede kanallar kullanılır, silinenler tamamlanır; mevcut kanal izinleri ve kapalı olay türleri korunur.
  - Mesaj arşivi SQLite'ta kalıcıdır; açılış/ilk kurulum/manual geçmiş taraması, 30 gün saklama ve kapasite temizliği var.
  - Silme denetim kayıtlarında gerçek yetkili gösterilir; tahmini mesaj-yetkili eşleştirmesi yapılmaz.
  - Silme denetimine gecikmeli REST kontrolü ve audit ID/sayaç bazlı tekrar engeli eklendi. Artan sayaçlar, geç event, izin yokluğu ve denetim kaydı olmayan silme senaryoları otomatik test edildi.
  - Uzun içerik, hızlı düzenleme/silme, izin kaybı, eksik kanal, guild izolasyonu ve yoğun gönderim kontrolleri otomatik test kapsamındadır.

- [x] [SİSTEM 12] Çekiliş sistemi temel akışı tamamlandı; sistem tamamen bitmiş sayılmayacak, kalan işler `chatgpt/yapilacaklar.md` içinde takip edilecek.
  - Prefix çekiliş komutu ve `/çekiliş` Components V2 yönetim paneli eklendi.
  - Yeni çekiliş taslak olarak oluşturuluyor; başlat butonuna basılmadan public çekiliş mesajı gönderilmiyor.
  - Genel ayarlar, şart ayarları ve boost ayarları panel geçişleri hazırlandı.
  - Taslaklardan şart şablonu kaydetme, şablonları çekilişe uygulama ve şablon silme akışı eklendi.
  - Tag, davet, mesaj, rol, boost, durum ve ses aktifliği şartları panelden ayarlanabilir hale getirildi.
  - Seviye şartı ilerideki seviye sistemi için UI'da tutuldu fakat butonu kapalı bırakıldı.
  - Mesaj ve ses aktifliği şartlarında kanal filtresi desteklendi.
  - Katılım, katılımcı sayacı, iki sütunlu/sayfalı katılımcı paneli, erken bitirme ve yeniden çekme akışları eklendi.
  - Bot açılışında ve 30 saniyelik aralıklarla süresi dolan çekilişleri SQLite üzerinden kontrol edip bitiren zamanlayıcı eklendi.
  - Yönetim panelleri paneli açan kullanıcıya kilitlendi; public katılım/katılımcı butonları açık bırakıldı.
  - Çift başlatma, hızlı çift katılım, süresi dolmuş çekilişe katılım ve yarım kalan `starting` kayıtları için güvenlik/kararlılık düzeltmeleri yapıldı.
  - `npm run typecheck` ve `npm run build` başarılı.

- [x] [SİSTEM 12] Çekiliş sistemi gelişmiş panel ve kayıt akışları tamamlandı; canlı Discord tüm akış testi bekliyor.
  - Çekiliş yetkilisi rol ekleme/kaldırma/listeleme paneli tamamlandı.
  - Taslaklar kişiye özel hale getirildi; kullanıcı başına maksimum 3 taslak tutuluyor.
  - Şart şablonları kişiye özel hale getirildi; kullanıcı başına maksimum 3 şablon tutuluyor.
  - Şart paneli dropdown/select menüsüne taşındı; aktif şartlar tikli görünür ve tik kaldırılınca DB'den silinir.
  - Rol şartı ve boost rol seçimleri role select menüsüyle çalışır.
  - Minimum katılımcı şartı eklendi; minimum sağlanmazsa çekiliş iptal edilip mesaj/duyuru güncellenir.
  - Rol boost sistemi birden fazla rolü ve her rol için ayrı kazanma katsayısını destekler.
  - Çekiliş düzenleme paneli ve taslak listesi buton kalabalığı azaltılarak dropdown/select menülerine taşındı.
  - Çekiliş mesajlarına aktif/bitmiş durumuna göre kapalı/açık hediye kutusu görseli eklendi.
  - Runtime SQLite katmanı Node yerleşik `node:sqlite` + Drizzle `sqlite-proxy` sürücüsüne taşındı; `sql.js` bellek kopyası kaynaklı shard veri tutarsızlığı riski kapatıldı.
  - Bot sahibi `/sahip` paneli, owner log kanalı seçimi ve çekiliş log ID kopyalama butonları eklendi.
  - Ping/shard panelleri sadeleştirildi; ping prefix-only, shard slash+prefix olarak ayrıldı.

- [x] [SİSTEM 12] Çekiliş sistemi canlı Discord üzerinde temel akışta çalıştı.
  - Çekiliş oluşturma, katılım, otomatik bitirme ve sonuçlanma akışı doğrulandı.
  - Aktif çekiliş mesajında katılımcı görüntüleme butonu eklendi.
  - Tag şartı yeni Discord guild tag sistemine göre metin istemeden çalışacak şekilde ayarlandı.
  - Süresi dolan veya mesajı eski kalan çekilişler için 30 saniyelik zamanlayıcı/senkron onarımı güçlendirildi.
