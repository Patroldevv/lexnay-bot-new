# Lexnay

Discord.js v14, TypeScript, SQLite ve Drizzle ORM ile geliştirilen public Discord bot projesi.

Bu dosya ana proje özeti olarak güncel tutulacak. Detaylı görev listesi, tamamlanan işler ve çalışma notları `chatgpt/` klasöründeki dosyalarda takip edilir:

- `chatgpt/prompt.md`: proje çalışma kuralları ve master prompt
- `chatgpt/yapilacaklar.md`: sistem bazlı checklist
- `chatgpt/tamamlananlar.md`: tamamlanan modül notları
- `chatgpt/notlar.md`: tarihli geliştirme notları
- `chatgpt/commit.md`: commit öncesi/sonrası devir kayıtları ve son yapan kişi notları

## Teknoloji

- Discord.js v14
- TypeScript
- SQLite + Drizzle ORM
- Node.js yerleşik `node:sqlite` runtime
- Prefix + slash hibrit komut altyapısı
- Sharding desteği
- RAM dostu cache/sweeper yaklaşımı

## Komut Standardı

- Komutlar sisteme göre slash, prefix veya hibrit olabilir.
- Prefix değeri `src/config.ts` içinden yönetilir.
- Botta kullanılan özel emojiler `src/emojiler.ts` içinden merkezi olarak yönetilir.
- Slash komut açıklamaları Türkçe karakterli ve kısa yazılır.
- Başlangıç terminal tablosunda alias isimleri gösterilmez; sadece ana komut adları listelenir.
- Slash deploy sırasında eski global komutlar temizlenir, ardından güncel komutlar yüklenir.

## Durum Özeti

- [x] [SİSTEM 1] Temel Altyapı & Bot Çekirdeği
- [ ] [SİSTEM 2] Bot Sahibi Özel Sunucu Yönetim & Arama Paneli
- [ ] [SİSTEM 3] Moderasyon Sistemleri
- [ ] [SİSTEM 4] Koruma Sistemleri
- [ ] [SİSTEM 5] HoneyPot Sistemi
- [ ] [SİSTEM 6] Kayıt Sistemi
- [ ] [SİSTEM 7] Ekonomi Sistemi
- [x] [SİSTEM 8] Seviye Sistemi (uygulama ve yerel doğrulama tamamlandı; canlı Discord kabulü açık)
- [ ] [SİSTEM 9] Partnerlik Sistemi
- [x] [SİSTEM 10] Özel Oda Sistemi (TempVoice; yerel doğrulama tamamlandı, canlı Discord kabulü açık)
- [ ] [SİSTEM 11] Destek Sistemi
- [x] [SİSTEM 12] Çekiliş Sistemi
- [ ] [SİSTEM 13] Sunucu Yedekleme Sistemi
- [ ] [SİSTEM 14] Sosyal Medya Bildirimleri
- [ ] [SİSTEM 15] Oto-Cevap Sistemi
- [ ] [SİSTEM 16] Yardımcı & Diğer Modüller
- [ ] [SİSTEM 17] Normal Log Sistemi
- [ ] [SİSTEM 18] Global Log Sistemi
- [ ] [SİSTEM 19] Neden Sistemi

## SİSTEM 3 Kapsamı

Moderasyon sistemi ceza işlemleri, ceza sicili, loglama, yetki rolleri, otomod ve kullanıcı bilgilendirme panellerini kapsar.

### Jail

- `l!jail-ayar` / `/jail-ayar`: ayar paneli. Prefix `jail-setup` da desteklenir. Sunucu sahibi veya yöneticiler düzenleyebilir.
- Roller bölümünden jail yetkili rollerini ve üye rolünü seç. Jail/üye rolü normal sunucu rolü olmalı, entegrasyon veya `@everyone` rolü olmamalı ve bot rolünün altında bulunmalı. Mevcut, izinleri kapalı bir jail rolü de seçilebilir; boş bırakılırsa `Jailed` oluşturulur.
- Rol ve kanal menüleri sayfa başına üç dropdown ile 75 seçenek gösterir. Yetkili rolü seçimleri diğer sayfalarda korunur; toplam sınır 25 yetkili rolüdür. `Yenile` güncel listeleri alır.
- `Otomatik Kur`: zorunlu üye rolü ve jail yetkili rolü seçilmeden başlamaz; eksik alanı panelde bildirir. Üye rolünün üzerinde jail rolü, listenin altında özel `Jail` kategorisi, `jail-sohbet` ve `jail-log` hazırlar. Tüm diğer metin/ses/kategori kanalları jail rolüne kapatılır. Logu yalnız yetkililer görür.
- `l!jail @üye 1 saat spam` veya `/jail kullanıcı:@üye süre:1 saat sebep:spam`: onaylı süreli jail. Süre boşsa süresiz; ID desteği vardır. En fazla 365 gün.
- `l!unjail @üye sebep` / `/unjail`: onaylı kaldırma ve uygun eski rollerin iadesi. İlk ayarsız `l!jail` paneli, kurulumdan sonra argümansız kullanım yardımını açar.
- Bildirim metni, varsayılan sebep ve görsel/GIF bağlantısı düzenlenebilir. Aktif kayıtlar beşerli sayfalanır. Yetkili rollerindeki değişiklik jail alanlarının erişimine uygulanır.
- Ayarlar, rol/kişisel kanal izni yedekleri ve süreler SQLite'ta kalır. Açılışta ve 30 saniyede bir cezalar kontrol edilir; yeniden katılan üyeye aktif jail tekrar uygulanır. Süresi dolmuş veya kaldırılmış üye sunucuda değilse rol iadesi dönüşünü bekler.
- `jail-ayar > Karantina`: yeni hesapları katılımda otomatik jaile alır. Varsayılan kapalıdır; jail kurulumu hazır/aktifken açılır. Hesap yaşı sınırı varsayılan 30 gün, ayarlanabilir aralık 1-365 gündür. Tam 30 günlük hesap varsayılan kurala takılmaz. Karantina yetkili `unjail` ile kaldırana kadar sürer.
- Karantina hesabın katıldığı andaki yaşını kullanır; bot kapalıyken katılanlar açılışta sayfalı üye taramasıyla bulunur. Açma/eşik değişikliği öncesi katılımlar etkilenmez. Botlar, sunucu sahibi, yöneticiler ve jail yetkili rolleri muaftır. `unjail` onayı yeniden katılım/restart sonrası korunur; bu kişi otomatik karantinaya tekrar alınmaz, elle jail uygulanabilir. Karantinayı kapatmak mevcut cezaları kaldırmaz.
- Sistem kapatılması yeni cezaları durdurur; mevcut cezaların takibi ve iadesi devam eder. Silinen/izinleri artırılan roller otomatik geri verilmez; bot hiyerarşisinden kaynaklanan geçici iade hataları tekrar denenir. Mevcut timeout kaldırılmaz ve bitmiş mute rolü yeniden verilmez.
- Seçilen jail sohbet/log kanallarının erişimleri kurulumda yeniden düzenlenir. Aktif veya iade bekleyen cezalarda jail/üye rolü ve kanal düzeni değiştirilemez; yetkili listesi güncellenebilir.
- `jail-ayar > Sıfırla`: silinecek kaynakları gösterip onay ister. Botun oluşturduğu doğrulanan jail rolü/kanalları ve boş kategorisi temizlenir; elle seçilen kaynaklar ve mevcut izinleri korunur. Aktif/bekleyen jail kayıtları önce tamamlanmalıdır. Ayarlar sıfırlanır, ceza sicili kalır; yarım temizlik panelden sürdürülebilir.
- Yeni slash tanımları için `npm run deploy:commands` gerekir. Geliştirmede gerçek sunucuya deploy veya canlı Discord işlemi yapılmadı.

