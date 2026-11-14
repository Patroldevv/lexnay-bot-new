# Lexnay Seviye Sistemi Tasarımı

## Amaç

Her sunucunun kendi ayarlarıyla çalışan, mesaj ve ses etkinliğinden XP kazandıran, rank ve sıralama gösteren, rol ödülleri ve moderasyonlu ayar paneli sunan kapsamlı bir seviye sistemi tasarlamak. Mevcut çekiliş seviye şartını gerçek profil seviyesine bağlamak. Sistem Discord.js v14, SQLite/Drizzle, sharding, düşük bellek kullanımı ve Components V2 kurallarına uyar.

Durum: Tasarım uygulandı ve yerel doğrulamadan geçti. Canlı Discord/shard kabulü yayın öncesi açık kalır.

## Mevcut altyapı

- Bot Node.js yerleşik `node:sqlite` ve Drizzle ORM kullanıyor; yerel şema oluşturma `src/database/index.ts` içinde.
- `messageCreate` her guild mesajında çekiliş mesaj sayacını güncelliyor. Seviye XP işlemi bu akışa webhook/bot ve komut filtreleriyle entegre edilmeli.
- `voiceStateUpdate` mevcut ses oturumlarını RAM'de başlatıp bitiriyor. Restart dayanıklılığı için seviye oturumları kalıcılaştırılmalı; çekiliş oturumundan bağımsız tutulmalı.
- Çekiliş şartları `giveaway_condition_stats.level` okuyor. Katılımcı doğrulamasında gerçek seviye profili okunmalı veya mevcut sayaca gerçek profil seviyesi yansıtılmalı.
- Ortak Components V2 yardımcıları `src/utils/componentsV2.ts` içindedir. Kullanıcıya görünen paneller V2 olacak; rank görseli V2 container içinde bir medya bileşeni olarak sunulacak.
- Guild presences kapalı tutulur. Seviye sistemi presence gerektirmez.

## Hedefler

- Guild ve kullanıcı bazlı kalıcı toplam, metin ve ses XP profili.
- Spam/flood teşvik etmeyen, sunucu başına ayarlanabilir XP ve cooldown kuralları.
- Mesaj ve ses XP'sini ayrı göstermek; seviye hesabında ayarlanabilir biçimde ikisini toplamak.
- Kullanıcı rank görünümü, guild sıralaması, seviye ilk 10/100 ve sayfalama.
- Level-up bildirimi ve kademeli rol ödülleri.
- Yönetim için Components V2 ayar paneli; tüm kontrollerde panel/mesaj/sunucu bağlama ve her etkileşimde güncel yetki denetimi.
- İsteğe bağlı görsel rank kartı; V2 panelini tamamlayıcı olarak kullanmak.
- Mevcut çekiliş seviye şartını bu veriye geçirmek.
- Shard yarışlarına dayanıklı atomik XP/cooldown güncellemesi ve RAM'de kısa ömürlü, sınırlandırılmış state.

## Kapsam dışı

- Ekonomi veya başka sunucular arasında ortak XP.
- Presence durumuna göre XP.
- Geçmiş mesajları tarayarak geriye dönük XP verme.
- Üyelerin mesaj içeriğini kalıcı saklama.
- Harici servis veya API kullanımı.

## Yaklaşımlar

1. **Tamamen V2 rank paneli:** Hafif ve erişilebilir; görsel özelleştirmesi sınırlı.
2. **Görsel kart:** Canvas ağırlıklı, daha zengin görünüm; bağımlılık ve görsel üretim/bakım maliyeti ekler.
3. **Hibrit (önerilen):** Varsayılan rank komutu hızlı V2 paneli sunar; ayrıca seçilebilir görsel kart V2 container içindeki medya olarak gösterilir. Böylece temel işlev görsel üretimine bağlı kalmaz.

