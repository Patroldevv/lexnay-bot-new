# Commit / Devir Kayıtları

Bu dosya commit öncesi ve sonrası proje devrini takip etmek için tutulur. Bundan sonra projede çalışan her yapay zeka veya kişi, commit atmadan önce yaptığı işi buraya yeni kayıt olarak eklemeli.

Her kayıt şu alanları içermeli:

- İşlemi yapan
- İşlem tarihi
- Commit tarihi
- Yapılan işler
- Test / doğrulama
- Git durumu
- Sonraki kişi için notlar

## 27 Ağustos 2026 Gün Sonu Kaydı

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 27.08.2026 10:18:57

Commit tarihi: 27.08.2026 10:22:12

### Yapılan işler

- Ana `README.md` dosyası proje özeti ve takip dosyalarıyla birlikte güncel tutulacak hale getirildi.
- `chatgpt/commit.md` devir kayıt dosyası oluşturuldu.
- `chatgpt/README.md` içine `commit.md` takip dosyası olarak eklendi.
- `chatgpt/notlar.md` dosyasına gün sonu devir kaydı yazıldı.
- Global log sistemi `/sahip log` alt komutuna taşındı; `/sahip panel` sade owner paneli olarak bırakıldı.
- Global log panelinde sadece mevcut çalışan loglar gösterilecek şekilde düzenlendi: `ban-log`, `mute-log`, `mod-log`, `çekiliş-log`.
- Global log kurulumu kategori ve forum kanallarını oluşturacak şekilde hazırlandı:
  - Kategori: `⎯⎯⎯⎯⎯⎯⎯⎯・Global Log・⎯⎯⎯⎯⎯⎯⎯⎯`
  - Forum: `📁︲lexnay︲moderasyon`
  - Forum: `📁︲lexnay︲çekiliş`
- Log forumları daha önce kurulduysa tekrar basıldığında direkt yeni kanal açmak yerine yeniden kurma veya mevcut forumla değiştirme akışı eklendi.
- Çekiliş global logları forum gönderilerine bağlandı; şart işlemleri tek gönderide toplanacak şekilde ayrıldı.
- Moderasyon global logları klasik embed formatına çevrildi.
- Moderasyon global log embedlerine sağ üstte sunucu görseli, footerda Lexnay bot profil fotoğrafı ve `Lexnay Log Sistemi` metni eklendi.
- Moderasyon global log alan sırası işlem, yetkili, hedef, sebep, süre, işlem tarihi, sunucu, Ceza ID ve Global ID olarak düzenlendi.
- Moderasyon global loglarında ID kopyalama butonları kaldırıldı; yerine seçim menüsüyle Global ID, Ceza ID, Sunucu ID ve Kullanıcı ID kopyalama akışı eklendi.
- Moderasyon global loglarında `Sunucuya Katıl` butonu owner'a özel klasik embed yanıt döndürür; varsa vanity URL, yoksa tek kullanımlık davet linki üretir.
- Davet yanıtında davetin geçerlilik/bitiş tarihi gösterilecek şekilde düzenleme yapıldı.
- Moderasyon ceza kayıtlarında `Ceza ID` sunucu bazlı, `Global ID` Lexnay geneli artacak şekilde ayrıldı.
- `/neden` komutu yardım paneline çevrildi.
- Neden sistemi kapsamına `Neden yasaklandım`, `Neden aramızda değil (yakında)` ve `Neden ceza yedim (yakında)` yazıldı.
- `sunucular-yasaklandığım` akışı Neden Sistemi içine dahil edildi; belirli sunucu ID sorgusunda Lexnay sunucuda yoksa veya kullanıcı yasaklı değilse buna göre cevap dönüyor.
- Botta kullanılan özel emojiler `src/emojiler.ts` üzerinden merkezi yönetilecek şekilde notlandı ve uygulama genelinde kullanılmaya başlandı.
- Başlangıç terminal komut tablosunda alias kalabalığı kaldırıldı.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- Slash komut şeması değiştiğinde `npm run deploy:commands` çalıştırıldı; son deployda global komutlar temizlenip güncel komutlar yüklendi.
- Son footer değişikliği slash şeması değiştirmediği için tekrar deploy gerektirmedi.

### Git durumu

- `.git` klasörü tekrar kontrol edildi ve bulundu.
- Remote: `https://github.com/Crypteding/Lexnay-Private.git`
- Branch: `main`
- Commit ve push işlemi bu kayıt güncellendikten sonra yapılacak.

### Sonraki kişi için notlar

- Kod değişikliği sonrası `npm run typecheck` ve `npm run build` çalıştırılmalı.
- Slash komut adı, açıklaması, option veya subcommand değişirse `npm run deploy:commands` çalıştırılmalı.
- Commit atmadan önce bu dosyaya yeni kayıt eklenmeli; commit başarılıysa `Commit tarihi` gerçek commit zamanı veya commit hash ile güncellenmeli.
- Ana `README.md`, `chatgpt/notlar.md`, `chatgpt/yapilacaklar.md` ve gerekiyorsa `chatgpt/tamamlananlar.md` her iş sonunda güncel bırakılmalı.

## 27 Ağustos 2026 Data Klasörü Git Ayarı

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 27.08.2026 13:14:49

Commit tarihi: 27.08.2026 13:14:49

### Yapılan işler

- `data/` klasörünün GitHub'a gitmesi için `data/.gitkeep` dosyası eklendi.
- `.gitignore` içinde `data/*.sqlite*` kuralı korunarak SQLite veritabanı dosyalarının repoya girmemesi sağlandı.
- `.gitignore` içine `!data/.gitkeep` istisnası eklendi.
- Görseldeki eksik sistemler `chatgpt/yapilacaklar.md` içine sadece yapılacak madde olarak eklendi: süreli rol, toplu rol, rank/seviye detayları, davet takibi, doğum günü, not, hatırlatıcı, istatistik, tag, menü rol ve buton rol.

### Not

- `lexnay.sqlite` asıl SQLite veritabanı dosyasıdır ve repoya gitmemelidir.
- `lexnay.sqlite-wal` SQLite WAL modunun yazma günlüğü dosyasıdır; canlı kullanımda oluşur ve repoya gitmemelidir.
- `lexnay.sqlite-shm` SQLite WAL modunun paylaşımlı bellek dosyasıdır; canlı kullanımda oluşur ve repoya gitmemelidir.

### Test / doğrulama

- `git check-ignore -v` ile `lexnay.sqlite`, `lexnay.sqlite-wal` ve `lexnay.sqlite-shm` dosyalarının ignore edildiği doğrulandı.
- `data/.gitkeep` dosyasının ignore istisnası olarak Git tarafından görüldüğü doğrulandı.

### Git durumu

- Bu kayıt sonrası değişiklikler commitlenip `origin/main` üzerine pushlanacak.

## 27 Ağustos 2026 PostgreSQL Geçişi

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 27.08.2026

Commit tarihi: 28.08.2026 21:23:06

### Yapılan işler

- Runtime veritabanı bağlantısı SQLite'tan PostgreSQL'e taşındı.
- `pg` ve `@types/pg` paketleri eklendi.
- Drizzle schema dosyaları `sqlite-core` yerine `pg-core` kullanacak şekilde güncellendi.
- JSON alanları PostgreSQL tarafında `jsonb`, tarih alanları `timestamptz`, boolean alanlar gerçek `boolean` olarak tanımlandı.
- `DATABASE_URL`, `DATABASE_MAX_CONNECTIONS` ve `DATABASE_SSL` ortam ayarları eklendi.
- `src/database/index.ts` PostgreSQL `Pool` ve `drizzle-orm/node-postgres` ile yeniden yazıldı.
- Uygulama açılışında PostgreSQL tablolarını hazırlayan migration runner eklendi.
- `npm run db:migrate` komutu PostgreSQL bağlantısını doğrulayıp tabloları hazırlayacak hale getirildi.
- Startup banner ve kullanıcı hata metinlerinde SQLite ifadeleri PostgreSQL olarak güncellendi.

### Test / doğrulama

- `npm run typecheck` çalıştırılacak.
- `npm run build` çalıştırılacak.
- Gerçek `DATABASE_URL` girilmeden canlı bağlantı testi yapılamaz.

### Git durumu

- Kullanıcı özellikle istemediği için bu aşamada GitHub'a push yapılmayacak.

## 27 Ağustos 2026 Moderasyon Girdi ve Yetkili Rol Güncellemesi

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 27.08.2026 13:27:44

Commit tarihi: 27.08.2026 13:27:44

### Yapılan işler

- `/ban` slash komutu kullanıcı seçimi veya ID ile çalışacak şekilde güncellendi.
- `/ban` komutuna opsiyonel süre alanı eklendi; süre verilirse ban kaydı süreli ban olarak tutulur.
- `/ban` komutuna mesaj silme ayarı eklendi: mesaj silme yok, son 1 saat, 6 saat, 12 saat, 1 gün, 3 gün veya 7 gün.
- `/unban` slash komutu kullanıcı seçimi veya ID ile çalışacak şekilde güncellendi.
- `/kick` slash komutu kullanıcı seçimi veya ID ile çalışacak şekilde güncellendi.
- Moderasyon komutlarında ayarlı moderatör rolü de native Discord izinleriyle birlikte yetkili sayılacak şekilde izin kontrolü güncellendi.
- `moderation_settings` tablosu eklendi; moderasyon yetkili rolleri `guild_id` bazlı tutulur.
- `/yetkili-ayarla` komutu eklendi. Sadece sunucu sahibi açabilir ve role select/search paneliyle moderatör rollerini seçer.
- Süreli banlar için bot açılışında ve 30 saniyede bir çalışan moderasyon scheduler eklendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `npm run deploy:commands` başarılı çalıştı; 16 güncel global slash komutu deploy edildi.

### Git durumu

- Bu kayıt sonrası değişiklikler commitlenip `origin/main` üzerine pushlanacak.

## 27 Ağustos 2026 PostgreSQL Geri Alma

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 27.08.2026

Commit tarihi: 28.08.2026 21:23:06

### Yapılan işler

- Kullanıcı isteğiyle PostgreSQL geçişi geri alındı.
- `pg` ve `@types/pg` paketleri kaldırıldı.
- Drizzle schema dosyaları tekrar `sqlite-core` yapısına çevrildi.
- Runtime veritabanı bağlantısı tekrar `node:sqlite` + `drizzle-orm/sqlite-proxy` olarak ayarlandı.
- `DATABASE_URL`, `DATABASE_MAX_CONNECTIONS` ve `DATABASE_SSL` yerine `SQLITE_PATH=./data/lexnay.sqlite` düzenine dönüldü.
- GitHub üzerinde eski SQLite veritabanı dosyası aranıp kontrol edildi; repo geçmişinde yalnızca `data/.gitkeep` takip edildiği için indirilecek SQLite içeriği bulunmadı.

### Test / doğrulama

- `npm run typecheck` çalıştırılacak.
- `npm run build` çalıştırılacak.

### Git durumu

- Kullanıcı özellikle istemediği için bu aşamada GitHub'a push yapılmayacak.

## 27 Ağustos 2026 Kanal Moderasyon Komutları

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 27.08.2026 19:24:41

Commit tarihi: 27.08.2026 19:24:41

### Yapılan işler

- `/slowmode` slash komutu ve `slowmode`, `yavaşmod`, `yavasmod` prefix aliasları eklendi.
- `/lock` slash komutu ve `lock`, `kilit` prefix aliasları eklendi.
- `/unlock` slash komutu ve `unlock`, `kilitaç`, `kilitac` prefix aliasları eklendi.
- Kanal moderasyon işlemleri için ortak `src/utils/channelModerationActions.ts` helper dosyası oluşturuldu.
- Slowmode süre parserı eklendi; `10sn`, `5dk`, `1 saat`, `0`, `kapat` gibi değerleri destekler ve Discord'un 6 saat sınırını uygular.
- Kanal işlemleri için bot `Kanalları Yönet` yetkisi, kullanıcı native izinleri ve ayarlı moderasyon rolü kontrolleri eklendi.
- Zaten kilitli kanala tekrar lock, kilitli olmayan kanala unlock ve aynı slowmode değerini tekrar verme işlemleri engellendi.
- Kanal işlemleri `moderation_cases` ve `moderation_case_logs` tablolarına `slowmode`, `lock`, `unlock` türleriyle yazılır.
- Kanal işlemleri global moderasyon log forumuna gönderilir; log hedefi kullanıcı mention yerine kanal mention olarak gösterilir.
- `src/emojiler.ts` içine `duzenle` ve `kanal` emojileri eklendi.
- `chatgpt/yapilacaklar.md`, `chatgpt/tamamlananlar.md` ve `chatgpt/notlar.md` dosyaları güncellendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `npm run deploy:commands` başarılı çalıştı; 19 güncel global slash komutu deploy edildi.