Başlanan temel komutlar:

- `/ban`, prefix `ban`
- `/unban`, prefix `unban`
- `/kick`, prefix `kick`
- `/timeout`, prefix `timeout`
- `/untimeout`, prefix `untimeout`
- `/clear`, prefix `clear`
- `/warn`, prefix `warn`
- `/unwarn`, prefix `unwarn`
- `/mod-sicil`, prefix `sicil`
- `/ceza-bilgi`, prefix `ceza`
- `/ceza-kategori`, prefix `ceza-kategori`: Ceza kategorileri ve otomatik katlanan ceza zinciri yönetimi; 11 varsayılan kategori, 3 hazır şablon (`standart`, `katı`, `hafif`), detay kartı, autocomplete ve Components V2 yönetim paneli.
- `/ceza-uygula`, prefix `ceza-uygula`: Seçmeli kategori ve otomatik katlanan ceza zinciriyle kullanıcıya ceza uygulama; autocomplete kategori seçimi, canlı ihlal önizlemesi ve onaylı infaz akışı.
- `/neden`
- `/neden-aramızda-değil`, prefix `nedenaramızdadeğil`: Üyenin sunucudan ayrılma sebebini ve sunucu çıkış kayıtlarını Components V2 paneliyle gösterir.
- `/sunucular-yasaklandığım` eski liste akışı olarak durur; Neden Sistemi içine taşınmıştır.

Moderasyon kayıt standardı:

- `Ceza ID` her sunucu için ayrı artar.
- `Global ID` Lexnay genelindeki tüm moderasyon işlemleri için tek sayaç olarak artar.
- Bot sahibi panelinden moderasyon log forumu ayarlanabilir.
- Global moderasyon logları forum içinde işlem türüne göre ayrı gönderilere düşer.

## HoneyPot (Tuzak Kanal) Güvenlik Sistemi (SİSTEM 5)

- `l!honeypot` veya `/honeypot`: Sunucuya sızan botları ve yetkisiz selfbotları tespit etmek için özel tuzak kanal oluşturur ve denetler.
- `AI Destekli Uyarı Kartı`: Kanala Components V2 formatında `🤖 HONEYPOT AI - BURAYA MESAJ GÖNDERMEYİN` başlığıyla resmi uyarı kartı sabitlenir. Kart üzerinde `Kicks/Bans: X`, `🤖 AI: Aktif` ve `Toplam: X` canlı sayaç butonları yer alır.
- `Otomatik Kurulum` (`/honeypot kur` veya panelden `Otomatik Kanal Kur`): `#🍯・honeypot` kanalını açar, `@everyone` yazma iznini verir (otomasyon botlarını tuzağa çeker), uyarı kartını gönderir ve ayarları kaydeder.
- `İnfaz & Cezalandırma`: Kanala yetkisiz bir hesap yazdığı an mesaj derhal silinir, ayarlı yaptırım uygulanır (`Ban`, `Kick`, `Jail` veya `Timeout`), kullanıcıya DM gönderilir, moderasyon siciline ve global loga yazılır, kart sayacı canlı güncellenir.
- `Muafiyet`: Bot sahipleri, sunucu sahibi, Yönetici yetkilileri ve panelden ayarlanan muaf roller tuzağa düşmez.
- `Performans`: Bellek içi kanal ID cache (`honeypotChannelCache`) ile sunucudaki diğer normal kanallara sıfır gecikme/sıfır veritabanı yükü.

## Koruma Paneli