Önerilen başlangıç ayarları: sistem guild başına kapalı başlar ve yönetici etkinleştirir; mesaj başına 15–25 rastgele XP, kullanıcı/guild başına 60 saniye metin cooldown'u; ses için uygun kanalda dakikada 5 XP, günlük 120 dakika XP tavanı; seviye eşiği kümülatif `100 × seviye + 50 × seviye²`. Eşik, seviye L'ye ulaşmak için gereken toplam XP'dir. Tüm XP, cooldown, tavan ve formül ayarlanabilir olmalı. XP ayarı komutlarıyla yönetici XP verebilir/alabilir ve sıfırlama yapabilir; yıkıcı işlemler onay ister.

## Kullanıcı akışları ve komutlar

- `/rank [üye]` ve prefix `rank [üye]`: Seviye, toplam XP, mevcut seviyedeki ilerleme, metin/ses XP, sunucu sırası ve sonraki seviyeye kalan XP. Üye belirtilmezse çağıran kullanıcı gösterilir.
- `/top [sayfa]` ve prefix `top [sayfa]`: Guild sıralaması; 10 kullanıcı/sayfa, önce toplam XP azalan, eşitlikte önce seviye sonra kullanıcı ID ile deterministik sıralama. Ayrılmış kullanıcılar ve botlar gösterilmez.
- `/seviye` ve prefix `seviye`: Yönetici/ayar rolü için ana Components V2 paneli.
- `/seviye xp-ver`, `xp-al`, `sıfırla` ve prefix karşılıkları: Yönetici işlemleri, hedef/ölçek doğrulaması ve onay kartı.
- `/seviye kart [üye]`: Hibrit yaklaşımda görsel kart görünümü; mevcut rank verisinin farklı sunumudur.

## Components V2 ekranları

- Yönetim paneli sekmeleri: Genel durum, XP kuralları, kanallar/roller, ödül rolleri, bildirimler ve bakım/istatistik.
- XP ayarları menü/modal akışları: metin aralığı, cooldown, ses XP oranı, günlük ses tavanı, gereken XP formülü, seviye hesaplamasına ses XP dahil etme.
- Hariç tutmalar: kanal ve rol listeleri sayfalı; kategori/kanal seçiminde botun erişimi ve guild sınırı doğrulanır.
- Level-up mesajı: kanal seçimi, aç/kapat, şablon metni; mention'lar varsayılan kapalı ve yalnız izinli değişkenler kabul edilir.
- Rol ödülleri: seviye/rol eşleştirme, listele/sil ve seviye sırası. Rol mevcutluğu, botun rol hiyerarşisi ve `ManageRoles` her uygulama öncesi kontrol edilir.
- Rank V2 görünümü: avatar/üye adı, seviye ve bar, XP kaynak dağılımı, sıra; önceki/sonraki üye ve sıralama butonları çağırana kilitli.
- Her yönetim paneli etkileşimi kullanıcı, guild, mesaj ve revizyona bağlanır; işlemler sırasında kontroller kaldırılır; handler yetkiyi yeniden sorgular.

## XP kuralları

### Mesaj XP

- Guild içindeki gerçek kullanıcı mesajları değerlendirilir; bot, webhook, sistem mesajı, boş/yalnız ek içeriği varsayılan olarak XP kazanmaz.
- Prefix/slash komut mesajları, koruma tarafından silinen mesajlar, hariç kanal/roller ve spam benzeri tekrarlar için açık kural uygulanır. Öneri: bot komutları ve korumada ihlal sayılan/silinen mesajlar XP kazanmaz.
- XP, koruma kararı alındıktan sonra verilir. `handleProtectionMessage` ihlali yakalayıp `true` döndürürse o mesaj XP kazanmaz; normal mesajlar XP uygunluk kontrolüne devam eder.
- Kullanıcı-guild bazlı cooldown DB'de atomik olarak uygulanır. Birden çok shard aynı kullanıcı için eşzamanlı XP yazsa da tek XP ödülü çıkar.
- Mesaj gövdesi saklanmaz; yalnız sayaçlar ve XP güncellenir.

### Ses XP