### Git durumu

- Bu kayıt sonrası değişiklikler commitlenip `origin/main` üzerine pushlanacak.

### Sonraki kişi için notlar

- Lock/unlock komutları canlı Discord üzerinde kanal overwrite durumuyla test edilmeli.
- Slowmode komutu canlı Discord üzerinde açık/kapalı ve aynı değer senaryolarıyla test edilmeli.
- Kanal moderasyon işlemleri global log forumuna doğru başlık ve kanal mention formatıyla düşüyor mu kontrol edilmeli.

## 28 Ağustos 2026 Mute/Unmute Moderasyon Sistemi

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 28.08.2026

Commit tarihi: 28.08.2026 21:23:06

### Yapılan işler

- `/mute` slash komutu ve `mute`, `sustur` prefix aliasları eklendi.
- `/unmute` slash komutu ve `unmute`, `susturmakaldır`, `susturmakaldir` prefix aliasları eklendi.
- `/mute-ayar` slash komutu ve `mute-ayar`, `muteayar`, `susturma-ayar`, `susturmaayar` prefix aliasları eklendi.
- Mute sistemi rol tabanlı olacak şekilde sadeleştirildi; timeout modu kaldırıldı ve timeout işlemleri ayrı `/timeout` / prefix `timeout` komutunda bırakıldı.
- İlk hedefsiz `mute` kullanımında mute rolü ayarlı değilse Components V2 ayar paneli açılır; ayarlıysa kullanım embed'i döner.
- Mute ayar panelinden manuel mute rolü seçme ve otomatik `Muted` rolü oluşturma akışı eklendi.
- Otomatik kurulum seçilen referans rolün üstüne `Muted` rolü oluşturur ve kanallarda mesaj/thread/tepki/ses konuşma izinlerini kapatmaya çalışır.
- Çok rollü sunucular için rol seçimi 3 dropdown x 25 seçenek olacak şekilde sayfa başına 75 role çıkarıldı.
- Önceki/sonraki sayfa butonları panel mesajını düzenler; işlem sırasında eski buton/dropdownlar geçici işlem ekranıyla kaldırılır.
- Duplicate `custom_id` hataları düzeltildi; sayfa göstergesi, yenile, önceki ve sonraki butonları ayrı aksiyon ID'leri kullanır.
- Panel custom ID'leri paneli açan kullanıcı ID'siyle kilitlendi; başka kullanıcıların paneli kullanması engellendi.
- Bot restart sonrası mute/unmute/ayar paneli açılırken Discord rol listesi taze çekilir; silinmiş mute veya referans rol kayıtları SQLite içinden temizlenir.
- Süreli rol mute kayıtları `moderation_cases` içinde tutulur ve 30 saniyelik moderasyon scheduler içinde süresi dolunca otomatik kaldırılır.
- Mute/unmute işlemleri `moderation_cases`, `moderation_case_logs` ve global moderasyon log forumuna yazılır.
- `chatgpt/yapilacaklar.md`, `chatgpt/tamamlananlar.md` ve `chatgpt/notlar.md` dosyaları güncellendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `npm run deploy:commands` başarılı çalıştı; 22 güncel global slash komutu deploy edildi.

### Git durumu

- Kullanıcı push istemediği için bu aşamada GitHub'a push yapılmayacak.

### Sonraki kişi için notlar

- Canlı Discord üzerinde başka kullanıcıyla mute ayar paneli buton/dropdown kilidi test edilmeli.
- 100+ rol bulunan sunucuda sayfalı dropdown akışı ve duplicate custom ID hatasının bittiği test edilmeli.
- Otomatik mute rolü kurulumunda kanal permission overwrite sayıları canlı sunucuda kontrol edilmeli.

## 28 Ağustos 2026 Nick Moderasyon Komutu

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 28.08.2026

Commit tarihi: 28.08.2026 21:23:06

### Yapılan işler

- `/nick` slash komutu eklendi.
- `nick`, `isim`, `takmaad` ve `takma-ad` prefix aliasları eklendi.
- Slash komutta hedef için kullanıcı seçimi veya ID desteği eklendi.
- Prefix kullanımında `l!nick <@kullanıcı/id> <takma ad>` formatı desteklendi; sebep alınmaz.
- Kendi takma adını değiştiren kullanıcıda `Takma Ad Değiştir` yetkisi kontrol edilir.
- Başka kullanıcının takma adını değiştirmek için `Takma Adları Yönet` yetkisi veya ayarlı moderasyon rolü gerekir.
- Botun `Takma Adları Yönet` yetkisi, bot rol hiyerarşisi ve yetkili rol hiyerarşisi kontrol edilir.
- Hedefin sunucuda bulunması, 32 karakter sınırı, bot/sunucu sahibi/owner koruması ve aynı nicke tekrar işlem engeli eklendi.
- İşlem onay panelinden sonra uygulanır; eski/yeni takma ad `moderation_cases` metadata alanına ve global moderasyon loguna yazılır.
- Owner global moderasyon log forumu için `nick` log grubu ve etiketleri eklendi.
- `chatgpt/yapilacaklar.md`, `chatgpt/tamamlananlar.md` ve `chatgpt/notlar.md` dosyaları güncellendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `npm run deploy:commands` başarılı çalıştı; 23 güncel global slash komutu deploy edildi.

### Git durumu

- Kullanıcı push istemediği için bu aşamada GitHub'a push yapılmayacak.

### Sonraki kişi için notlar

- Nick komutu canlı Discord üzerinde kendi nicki, başkasının nicki, yetkisiz kullanıcı ve rol hiyerarşisi senaryolarıyla test edilmeli.

## 1 Eylül 2026 Tempban Moderasyon Komutu

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 01.09.2026

Commit tarihi: 01.09.2026 22:47:10

### Yapılan işler

- `/tempban` slash komutu eklendi.
- `tempban`, `geçiciban`, `geciciban`, `süreliban` ve `sureliban` prefix aliasları eklendi.
- Slash kullanımda süre zorunlu, kullanıcı veya ID opsiyonel hedef olarak desteklenir.
- Prefix kullanımda `l!tempban <@kullanıcı/id> <süre> [sebep]` formatı desteklendi.
- Süre parserı tempban için 365 güne kadar çalışacak şekilde genişletildi; timeout komutu 28 gün sınırında kalır.
- Mesaj silme ayarı ban komutuyla aynı seçenekleri destekler.
- İşlem onay panelinden sonra uygulanır ve `moderation_cases` içine `tempban` tipiyle yazılır.
- Süresi dolan `ban` ve `tempban` kayıtları bot açılışında ve 30 saniyelik scheduler içinde otomatik unban edilir.
- Bot kapalıyken biriken süresi dolmuş tüm `ban/tempban` kayıtları 100'lük batch döngüsüyle tamamı bitene kadar kontrol edilir.
- Bulunamayan sunucu veya Discord API hatası olan kayıtlar aktif bırakılır ve sonraki sweep'te tekrar denenir.
- Moderasyon sweep'i üst üste binmeyecek şekilde runtime kilidine alındı.
- Owner global moderasyon log forumu için `tempban` log grubu ve etiketi eklendi.
- `chatgpt/yapilacaklar.md`, `chatgpt/tamamlananlar.md` ve `chatgpt/notlar.md` dosyaları güncellendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `git diff --check` temiz çıktı; sadece Windows satır sonu uyarısı görüldü.
- SQLite `protection_settings` tablosunda `webhook_*` kolonları kontrol edildi.
- `npm run build` başarılı çalıştı.
- `npm run deploy:commands` başarılı çalıştı; 24 güncel global slash komutu deploy edildi.

### Git durumu

- Kullanıcı push istemediği için bu aşamada GitHub'a push yapılmayacak.

### Sonraki kişi için notlar

- Tempban komutu canlı Discord üzerinde süre dolumu, bot restart sonrası toparlama, zaten banlı kullanıcı ve manuel unban senaryolarıyla test edilmeli.

## 1 Eylül 2026 Koruma Genel Paneli

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 01.09.2026

Commit tarihi: 01.09.2026 22:47:10

### Yapılan işler

- `/koruma` slash komutu eklendi.
- `koruma` ve `protection` prefix aliasları eklendi.
- Koruma genel durum paneli klasik embed ve select menüyle hazırlandı.
- Panelde Link Engel, Spam Engel, Büyük Harf, Emoji Spam, Mention Spam, Webhook Engel, @everyone/@here Engel, Anti-Nuke, Yönetici Bildirim ve Log Kanalı seçenekleri gösterilir.
- `ca_mesaj`, `uyari`, `link`, `sistem` ve `dt_koruma` custom emojileri `emojiler.protection` grubuna eklendi ve panelde kullanıldı.
- Tüm koruma sistemleri şimdilik `Kapalı` görünür; gerçek koruma motorları bağlanmadı.
- Dropdown seçimi aynı mesajı detay paneline günceller.
- Dropdown paneli açan kullanıcıya kilitlendi.
- `chatgpt/yapilacaklar.md`, `chatgpt/tamamlananlar.md` ve `chatgpt/notlar.md` dosyaları güncellendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `npm run deploy:commands` başarılı çalıştı; 25 güncel global slash komutu deploy edildi.

### Git durumu

- Kullanıcı push istemediği için bu aşamada GitHub'a push yapılmayacak.

### Sonraki kişi için notlar

- Koruma paneli canlı Discord üzerinde `!koruma`, `/koruma` ve dropdown seçimiyle test edilmeli.
- Koruma motorları sonraki adımda SQLite ayarlarıyla gerçek işlevlere bağlanmalı.

## 5 Eylül 2026 Koruma Link Engel, Spam Engel, Büyük Harf ve Mention Spam

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 05.09.2026

Commit tarihi: 05.09.2026

### Yapılan işler

- Link Engel gerçek koruma motoruna bağlandı.
- Link Engel ayarları `protection_settings` tablosunda guild bazlı tutulur.
- Link Engel modları eklendi: `all` tüm linkler, `discord` Discord davet/linkleri.
- Link Engel aksiyonları eklendi: `delete`, `warn`, `timeout`.
- Link Engel panelindeki aktif/pasif butonu duruma göre gri/yeşil görünür.
- Link Engel uyarısı düz yazı yerine klasik embed olarak gönderilir ve kısa süre sonra silinir.
- Mention Spam gerçek koruma motoruna bağlandı.
- Mention Spam ayarları eklendi: mention limiti, aksiyonlar ve timeout süresi.
- Mention sayımı ham mesajdaki mention tokenlarını sayar; aynı kişiyi tekrar tekrar etiketleme de spam limitine dahil edilir.
- Prefix `koruma` dahil koruma paneli açma ve buton/modal kullanımı yetki kontrolüne bağlandı.
- `/koruma` slash komutu DM'de kapatıldı.
- Bilinmeyen koruma modal custom ID'leri cevapsız kalmayacak şekilde ephemeral hata döner.
- Koruma ayar okumalarına 15 saniyelik cache eklendi; ayar kaydedilince cache anında güncellenir.
- Spam Engel gerçek koruma motoruna bağlandı.
- Spam Engel ayarları eklendi: mesaj limiti, zaman penceresi, aynı mesaj tekrar limiti, aksiyonlar ve timeout süresi.
- Spam takip sistemi kullanıcı + kanal bazlı çalışır; kısa süreli flood ve aynı mesaj tekrarı ayrı ayrı yakalanır.
- Spam Engel ayarları `protection_settings` tablosunda guild bazlı saklanır ve eski SQLite dosyalarına kolon migrationları eklendi.
- Büyük Harf Engel gerçek koruma motoruna bağlandı.
- Büyük Harf ayarları eklendi: büyük harf oranı, minimum harf sayısı, aksiyonlar ve timeout süresi.
- Büyük Harf oran hesabı link, mention ve custom emoji parçalarını oran dışı bırakır; Türkçe büyük/küçük harf dönüşümünü kullanır.
- Büyük Harf ayarları `protection_settings` tablosunda guild bazlı saklanır ve eski SQLite dosyalarına kolon migrationları eklendi.
- `chatgpt/notlar.md`, `chatgpt/yapilacaklar.md`, `chatgpt/tamamlananlar.md` ve bu devir kaydı güncellendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `npm run deploy:commands` başarılı çalıştı; `/koruma` DM kapatma ayarı global slash komutlarına yansıtıldı.
- Prefix alias çakışması kontrol edildi, çakışma bulunmadı.
- SQLite `protection_settings` tablo kolonları kontrol edildi.
- `git diff --check` temiz çıktı; sadece Windows satır sonu uyarısı görüldü.

### Git durumu

- Bu kayıt henüz commit/push yapılmadı; kullanıcı istediğinde `origin/main` üzerine gönderilecek.

### Sonraki kişi için notlar