- `l!koruma` veya `/koruma`: Link Engel, Spam Engel, Büyük Harf, Emoji Spam, Mention Spam, Webhook Engel ve toplu etiket koruması. `l!koruma yardım` gerçek yardım panelini açar.
- `Ayarla` mod/işlem seçim menülerini, `Süre / Limit` yalnızca gerekli sayısal alanları açar. Ayarlar aynı mesajda güncellenir; işlem sırasında kontroller kaldırılır. Panel sahibi, mesaj, güncel yetki, süre ve revizyon kontrol edilir; eski panel başka panelin ayarlarını ezemez.
- Ayarlar SQLite'ta kalıcıdır. Yeniden başlatmada açık paneller yeniden açılmalıdır; spam sayacı ve kısa süreli tekrar/uyarı kayıtları RAM'dedir.
- Yeni ve düzenlenen mesajlar denetlenir. Birden fazla ihlalin işlemleri birleştirilir, mesaj tek kez silinir ve en uzun ayarlı timeout uygulanır; mevcut uzun timeout kısaltılmaz. Düzenlemeler spam sayacını artırmaz, yalnızca ek içeren yeni mesajlar sayılır.
- Link/Spam/Büyük Harf/Emoji/Mention filtrelerinde bot sahipleri, sunucu sahibi ve Administrator/ManageGuild/ManageMessages yetkilileri muaftır. Toplu etiket ve webhook korumasında sunucu sahibi/yönetici için otomatik muafiyet yoktur; bot sahipleri muaftır.
- `l!koruma > Link Engel > Muaf Roller`: Link, Spam, Büyük Harf, Emoji, Mention ve @everyone/@here için ayrı muaf rol listeleri vardır. Seçilen rollerden birini taşıyan üye yalnız ilgili otomatik filtreden muaf olur; diğer korumalar, manuel moderasyon ve DM müdahaleleri etkilenmez. Webhook mesajları rol muafiyetine dahil değildir.
- Rol ekleme Discord'un aranabilir rol menüsünden yapılır; her seçimde en fazla 25, sistem başına toplam 100 rol eklenebilir. Kaldırma listesi 25'er rol sayfalıdır; `Tümünü Temizle` onay ister. `Yenile` rol adlarını günceller; silinen roller listeden kaldırılabilir. `@everyone` muaf rol seçilemez. Ayarlar sunucu bazlı SQLite'ta kalır; bot yeniden başlatılınca sıfırlanmaz.
- Muaf trafik spam/emoji sayacına eklenmez, ceza veya yönetici saldırı DM'si üretmez. Mesaj düzenlemelerinde ve muafiyet tanımlı ihlale işlem uygulanmadan önce üyenin güncel rolleri kontrol edilir. Bekleyen timeout öncesi ayarlar yeniden okunur. Panel sahibinin yetkisi, eski seçimler ve eşzamanlı tıklamalar kontrol edilir; güncelleme sırasında kontroller kaldırılır.
- Emoji Spam: `Emoji Spam > Ayarla > Süre / Limit`. Varsayılan sınırlar mesaj başına 10 ve aynı kullanıcı/kanalda 5 saniyede toplam 20 emojidir; sınır aşıldığında işlem uygulanır. Toplam sınırına `0` yazmak yalnızca kısa süreli toplam kontrolünü kapatır. Mesaj sınırı 1-100, toplam sınırı 0-500, zaman aralığı 2-60 saniyedir.
- Emoji Spam başlangıçta kapalıdır; panelden açılır. Normal, hareketli özel ve birleşik Unicode emojiler sayılır; aynı mesajın düzenlenmesi sayıyı günceller, tekrar teslim edilen olaylar birikmez. Bot/webhook mesajları, tepkiler ve çıkartmalar bu filtreye dahil değildir. Silme/uyarı/timeout seçilebilir; varsayılan işlem silmedir. Ayarlar kalıcıdır, kısa süreli sayaçlar yeniden başlatmada veya emoji limitleri değiştiğinde temizlenir.
- Sıkı webhook modu eski incoming webhook mesajlarını da kapsar. Yeni/Değişen modu yeni webhookları ve hedefi doğrulanmış değişiklikleri kapsar. Application/follower webhookları normal webhook korumasında kapsam dışıdır. Webhook mesajının tokenını kullanan kişi tahmin edilmez; timeout yalnızca hedefi doğrulanmış oluşturma/düzenleme denetim kaydına dayanır.
- Toplu etiketli webhook mesajında silme zorunludur. Webhook izinleri eksikse mesaj silme ayrıca denenir; thread mesajında üst kanalın webhook izinleri kullanılır. Silme başarısızsa başarı olarak gösterilmez; uyarılar kanal/kullanıcı bazında 8 saniyede birleştirilir ve bildirim üretmez.
- `l!koruma > Yönetici Bildirim`: sunucu sahibi ve Yönetici yetkili üyelere koruma ihlalleri DM olarak gönderilir. Başlangıçta kapalıdır; `Aktif Et`, bildirim aralığı ve yalnız kendine `Test DM` seçenekleri vardır. Bu ayarları yalnız sunucu sahibi veya Yönetici değiştirebilir.
- İlk ihlal hemen, devam eden ihlaller varsayılan 120 saniyede toplu bildirilir. Aralık 30 saniye ile 1 saat arasında seçilebilir; aynı kaynak/kanalın 5 dakikalık tekrarları birleştirilir. Bildirimde en fazla 25 olay seçilir, kalan olaylar sonraki bildirime aktarılır. DM kapalıysa diğer yöneticilere gönderim devam eder; panelde teslim durumu görünür.
- DM'deki `Müdahale Et` ile 1 dakika, 10 dakika, 1 saat, 1 gün veya 7 gün timeout seçilip onaylanabilir; saldıran webhook için ayrı silme onayı vardır. Üyelik, güncel Yönetici yetkisi, rol sırası ve bot izinleri kontrol edilir. Sunucu sahibi, yöneticiler, botlar ve bot sahiplerine timeout uygulanmaz; mevcut uzun timeout kısaltılmaz. Webhook mesajını gönderen kişi tahmin edilmez.
- DM butonları alıcı/mesaj/sunucuya bağlı ve 1 saat geçerlidir. Ayarlar, olaylar ve müdahale kayıtları SQLite'ta saklanır; yeniden başlatmada geçerli DM'ler çalışır. Sistemi kapatıp açmak eski DM'leri yeniden yetkilendirmez. Yanıtı kaybolan müdahale tekrar cezaya dönüşmez; açılışta ve 30 saniyelik kontrolde hedef durumu okunur. DM'ler farklı shard'daki sunuculara da yönlendirilir.
- Yönetici listesi üye önbelleğine güvenmeden sayfalı alınır; alıcı ID'leri en fazla 5 dakika tutulur ve gönderim öncesi her alıcının yetkisi yeniden kontrol edilir. Yeni yöneticiler sonraki liste yenilemesinde dahil olur. Olay ayrıntıları en fazla 24 saat tutulur; 1 saatten eski gönderilmemiş olaylar yeni DM üretmez. Yoğunluk sınırı sunucu başına 250, toplam 10.000 olay kaydıdır; koruma yaptırımları bu sınırlardan etkilenmez. Timeout sicil kayıtları normal moderasyon geçmişinde kalır.
- Anti-Nuke sonraki aşama için planlandı; panelde `Planlandı/Yakında` görünür ve şu anda otomatik aksiyon almaz.
- `l!saglik`, `l!sağlık`, `l!sunucu-saglik` veya `/sunucu-saglik`: son 24 saatlik Sunucu Sağlık Paneli. Sunucuyu Yönet veya Yönetici izni ister. Genel, Koruma, Cezalar ve Üyeler görünümleri vardır; panel sahibi/mesaj/revizyon kontrolü ve yenileme bulunur.
- Sağlık paneli koruma ihlallerini, yeni üyeleri ve karantina uygulamalarını `guild_health_events` tablosunda 30 gün tutulan hafif sayaç satırlarıyla izler. Koruma sayacı bu özellik eklendikten sonraki olayları gösterir; moderasyon ceza sayıları mevcut `moderation_cases` sicilinden okunur.
- Panelde son 24 saat için şüpheli hareket sayısı, link/spam/caps/emoji/mention/webhook/@everyone dağılımı, yeni üye ve otomatik karantina sayısı, aktif ceza sayısı, en yoğun kanal/kullanıcı ve log/koruma/jail ayar durumu gösterilir.
- Otomatik doğrulama: `node --import tsx --test tests/emojiSpam.test.mjs tests/protection.test.mjs tests/managerAlerts.test.mjs tests/guildLogs.test.mjs tests/serverHealth.test.mjs`. Canlı Discord'da mobil görünüm, gerçek izin hiyerarşisi ve yoğun trafik doğrulaması ayrıca yapılmalıdır.

