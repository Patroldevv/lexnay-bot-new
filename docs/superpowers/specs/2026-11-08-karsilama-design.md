# Karşılama Sistemi Tasarımı

Durum: Kullanıcı tarafından onaylandı; uygulama ve son kaynak/yerel denetim tamamlandı (8 Kasım 2026).

## Amaç

Üye giriş ve ayrılışlarını anlaşılır, sunucuya özel Components V2 mesajlarıyla bildiren; mevcut özel ikonlarla yönetilen kapsamlı karşılama paneli. İstenen girişler `l!karşılama-panel` ve `l!karşılama`; ASCII alias'lar ve slash karşılığı da sağlanır.

## Mevcut altyapı ve yaklaşım

Bağımsız karşılama sistemi yoktur. guildMemberAdd içerisinde tag, seviye, karantina/jail, AntiNuke, log ve davet takibi çalışmaktadır. guildMemberRemove log ve üyelik işaretini günceller.

Öneri: ayrı SQLite ayar/teslimat servisi, V2 panel ve mevcut giriş/ayrılma olaylarına küçük entegrasyon. Genel guild.settings JSON'una karışık ayarlar eklemek yerine sürüm kontrollü ayrı kayıt kullanılır; sunucuların ayarları ayrılır. Yalnız bellekten ayar tutmak restart şartlarına uygun değildir. Yeni bağımlılık gerekmez.

## Komut ve ana panel

`l!karşılama-panel`, `l!karşılama`, `l!karsilama-panel`, `l!karsilama` ve slash `/karsilama` ana yönetim panelini açar. Yönetim için Sunucuyu Yönet veya sunucu sahibi gerekir; her mutasyonda yetki yeniden kontrol edilir.

Ana ekranda genel durum, giriş/ayrılma kanalları, giriş/ayrılma/DM aktiflikleri, bot filtresi ve son teslimat sorunu görünür. Giriş Ayarları, Ayrılma Ayarları, DM Ayarları, Görünüm, Önizleme/Deneme, Yenile ve onaylı Sıfırla araçları bulunur. Bütün metinler Türkçe; ikonlar merkezi emojiler.ts kaynağından gelir.

## Bağımsız özellikler

- Sistem genel aç/kapat; ilk kurulumda kapalı.
- Giriş kanal mesajı, ayrılma kanal mesajı ve karşılama DM'si ayrı ayrı aç/kapat.
- Giriş ve ayrılma için ayrı kanal; aynı kanal da seçilebilir.
- Bot hesaplarını dahil etme ayarı; varsayılan hariç.
- Giriş ve ayrılma için ayrı mesaj şablonu; karşılama DM'si için ayrı şablon.
- Kartta avatar ve bilgi alanlarını aç/kapat; isteğe bağlı renk ayarı (doğrulanmış HEX).
- İsteğe bağlı yalnız yeni gelen üyeye mention bildirimi; varsayılan kapalı. Ayrılma/önizleme/test mesajlarında mention bildirimleri kapalı. Everyone/rol bildirimleri hiçbir şablonla tetiklenmez.

Kanal seçiminde ayrı ekran, dört adet 15 seçenekli dropdown ve sayfa kontrolleri. Uygun metin/duyuru kanalları güncel izinle filtrelenir; forum/kategori/ses kanalları kabul edilmez. Kanal silinmesi veya izin kaybı sessiz başarı olarak gösterilmez.

## Şablon ve kart

Desteklenen değişkenler panelde açıklanır: `{uye}`, `{uye_adi}`, `{uye_id}`, `{sunucu}`, `{uye_sayisi}`, `{hesap_tarihi}`, `{katilim_tarihi}`. Bilinmeyen değişken reddedilir, en fazla 1200 karakter. Tek geçişli render uygulanır; kullanıcı adındaki süslü parantezler ikinci kez değerlendirilmez. Kullanıcı/sunucu adları markdown ve mention açısından güvenli görüntülenir. Tarih yoksa bilinmiyor denir; ayrılmış kısmi üyede eksik verilere dayanıklı fallback uygulanır. İşlenmiş mesaj Discord limitlerinde tutulur.