- Canlı Discord üzerinde Link Engel `all` ve `discord` modları ayrı ayrı test edilmeli.
- Spam Engel mesaj limiti, tekrar limiti, warn/delete/timeout kombinasyonları canlı Discord üzerinde test edilmeli.
- Büyük Harf Engel oran, minimum harf ve warn/delete/timeout kombinasyonları canlı Discord üzerinde test edilmeli.
- Mention Spam limit, warn/delete/timeout kombinasyonları canlı Discord üzerinde test edilmeli.
- Koruma olayları ileride normal/global log sistemlerine bağlanmalı.

## 6 Eylül 2026 Koruma Webhook Engel

İşlemi yapan: Codex (GPT-5)

İşlem tarihi: 06.09.2026

Commit tarihi: Henüz commitlenmedi

### Yapılan işler

- Webhook Engel gerçek koruma motoruna bağlandı.
- `webhooksUpdate` eventi eklendi; kanal webhook değişimlerinde koruma sistemi çalışır.
- Webhook oluşturma/düzenleme için audit log üzerinden yapan kişi ve hedef webhook bulunmaya çalışılır.
- Sunucu sahibi/yönetici olsa bile oluşturulan veya düzenlenen webhook politika gereği temizlenir; sadece botun kendi işlemi ve bot owner bypass edilir.
- Botta `Webhookları Yönet` yoksa işlem zorlanmaz, loga anlaşılır uyarı düşer.
- Botta `Denetim Kaydını Görüntüle` yoksa yeni webhook zaman penceresiyle şüpheli webhooklar temizlenir.
- Webhook mesajları da koruma akışına alındı; strict modda var olan webhook ile saldırı mesajı atılırsa mesaj ve webhook temizlenebilir.
- Webhook Engel ayarları eklendi: `strict`/`suspicious` modları, `delete`/`warn`/`timeout` aksiyonları, timeout süresi ve yeni webhook zaman penceresi.
- Webhook ayarları `protection_settings` tablosunda guild bazlı saklanır ve eski SQLite dosyalarına kolon migrationları eklendi.
- @everyone/@here Engel gerçek koruma motoruna bağlandı.
- @everyone/@here Engel normal mesajlarda toplu bildirim etiketlerini yakalar; sistem açıksa sunucu sahibi/yönetici için de politika uygulanır.
- @everyone/@here Engel webhook mesajlarına dahil edildi; webhook üzerinden toplu bildirim atılırsa mesajı ve webhook'u temizlemeye çalışır.
- @everyone/@here ayarları `protection_settings` tablosunda guild bazlı saklanır ve eski SQLite dosyalarına kolon migrationları eklendi.
- Webhook üzerinden `@everyone/@here` atılırsa botta `Webhookları Yönet` olmasa bile mesaj silme akışı çalışır; webhook silme izni varsa ayrıca webhook da temizlenir.
- `@everyone!` ve `@here.` gibi noktalama eklenmiş toplu bildirim denemeleri de yakalanır.
- Koruma ayar modalları kaydedildikten sonra ilgili panel aynı mesaj üzerinde güncellenir; kullanıcı menüden tekrar açmak zorunda kalmaz.
- Normal mesajlarda `@everyone/@here` koruması link korumasından önce çalışır; linkli toplu bildirim denemelerinde daha kritik politika uygulanır.
- Webhook ve @everyone panel metinleri sadeleştirildi; `strict/sıkı`, `suspicious/şüpheli`, `all/tüm` gibi mod karşılıkları daha anlaşılır gösterilir.
- @everyone/@here Engel için webhook kapsamı zorunlu hale getirildi; modal içindeki `Webhook mesajları` alanı kaldırıldı. Sistem açıksa toplu etiketli webhook mesajı aksiyon ayarından bağımsız silinir ve botta `Webhookları Yönet` varsa webhook da silinir.
- Koruma genel durum paneli daha kısa hale getirildi; ana panel sadece durum ve kısa ayarı gösterir, detaylar seçilen sistem panelinde kalır.
- `chatgpt/notlar.md`, `chatgpt/yapilacaklar.md`, `chatgpt/tamamlananlar.md` ve bu devir kaydı güncellendi.

### Test / doğrulama

- `npm run typecheck` başarılı çalıştı.
- `npm run build` başarılı çalıştı.
- `git diff --check` temiz çıktı; sadece Windows satır sonu uyarısı görüldü.

### Git durumu

- Bu kayıt henüz commit/push yapılmadı; kullanıcı istediğinde `origin/main` üzerine gönderilecek.

### Sonraki kişi için notlar

- Canlı Discord üzerinde webhook oluşturma, webhook düzenleme ve webhook ile mesaj gönderme senaryoları test edilmeli.
- Webhook Engel için bot izinleri canlıda kontrol edilmeli: `Webhookları Yönet`, `Denetim Kaydını Görüntüle` ve timeout aksiyonu kullanılacaksa `Üyeleri Zaman Aşımına Uğrat`.

## 6 Eylül 2026 Normal Log Sistemi ve Eski Mesaj Düzeltmeleri

İşlemi yapan: Codex

Commit/push: Yapılmadı.

- `guild_log_settings` ve `guild_log_messages` SQLite tabloları ve indeksleri eklendi; mevcut dosyaya otomatik migration uygulanır.
- Koruma panelindeki Log Kanalı gerçek ayarlara bağlandı. `log-ayar` komutu, 11 log türü, türe özel kanal, aktif/pasif, test gönderimi ve dört menülü kanal sayfalaması eklendi.
- Mesaj silme/düzenleme/toplu silme, ses, üye, ban/unban/kick denetimi, rol, kanal/konu ve sunucu olayları bağlandı. Mevcut moderasyon/çekiliş ve koruma akışları normal sunucu loguna yazıyor.
- Mesajlar SQLite'ta 30 gün saklanır; temizlikte 20.000/sunucu ve 100.000/genel kapasite sınırı uygulanır. Açılışta/ilk kurulumda ve panelden kanal/aktif konu başına son 100 mesaj taranır. Daha önce silinmiş ve hiç kaydedilmemiş mesajlar kurtarılamaz.
- Eski tarama sonucu yeni düzenlemeyi ezmez; hızlı düzenleme/silme mesaj bazlı sıralanır. Yazar adı/avatarı restart sonrası arşivden alınır. Dar sütun ve uzun embed taşması düzeltildi.
- Panel sahipliği, güncel yetki, eski/çift tıklama, kanal erişimi, guild izolasyonu, mention engeli, sınırlı gönderim kuyruğu ve yoğunluk bildirimi eklendi.
- Test komutu: `node --import tsx --test tests/guildLogs.test.mjs`. Testler geçici SQLite dosyası ve sahte Discord nesneleri kullanır; canlı token/veritabanı kullanılmaz.
- Son doğrulama: 20/20 otomatik test başarılı; `npm run build` ve `git diff --check` başarılı. Derleme TypeScript kontrollerini de kapsar.
- Yeni `/log-ayar` slash kaydı ve kapsamlı canlı Discord doğrulaması bekliyor. Prefix `l!log-ayar` ve mevcut koruma menüsü üzerinden erişilebilir.
- Gönderim kuyruğu kalıcı değildir. Bot kapalıyken silinmiş içeriği veya tüm kaçırılmış gateway olaylarını geriye dönük almak mümkün değildir.

### Yetkili Silme Kaydı Düzeltmesi

- Canlı API'de denetim kaydı erişimi doğrulandı; son testlere ait yeni yetkili silme girdisi görülmedi. Kendi mesajını silme ile başka üyenin mesajını yetkili olarak silme ayrımı açıklamaya eklendi.
- `guildDeleteAudit.ts` ile silme sonrası gecikmeli/tekilleştirilmiş REST kontrolü, açılış sayaç başlangıcı ve audit ID/count bazlı tekrar engeli eklendi. ID/tarihi değişmeyen ama sayacı artan eski kayıtlar artık kaçırılmıyor.
- Aynı kayıt hem gateway hem REST üzerinden gelirse iki kez gönderilmez; eski/sabit sayaçlar yeni silme gibi raporlanmaz. İzin yokluğu boş başarı mesajı yerine açıkça gösterilir.
- Altı regresyon senaryosu eklendi; log test paketi toplam 26 test içeriyor. Canlı kontrolde mesaj gönderme/silme işlemi yapılmadı.

### Otomatik Log Kurulumu

- `guildLogSetup.ts` ve `guild_log_setup` SQLite tablosu: 11 log türü için ayrı kanal, listenin en altında kategori, varsayılan kapalı erişim ve her adımda kalıcı kayıt.
- Log paneline `Otomatik Kur` önizlemesi, `Kurulumu Başlat` onayı, aynı mesajda ilerleme ve sonuç bilgisi eklendi. Butonlar işlem boyunca kaldırılır; sahiplik, revizyon ve sunucu kilidi korunur.
- Yeniden kurulumda mevcut kanallar kullanılır; eksikler tamamlanır. Yanıtı kaybolan başarılı Discord oluşturma işlemleri kurulum işaretiyle geri bulunur. Tüm kanallar doğrulanmadan log hedefleri değiştirilmez; eski kanallar silinmez ve kapatılmış olay türleri açılmaz.
- Yetki kaybı, kanala özel erişim engeli, kapasite, silinen kategori/kanal, eşzamanlı istek, yarım kurulum, restart sonrası kalıcılık ve panelden tekrar deneme regresyon testleri eklendi.
- Canlı kurulum ve slash komut kaydı bu değişiklikte yapılmadı. Commit/push kullanıcı istemedikçe yapılmayacak.
- Son doğrulama: `node --import tsx --test tests/guildLogs.test.mjs` 38/38 başarılı; `npm run typecheck`, `npm run build` ve `git diff --check` başarılı. Yeni kurulum testleri dahil canlı sunucu kanalları değiştirilmedi.

### Log Paneli Buton Düzeni

- Genel panelde kurulum, bakım ve gezinme düğmeleri 3/3/2 olarak gruplandı; Otomatik Kur üst sıraya, kırmızı kanal bağlantısını kaldırma düğmesi alt sıraya taşındı.
- Merkezi emojiler kullanıldı, genel görünümde yalnızca Otomatik Kur birincil mavi aksiyon oldu. Aktif/pasif rengi, emoji durumu, sahiplik ve işlevler korundu.
- İki görünüm/etkileşim regresyon testi eklendi; 40/40 test ve `npm run build` başarılı. Discord istemcisinde canlı görsel kontrol yapılmadı; commit/push yapılmadı.

## 6 Eylül 2026 Koruma Genel Kontrolü