## Log Sistemleri

- Normal Log Sistemi sunucu bazlı çalışır; `l!koruma` içindeki `Log Kanalı` veya `l!log-ayar` panelinden yönetilir. `/log-ayar` da kod tarafında hazırdır; yeni slash komutu için komut kaydı güncellenmelidir.
- Mesaj silme/düzenleme/toplu silme, ses hareketleri, üye hareketleri, moderasyon, kanal/konu, rol, sunucu ayarları, koruma ve çekiliş olayları ayrı ayrı açılıp kapatılabilir; her türe özel kanal atanabilir.
- Kanal seçiminde sayfa başına dört menüyle 100 kanal gösterilir. Menü ve butonlar panel sahibine kilitlidir; işlemlerde güncel yetki ve kanal erişimi kontrol edilir.
- `l!log-ayar > Otomatik Kur > Kurulumu Başlat`, en alta `Lexnay Logları` kategorisi ve 11 türe özel metin kanalı kurar. Yeni kategori normal üyelere kapalıdır; kuran kişi, bot ve yöneticiler görür. Diğer yetkililere erişim Discord kategori izinlerinden verilebilir.
- Otomatik kurulum genel log sistemini açar ve tür hedeflerini değiştirir; kapattığın türler kapalı, önceki kanallar ve kayıtlar yerinde kalır. Yeniden kurulum yalnızca eksik kanalları oluşturur, botun kurduğu taşınmış kanalları kategoriye geri alır; mevcut özel izinler korunur.
- Kurulumun her adımı `guild_log_setup` tablosunda saklanır. Bot kapanırsa paneli yeniden açıp kurulumu başlatmak yeterlidir; eski kanallar kullanılır. Tüm kanallar hazır olmadan hedefler değiştirilmez. Kurulumu başlatanda `Sunucuyu Yönet` ve `Kanalları Yönet`, botta kanal oluşturma ve log gönderim izinleri aranır.
- Mesaj içeriği, yazar bilgisi ve ek bağlantıları SQLite arşivinde 30 gün tutulur. Temizlikte sunucu başına 20.000, toplam 100.000 mesaj sınırı uygulanır; Discord mesaj önbelleği sıfır kalır.
- İlk genel log kanalı kurulumu ve bot açılışında geçmiş taranır; `Geçmişi Tara` ile tekrar çalıştırılabilir. Erişilebilen her metin tabanlı kanal ve aktif konunun son 100 mesajı alınır. Önceden silinmiş ve hiç kaydedilmemiş içerik kurtarılamaz.
- Log kanalında `Kanalı Gör`, `Mesaj Gönder`, `Bağlantı Yerleştir`; toplu silme arşivi için `Dosya Ekle`, geçmiş taraması için kaynak kanallarda `Mesaj Geçmişini Oku` gerekir. Yetkili işlem kayıtları `Denetim Kaydını Gör` izniyle alınır.
- Silme olayında Discord tekil mesaj ile silen kişiyi birlikte bildirmez; yetkili silmeleri ayrı denetim kaydı olarak gösterilir, tahmini eşleştirme yapılmaz.
- Silme denetimi gateway eventi yanında silme sonrası gecikmeli REST kontrolüyle de çalışır. Aynı audit ID'sinin sayacı artarsa sadece yeni fark loglanır; açılışta eski sayaçlar başlangıç değeri olarak alınır. Kendi mesajını silme için Discord ayrı yetkili kaydı oluşturmaz.
- Log gönderimleri sınırlı kuyruktan yapılır; yoğunlukta atlanan olaylar özetlenir. Gönderim kuyruğu kalıcı değildir; bot kapalıyken oluşan tüm olayları Discord geriye dönük sağlamaz.
- Global Log Sistemi bot sahibi panelinden yönetilecek ve destek/global log sunucusundaki forum kanallarına yazacak.
- Bot sahibi panelinde global çekiliş ve moderasyon log forumları otomatik kurulabilir.
- Otomatik kurulumda `⎯⎯⎯⎯⎯⎯⎯⎯・Global Log・⎯⎯⎯⎯⎯⎯⎯⎯` kategorisi altında `📁︲lexnay︲çekiliş` ve `📁︲lexnay︲moderasyon` forumları açılır.
- Kurulum veya forum değiştirme sırasında çekiliş/moderasyon işlem türleri için hazır forum gönderileri oluşturulur; sonraki loglar bu gönderilerin altına yazılır.
- Global log paneli bot sahipleri tarafından `/sahip log` komutuyla yönetilir.
- Global log panelinde yalnızca kod tarafında mevcut olan log sistemleri gösterilir; henüz yapılmamış log türleri listelenmez.
- `Logları Ayarla` menüsünde mevcut log sistemleri seçilir ve seçilen sistem forum kanalına kurulabilir, yeni forum açabilir veya log atmayı durduracak şekilde deaktif edilebilir.
- Log forumları daha önce ayarlandıysa bot sahibi yeniden kurma veya mevcut forum kanallarıyla değiştirme akışına yönlendirilir.
- Bot sahibi panelinde log hedefleri kaldırılabilir; bu işlem forum kanalını silmez, sadece botun o hedefe log atmasını durdurur.
- Moderasyon global loglarında `Global ID` tutulur.
- Moderasyon global logları klasik embed olarak gönderilir; sunucu görseli sağ üstte gösterilir ve ID kopyalama işlemleri buton yerine seçim menüsünden yapılır.
- Moderasyon global loglarında sunucuya katıl butonu owner'a özel embed yanıtı döndürür; varsa vanity URL, yoksa tek kullanımlık davet oluşturulur.
- Çekiliş global logları işlem türüne göre forum gönderilerine ayrılır; tüm şart işlemleri tek gönderide toplanır.