V2 kartı: başlık, özelleştirilmiş mesaj, isteğe bağlı üye avatarı, üye/hesap/sunucu bilgileri ve kısa alt bilgi. Join/leave anlamı başlıkta açıkça belirtilir. Canvas bu sürümün gereksinimi değildir.

## Önizleme ve deneme

Önizleme yalnız panel sahibine görünür ve hiçbir gerçek katılım üretmez. Deneme, türü açıkça Deneme yazan bir kartı seçili kanala veya yalnız ayarı yapan kişinin DM'sine gönderir; başkasına deneme DM'si gönderilemez. Deneme genel sistemi açmaz, gerçek olay istatistiklerini değiştirmez ve kişi/sunucu başına cooldown uygular. Kanal denemesi için kullanıcı açıkça Deneme Gönder butonuna basar.

## Kalıcılık, sıralama ve teslimat

Ayarlar SQLite'ta sürüm/CAS kontrolüyle tutulur. Restart sonrası panel komutları aynı ayarları okur. Gerçek olay teslimatlarında sunucu/üye/katılım oturumu/tür/hedef bazlı idempotent kayıt kullanılır; join→leave→rejoin yeni karşılamayı engellemez. Aynı katılımın yeniden işlenmesi çift mesaj üretmez. Kanal ve DM bağımsız sonuçlandırılır; DM hatası kanal mesajını veya mevcut log/karantina akışlarını durdurmaz. Belirsiz API yanıtından sonra otomatik çift gönderim yapılmaz; sonuç bekliyor/belirsiz olarak kaydedilir.

Giriş karşılama işlemi mevcut karantina ve AntiNuke kontrollerinin ardından, üyenin hâlâ sunucuda olduğu doğrulanarak yürütülür. Olayda ayarlar kapalıysa geçmiş katılımlar sonradan topluca gönderilmez. Bot kapalıyken kaçan giriş/ayrılma mesajlarına dönük backfill yapılmaz.

Gönderim öncesi hedef kanal/izin ve güncel aktiflik doğrulanır. Hatalar gerçek Discord koduyla DB ve terminale kaydedilir; panelde son sorun okunur. Mevcut moderasyon/üye log kanallarının yapılandırması gereksiz yere değiştirilmez. Teslimat kayıtları 90 gün için sınırlı turlarla temizlenir.

## Panel güvenliği

Sahip + sunucu + mesaj + revizyon + 10 dakika TTL + busy kontrolü. Eski panel, eşzamanlı ayar değişikliği ve eski modal submit işlemi ayarı ezemez. Yetki kaybı, eski revizyon ve silinen kanal anlaşılır hata verir. Başarısız mesaj güncellemesi kullanılabilir Yenile yolunu korur. Sıfırlama yapılandırmayı açık onayla varsayılana döndürür; eski teslimatları yeniden göndermez.

## Doğrulama ve tamamlanma

Sunucu ayrımı, CAS, şablon sınırları/tek geçiş, partial member, bot filtresi, aktiflik kombinasyonları, silinen kanal, izin kaybı, 50007 DM hatası, kanal/DM bağımsızlığı, idempotency/rejoin, önizleme/test cooldown, panel sahiplik/revizyon/modal/TTL ve 200+ kanal sayfalaması test edilir. Typecheck/build/diff ve ilgili olay regresyonları çalıştırılır. Yardım kataloğu/rehberi ve README/chatgpt belgeleri güncellenir. Gerçek Discord görünüm, giriş/ayrılma/DM kabulü ve slash deploy ayrıca açık belirtilir.

## Onaylı görünüm değişikliği

Kullanıcının 8 Kasım 2026 isteğiyle normal metin veya görseldeki V2 kart olarak iki biçim seçilir. Ayar tüm bildirim türlerinde ortaktır. Kart metni ve üye bilgileri tek blokta birleşir; avatar yüksekliği aralarında boşluk oluşturmaz. Normal metin yalnız şablon çıktısını, denemede açık Deneme etiketiyle gönderir; kart avatar/renk/bilgi ayarları saklanır.