- Altı korumanın tekrar eden panel/işlem akışları ortaklaştırıldı. Türkçe mod ve çoklu işlem menüleri, yalnız gerekli sayısal alanlar, sade detay embedleri, gerçek yardım ve Yakında alanı eklendi.
- Mesaj/guild/kullanıcıya bağlı süreli oturum, güncel yetki, revizyon, sunucu işlem kilidi ve ayar parmak iziyle eski/çift tıklama ve eski formun ayarları ezmesi engellendi. Log paneline geçişte ikinci interaction yanıtı hatası önlendi.
- `messageUpdate` korumaya bağlandı; log kapalıyken de çalışır. Mesaj tekrarları sıralanır; spam sayacı tetiklenince sıfırlanmaz, boş metinli yeni mesajlar sayılır, editler sayılmaz. Ayar değişiminde eski spam penceresi temizlenir.
- Birden fazla ihlal ortak aksiyonla işlenir; en uzun ayarlı timeout kullanılır, mevcut uzun timeout kısaltılmaz. URL hostname doğrulaması, Unicode/Markdown link kontrolü ve yuvarlama öncesi caps eşiği düzeltildi.
- Webhook kanal izinleri ve thread desteği düzeltildi. Denetim kayıtları yalnızca kanalda bulunan hedeflerle eşleştirilir; timeout doğrulanmış hedef/işlem sahibine uygulanır. Yakın zamanda açılan webhooklar topluca temizlenir. Application/follower türleri normal webhook filtresinden ayrıldı.
- Silme sonucu uyarılara/loga gerçek başarı veya hata olarak yazılır. Uyarılar 8 saniye içinde kanal/kullanıcı bazında sınırlandırılır; bildirimler kapalıdır.
- Test: `node --import tsx --test tests/protection.test.mjs tests/guildLogs.test.mjs` 69/69 başarılı. `npm run build`, `npm run typecheck` ve `git diff --check` başarılı. Testler geçici SQLite/sahte Discord nesneleriyle çalışır; canlı botta silme/kurulum yapılmadı.
- Teknik referanslar: [Discord webhook türleri ve izinleri](https://docs.discord.com/developers/resources/webhook#webhook-object), [Message Update olayı](https://docs.discord.com/developers/events/gateway-events#message-update).
- Canlı Discord mobil/masaüstü görünümü, gerçek hiyerarşi ve yoğun trafik testi bekliyor. Emoji Spam, Anti-Nuke, Yönetici Bildirim bu değişiklikte uygulanmadı.

## 7 Eylül 2026 Emoji Spam

- Emoji Spam mevcut koruma paneline ve ortak ceza/log akışına bağlandı. Aktif/pasif düğmesi, işlem menüsü, mesaj limiti ve kısa süreli toplam limit formu eklendi; genel görünüm artık yedi korumayı gösteriyor.
- Yeni `emojiSpam.ts`, `emoji-regex` bağımlılığıyla Unicode dizilerini ve Discord özel emojilerini sayar. Sunucu/kanal/kullanıcı bazlı, sınırlı ve süreli sayaçlar editleri günceller; aynı olayı tekrar saymaz. Varsayılan: 10 emoji/mesaj, 20 emoji/5 saniye, mesaj silme; ilk durumda sistem kapalı.
- SQLite şemasına altı emoji ayarı eklendi. Mevcut ayarlar korunur; şema geçişi transaction içinde yapılır ve eşzamanlı shard açılışlarında tekrar sütun ekleme önlenir.
- Doğrulama: `node --import tsx --test tests/emojiSpam.test.mjs tests/protection.test.mjs tests/guildLogs.test.mjs` 85/85 başarılı. `npm run typecheck` ve `npm run build` başarılı.
- Canlı Discord'da bot başlatılmadı veya sunucu ayarı değiştirilmedi; slash komut şeması değişmedi. Commit/push yapılmadı.

## 7 Eylül 2026 Yönetici Bildirimleri

- Yönetici Bildirim koruma panelinde aktif hale getirildi. Varsayılan kapalı; sunucu sahibi/admin alıcılar, ayarlanabilir toplu DM aralığı ve kişisel Test DM var.
- `managerAlerts.ts` ve dört SQLite tablosu olay gruplama, gönderim durumu, alıcıya bağlı süreli DM kontrolleri ve tekil müdahale rezervasyonlarını saklar. Eski şemaya ayar sütunları transaction içinde eklenir.
- DM'de olay seçimi, süre seçerek onaylı timeout, webhook silme onayı, yenileme/kapatma ve kanal bağlantısı var. Butonlar işlem sırasında kaldırılır. Yetki/hiyerarşi yeniden okunur; onaylanmamış, başka kullanıcı/mesaj/olay kaynaklı veya süresi dolmuş müdahaleler reddedilir.
- DM'lerin shard 0'a gelmesi dikkate alınarak sunucunun shard'ına yönlendirme yapıldı. Otomatik timeout ile DM müdahalesi hedef kilidini paylaşır. Timeout sicile ve koruma loguna yazılır; webhook mesajlarından doğrulanmamış kullanıcıya ceza verilmez.
- Tekrar bildirimler birleştirilir; DM başına 25 olay, sınırlı arka plan işleri ve olay saklama sınırları vardır. Üye listesi sayfalı alınır; teslim hataları panelde gösterilir. Sistem kapatılıp açılınca eski DM'ler geçersiz kalır. Restart sonrası yarım Discord isteği otomatik yeniden uygulanmaz, hedef durumu kontrol edilir.
- Doğrulama: 22 yönetici bildirimi + 37 koruma + 7 emoji + 41 log testi, toplam 107/107 başarılı. `npm run typecheck`, `npm run build` ve `git diff --check` geçti. Testler geçici SQLite ve sahte Discord nesneleriyle çalıştı; gerçek DM, sunucu cezası, slash deploy, commit veya push yapılmadı.

## 8 Eylül 2026 Muaf Roller

- Altı mesaj korumasına bağımsız muaf rol listeleri eklendi: Link, Spam, Büyük Harf, Emoji, Mention ve @everyone/@here. Mevcut yetkili muafiyetleri korunur; webhooklar ve manuel moderasyon/DM müdahaleleri rol muafiyetine dahil değildir.
- `protectionExemptions.ts` liste normalleştirme ve rol eşleştirmesini içerir. `role_exemptions` SQLite sütunu eski ayarları bozmadan transaction içinde eklenir; sunucu bazlı listeler restartta korunur.
- Detay ve ayar panellerinde Muaf Roller düğmesi, native aranabilir rol ekleme, 25'li kaldırma sayfaları, toplam 100 rol, onaylı temizleme ve yenileme var. Rol adları güncel alınır; silinen roller temizlenebilir. Native Role Select etkileşim yönlendirmesi eklendi.
- Yetki kaybı/eski seçim/eşzamanlı tıklama ve @everyone seçimi denetlenir. Muaf trafik sayaç/ceza/DM üretmez; diğer kurallar çalışmaya devam eder. Düzenleme, işlem öncesi rol değişimi ve bekleyen timeout sırasında ayar değişimi kontrol edilir.
- Doğrulama: 55 koruma + 23 yönetici bildirimi + 7 emoji + 41 log testi, toplam 126/126 başarılı; typecheck ve build geçti. Geçici SQLite ve sahte Discord nesneleri kullanıldı; canlı UI/gerçek API kontrolü bekliyor. Slash şeması değişmedi, commit/push yapılmadı.

## 8 Eylül 2026 Koruma Genel Kontrol

- Anti-Nuke sonraki aşama olarak yapılacaklara açıldı; rol/kanal silme, toplu ban/kick, webhook, bot ekleme, yetki yükseltme, güvenli liste, limit, geri alma ve restart dayanıklılığı maddelendi.
- Koruma panelinde Anti-Nuke artık aktif sistem gibi görünmez; genel durumda `Planlandı`, detayda aksiyon almadığı açıkça yazar.
- Koruma dropdown emojileri sistem tipine göre sadeleştirildi ve kullanılmayan eski panel helper'ı kaldırıldı.

## 8 Eylül 2026 Jail

- Yeni `jailService.ts`, `jailPermissions.ts`, `jailPanel.ts`, jail SQLite şeması ve üç hibrit komut eklendi. İlgili interaction/ready/member/channel/voice eventleri sisteme bağlandı.
- Yetkili rolleri güncellenebilir, otomatik kurulum tüm kanallarda rol izolasyonu kurar; özel sohbet ve yalnız yetkiliye açık log oluşturur. Rol ve kişisel izin snapshotları değişiklikten önce saklanır; ceza sonlandırma, hata sonrası yeniden deneme ve restart/rejoin desteklenir.
- Panelde işlem sırasında kontroller kaldırılır; kullanıcı/mesaj/revizyon/yetki/hiyerarşi/tekrar işlem kontrolleri vardır. Eski rolün izinleri artırılmışsa otomatik verilmez; bitmiş mute canlandırılmaz.
- 32 jail testi ve derleme geçti; 126 mevcut test de entegrasyon turunda başarılı. README, yapılacaklar, tamamlananlar, notlar ve `chatgpt/jail.md` güncellendi. Canlı Discord testi ve slash deploy yapılmadı; commit/push henüz yok.
- Sonraki panel güncellemesi: kompakt Components V2, 75 seçeneklik rol/kanal sayfaları ve onaylı sıfırlama. `jailReset.ts`, kalıcı `managed_resources`/`reset_pending` alanları ve eski şema geçişi eklendi. Kaynak sahipliği/aktif ceza/yetki/yeniden onay denetlenir, yarım temizlik devam edebilir; elle seçilen kaynaklar ve ceza sicili korunur. Son tur 179/179 test ve build başarılı; canlı silme veya push yapılmadı.
- Otomatik kurulum ön koşulları netleştirildi: üye rolü ve jail yetkili rolü eksikse hiçbir kaynak oluşturulmadan panelde açık uyarı verilir. Jail/üye rolleri normal sunucu rolü ve bot rolünün altında olmalıdır; üye rolünde Administrator/Rolleri Yönet izni seçimde reddedilir. Kapanış notları ve sıradaki moderasyon öncelikleri güncellendi. 54 jail testi, 180/180 geniş entegrasyon testi ve build başarılı.
- Yeni hesap karantinası: jail ayarlarına etkinlik/30 günlük eşik/kapsam başlangıcı ve jail_quarantines kalıcı kuyruğu/onayı eklendi. guildMemberAdd otomatik jaili mevcut kayıt/izolasyon/iade akışına bağlar; sweepJails başlangıçta REST üye sayfalarını ve sonraki turlarda bekleyen işleri kontrol eder. Unjail onayı restart/rejoin sonrası korunur, reset temizler. V2 karantina ayarları sahiplik/yetki/revizyon kontrolü kullanır. Eski katılımlara eşik değişikliğinin geriye dönük uygulanması ve sahte görünümdeki toggle eylemi engellendi. 67 jail dahil 193/193 entegrasyon testi, build ve diff kontrolü başarılı. Canlı Discord testi/commit/push yapılmadı.
- Son kapanış rötuşu: ana jail panelinde Karantina düğmesi Aktif düğmesinin hemen yanına alındı, karantina açıklamaları hesap yaşı ile üyelik süresini ayıracak şekilde netleştirildi. Karantina uygulama logu hesap açılışı, katılım zamanı ve eşik gününü gösterir. `tests/jail.test.mjs` buton sırası ve log içeriğini doğrular. `npm run build` ve 193/193 entegrasyon testi başarılı; canlı Discord testi/commit/push yapılmadı.

## 8 Eylül 2026 Sunucu Sağlık Paneli

- `/sunucu-saglik` slash komutu ve `saglik/sağlık/health` prefixleri eklendi. Components V2 panel Genel/Koruma/Cezalar/Üyeler görünümlerini, refresh ve panel sahipliği/revizyon güvenliğini içerir.
- `guild_health_events` şeması ve local migration eklendi. Koruma ihlalleri, webhook olayları, yeni üye girişleri ve karantina uygulamaları buraya hafif sayaç olarak yazılır; 30 günden eski kayıtlar periyodik temizlenir.
- Sağlık istatistikleri son 24 saatte şüpheli hareket, koruma dağılımı, ceza türleri, aktif cezalar, yeni üye/karantina, yoğun kanal/kullanıcı ve log/koruma/jail ayar durumunu gösterir. Moderasyon sayıları mevcut `moderation_cases` tablosundan gelir.
- `tests/serverHealth.test.mjs` eklendi. `npm run typecheck`, `npm run build` ve 197/197 geniş entegrasyon testi başarılı. Canlı Discord testi/commit/push yapılmadı.

## 22 Ekim 2026 Uyarı (Warn) Sistemi

İşlemi yapan: Antigravity

İşlem tarihi: 22.10.2026 18:05:00

Commit tarihi: (Hazır, commit bekliyor)

### Yapılan işler

- `/warn` slash komutu ve `l!warn`, `l!uyar`, `l!uyarı`, `l!uyari` prefix komutları oluşturuldu ([warn.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/commands/Moderasyon%20+/warn.ts)).
- Moderasyon ortak altyapısı ([moderationActions.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/utils/moderationActions.ts)) genişletildi:
  - `ModerationActionType` içine `"warn"` eklendi.
  - `startWarnConfirmation()` fonksiyonu eklendi.
  - Hedef kullanıcının sunucudaki önceki aktif uyarı sayısı dinamik olarak sorgulanıp onay panelinde ve tamamlandı panelinde gösterilecek şekilde entegre edildi.
  - Uyarı onaylandığında kullanıcıya DM bilgilendirme embed'i (`${guild.name} Sunucusunda Uyarıldın`) gönderilmesi sağlandı; DM kapalıysa işlem güvenle devam eder.
  - Ceza sicili `moderation_cases` tablosuna `type: "warn"`, `status: "active"`, yerel `case_number` ve bot geneli `global_case_number` ile yazılır; metadata içinde `warnCount` tutulur.
  - `moderation_case_logs` tablosuna ve owner log kanalına log iletimi sağlandı.
  - Rol hiyerarşisi, sunucu sahibi, bot sahibi ve kendini uyarma kontrolleri eksiksiz sağlandı.
- Test paketi ([warn.test.mjs](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/tests/warn.test.mjs)) eklendi (5/5 senaryo başarılı).

### Test / doğrulama

- `node --import tsx --test tests/warn.test.mjs`: 5/5 geçti.
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Yeni dosyalar: `src/commands/Moderasyon +/warn.ts`, `tests/warn.test.mjs`.
- Değişen dosyalar: `src/utils/moderationActions.ts`, `chatgpt/tamamlananlar.md`, `chatgpt/yapilacaklar.md`, `chatgpt/notlar.md`, `chatgpt/commit.md`.

### Sonraki kişi için notlar

- Sıradaki moderasyon öncelikleri:
  1. `/unwarn` ve prefix `unwarn` (Ceza ID ile uyarı kaldırma / pasife alma).
  2. `/mod-sicil` ve prefix `sicil` (Kullanıcı ceza geçmişini Components V2 ile sayfalı gösterme).
  3. `/ceza-bilgi` ve prefix `ceza` (Tek ceza kaydını detaylı sorgulama).
  4. Canlı Discord ortamı için `npm run deploy:commands` çalıştırılarak yeni slash komutunun Discord API'ye kaydedilmesi.

## 22 Ekim 2026 Uyarı Kaldırma (Unwarn) Sistemi

İşlemi yapan: Antigravity

İşlem tarihi: 22.10.2026 18:30:00

Commit tarihi: (Hazır, commit bekliyor)

### Yapılan işler

- `/unwarn` slash komutu ve `l!unwarn`, `l!uyarıkaldır`, `l!uyarikaldir`, `l!uyarısil`, `l!uyarisil` prefix komutları oluşturuldu ([unwarn.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/commands/Moderasyon%20+/unwarn.ts)).
- Moderasyon ortak altyapısı ([moderationActions.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/utils/moderationActions.ts)) genişletildi:
  - `ModerationActionType` içine `"unwarn"` eklendi.
  - `startUnwarnConfirmation()` ve `parseUnwarnInput()` fonksiyonları eklendi.
  - Ceza ID (`ceza_id`, örn: `5` veya `#5`) veya hedef kullanıcı mention/ID (`kullanıcı`, `@üye`) ile dinamik hedef çözümlemesi sağlandı. Ceza ID belirtilmediğinde kullanıcının en son aktif uyarısı otomatik hedeflenir.
  - Hedef cezanın bu sunucuya ait olup olmadığı, türünün "warn" olup olmadığı ve aktiflik durumu denetlenir; geçersiz senaryolarda ephemeral hata panelleri döndürülür.
  - Onay panelinde (`#2ecc71` yeşil renk) kaldırılacak Ceza ID, orijinal uyarı sebebi, hedef kullanıcı ve aktif uyarı sayısındaki değişim (örn: 2 uyarı → 1 uyarı) gösterilir.
  - İşlem onaylandığında hedef warn kaydının veritabanındaki durumu `revoked` olarak güncellenir, `revoked_at` ve `revoked_by` işlenir.
  - `moderation_cases` tablosuna `type: "unwarn"`, `status: "revoked"` olarak yeni kayıt eklenir; hem yeni unwarn kaydına hem de revize edilen warn kaydına `moderation_case_logs` üretilir.
  - Hedef kullanıcı sunucudaysa DM ile `${guild.name} Sunucusundaki Uyarın Kaldırıldı` bildirimi gönderilir.
  - Eşzamanlı çift tıklama ve zaten kaldırılmış cezaların tekrar kaldırılması engellendi.
- Kapsamlı test paketi ([unwarn.test.mjs](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/tests/unwarn.test.mjs)) eklendi (5/5 senaryo başarılı).

### Test / doğrulama

- `node --import tsx --test tests/unwarn.test.mjs`: 5/5 geçti.
- `node --import tsx --test tests/warn.test.mjs tests/unwarn.test.mjs`: 10/10 geçti.
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Yeni dosyalar: `src/commands/Moderasyon +/unwarn.ts`, `tests/unwarn.test.mjs`.
- Değişen dosyalar: `src/utils/moderationActions.ts`, `chatgpt/tamamlananlar.md`, `chatgpt/yapilacaklar.md`, `chatgpt/notlar.md`, `chatgpt/commit.md`.

### Sonraki kişi için notlar

- Sıradaki moderasyon öncelikleri:
  1. `/mod-sicil` ve prefix `sicil` (Kullanıcı ceza geçmişini Components V2 ile sayfalı gösterme).
  2. `/ceza-bilgi` ve prefix `ceza` (Tek ceza kaydını detaylı sorgulama).
  3. Canlı Discord ortamı için `npm run deploy:commands` çalıştırılarak yeni slash komutunun Discord API'ye kaydedilmesi.

## 23 Ekim 2026 Moderasyon Sicil (Mod-Sicil) Sistemi

İşlemi yapan: Antigravity

İşlem tarihi: 23.10.2026 20:25:00

Commit tarihi: (Hazır, commit bekliyor)

### Yapılan işler

- `/mod-sicil` slash komutu ve `l!mod-sicil`, `l!sicil`, `l!ceza-sicil`, `l!cezasicili`, `l!sicilsorgula` prefix komutları oluşturuldu ([mod-sicil.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/commands/Moderasyon%20+/mod-sicil.ts)).
- Yeni Moderasyon Sicil Paneli motoru ([moderationHistoryPanel.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/utils/moderationHistoryPanel.ts)) oluşturuldu:
  - Components V2 standartlarında Container, Section, Thumbnail, TextDisplay ve Separator bileşenleri kullanıldı.
  - `getMemberModerationStats()` fonksiyonu ile kullanıcının sunucudaki toplam ceza sayısı, aktif ceza sayısı ve ceza türü dağılımı (Warn, Mute, Timeout, Jail, Ban) SQL grup bazlı optimize sorgu ile hesaplandı.
  - Sayfa başı 4 kayıtlık paged görünüm, `İlk`, `Önceki`, `Sayfa X / Y`, `Sonraki`, `Son` butonları eklendi.
  - Dinamik Ceza Türü Filtreleme (Select Menu) eklendi: Tüm Cezalar, Aktif Cezalar, Uyarılar, Susturmalar, Timeoutlar, Jail, Yasaklamalar.
  - Hızlı Ceza Detayı & ID Kopyalama (Select Menu) eklendi: Sayfadaki herhangi bir ceza seçildiğinde Ceza ID, Global ID, hedef, yetkili, tarih, süre ve sebep kopyalanabilir ephemeral blok olarak döndürülür.
  - Yenile butonu (`emojiler.common.refresh`) eklendi.
  - Yetki ve Gizlilik Mantığı: Kullanıcı kendi ceza sicilini yetki gerekmeden ve gizli (ephemeral) olarak sorgulayabilir. Başka bir üyenin sicilini sorgulamak için `ModerateMembers` yetkisi veya moderasyon yöneticisi rolü aranır.
  - Panel Güvenliği: Oturum bazlı kilit, revizyon kontrolü, 10 dakikalık yaşam ömrü ve eşzamanlı çift tıklama koruması.
- `interactionCreate.ts` içine `isModerationHistoryComponent` ve `handleModerationHistoryComponent` entegre edildi.
- Test paketi ([modSicil.test.mjs](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/tests/modSicil.test.mjs)) eklendi (4/4 senaryo başarılı).

### Test / doğrulama

- `node --import tsx --test tests/modSicil.test.mjs`: 4/4 geçti.
- `node --import tsx --test tests/warn.test.mjs tests/unwarn.test.mjs tests/modSicil.test.mjs tests/serverHealth.test.mjs`: 18/18 geçti.
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Yeni dosyalar: `src/commands/Moderasyon +/mod-sicil.ts`, `src/utils/moderationHistoryPanel.ts`, `tests/modSicil.test.mjs`.
- Değişen dosyalar: `src/events/interactionCreate.ts`, `chatgpt/tamamlananlar.md`, `chatgpt/yapilacaklar.md`, `chatgpt/notlar.md`, `chatgpt/commit.md`.

### Sonraki kişi için notlar

- Sıradaki moderasyon öncelikleri:
  1. `/ceza-bilgi` ve prefix `ceza` (Tek ceza kaydını detaylı sorgulama, Global ID / Ceza ID / işlem geçmişi).
  2. Seçmeli ceza kategorileri ve ceza katlanma sistemi.
  3. Canlı Discord ortamı için `npm run deploy:commands` çalıştırılarak yeni slash komutunun Discord API'ye kaydedilmesi.

## 23 Ekim 2026 Ceza Detay / Bilgi (Ceza-Bilgi) Sistemi ve Discord İkon Standardizasyonu

İşlemi yapan: Antigravity

İşlem tarihi: 23.10.2026 21:55:00

Commit tarihi: (Hazır, commit bekliyor)

### Yapılan işler

- Discord Custom İkon Standardizasyonu:
  - `src/utils/moderationHistoryPanel.ts` içerisindeki tüm ham Unicode emojiler (⚠️, ❌, 🟢, ⌛ vb.) temizlenerek `src/emojiler.ts` içindeki Discord özel emojileriyle (`emojiMention(...)` ve `emojiObject(...)`) değiştirildi.
  - Hata, yetki ve oturum zaman aşımı başlıkları Discord custom ikonlarıyla bezendi.
- `/ceza-bilgi` slash komutu ve `l!ceza-bilgi`, `l!ceza`, `l!cezabilgi`, `l!ceza-detay`, `l!cezabilgisi` prefix komutları oluşturuldu ([ceza-bilgi.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/commands/Moderasyon%20+/ceza-bilgi.ts)).
- Ceza Detay Paneli motoru ([moderationCaseDetailPanel.ts](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/src/utils/moderationCaseDetailPanel.ts)) oluşturuldu:
  - Sunucu Ceza ID (#5) veya Global ID (`g:100`, `global:100`, `global 100`) ayrıştırma ve sorgulama desteği (`parseCaseLookupInput()`).
  - Components V2 standartlarında Container, Section, Thumbnail, TextDisplay ve Separator bileşenleri kullanıldı.
  - Hedef kullanıcı avatarı, kullanıcı adı / ID, işlem türü ve ceza durumu rozetleri (`caseTypeBadge`, `caseStatusBadge`).
  - Yetkili, sunucu adı, işlem tarihi, ceza süresi, bitiş tarihi, kaldırılma tarihi ve kaldıran yetkili detayları.
  - Kod bloğu içinde tam ceza sebebi.
  - `moderation_case_logs` tablosundan çekilen zaman sıralı Ceza İşlem Geçmişi (Action Timeline) logları.
  - Tek tıkla kopyalanabilir Ceza ID, Global ID, Hedef Kullanıcı ID, Yetkili ID ve DB UUID bloğu.
  - Etkileşimli Butonlar: `Sicili Görüntüle` (`emojiler.common.list`) ile hedef kullanıcının `/mod-sicil` paneli anında açılabilir; `Yenile` (`emojiler.common.refresh`) ile güncel durum çekilir.
  - Yetki ve Gizlilik Koruması: Kullanıcı kendi ceza detayını serbestçe ve gizli (ephemeral) olarak görebilir; başkasına ait cezayı görmek `ModerateMembers` yetkisi veya moderasyon yöneticisi rolü gerektirir.
  - Oturum Yönetimi: 10 dakikalık süreli kilitli oturum ve eşzamanlı işlem koruması.
- `interactionCreate.ts` içine `isModerationCaseDetailComponent` ve `handleModerationCaseDetailComponent` entegre edildi.
- Test paketi ([cezaBilgi.test.mjs](file:///c:/Users/ardaa/Downloads/Lexnay-Private-main/Lexnay-Private-main/tests/cezaBilgi.test.mjs)) eklendi (5/5 senaryo başarılı).

### Test / doğrulama

- `node --import tsx --test tests/cezaBilgi.test.mjs`: 5/5 geçti.
- `node --import tsx --test tests/warn.test.mjs tests/unwarn.test.mjs tests/modSicil.test.mjs tests/cezaBilgi.test.mjs`: 19/19 geçti.
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Yeni dosyalar: `src/commands/Moderasyon +/ceza-bilgi.ts`, `src/utils/moderationCaseDetailPanel.ts`, `tests/cezaBilgi.test.mjs`.
- Değişen dosyalar: `src/utils/moderationHistoryPanel.ts`, `src/events/interactionCreate.ts`, `chatgpt/tamamlananlar.md`, `chatgpt/yapilacaklar.md`, `chatgpt/notlar.md`, `chatgpt/commit.md`.

### Sonraki kişi için notlar

- Sıradaki moderasyon öncelikleri:
  1. `Sıradaki moderasyon önceliği 5`: Seçmeli ceza kategorileri ve ceza katlanma sistemi (`Reklam`, `Spam`, `Küfür` vb. ceza zinciri: warn -> timeout -> mute -> jail -> ban).
  2. Moderasyon kalite işi: mevcut ban/unban/kick/timeout/mute/clear/lock/nick/tempban/jail komutlarının canlı Discord test matrisi.
  3. Canlı Discord ortamı için `npm run deploy:commands` çalıştırılarak yeni slash komutlarının (`/warn`, `/unwarn`, `/mod-sicil`, `/ceza-bilgi`) Discord API'ye deploy edilmesi.

## 3 Kasım 2026 Seçmeli Ceza Kategorileri & Otomatik Katlanan Ceza Zinciri Sistemi

İşlemi yapan: Antigravity

İşlem tarihi: 03.11.2026 19:25:00

Commit tarihi: (Hazır, commit bekliyor)

### Yapılan işler

- Veritabanı ve Şema Güncellemeleri (`src/database/schema/moderation.ts`, `src/database/index.ts`):
  - `moderation_settings` tablosuna `require_category` (boolean) ve `punishment_categories_json` (JSON) alanları eklendi.
  - Yerel SQLite `ALTER TABLE` migration'ları eklendi.
  - `PunishmentLadderStep` ve `PunishmentCategoryConfig` tipleri tanımlandı.
- Ceza Kategorileri & Katlanan Ceza Zinciri Motoru (`src/utils/punishmentCategories.ts`):
  - 5 hazır standart şablon eklendi: Reklam ve Tanıtım (`reklam`), Küfür ve Hakaret (`kufur`), Spam ve Flood (`spam`), Troll ve Kışkırtma (`troll`), Dini/Milli Değerlere Saygısızlık (`dini-milli`).
  - `parseLadderString()` ve `formatLadderSummary()` ile esnek zincir metin ayrıştırma ve görselleştirme desteği.
  - `getCategoryInfractionCount()`: Kullanıcının sunucudaki o kategorideki aktif/kaldırılmamış önceki ihlal sayısını dinamik sorgulama (revoked cezaları hariç tutma).
  - `calculateEscalation()`: Kullanıcının sıradaki yaptırımını (`warn`, `timeout`, `mute`, `kick`, `jail`, `tempban`, `ban`) ve süresini belirleme; zincir aşımında en üst yaptırımı güvenle sabitleme.
  - Components V2 mimarisi ile `buildCategoryManagementPayload()` ve `buildCategorySelectPayload()` panelleri.
  - İnteraktif buton ve dropdown işleyicisi: `handleCategoryComponent()`.
- `/ceza-kategori` Hibrit Komutu (`src/commands/Moderasyon +/ceza-kategori.ts`):
  - Slash alt komutları: `panel`, `varsayılan-yükle`, `zorunlu`, `ekle`, `sil`.
  - Prefix aliasları: `ceza-kategori`, `cezakategori`, `kategori-ayar`, `ceza-zinciri`, `cezazinciri`.
  - Sunucu yetkilileri kategorileri yönetebilir, hazır şablonları yükleyebilir ve zorunluluk ayarını değiştirebilir.
- `/ceza-uygula` Hibrit Komutu (`src/commands/Moderasyon +/ceza-uygula.ts`):
  - Slash seçenekleri: `kullanıcı`, `kategori` (opsiyonel), `sebep` (opsiyonel).
  - Prefix aliasları: `ceza-uygula`, `cezauygula`, `cezalandır`, `cezalandir`, `inflict`, `punish`, `ceza-kes`.
  - Kategori belirtilmediğinde hedefin ihlal sayısını ve alacağı sıradaki yaptırımı canlı gösteren Components V2 Kategori Seçim Menüsü açılır.
  - Onay panelinden sonra ceza infaz edilir, `moderation_cases` tablosuna kategori metadata'sı (`categoryId`, `categoryName`, `infractionCount`, `ladderStep`) yazılır, DM bildirimi iletilir ve global loga kaydedilir.
- Olay Yönlendirmesi (`src/events/interactionCreate.ts`):
  - `isCategoryComponent` ve `handleCategoryComponent` yönlendirmesi sağlandı.
- Panel İyileştirmeleri (`src/utils/moderationCaseDetailPanel.ts`, `src/utils/moderationHistoryPanel.ts`):
  - Kategoriye ait cezalarda `● Kategori: Reklam ve Tanıtım (2. İhlal)` rozeti ve detay bilgisi eklendi.
- Test Paketi (`tests/punishmentCategories.test.mjs`):
  - 5 kapsamlı birim ve entegrasyon testi eklendi (5/5 senaryo başarılı).

### Test / doğrulama

- `node --import tsx --test tests/punishmentCategories.test.mjs`: 5/5 geçti.
- `node --import tsx --test tests/*.test.mjs`: 221/221 geçti (%100 başarı).
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Yeni dosyalar: `src/utils/punishmentCategories.ts`, `src/commands/Moderasyon +/ceza-kategori.ts`, `src/commands/Moderasyon +/ceza-uygula.ts`, `tests/punishmentCategories.test.mjs`.
- Değişen dosyalar: `src/database/schema/moderation.ts`, `src/database/index.ts`, `src/utils/moderationActions.ts`, `src/events/interactionCreate.ts`, `src/utils/moderationCaseDetailPanel.ts`, `src/utils/moderationHistoryPanel.ts`, `chatgpt/tamamlananlar.md`, `chatgpt/yapilacaklar.md`, `chatgpt/notlar.md`, `chatgpt/commit.md`.

### Sonraki kişi için notlar

- Sıradaki moderasyon öncelikleri:
  1. Moderasyon ana çatısı: `/mod` ve `{prefix}mod` Components V2 yönetim paneli.
  2. Moderasyon kalite işi: mevcut ceza komutlarının canlı Discord test matrisi.
  3. Neden sistemi eksik komutları: `/neden-aramızda-değil`, `/neden-ceza-yedim`.
  4. Canlı Discord ortamı için `npm run deploy:commands` çalıştırılarak yeni slash komutlarının (`/warn`, `/unwarn`, `/mod-sicil`, `/ceza-bilgi`, `/ceza-kategori`, `/ceza-uygula`) Discord API'ye deploy edilmesi.

## 4 Kasım 2026 Devir Kaydı

İşlemi yapan: Antigravity (Google DeepMind)

İşlem tarihi: 04.11.2026 19:05:00

Commit tarihi: 04.11.2026 19:05:00

### Yapılan işler

- Ceza Kategorileri & Otomatik Katlanan Ceza Zinciri Sistemi Kapsamlı Geliştirildi:
  - Kullanıcı geri bildirimi doğrultusunda **Spam ve Flood** kategorisinde 2. basamak timeout süresi 15 dakikadan **10 dakikaya** (`10 * 60 * 1000`) optimize edildi.
  - Kategori sayısı 11'e çıkarıldı: `spam` (Spam ve Flood), `kufur` (Küfür ve Hakaret), `reklam` (Reklam ve Tanıtım), `troll` (Troll ve Kışkırtma), `nsfw` (NSFW İçerik), `saygisizlik` (Yetkiliye Saygısızlık), `dini-milli` (Dini/Milli Değerler), `doxxing` (Tehdit/Doxxing), `ses-troll` (Ses Kanalı Troll & Soundpad), `hile-bot` (Hile/Selfbot), `etiket-spam` (Rol/Yetkili Etiketleme).
  - 3 Hazır Ceza Şablonu (Presets) eklendi: `Standart Şablon` (11 kategori), `Katı Şablon` (sıkı yaptırımlar), `Hafif Şablon` (ılımlı/topluluk yaptırımları).
  - `/ceza-kategori` ve `/ceza-uygula` komutlarına Discord Autocomplete desteği eklendi; yetkililer kategori yazarken anlık canlı arama yapılır.
  - `/ceza-kategori` komutuna `detay <id>`, `düzenle <id>`, `sıfırla` ve `varsayılan-yükle [şablon]` alt komutları ve prefix karşılıkları eklendi.
  - Components V2 Kategori Detay Kartı (`buildCategoryDetailPayload`) ve yönetim paneli seçim menüsü geliştirildi: Kategori durumu, basamaklar, süreler, tek tıkla `Aktif/Pasif Yap`, `Kategoriyi Sil` ve `Listeye Dön` butonları eklendi.
  - İnfaz motorunda `mute` ve `jail` yaptırımları gerçek servislere ve fallback akışlarına bağlandı: Mute rolü yoksa otomatik Discord timeout uygulanır; Jail servisi kapalıysa yine timeout'a dönüştürülerek ceza asla kaybolmaz.
- Test Paketi (`tests/punishmentCategories.test.mjs`):
  - 6 birim ve entegrasyon testi ile presets, 10m spam timeout, detay paneli ve buton aksiyonları doğrulandı.

### Test / doğrulama

- `node --import tsx --test tests/punishmentCategories.test.mjs`: 6/6 geçti.
- `node --import tsx --test tests/*.test.mjs`: 222/222 geçti (%100 başarı).
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Değişen dosyalar:
  - `src/utils/punishmentCategories.ts`
  - `src/commands/Moderasyon +/ceza-kategori.ts`
  - `src/commands/Moderasyon +/ceza-uygula.ts`
  - `tests/punishmentCategories.test.mjs`
  - `chatgpt/tamamlananlar.md`
  - `chatgpt/yapilacaklar.md`
  - `chatgpt/notlar.md`
  - `chatgpt/commit.md`
  - `README.md`

### Sonraki kişi için notlar

- Sıradaki moderasyon işi: Merkezi `/mod` ve `{prefix}mod` Components V2 yönetim paneli.
- Canlı Discord ortamı için `npm run deploy:commands` çalıştırılarak yeni slash komutlarının (`/warn`, `/unwarn`, `/mod-sicil`, `/ceza-bilgi`, `/ceza-kategori`, `/ceza-uygula`) Discord API'ye deploy edilmesi.

## 4 Kasım 2026 HoneyPot Sistemi Devir Kaydı

İşlemi yapan: Antigravity (Google DeepMind)

İşlem tarihi: 04.11.2026 19:34:00

Commit tarihi: 04.11.2026 19:34:00

### Yapılan işler

- **HoneyPot (Tuzak Kanal) Güvenlik Sistemi (SİSTEM 5)** Baştan Sona Geliştirildi:
  - Veritabanı şeması (`src/database/schema/honeypot.ts`) ve SQLite migration'ları (`src/database/index.ts`) eklendi (`honeypot_settings`).
  - Referans görsel tasarımıyla birebir uyumlu Components V2 AI uyarı kartı (`buildHoneypotWarningPayload`) hazırlandı:
    - `🤖 HONEYPOT AI - BURAYA MESAJ GÖNDERMEYİN` başlığı.
    - AI koruma, çalınmış hesap / selfbot uyarısı ve infaz cezası vurgusu.
    - Canlı durum ve sayaç butonları (`Kicks: X` / `Bans: X`, `🤖 AI: Aktif`, `Toplam: X`).
  - Otomatik kanal kurulum servisi (`setupHoneypotChannel`): `#🍯・honeypot` kanalı, izin overwriteları ve uyarı kartı sabitlemesi tek tıkla yapılır.
  - Dinleme ve ceza infaz motoru (`handleHoneypotMessage`):
    - Bellek içi kanal ID cache (`honeypotChannelCache`) ile normal sunucu trafiğine sıfır gecikme.
    - Bot sahibi, sunucu sahibi, yönetici ve muaf roller bypass edilir.
    - Mesaj anında silinir, ayarlı ceza (`ban`, `kick`, `jail`, `timeout`) uygulanır, DM bildirimi gönderilir, `moderation_cases` ve `moderation_case_logs` siciline yazılır, bot sahibi loguna iletilir ve tuzak kartı sayaçları canlı güncellenir.
  - Components V2 HoneyPot Yönetim Paneli (`src/utils/honeypotPanel.ts`): Sistem aç/kapat, kanal kur, ceza seçimi, sayaç sıfırlama, kanal silme butonları.
  - Hibrit Komut (`src/commands/Koruma +/honeypot.ts`): `/honeypot [panel | kur | ceza | durum | kart-yenile | sıfırla]` ve `l!honeypot` prefix aliasları.
  - Olay yönlendirmeleri (`src/events/messageCreate.ts`, `src/events/interactionCreate.ts`, `src/events/channelDelete.ts`).
  - Test paketi (`tests/honeypot.test.mjs`): 6 kapsamlı birim ve entegrasyon testi eklendi.

### Test / doğrulama

- `node --import tsx --test tests/honeypot.test.mjs`: 6/6 geçti.
- `node --import tsx --test tests/*.test.mjs`: 228/228 geçti (%100 başarı).
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Yeni dosyalar:
  - `src/database/schema/honeypot.ts`
  - `src/utils/honeypotService.ts`
  - `src/utils/honeypotPanel.ts`
  - `src/commands/Koruma +/honeypot.ts`
  - `tests/honeypot.test.mjs`
  - `honeypot_plan.md`
- Değişen dosyalar:
  - `src/database/schema/index.ts`
  - `src/database/index.ts`
  - `src/events/messageCreate.ts`
  - `src/events/interactionCreate.ts`
  - `src/events/channelDelete.ts`
  - `chatgpt/tamamlananlar.md`
  - `chatgpt/yapilacaklar.md`
  - `chatgpt/notlar.md`
  - `chatgpt/commit.md`
  - `README.md`

## 7 Kasım 2026 Seviye Sistemi Uygulaması

- Dal: `codex/level-system`; önceki çalışma ağacı değişiklikleri korunmuştur, commit/push yapılmadı.
- Yeni seviye şeması, atomik XP servisi, V2 komut/panelleri, ses takipçisi, bildirim ve rol yeniden deneme işçisi eklendi.
- Unicode emoji kullanılmadı; `src/emojiler.ts` ikonları kullanıldı.
- Bağımsız incelemede çift onay, rol API hatasından sonra onay tekrarı, eski ödül rolünün kalması, sık ses eventinde saniye kaybı ve kuyruk tıkanması giderildi.
- Canlı deploy yapılmadı; opsiyonel canvas rank görseli açık. Gerçek Discord izinleri/mobil/shard kabulü takip edilmelidir.
- Doğrulama: tüm test paketi 275/275; son slash yanıt gecikmesi değişikliği sonrası panel testleri 10/10. Typecheck/build kontrol edildi. Canlı Discord işlemi yapılmadı.

### 7 Kasım 2026 Seviye Paneli Kullanılabilirlik Güncellemesi

- Ana ekrandaki rol/kanal dropdownları ayrı butonlarla açılan 15 seçenekli sayfalı listelere dönüştürüldü. Diğer sayfalardaki seçimler korunuyor.
- Ödül rol ID girişi kaldırıldı; seviye modalından sonra rol adıyla seçim, mevcut ödülü düzenleme/kaldırma ekranı eklendi.
- Silinen seçimler yenilemede temizleniyor; entegrasyon rolleri muafiyet/yönetim listesinde destekleniyor.
- Panel ve servis testleri 30/30; typecheck/build doğrulandı. Canlı Discord görünüm kontrolü kullanıcı ortamında takipte.

### Seviye Paneli Dört Dropdown Düzeni

- Tüm seçim ekranlarında sayfa başına dört menü/60 seçenek. Her menü kendi 15 seçeneğini değiştirir.
- 121 seçenekli senaryoda 60/60/1 dağılımı; aynı sayfada menüler arası seçim koruma ve menü dışı değer reddi test edildi. Panel testleri 19/19 geçti.

### Canvas Rank Kartı

- Yeni `src/utils/rankCard.ts`: 1200×500 PNG; avatar, seviye/sıra, Türkçe font, XP barı ve metin/ses/toplam ayrımı.
- `@napi-rs/canvas` bağımlılığı ve lisanslı DejaVu fontları eklendi; görseller Components V2 Type12 Media Gallery olarak paylaşılıyor.
- Hatalı/eksik avatar ve native renderer için fallback, CDN zaman/boyut sınırı ve en fazla iki eşzamanlı görsel üretimi.
- Önizlemeler: `output/rank/rank-preview.png`, `output/rank/rank-long-name.png`. Canlı Discord kabulü açık.
- Doğrulama: tüm paket 290/290; son dosya izni dönüşü ve avatar çizimi kontrolleriyle hedef testler 26/26. Typecheck/build başarılı. Türkçe/uzun isim ve sıfır XP önizlemeleri görsel olarak incelendi.

### Seviye Sorgusu ve Ayar Formları

- Görseldeki `seviye @üye` kullanım hatasının nedeni eksik doğrudan hedef ayrıştırmasıydı; mention/ID/argümansız sorgu desteklendi.
- Yönetim `seviye panel` veya `seviye-ayar` ile; yardım örnekleri ayrı satırlara alındı.
- XP ayarları tek değerli ayrı mesaj/ses/zorluk formları ve çok satırlı bildirim metni formuyla sadeleştirildi. Yetki/revizyon kontrolü korunuyor.
- Canvas başlık rengi beyaz; önizleme güncellendi.

### Seviye Sistemi Son Kontrolü

- Komutlar, V2 panel yetkilendirmesi/revizyonları, mesaj ve ses XP akışları, yeniden başlatma toparlaması, ödül tekrar kuyruğu, rank/top, çekiliş şartı ve Canvas ek yenilemesi gözden geçirildi.
- Yeni hata bulunmadı. Tüm test paketi 295/295; `npm run typecheck`, `npm run build` ve `git diff --check` başarılı.
- README ve görev listelerinde SİSTEM 8 yerel uygulama olarak tamamlandı. Canlı Discord slash deploy, mobil/masaüstü ve shard kabulü açık kaldı.

## Sunucu Tagı Ödül Modülü

- `/tag-odul` ve prefix `tag-ödül` Components V2 paneli eklendi. Sistem, rol ve mesaj özellikleri bağımsız açılıp kapanıyor; role/channel select ve mesaj şablonu düzenleme var.
- `primaryGuild.identityGuildId` eşleşmesi esas alındı. Tag kalkınca yalnızca botun verdiği kayıtlı rol alınır; elle mevcut rol korunur.
- `guildMemberUpdate` ve `guildMemberAdd` akışlarına taze profil kontrolü eklendi; ayar değişiklikleri izlenen üyelerde uzlaştırılıyor.
- Doğrulama: 302/302 test, `npm run typecheck`, `npm run build` ve `git diff --check` başarılı. Slash deploy/canlı Discord testi yapılmadı.

### Tag Paneli Seviye Paneliyle Eşleştirildi

- Ana ekran rol/kanal seçim butonlarına dönüştürüldü; her seçim ekranı dört menü × 15 seçenek, önceki/sonraki, yenileme, temizleme ve geri dönüş içerir.
- 121 rol/kanalda 60/60/1 sayfalama, seçim koruma, başka menüden değer gönderme reddi ve boş liste testleri eklendi; ilgili 8 test ve typecheck başarılı.
- Ayar revizyonu ile panel görünüm revizyonu ayrıldı. Ayar kaydedildikten sonraki rol eşitleme hatası artık kayıt başarısızlığı olarak gösterilmiyor.

### Tag Sistemi Uçtan Uca Son Kontrol

- Profilde yalnız tag değişimini UserUpdate ve cache dışında kalan üyeleri GuildMemberAvailable ile yakala; ağ hatasında cache'e düşüp rol silme davranışını kaldır.
- Profil sorgusu sırasında ayar değişikliğini yeniden oku; rol başarısızlığının bağımsız duyuruyu durdurmasını engelle. Jail geri yükleme kaydı açıkken tag rolü işlemlerini beklet.
- Açılışta/30 saniyede bir bilinen üye ve atamalar için sunucu başına 20 kişilik dönen onarım turu eklendi. Geçmiş duyuru gönderilmez; ayrılan üye kayıtları temizlenir.
- 309/309 otomatik test, typecheck, build ve diff kontrolü başarılı. Yerel uygulama tamamlandı; canlı Discord kabulü ve slash deploy açık.

## Menü/Buton Rol Panelleri

- Yeni rolePanels şeması, rolePanelService/Admin/Public modülleri ve hibrit rol-panel komutu. InteractionCreate üzerinden kalıcı public ve kullanıcıya/yöneticiye özel etkileşimler yönlendirilir.
- SQLite taslak/yayın snapshotları, CAS, rol güvenliği, panel başına davranış/sınırlar ve günlük. İşlemler yalnız üyenin ilgili rollerini add/remove ile değiştirir.
- Büyük listeler 4×15; kişisel menü60/buton20 rol/sayfa. Public mesaj başka üyelerin gezinmesinden etkilenmez.
- 12 yeni odak testi dahil tüm paket 329/329; typecheck/build/diff başarılı. Canlı Discord işlemi, commit/push ve slash deploy yapılmadı.

## 8 Kasım 2026 Menü/Buton Rol Son Kontrolü

- Mevcut rol sayısı düşürülmüş üst sınırı aşıyorsa yeni rol eklemeden kademeli kaldırmaya izin ver.
- Üyenin kanal erişimi ve gerekli rollerini mutasyon girişinde tekrar kontrol et; işlemin kendi kaldırdığı önkoşul nedeniyle tek rol geçişini yarıda bırakma.
- Yayın sırasında yönetici yetkisini yeniden sorgula; aktivasyonu taslak revizyonuna bağlayarak başka işlemden durdurmayı koru.
- Başarılı rol işleminin sonucunu ekran/REST hatasında koru ve Yenile sun. Başarısız deferUpdate kişisel oturumu busy bırakmasın; yönetim kontrollerini REST öncesi defer et.
- 20 odak testi dahil tüm paket 337/337; typecheck, build ve diff kontrolü başarılı. Canlı Discord/deploy/commit/push yapılmadı.

## 8 Kasım 2026 Ceza DM Ayarları

- moderationDm şeması ve ortak teslimat/şablon servisi; moderationDmPanel ve hibrit ceza-dm komutu eklendi. V2 ve merkezi Discord ikonları kullanılır.
- Mevcut warn/unwarn/kategori/HoneyPot hedef DM'leri ortak göndericiye taşındı; ban/kick öncesi, diğer cezalar ve kaldırmaları sonrası gönderim. Jail kaynaklı çift bildirim bastırıldı.
- 50007 ve diğer API kodları ayrı, ceza hatadan bağımsız; idempotent teslimat ve ceza bağlantısı. Mevcut log kuyruğuna isteğe bağlı V2 biçimi eklendi; legacy log biçimi korunuyor.
- İncelemede HoneyPot'ta olmayan/başarısız hedefe başarı kaydı ve DM, eksik tempban kaldırma DM'si ve eski şablon kurtarma butonu bağlamı düzeltildi.
- 351 senaryo (26 dosya), typecheck/build/diff kontrolü başarılı. Commit/push ve gerçek Discord deploy/DM gönderimi yapılmadı.

- 2026-11-08 Ceza DM son denetimi tamamlandı: gönderim/kapama, kalıcı idempotency, başarısız DM logu, ceza sırası, çift bildirim, panel sahipliği/güncel yetki/CAS ve kısayol akışları incelendi. Yeni hata bulunmadı. Belirsiz gönderimin tekrar denenmemesi, sunucular arası anahtar ayrımı, bot ve başka kullanıcıya test gönderiminin engellenmesi ek regresyonla doğrulandı. 9 ilgili dosyada 116 senaryo başarılı. Canlı Discord kabulü ve slash deploy ayrıca bekliyor.

## 8 Kasım 2026 — Süreli Rol

- SQLite niyet kaydı, açılış/30 sn scheduler, yarım işlem uzlaştırma ve izin/API hatası sonrası yeniden deneme eklendi. Süre 1 sn–365 gün.
- Hibrit sureli-rol komutu: panel/ver/guncelle/sonlandir. V2 panelde kullanıcı seçimi, 4 × 15 rol seçeneği/sayfa, süre modalı, aktif kayıtlar ve erken sonlandırma var.
- Mevcut role sahip üye reddedilir; güncel aktör/bot yetkisi ve hiyerarşi denetlenir. Kayıt sürümü eski panelin yeni/değişmiş kayda müdahalesini engeller.
- Canlı Discord kabulü ve slash deploy ayrıca açık.
- Doğrulama: 12 süreli rol testi ve 14 ilgili panel regresyonu, typecheck/build ve diff kontrolü başarılı.

- 2026-11-08 Süreli rol son denetimi tamamlandı: üye dropdown’ı kaldırıldı. `l!sureli-rol @kullanıcı` / ID ve `/sureli-rol panel kullanici` hedefe bağlı panel açar; üyenin sunucuda bulunması denetlenir. Rol listesi bot verisini tazeler. 15 süreli rol + 14 panel regresyonu, typecheck/build/diff başarılı. İncelenen akışlarda yeni engelleyici hata bulunmadı; canlı kabul ve slash deploy açık.

## 8 Kasım 2026 — Gelişmiş Yardım

- [x] Dinamik yüklenen katalog/kategoriler ve tekil sayılar; V2 kategori/sistem/bot bilgisi menüleri, özel ikonlar ve bağlantılar.
- [x] Türkçe/alias arama modalı ve doğrudan yardım araması; prefix/slash/alt komut/seçenek/yetki detayları ve sistem rehberleri.
- [x] Sahip/mesaj/bağlam/revizyon/TTL/busy kontrolü, sayfalama ve edit hata toparlama; owner komutları yalnız özel slash/DM yardımında görünür.
- [x] 13 yardım testi + 29 ilgili panel regresyonu, typecheck/build/diff başarılı.
- [ ] Slash arama alanı deploy ve gerçek Discord masaüstü/mobil kabulü.

- 2026-11-08 Yardım son denetimi tamamlandı. Üç hata düzeltildi: aramada boşluk/prefix harf farkı; public yanıtlanmış etkileşimi özel sanarak owner kataloğunu açma; uzun API hata metninin Discord sınırını aşması. Üçü de önce başarısız sonra başarılı regresyonla doğrulandı. 16 yardım + 29 panel testi, typecheck/build/diff başarılı. Kaynak ve yerel test kapsamı tamamlandı; slash deploy/canlı Discord kabulü açık.

## 8 Kasım 2026 — Karşılama Sistemi

- [x] karşılama-panel/karşılama ve ASCII prefix alias, /karsilama V2 paneli. Kalıcı ayar, CAS, ayrı giriş/ayrılma/DM, bot filtresi ve sınırlı üye mention.
- [x] 4×15 kanal seçimi/sayfa, üç şablon, avatar/bilgi/renk, özel önizleme, 15 sn deneme cooldown ve onaylı sıfırlama.
- [x] Güvenlik kontrolleri sonrası üyelik kontrolü; kalıcı olay/teslimat ve rejoin ayrımı; kanal/DM bağımsızlığı, belirsiz sonuçta yeniden göndermeme ve 90 gün sınırlı temizlik.
- [x] Son inceleme yarış/partial/offline oturum senaryoları düzeltildi; 21 karşılama + 131 ilgili regresyon, typecheck/build/diff başarılı.
- [ ] Slash deploy ve gerçek Discord giriş/ayrılma/DM, masaüstü/mobil kabulü.

- 2026-11-08 Karşılama görünümü: mesaj ve üye bilgileri tek section metninde birleştirilerek avatar kaynaklı boşluk kaldırıldı. Görünüm paneline Normal Metin / V2 Kart seçimi eklendi; giriş/ayrılma/DM için ortak, kalıcıdır. Metin çıktısı şablonla sınırlı, 2000 karakter; metin önizlemesi ephemeral olup V2 bayrağı taşımaz. Kart varsayılanı ve mevcut ayarlar korunur. 24 karşılama testi, typecheck/build/diff başarılı.

- 2026-11-08 Karşılama son tam denetimi tamamlandı. Ayrılma mesajı kanal sorgusunda beklerken rejoin olursa eski Güle Güle mesajı artık gönderilmez; gerçek leave için absent + aynı session şartı eklendi. Hata önce başarısız sonra başarılı regresyonla doğrulandı. Eski format ayarı uyumluluğu, düz metin join/leave/DM, eşzamanlı tıklama ve stale modal/CAS testleri eklendi. 27 karşılama + 131 regresyon (158 senaryo), typecheck/build/diff başarılı. Kaynak/yerel kapsam tamamlandı; canlı Discord ve deploy açık.

## 8 Kasım 2026 — AFK Sistemi

İşlemi yapan: Antigravity (Google DeepMind)

İşlem tarihi: 08.11.2026 23:15:00

Commit tarihi: (Hazır, commit bekliyor)

### Yapılan işler

- **AFK Sistemi (SİSTEM 16)** Baştan Sona Geliştirildi:
  - Veritabanı şeması (`src/database/schema/afk.ts`) ve SQLite migration'ları (`src/database/index.ts`) eklendi (`afk_users`).
  - Hızlı bellek içi önbellekleme katmanı (`initAfkCache`, `afkCache`) ile bot açılışında DB'deki tüm aktif AFK kayıtları önbelleğe yüklenir; sunucu trafiğinde sıfır ek veritabanı sorgusu oluşturulur.
  - Hibrit komut (`src/commands/Yardımcı/afk.ts`): `/afk [sebep]` ve `l!afk [sebep]` eklendi. Sebep opsiyoneldir (varsayılan: "Belirtilmedi", maks 250 karakter).
  - Takma ad (nickname) yönetimi (`applyAfkNickname`, `restoreAfkNickname`):
    - Kullanıcı AFK moduna girdiğinde adı `[AFK] Kullanıcı` olarak güncellenir.
    - Discord'un 32 karakter sınırına uygun olarak orijinal ad otomatik 26 karaktere kırpılır.
    - Botun yetkisinin yetmediği durumlarda (sunucu sahibi, rol hiyerarşisi, eksik izin) sessizce yakalanır; hata fırlatmaz ve AFK kaydı yine de başarıyla uygulanır.
    - AFK'dan çıkıldığında kullanıcının orijinal takma adı otomatik geri yüklenir.
  - Components V2 Arayüz Standardı:
    - AFK Giriş Kartı (`buildAfkSetPayload`): `type: 17` Container, `type: 9` Section, `type: 11` Thumbnail, sebep, başlangıç relative timestamp (`<t:...:R>`). Section bileşenleri Discord API kuralına (maksimum 3 alt bileşen) uygun olarak tek birleştirilmiş `textDisplay` içinde düzenlendi.
    - Hoş Geldin / Dönüş Kartı (`buildAfkReturnPayload`): Toplam kalınan AFK süresi (`formatAfkDuration`), son sebep özeti ve 8 saniyede otomatik silinme (`setTimeout`).
    - Etiketleme (Mention) Kartı (`buildAfkMentionPayload`): Kullanıcının AFK olduğu, sebebi ve ne kadar süredir AFK olduğu bilgisiyle yanıt verilir; sohbeti kirletmemesi için 8 saniyede otomatik silinir.
  - Olay Dinleme ve Entegrasyon:
    - `src/events/messageCreate.ts`: Mesaj gönderildiğinde kullanıcının AFK'dan çıkışı ve etiketlenen kullanıcıların AFK durum kontrolü işlenir.
    - Grace Period (5 saniye): Yanlışlıkla peş peşe yazılan mesajların AFK'yı bozmasını engeller.
    - Komut Koruması: `l!afk` komutunun kendisi AFK çıkışı olarak değerlendirilmez.
    - Mention Spam Koruması (`shouldNotifyMention`): Aynı kanalda aynı AFK üyenin 10 saniye içinde peş peşe etiketlenmesi durumunda bot mesaj tekrarı yapmaz.
    - `src/events/ready.ts`: Bot açılışında `initAfkCache()` çağrısı eklendi.
  - Test Paketi (`tests/afk.test.mjs`):
    - 9 kapsamlı birim ve entegrasyon testi eklendi (süre formatlama, kalıcılık, önbellek, izin/uzunluk kırpma, sunucu sahibi koruması, kanal cooldown, grace period, mention bildirimi ve Components V2 yapı doğrulaması).

### Test / doğrulama

- `node --import tsx --test tests/afk.test.mjs`: 9/9 geçti (%100 başarı).
- `node --import tsx --test tests/*.test.mjs`: 421/421 geçti (%100 başarı, sıfır hata).
- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.

### Git durumu

- Yeni dosyalar:
  - `src/database/schema/afk.ts`
  - `src/utils/afkService.ts`
  - `src/commands/Yardımcı/afk.ts`
  - `tests/afk.test.mjs`
- Değişen dosyalar:
  - `src/database/schema/index.ts`
  - `src/database/index.ts`
  - `src/events/ready.ts`
  - `src/events/messageCreate.ts`
  - `README.md`
  - `chatgpt/yapilacaklar.md`
  - `chatgpt/tamamlananlar.md`
  - `chatgpt/notlar.md`
  - `chatgpt/commit.md`

### Sonraki kişi için notlar

- AFK sistemi yerel olarak test edilmiş ve tamamlanmıştır.
- Canlı Discord ortamı için `npm run deploy:commands` çalıştırılarak yeni `/afk` slash komutunun Discord API'ye yüklenmesi gerekmektedir.

## 14 Kasım 2026 — Hata Düzeltmeleri ve Neden Aramızda Değil (SİSTEM 19)

İşlemi yapan: Antigravity (Google DeepMind)

İşlem tarihi: 14.11.2026 11:32:00

Commit tarihi: (Hazır, commit bekliyor)

### Yapılan işler

- **4 Kritik Bug & Risk Düzeltildi:**
  1. **Anti-Nuke Whitelist Role Cache Bypass (`src/utils/antiNukeService.ts`)**: `isBypassed` senkron test uyumu korunarak `isExecutorBypassed` eklendi; `whitelistRoleIds` tanımlıyken üye cache sweeper tarafından temizlendiyse `guild.members.fetch(executorId)` ile üye çekilip rol muafiyeti doğrulanır.
  2. **Atomik `caseNumber` & `globalCaseNumber` Üretimi (`src/utils/moderationCaseStore.ts`)**: Eşzamanlı moderasyon işlemleri ve çoklu shard yazımlarında çakışmayı önlemek için `BEGIN IMMEDIATE` tabanlı `createModerationCaseAtomic` yazıldı; tüm `moderation_cases` ekleme noktaları (`moderationActions.ts`, `antiNukeService.ts`, `honeypotService.ts`, `punishmentCategories.ts`, `muteActions.ts`, `channelModerationActions.ts`, `clear.ts`, `managerAlerts.ts`, `jailService.ts`) ortak yardımcıyı kullanacak şekilde birleştirildi.
  3. **`/neden yasaklandım` & `/sunucular-yasaklandığım` Shard ve Yetki Koruması (`src/utils/bannedGuildsPanel.ts`)**: `collectBannedGuilds` ve `buildBannedGuildReasonPanel`, `client.shard.broadcastEval` ile tüm shardları tarayacak şekilde güncellendi; başkasının tüm sunuculardaki banlarını listeleme yalnızca bot sahiplerine (`isOwner`), tek sunucu ban sebebi sorgusu ise kendi veya hedef sunucuda moderasyon/ban yetkisine sahip kullanıcılara sınırlandı.
  4. **Koruma Menüsü Etiketi (`src/utils/protectionPanel.ts`)**: Select menüsündeki `Anti-Nuke (Yakında)` ibaresi kaldırıldı (`Anti-Nuke`).
- **Neden Aramızda Değil Sistemi (SİSTEM 19) — Components V2:**
  - `src/database/schema/moderation.ts` & `src/database/index.ts`: `member_leave_logs` tablosu ve arama/tekil-audit-entry indeksleri eklendi.
  - `src/utils/memberLeaveService.ts`: `guildMemberRemove` sırasında ayrılma sebebini (`left` / `kicked` / `banned` / `unknown`) `moderation_cases`, ban listesi ve audit loglarla eşleştirerek kaydeder; `guildAuditLogEntryCreate` (`MemberKick`, `MemberBanAdd`) ve `guildBanAdd` üzerinden gecikmeli gelen audit logları son kayda bağlar; önceden kaydı olmayan kullanıcılar için geriye dönük denetim/ceza taraması (fallback) ve cross-shard sorgu desteği sağlar.
  - `src/utils/memberLeavePanel.ts`: Components V2 arayüzü (`container`, `section`, `thumbnail`, `textDisplay`, sebep filtresi `StringSelectMenu`, sayfalama/yenile/sil butonları), merkezi `emojiler.ts` ikonları, panel sahibi ve moderasyon yetki denetimi eklendi.
  - `src/commands/Moderasyon +/neden-aramızda-değil.ts`, `src/commands/Moderasyon +/neden.ts`, `src/events/guildMemberRemove.ts`, `src/events/guildAuditLogEntryCreate.ts`, `src/events/guildBanAdd.ts`, `src/events/interactionCreate.ts`: `/neden-aramızda-değil`, prefix `nedenaramızdadeğil` / `neden aramızda-değil` ve `/neden komut:Neden aramızda değil` bağlandı (`(yakında)` kaldırıldı).

### Test / doğrulama

- `npm run typecheck`: Sıfır hata.
- `npm run build`: Sıfır hata.
- `node --import tsx --test tests/*.test.mjs`: **466/466** test geçti (`tests/bugFixes.test.mjs`, `tests/nedenAramizdaDegil.test.mjs`, `tests/antinuke.test.mjs` ve `tests/protection.test.mjs` regresyon testleri dahil).

### Git durumu

- Yeni dosyalar:
  - `src/utils/moderationCaseStore.ts`
  - `src/utils/memberLeaveService.ts`
  - `src/utils/memberLeavePanel.ts`
  - `src/commands/Moderasyon +/neden-aramızda-değil.ts`
  - `tests/bugFixes.test.mjs`
  - `tests/nedenAramizdaDegil.test.mjs`
- Değişen dosyalar: `src/utils/antiNukeService.ts`, `src/utils/protectionPanel.ts`, `src/utils/moderationActions.ts`, `src/utils/honeypotService.ts`, `src/utils/punishmentCategories.ts`, `src/utils/muteActions.ts`, `src/utils/channelModerationActions.ts`, `src/commands/Moderasyon +/clear.ts`, `src/utils/managerAlerts.ts`, `src/utils/jailService.ts`, `src/utils/bannedGuildsPanel.ts`, `src/commands/Moderasyon +/neden.ts`, `src/database/schema/moderation.ts`, `src/database/index.ts`, `src/events/guildMemberRemove.ts`, `src/events/guildAuditLogEntryCreate.ts`, `src/events/guildBanAdd.ts`, `src/events/interactionCreate.ts`, `tests/antinuke.test.mjs`, `tests/protection.test.mjs`, `README.md`, `chatgpt/yapilacaklar.md`, `chatgpt/notlar.md`, `chatgpt/commit.md`.

### Sonraki kişi için notlar

- Yeni `/neden-aramızda-değil` komutu ve güncellenen `/neden` seçenekleri için canlı Discord öncesi `npm run deploy:commands` çalıştırılmalıdır.
- Neden Sistemi'nden yalnızca `Neden ceza yedim` kaldı.