## SİSTEM 19 Neden Sistemi

- `/neden`: Neden sistemi yardım panelini açar ve tüm neden komutlarını listeler.
- `Neden yasaklandım`: kullanıcının botun görebildiği sunucularda neden yasaklandığını sebepleriyle gösterir; shardlar arası liste veya belirli sunucu ID sorgusu desteklenir (başkasını sorgulama bot sahibi veya hedef sunucuda yetkili iznine tabidir).
- `Neden aramızda değil`: `/neden-aramızda-değil` (`nedenaramızdadeğil`) ve `/neden komut:Neden aramızda değil` ile üyenin sunucudan ayrılma sebebini veya sunucunun ayrılma listesini Components V2 paneliyle gösterir; `kendi ayrıldı`, `atıldı`, `yasaklandı` ve `bilinmiyor` durumlarını `member_leave_logs`, `moderation_cases` ve Discord audit loglarıyla eşleştirerek ayırır.
- `Neden ceza yedim (yakında)`: kullanıcının katıldığı tarihten itibaren timeout dahil yediği cezaları sunucu ID, ceza türü, yetkili, tarih ve sebep bilgileriyle listeler.

## Çalıştırma

Önce bağımlılıkları kur:

```bash
npm install
```

Geliştirme modu:

```bash
npm run dev
```

Shard geliştirme modu:

```bash
npm run dev:shard
```

Slash komutları deploy etmek:

```bash
npm run deploy:commands
```

Kontrol komutları:

```bash
npm run typecheck
npm run build
```

## Ortam

`.env` içinde gizli değerler tutulur:

```env
DISCORD_TOKEN=
SQLITE_PATH=./data/lexnay.sqlite
SUPPORT_SERVER_URL=
VOTE_URL=
```

Bot kimliği, owner ID listesi, prefix, sharding, presence ve SQLite dosya yolu `src/config.ts` içinden yönetilir.

## Seviye Sistemi

- `/rank [üye]`, prefix `rank`: Components V2 seviye profili, toplam/metin/ses XP, ilerleme ve sunucu sırası.
- `/top [sayfa]`, prefix `top`: onarlı, üyelik kontrollü sıralama.
- `/seviye panel`, prefix `seviye panel` / `seviye-ayar`: XP kuralları, seviye eğrisi, ses tavanı, hariç kanal/roller, yönetici rolleri, rol ödülleri ve bildirim kanalı.
- `/seviye xp-ver`, `xp-al`, `sıfırla`: güncel yetki kontrolü ve tek kullanımlık onayla profil yönetimi.
- Varsayılan kapalıdır; panelden açılır. Başlangıç: mesaj 15–25 XP/60 saniye, ses 5 XP/dakika ve günlük 120 dakika. Eğri toplam XP = `100 × seviye + 50 × seviye²`.
- Ses XP için aynı kanalda en az iki uygun insan gerekir; AFK, sağırlaştırılmış ve sunucu tarafından susturulmuş üyeler sayılmaz. Self-mute tek başına engel değildir. Offline süreye XP verilmez; günlük tavan UTC gününde yenilenir.
- Arayüzler mevcut Discord ikonlarıyla V2 formatındadır. `/rank`, prefix `rank` ve `seviye kart` canvas PNG kartını Components V2 Media Gallery içinde gösterir. Kartta avatar, seviye, sıra, metin/ses XP ve seviye ilerlemesi bulunur; görsel üretilemezse metinli profil gösterilir.
- Yeni çekilişler gerçek profil seviyesini okur; önceden oluşturulan çekilişler eski sayaç davranışını korur.
- Sunucudan ayrılan üyelerin XP'si korunur ve sıralamadan çıkarılır. Botun verdiği ödül rolleri izlenir; başarısız rol işlemleri kalıcı kuyruktan tekrar denenir.
- Uygulama, otomatik test, typecheck ve build tamamlandı. Slash komutlarının deploy edilmesi ve gerçek Discord ortamındaki shard/izin/mobil kabulü ayrıca yapılacak.

- Seviye yönetiminde bildirim kanalı, hariç kanallar/roller ve yönetici rolleri ayrı butonlardan açılır. Her sayfada en fazla dört dropdown, her dropdown’da 15 seçenek (toplam 60) gösterilir; sayfa değiştirmek diğer sayfalardaki seçimleri silmez. Ödül eklemek için seviye numarası girilip rol adıyla seçilir; mevcut ödüller listeden düzenlenir/kaldırılır.

- Rank kartı `@napi-rs/canvas` kullanır; Türkçe fontlar ve lisansları `assets/fonts/` içindedir. Dağıtımda `dist/` yanında `assets/` klasörü de korunmalıdır. Avatar isteği zaman/boyut sınırlarıyla alınır; yenileme eski görsel ekini değiştirir ve sıralamaya geçişte temizler.

- Prefix `seviye` kendi kartınızı, `seviye @üye` veya `seviye ID` hedefin kartını açar. `seviye panel` yönetim içindir. XP kuralları tek değerli ayrı mesaj/ses/zorluk formlarıyla; bildirim metni çok satırlı alanla düzenlenir.

## Sunucu Tagı Ödülü