- Katılma/ayrılma/kanal değiştirme oturumları DB'de tutulur; restart sonrası mevcut voice state'lerle uzlaştırılır.
- AFK kanalları, bot üyeleri ve uygun olmayan kanallar hariç tutulur. XP yalnızca aynı kanalda en az iki uygun insan varken geçen doğrulanmış süre için verilir. Self-deaf, server-deaf ve server-mute üyeleri uygun değildir; self-mute tek başına engel değildir.
- Uzun açık oturumlarda periyodik uzlaştırma yapılır; aynı süre ikinci kez yazılmaz. Günlük tavan ve minimum süre uygulanır.
- Ses XP'si üye tek başına/AFK kanalında bekleyerek veya birden fazla botla kolayca farm edilemez.
- Ses XP'si yalnızca aynı kanalda en az iki insan üye bulunduğu zaman dilimleri için yazılır. Üye katılma/ayrılma/taşıma olaylarında kanal uygunluğu hesaplanır; uygunluk başlangıç/bitişleri ve kullanıcı oturumları DB'de tutulur. Restart sonrası guild voice state'leriyle uzlaştırılır. Böylece tek başına beklenen süre puan getirmez.

### XP ve seviye hesabı

- Toplam XP `text_xp + voice_xp` veya ayara göre yalnız metin XP'dir.
- Seviye XP eşikleri merkezi, saf bir fonksiyonda hesaplanır; yönetim paneli formül özetini ve sonraki seviyeye gereken miktarı gösterir.
- Art arda seviye atlama tek işlemde yakalanır; kullanıcıya yalnız son seviye bildirilir, rol ödülünde en yüksek uygun basamak uygulanır.
- XP ekleme/çıkarma/sıfırlama sonrası seviye, sıra ve ödül rolleri senkronize edilir; işlemler audit satırına yazılır.

## Veri modeli

- `level_settings`: `guild_id` PK, enabled, text/voice XP aralığı ve oranı, cooldown, günlük tavan, formül/ayar JSON'u, level-up hedefi/şablonu, hariç kanal/rol listeleri, voice istisnaları, güncelleme tarihi ve revizyon.
- `level_profiles`: `(guild_id, user_id)` PK, text XP, voice XP, toplam veya türetilmiş seviye, geçerli seviyedeki mesaj/ses sayaçları gerekiyorsa, `last_text_xp_at`, `last_voice_xp_at`, güncel gün/tavan kullanımı ve güncelleme tarihi. Sıralama için `(guild_id, total_xp)` indeksi.
- `level_rewards`: `(guild_id, level)` PK, `role_id`, ödül/stack politikası ve güncelleme tarihi.
- `level_voice_sessions`: `(guild_id, user_id)` PK, `channel_id`, `started_at`, `last_accounted_at`, uygunluk başlangıcı/günlük anahtar ve hesaplanan süre. Açık oturum indeksi. Kanal başına insan katılımcı sayısı geçerli voice state'lerden uzlaştırılır; bu sayı kalıcı XP kaynağı değil, uygun zaman aralıklarını açıp kapatmak için kullanılır.
- `level_audit_logs`: guild, actor, hedef kullanıcı, işlem türü, eski/yeni değer ve zaman. XP elle değişiklikleri, reset ve yönetim ayarı izlenir.
- Mesaj içerikleri/ekler saklanmaz. Şemalar `src/database/schema/levels.ts` ve yerel migration'larda oluşturulur.

## Performans, sharding ve dayanıklılık

- Her mesaj başına tam tablo taraması yapılmaz; indeksli tek guild/user UPSERT ve cooldown koşulu kullanılır. Sıralama yalnız komut isteğinde, limitli sayfa ve indeks ile sorgulanır.
- Sayaçlar RAM'de kalıcı otorite olmaz; yalnız kısa süreli dedupe/iş kuyruğu sınırlandırılır ve süpürülür. XP kazanımı DB'de atomik olmalı.
- Sık level-up duyuruları guild başına küçük kuyruğa alınır, rate-limit uygulanır; bildirim metinlerinde `allowedMentions` daraltılır.
- Bot yeniden başladığında ses oturumları ve seviye ödül rolü tutarlılığı toparlanır. Discord API başarısızlığı DB XP'sini geri almaz; rol senkronu tekrar denenebilir.
- Guild silinmesi/üyenin ayrılması durumunda profil saklama davranışı açıkça uygulanır: ayrılan üyenin puanı sıralama verisinde kalabilir, ancak profil çağrısı guild üyeliğini doğrular; botlar ve artık sunucuda olmayan üyeler sıralama sayfasından çıkarılır.

