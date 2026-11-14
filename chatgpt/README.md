Discord.js v14, TypeScript ve SQLite (Drizzle ORM + Node yerleşik `node:sqlite`) kullanarak "Lexnay" adında; tamamen PUBLIC (her sunucunun ayarları 'guild_id' bazlı bağımsız), Sharding altyapısına sahip ve AŞIRI AGRESİF RAM OPTİMİZASYONUNA (Minimal Memory Footprint) sahip bir Discord Botu yazacağız.

📌 ARAYÜZ STANDARDI (DISCORD COMPONENTS V2):
- Botun göndereceği tüm mesajlar, paneller, bildirimler, menüler ve butonlar İSTİSNASIZ olarak Discord'un modern "Components V2" (JSON-based Layouts, Container, Section, Text Display, Custom Dropdown/Button) mimarisi ile tasarlanacaktır. Klasik Embed kullanılmayacaktır.

📌 YÖNETİM & CONFIG / ENV AYRIMI:
- `.env` Dosyası (Yalnızca Kritik Gizli Veriler): DISCORD_TOKEN ve harici API anahtarları gibi hassas verileri içerecektir. SQLite dosya yolu gerekiyorsa SQLITE_PATH ile değiştirilebilir.
- `src/config.ts` Dosyası (Genel Konfigürasyon & ID'ler): OWNER_IDS (Bot Sahipleri ID Listesi), CLIENT_ID, varsayılan renk/tema ayarları ve genel bot parametrelerini içerecektir.
- Bot sahibi veritabanı üzerindeki tüm sunucu verilerini, global istatistikleri ve bot ayarlarını kontrol etme yetkisine sahip olacaktır.

⚠️ İLETİŞİM, ONAY VE İLERLEME PROTOKOLÜ (ÇOK ÖNEMLİ):
1. Adım Adım İlerleme ve Onay Mekanizması:
   - Bir sisteme geçmeden veya yazmaya başlamadan önce BANA mutlaka soracaksın: "Şu sistemi yazmaya başlıyorum. İçeriğe şunları eklemeyi planlıyorum. Eklemek veya değiştirmek istediğin bir şey var mı? Onaylıyor musun?"
   - Her modül öncesinde komutların Slash (/) komutu mu yoksa Mesaj/Prefix komutu mu olması gerektiğini BANA sorup onay alacaksın.
   - Ben "Onaylıyorum" demeden KESİNLİKLE koda başlamayacaksın.
2. İlerleme Raporu & Tikli İşaretleme:
   - Her aşamada bana kalan ve tamamlanan sistemlerin listesini tikli `[x]` ve `[ ]` şeklinde sunacaksın.
   - A sistemi %100 BİTMEDEN kesinlikle B sistemine geçilmeyecektir (%99 dahi olsa beklenilecek).
3. Klasör İsimlendirme Mantığı (Durum Göstergesi):
   - Henüz başlanmamış sistem klasörü: `src/commands/Moderasyon -`
   - Yapım/Geliştirme aşamasındaki sistem klasörü: `src/commands/Moderasyon +`
   - %100 Tamamlanmış ve test edilmiş sistem klasörü: `src/commands/Moderasyon`
4. Proje Bilgilendirme Klasörü (`/chatgpt`):
   - Projenin ana kök dizininde `chatgpt/` adında bir klasör bulunacak.
   - İçerisinde `prompt.md` (Bu master prompt), `yapilacaklar.md` (Checklist ve yapılacak sistemler), `tamamlananlar.md` (Tamamen biten modüller), `notlar.md` (Özel notlar/bilgilendirmeler) ve `commit.md` (commit/devir kayıtları) dosyaları yer alacak ve güncel tutulacak.

⚠️ AŞIRI AGRESİF RAM VE PERFORMANS OPTİMİZASYONU PRİNSİPLERİ:
1. "Zero Message Cache": Message cache boyutu sıfır tutulacak (`messageCacheSize: 0`). Mesaj geçmişi RAM'de saklanmayacak.
2. "Aggressive Sweepers": 5 dakikadan uzun süre pasif kalan üye, kanal, rol ve guild verileri `sweepers` mekanizması ile RAM'den otomatik temizlenecek.
3. "Disabled Intents": Gereksiz event yükü oluşturacak `GUILD_PRESENCES` kapalı tutulacak.
4. "Database-Driven State (Drizzle ORM)": Drizzle ORM kullanılarak veriler RAM'de saklanmayacak; ihtiyaç anında SQLite dosyasından çekilip işlem biter bitmez RAM serbest bırakılacak.
5. "Rate-Limit & Queue": Sunucu yedekleme ve toplu işlemlerde Queue (Kuyruk) ve Delay mekanizması kullanılacak.

📌 EKLENECEK SİSTEMLER (SIRAYLA YAPILACAK):
- [ ] [SİSTEM 1] Temel Altyapı & Bot Çekirdeği (Sharding, Client Config, .env ve config.ts Ayrımı, Drizzle DB Bağlantısı, Chatgpt Klasör Yapısı)
- [ ] [SİSTEM 2] Bot Sahibi Özel Sunucu Yönetim & Arama Paneli (OWNER_ONLY: Sunucu isim/ID arama, üye sayısına göre filtreleme/sıralama, sayfa başı 5 sunucu listeleme, V2 panel üzerinden anlık davet linki/invite oluşturma, sunucudan botu çıkarma)
- [ ] [SİSTEM 3] Moderasyon Sistemleri (Ban, Kick, Timeout, Warn, Sicil, Purge, Role-All, Jail, Oto-Mod)
- [ ] [SİSTEM 4] Koruma Sistemleri (Anti-Raid, Webhook Guard, Bot Guard, Spam/Link Engeli)
- [ ] [SİSTEM 5] HoneyPot Sistemi (Gizli tuzak kanalları ve otomatik kalıcı ban)
- [ ] [SİSTEM 6] Kayıt Sistemi (Nors-Bot Tarzı: İsim-Yaş, Erkek/Kadın, İsim Geçmişi, Oto-Rol)
- [ ] [SİSTEM 7] Ekonomi Sistemi (OwO-Bot Tarzı: Daily, Work, Crime, Rob, Coinflip, Slots, Blackjack, Mağaza)
- [x] [SİSTEM 8] Seviye Sistemi (Canvas Rank Kartı, Metin/Ses XP, Rol Ödülleri; yerel uygulama tamamlandı, canlı Discord kabulü açık)
- [ ] [SİSTEM 9] Partnerlik Sistemi (Dark-Partner Tarzı: Otomatik metin/link kontrolü, Sorumlu Sayacı)
- [ ] [SİSTEM 10] Özel Oda Sistemi (Tempvoice / J2C: V2 Kontrol Paneli)
- [ ] [SİSTEM 11] Destek (Ticket) Sistemi (Components V2, Transkript Loglama)
- [ ] [SİSTEM 12] Çekiliş Sistemi (Süreli, Şartlı)
- [ ] [SİSTEM 13] Sunucu Yedekleme Sistemi (15 dk geçerli kod, Rate-limit korumalı B sunucusuna kopyalama)
- [ ] [SİSTEM 14] Sosyal Medya Bildirimleri (Kick, YouTube, Twitch, Twitter/X, Instagram)
- [ ] [SİSTEM 15] Yardımcı & Diğer Modüller (Borsa Takip, Çeviri, Captcha, Not/Zamanlı Hatırlatıcı, Loglar, Genel Komutlar)

🚀 İLK ADIMDA BEKLENENLER:
Doğrudan tüm kodları yazma. İlk olarak:
1. SİSTEM 1 (Temel Altyapı) için yapmayı planladığın şeylerin ve oluşturacağın dosya yapısının özetini sun.
2. `chatgpt/` klasörü içeriğini nasıl hazırlayacağını anlat.
3. Benden onay iste! Onay verdikten sonra koda geç.