- `/tag-odul` veya prefix `tag-ödül`: Components V2 panelinden Discord profilinde bu sunucunun Sunucu Tagı'nı taşıyan üyelere verilecek rol ve duyuru mesajı ayrı ayrı açılıp kapatılır.
- Rol ve kanal seçimi ayrı butonlarla açılır: sayfa başına dört dropdown, dropdown başına 15 seçenek (60/sayfa), yenileme, seçim temizleme ve ana panele dönüş bulunur. Mesaj şablonunda `{user}`, `{tag}` ve `{guild}` kullanılabilir.
- Üye tagı kaldırdığında yalnızca botun bu özellik kapsamında verdiği rol kaldırılır. Sistem sunucu başına bağımsızdır ve varsayılan kapalıdır.
- Tag değişimleri `userUpdate`, üye güncelleme/katılım ve cache dışında kalan üyeler için `guildMemberAvailable` üzerinden izlenir. Profil isteği başarısızsa rol değiştirilmez. Açılışta ve 30 saniyelik kontrollerde bilinen üyeler sunucu başına en fazla 20 kişiyle sırayla eşitlenir; geçmiş bildirimler yeniden gönderilmez.
- Jail rol iadesi tamamlanana kadar tag rolü işlemleri bekler. Rol hataları mesaj özelliğini engellemez. Yerel uygulama tamamlandı; canlı Discord kabulü ve slash deploy açık.

## Menü Rol ve Buton Rol Panelleri

- `/rol-panel` veya prefix `rol-panel`, `menü-rol` / `menu-rol`, `buton-rol`: sunucu sahibi ya da Sunucuyu Yönet + Rolleri Yönet yetkili üyeler yönetir. Her sunucuda en fazla 25 panel, her panelde en fazla 100 rol bulunabilir.
- Panel oluşturun; başlık/açıklama, sunulan roller, yayın kanalı ve davranışı ayarlayın. İsterseniz seçim sınırı, gerekli/yasaklı roller ve log kanalı ekleyin. **Önizle** ardından **Yayınla/Güncelle** kullanın. Taslak düzenlemesi yayındaki ayarları değiştirmez.
- Yönetim seçimleri dört dropdown × 15 seçenek, 60/sayfa düzenindedir. Bir menüdeki değişiklik diğer menü/sayfa seçimlerini korur. Üyelere menü görünümünde 60, buton görünümünde 20 rol/sayfa sunulur. **Rollerimi Yönet** kullanıcıya özel sayfalama ve güncel rol durumunu açar; ortak mesaj diğer üyeler için değişmez.
- **Çoklu / al-kaldır:** buton rolü açıp kapatır; menü yalnız kendi grubunu seçilen rollere göre günceller. **Tek rol:** bütün panelde tek rol tutulur. **Yalnız rol ver / kaldır:** sadece ilgili yönde işlem yapar. Alt sınır butonlarda 0–1, menülerde 0–15; üst sınır 1–100 (tek rolde 1). Alt sınır 0 ise üyeye panel rollerini temizleme kontrolü sunulur.
- Gerekli rollerden en az biri gerekir; yasaklı rollerden herhangi biri varsa kullanım reddedilir. Jail rol iadesi açık üyeler işlem yapamaz. Yönetim/moderasyon yetkisi taşıyan, entegrasyon ve hiyerarşiye aykırı roller sunulmaz; her rol işlemi sırasında güvenlik yeniden kontrol edilir.
- **Paneli Durdur** üyelerin erişimini keser. **Sil** onaylıdır; eski etkileşimleri iptal eder, üyelerin mevcut rollerini korur. Kalıcı mesajlar restart sonrası çalışır; geçici yönetim/üye ekranları yeniden açılır.
- Kısmi API hatası gerçek sonuçlarıyla kaydedilir; kullanıcı Yenile ile güncel rollerini görür. İşlem kayıtları 90 gün tutulur ve isteğe bağlı log kanalına gönderilir. Yerel uygulama tamamlandı; slash deploy ve canlı Discord masaüstü/mobil/izin kabulü açık.
- Seçim üst sınırı düşürüldüğünde fazla rolü olan üyeler, sınırın üzerindeyken yeni rol almadan rollerini kademeli azaltabilir. İşlem girişinde yayın kanalına erişim ve gerekli roller doğrulanır; tek rol değişimi kendi önkoşul rolünü kaldırıyorsa başlamış geçiş tamamlanabilir.
- Rol değişimi başarılı olup kişisel ekran yenilenemezse işlem sonucu korunur ve yalnız Yenile kontrolü gösterilir. Yayın sırasında yetki kaybı veya başka işlemden durdurma, panelin yanlışlıkla aktifleşmesini engeller.

## Ceza DM Ayarları

Durum: kaynak ve yerel regresyon denetimi tamamlandı (8 Kasım 2026); 9 ilgili test dosyasında 116 senaryo başarılı. Canlı kabul aşağıda ayrıca belirtilmiştir.