## Çekiliş entegrasyonu

- Katılım doğrulamasında gerçek `level_profiles` seviyesi okunur; mevcut çekiliş gereksinim kartı aynı “Seviye N” bilgisini göstermeye devam eder.
- Çekiliş başlatıldıktan sonra gereksinim/boost snapshot davranışı korunur; level şartı güncel profil seviyesine göre katılım ve çekiliş bitişinde yeniden doğrulanır.
- `giveaway_condition_stats.level` mevcut çekilişler için geriye uyumluluk amacıyla bırakılır. Migration anında aktif çekilişler bu alanı kullanmaya devam eder ve kapanınca eski sayaçlar temizlenebilir. Migration sonrasında oluşturulan çekilişler `level_profiles` kaynağından güncel seviye okur; iki ayrı yeni seviye sayacı tutulmaz.

## Yetki ve güvenlik

- Yönetim: guild sahibi, Administrator/ManageGuild veya yapılandırılmış seviye yöneticisi rolü.
- Her component, modal, slash ve prefix yönetim işlemi yetkiyi işlem anında doğrular; sadece paneli açma kontrolü yeterli sayılmaz.
- Bot/üye/rol erişimi, guild ve hedef üyelikleri, rol hiyerarşisi ve izinler güncel REST/cache verisiyle kontrol edilir.
- XP verme/alma sınırları, sayısal doğrulama, onay ve audit; reset işlemleri onaylıdır.
- Components V2 payload'larında `IsComponentsV2` bayrağı kullanılır; klasik embed gönderilmez. Görsel kart dosyası aynı V2 mesajın media bileşeni olur.

## Kabul ölçütleri

- Guild izolasyonu, varsayılan kapalı/açık politikası ve migration mevcut veriyi bozmadan çalışır.
- Mesaj XP cooldown'u tek ve çok shard yarışlarında doğru; bot/webhook/boş/hariç mesajlar ve koruma silme akışı istenen kurala uyar.
- Ses XP'si join/leave/move, restart, tek başına kanal, bot katılımcı, AFK ve günlük limit senaryolarında doğru hesaplanır.
- Eşik hesapları, level-up, birden çok eşik atlama, XP düzeltme/reset, rol ödülü ve hiyerarşi hatası doğrulanır.
- Rank, top sayfalama, eşit XP sıralaması, bot/ayrılan üye filtresi ve Components V2 etkileşim sahibi doğrulanır.
- Yetkisiz kullanıcı hiçbir panel etkileşimiyle ayar/ödül/blacklist/XP değiştiremez.
- Çekiliş seviye şartı aynı gerçek profil seviyesini kullanır.
- Typecheck/build ve tüm otomatik testler geçer; deploy öncesi canlı Discord test matrisi ayrıca tamamlanır.

## Uygulayıcıya bırakılan kararlar

- Canvas paketi/üretim yöntemi (mevcut bağımlılık ve Node 24 ile uyumluluk incelenerek), dosya boyutu ve varsa fontlar. Görsel rank kartı opsiyonel sunum fazıdır; temel V2 rank ekranı zorunludur.
- Sorgu ve iç cache sınırlarının gerçek yük ölçümleriyle ayarlanması.
- Mevcut koruma ve kanal log akışlarından XP'yi engelleyen olay sinyalinin alınma yöntemi.
- Kullanıcı XP aralığı/oranları veya eşik formülünü değiştirmezse yukarıdaki başlangıç değerlerini kullanmak.
