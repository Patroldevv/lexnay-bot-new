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
- [ ] [SİSTEM 8] Seviye Sistemi
- [ ] [SİSTEM 9] Partnerlik Sistemi
- [ ] [SİSTEM 10] Özel Oda Sistemi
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
- `/ceza-kategori`, prefix `ceza-kategori`
- `/ceza-uygula`, prefix `ceza-uygula`
- `/neden`
- `/sunucular-yasaklandığım` eski liste akışı olarak durur; Neden Sistemi içine taşınmıştır.

Moderasyon kayıt standardı:

- `Ceza ID` her sunucu için ayrı artar.
- `Global ID` Lexnay genelindeki tüm moderasyon işlemleri için tek sayaç olarak artar.
- Bot sahibi panelinden moderasyon log forumu ayarlanabilir.
- Global moderasyon logları forum içinde işlem türüne göre ayrı gönderilere düşer.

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
- `Neden yasaklandım`: kullanıcının botun görebildiği sunucularda neden yasaklandığını sebepleriyle gösterir; liste veya belirli sunucu ID sorgusu desteklenir.
- `Neden aramızda değil (yakında)`: bir üyenin sunucudan ayrılma sebebini gösterir; kendi ayrıldı, atıldı, yasaklandı veya bilinmiyor durumlarını ayırır.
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