- Ceza onay/sonuç, ceza kategorisi, jail/mute ve sicil/ceza detay panellerindeki **Ceza DM** butonu, mevcut ceza ekranını koruyarak yalnız tıklayanın görebildiği Components V2 ayar panelini açar. Panel sahibine ve güncel Sunucuyu Yönet yetkisine göre erişim denetlenir.
- `/ceza-dm` veya prefix `ceza-dm` (`cezadm`, `ceza-dm-ayar`): sunucu sahibi ya da Sunucuyu Yönet yetkilisi aç/kapat, şablon düzenleme, önizleme, kendine deneme ve varsayılan şablona dönüş yapabilir. Varsayılan açıktır; ayarlar guild bazlıdır ve SQLite üzerinde tutulur.
- Mesaj değişkenleri: `{sunucu}`, `{uye}`, `{yetkili}`, `{islem}`, `{sebep}`, `{sure}`, `{durum}`, `{tarih}`, `{ceza_id}`. Şablon 1200 karakterle sınırlıdır; bilinmeyen değişken reddedilir. Bildirimler özel ikonlarla Components V2 olarak gönderilir ve mention bildirimleri kapalıdır.
- Ban/tempban/kick öncesi mesaj açıkça **işlem öncesi / uygulanacak** diye belirtilir. Warn, timeout, mute, jail ve kaldırma bildirimleri başarılı işlemden sonra gider. Süreli ban/mute/jail kaldırmaları da ortak ayarı kullanır. Kategori cezaları ve HoneyPot hedef bildirimleri çift DM oluşturmaz; HoneyPot'un kendi hedef bildirim ayarı da dikkate alınır.
- DM hatası cezayı durdurmaz. Hata mevcut Moderasyon log kanalına V2 olay olarak düşer; bu kanal `log-ayar` panelinden açık ve erişilebilir olmalıdır. Kanal yoksa teslimat sonucu DB ve terminalde tutulur. 50007, gizlilik/engelleme/erişim kısıtı olarak açıklanır; diğer API hataları kendi koduyla kaydedilir.
- İşlem anahtarı çift gönderimi engeller. Restart/ağ yanıtı kaybında sonucu belirsiz kalan teslimatlar otomatik tekrar gönderilmez. 90 günü aşan kayıtlar sınırlı temizlik turlarıyla silinir.
- Deneme yalnız ayarı kullanan kişiye gönderilir; genel DM kapalıyken de ayarı değiştirmeden denenebilir. Deneme aralığı 15 saniyedir. Yönetici güvenlik uyarıları ve destek bileti DM'leri kendi ayarlarını kullanır.
- Slash deploy ve canlı Discord (DM erişimi, masaüstü/mobil görünüm, gerçek ceza sırası) kabulü ayrıca yapılacaktır.

## Süreli Rol

`l!sureli-rol @kullanıcı` veya `l!sureli-rol kullanıcı-ID` hedefe bağlı Components V2 panelini açar. Slash karşılığı `/sureli-rol panel kullanici` şeklindedir. Üye dropdown’ı yoktur; dört adet 15 seçenekli rol listesiyle 60 rol/sayfa, süre formu ve sayfalı aktif kayıt listesi bulunur. Hedefsiz `l!sureli-rol` yönetim panelini ve kullanım bilgisini açar. Merkezi özel ikonlar kullanılır.

- `/sureli-rol ver kullanici rol sure [sebep]`: rol verir, süreyi SQLite'ta kalıcı takip eder.
- `/sureli-rol guncelle kullanici rol sure`: mevcut aktif kaydın süresini şu andan itibaren yeniler.
- `/sureli-rol sonlandir kullanici rol`: rolü geri alır ve kaydı kapatır.
- Prefix: `l!sureli-rol ver @üye @rol 2 gün 5 saat`; `guncelle` ve `sonlandir` aynı kullanıcı/rol etiketlerini veya ID kabul eder. Sebep slash komutunda girilebilir.

Süre 1 saniye–365 gündür. Rolleri Yönet ve rol/üye hiyerarşisi güncel verilerle kontrol edilir. Üyede zaten bulunan rol yeni kayıtla sahiplenilmez. Bot açılışta ve 30 saniyede bir süresi dolan/yarım kalan işlemleri kontrol eder; izin veya API hatasında kayıt korunur, hata panelde görünür ve tekrar denenir. Yarım kalan verme/kaldırma işlemleri güncel Discord durumuyla uzlaştırılır. Süre dolumu kesin saniyede değil, sonraki kontrol turunda gerçekleşir; Discord hız sınırları ve erişim sorunları geciktirebilir.

Başka sistemlerin de verdiği bir rol süre bitince kaldırılır; sistemler arasında ortak rol sahipliği yoktur. Sunucudan ayrılan üyeye yeniden katıldığında otomatik rol verilmez. Eski panel, başka yetkilinin değiştirdiği/yeniden oluşturduğu kayda müdahale edemez. Panel oturumu 10 dakikadır.

Slash deploy ve gerçek Discord üzerinde süre dolumu/restart/görünüm kabulü ayrıca bekliyor.

Süreli rol son denetimi: kaynak ve yerel testler tamamlandı; 15 süreli rol testi ve 14 ilgili panel regresyonu başarılı. Canlı Discord kabulü ayrıca açıktır.

## Gelişmiş Yardım

`l!yardım`, `l!yardim`, `l!help` veya `/yardım` gerçek yüklenen komutlardan beslenen Components V2 yardım panelini açar. `l!yardım sureli-rol` ve `/yardım arama:sureli-rol` ile doğrudan komut araması yapılır. Mevcut ana menünün Yardım seçimi de bu paneli açar.

- Kategoriler ve tekil komut sayıları yüklenen katalogdan hesaplanır; alias'lar ayrı komut sayılmaz.
- Sistem rehberleri kurulum sırasını, başlangıç örneklerini, yetki notlarını ve ilgili komutları gösterir. Yalnız mevcut komutlara bağlı rehberler görünür.
- Komut detayında prefix/slash kullanımı, alt komutlar, zorunlu/isteğe bağlı alanlar, alias ve yetki notları bulunur. Türkçe karakter ve takma adlarla arama desteklenir.
- Kategori, komut, arama ve uzun detaylar sayfalanır. Bot bilgileri V2 içinde görüntülenir; istatistikler süreç/shard kapsamıyla etiketlenir.
- Panel sahibi/mesaj/bağlam/revizyon ve 10 dakika oturum süresi kontrol edilir. Kapatma oturumu iptal eder. Başarısız mesaj güncellemesinde eski panel yeniden denenebilir.
- Slash ve ana menü geçişi özel panel açar. Bot sahibi komutları yalnız sahibinin özel slash panelinde veya DM yardımında görünür; herkese açık prefix mesajına eklenmez.
- Destek ve oy bağlantıları geçerli URL ayarlandığında görünür; bot davet bağlantısı mevcut client ID ile oluşturulur. Özel ikonlar merkezi ikon listesinden gelir, mention bildirimleri kapalıdır.

Son denetim tamamlandı (8 Kasım 2026): 16 yardım testi ve 29 ilgili panel regresyonu, typecheck/build/diff kontrolleri başarılı. Arama boşluk ve prefix büyük/küçük harf farkını tolere eder; özel katalog için etkileşimin gerçek ephemeral durumu kontrol edilir; uzun API hata metinleri sınırlandırılır. Slash komutuna yeni arama seçeneğinin yüklenmesi ve gerçek Discord masaüstü/mobil görünüm kabulü ayrıca bekliyor.

## Karşılama ve Ayrılma

`l!karşılama-panel`, `l!karşılama`, ASCII karşılıkları veya `/karsilama` yönetim panelini açar. Sunucuyu Yönet yetkisi gerekir. İlk kurulumda sistem kapalıdır; ayarlar SQLite'ta sunucu bazında korunur.

- Giriş kanal mesajı, ayrılma kanal mesajı ve karşılama DM'si ayrı açılır/kapatılır. Giriş ve ayrılma için ayrı kanal seçilebilir.
- Kanal seçimi dört dropdown × 15 kanal ve sayfalamayla çalışır; botun mesaj gönderebildiği ve yetkilinin görebildiği metin/duyuru kanalları gösterilir.
- Görünüm ekranında **Normal Metin** veya **V2 Kart** seçilir; seçim giriş, ayrılma ve DM için ortaktır. Normal Metin yalnız şablonu gönderir (2000 karakter sınırı). V2 Kart varsayılandır; mesaj ve bilgi alanları avatar yanında tek blokta gösterilir, aralarında avatar kaynaklı boşluk oluşmaz.
- Her tür için ayrı 1200 karakter şablon, kart için avatar/bilgi alanı aç-kapat ve HEX renk ayarı bulunur. Değişkenler: `{uye}`, `{uye_adi}`, `{uye_id}`, `{sunucu}`, `{uye_sayisi}`, `{hesap_tarihi}`, `{katilim_tarihi}`.
- Botlar varsayılan hariçtir. Mention bildirimi varsayılan kapalıdır; açıldığında yalnız gerçek giriş mesajında hedef üye bildirilir. Everyone/rol mention bildirimleri kapalıdır.
- Önizleme yalnız yetkiliye görünür. Kanal denemesi seçili gerçek kanala, DM denemesi yalnız ayarı yapan kişiye gider; Deneme başlığı ve 15 saniye kişi/sunucu cooldown vardır. Deneme sistemi açmaz.
- Panel sahip/sunucu/mesaj/revizyon/10 dakika TTL ile korunur. Eşzamanlı ayarlar CAS ile denetlenir. Sıfırlama açık onay ister; teslimat geçmişini yeniden göndermez.
- Üye girişinde karantina/AntiNuke kontrollerinden sonra üyelik doğrulanır. Aynı olay çift mesaj üretmez; yeniden katılım yeni oturumdur. Ayrılan/değişen katılım oturumuna ait bekleyen karşılama/DM atlanır. Kısmi ayrılma bilgisi güncel üyeliği bozamaz.
- Kanal ve DM bağımsız sonuçlandırılır. API reddi gerçek koduyla kaydedilir; gönderim sırasındaki belirsiz ağ sonucu pending olarak tutulur ve otomatik tekrar gönderilmez. Son sorun/belirsiz teslimat panelde görünür. 90 günü aşan kayıtlar sınırlı turlarla temizlenir.
- Bot kapalıyken kaçan giriş/ayrılmalar topluca yeniden gönderilmez. Eski üye kaydı olsa da sonradan gelen gerçek yeni oturum ayrılması işlenir.

Son kaynak ve yerel denetim tamamlandı (8 Kasım 2026): 27 karşılama testi ve 131 ilgili regresyon, typecheck/build/diff kontrolü başarılı. Bekleyen ayrılma mesajı sırasında üye yeniden katılırsa eski ayrılma bildirimi de atlanır. Gerçek Discord giriş/ayrılma/DM ve masaüstü/mobil kabulü ile slash deploy ayrıca bekliyor.

## AFK Sistemi (Klavyeden Uzakta)

`/afk [sebep]` ve `l!afk [sebep]` hibrit komutları ile çalışır. Kullanıcı klavyeden uzakta olduğunu belirterek AFK moduna geçer.

- **Kapsam:** Global AFK yapısı; kullanıcı bir sunucuda AFK olduğunda botun bulunduğu tüm sunucularda AFK olarak işaretlenir.
- **İsim Yönetimi:** Botun yetkisi ve rol hiyerarşisi uygunsa kullanıcının takma adının başına `[AFK]` eklenir (`[AFK] Kullanıcı`, 32 karakter sınırına uygun kırpılır). Sunucu sahibi veya botun üstündeki rollerde yetki yetmezse AFK kaydı yine de başarıyla oluşturulur.
- **Components V2 Arayüzü:** AFK'ya giriş, AFK'dan dönüş ve etiketleme bilgilendirmeleri Components V2 mimarisi (`container`, `section`, `thumbnail`, `textDisplay`) ve Discord özel emojileri ile hazırlanır.
- **AFK'dan Çıkış ve Koruma:**
  - Kullanıcı herhangi bir sunucuda yeni bir mesaj gönderdiğinde AFK modundan otomatik çıkarılır ve hoş geldin kartı gönderilir.
  - Varsa takma adı orijinal adına geri döndürülür.
  - Yanlışlıkla anında yazılan mesajların AFK'yı bozmaması için 5 saniyelik minimum koruma süresi (`AFK_GRACE_PERIOD_MS`) bulunur.
  - Komutun kendisi (`l!afk`) AFK'dan çıkış mesajı olarak sayılmaz.
  - Hoş geldin kartı sohbet akışını tıkamaması için 8 saniye sonra otomatik silinir.
- **Etiketlenme (Mention) Bildirimi:**
  - Bir mesajda AFK olan kullanıcı etiketlendiğinde bot kullanıcının AFK olduğunu, sebebini ve ne kadar süredir AFK olduğunu belirten Components V2 kartı gönderir.
  - Sohbet kirliliğini önlemek adına bildirim kartı 8 saniye sonra otomatik silinir.
  - Aynı kullanıcının aynı kanalda peş peşe etiketlenmesi durumunda 10 saniyelik kanal+kullanıcı cooldown koruması uygulanır.
- **Kalıcılık & Performans:** Veriler SQLite `afk_users` tablosunda saklanır, bot başlangıcında bellek içi önbelleğe (`afkCache`) yüklenir. Mesaj kontrolleri önbellekten sıfır gecikmeyle yürütülür.

