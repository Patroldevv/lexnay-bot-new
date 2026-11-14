# Gelişmiş Yardım Paneli

Durum: Kullanıcı tarafından onaylandı; uygulama ve son yerel denetim tamamlandı (8 Kasım 2026).

## Amaç ve yaklaşım

Kullanıcının görsellerindeki kategori/sistem/bot bilgisi düzenini Components V2 ve altyapıdaki özel ikonlarla uygulamak. Mevcut yardım komutu kısa ana menü listesini açıyor. Önerilen yaklaşım, yüklenen komut kayıtlarından dinamik katalog oluşturmak ve buna elle yazılmış kısa sistem rehberlerini bağlamak.

Tamamen sabit liste kolay eskir. Yalnız otomatik komut dökümü ise panel kullanımını açıklamaz. Dinamik katalog + kısa rehberler yaklaşımı her iki ihtiyacı karşılar; yeni bağımlılık veya veritabanı gerektirmez.

## Giriş ve ana ekran

`l!yardım`, `l!yardim`, `l!help` ve `/yardım` panel açar. `l!yardım komut-adı` ve slash komutun isteğe bağlı arama alanı ilgili detaya veya arama sonuçlarına gider. Mevcut ana menüdeki Yardım geçişi de yeni panelle uyumlu hale gelir.

Ana ekranda bot adı/ikonu, kısa kullanım açıklaması, gerçek kategori adları ve komut sayıları, kategori dropdown'ı, sistem dropdown'ı, bot bilgileri dropdown'ı, komut arama butonu ve destek/davet bağlantıları bulunur. Görsellerdeki bölüm ayırıcıları ve sade hiyerarşi korunur. Mobilde okunabilirlik için uzun dökümler sayfalara ayrılır.

## Komut kataloğu

Yüklenen gerçek komutlar tekilleştirilir; alias'lar ayrı komut sayılmaz. Komut dosyasının kategorisi yükleyicide metadata olarak saklanır; gerektiğinde okunabilir kategori adıyla eşlenir. Slash açıklamaları ve seçenekleri kaynak alınır. Prefix kullanım bilgisi varsa gösterilir. Yardım metadata'sı isteğe bağlı kullanım örnekleri ve rehber bağlantısı sağlar.

Kategori ekranında sayfalı komut listesi ve komut detayına geçiren seçim bulunur. Detayda açıklama, prefix ve slash kullanımı, alias'lar, slash alt komutları/seçenekleri ve yetki notu gösterilir. Slash'ta default permission tanımı olmayan komutlarda yetki hakkında yanıltıcı kesin bilgi verilmez; komutun kendi kontrollerinin geçerli olduğu belirtilir.

Arama Türkçe harfleri/alias'ları destekler, yalnız görünür katalogda çalışır; sonuçlar sınırlı ve sayfalıdır. Sonuç yoksa anlaşılır mesaj, aramayı değiştirme ve ana sayfaya dönüş sunulur.

## Sistem rehberleri

Yalnız kurulu komutları bulunan sistemler görünür: moderasyon, ceza kategorileri/DM, mute/jail, süreli rol, koruma/AntiNuke/HoneyPot, log, seviye, tag ödülü, rol panelleri, destek, çekiliş ve oto-cevap. Rehberde başlangıç komutu, temel kullanım sırası, yetki notları ve ilgili komutlar bulunur. Gerçekte kurulu olmayan müzik/oyun/yapay zekâ özellikleri veya doğrulanmamış yenilikler eklenmez. Rehberler de uzunluk sınırlarına göre sayfalanır.

## Bot bilgileri ve bağlantılar

Bot özeti, mevcut shard'daki sunucu/üye sayısı, çalışma süresi, gecikme ve prefix gibi doğrulanabilir bilgiler V2 içinde sunulur; shard yerel değerler global diye etiketlenmez. Destek bağlantısı mevcut SUPPORT_SERVER_URL ayarından gelir, geçerli http(s) adresi değilse etkin link oluşturulmaz. Davet URL'si mevcut client ID ile hazırlanır. Gizli bilgiler/host ayrıntıları gösterilmez.

## Etkileşim güvenliği

Panel sahibine, sunucu/DM bağlamına, mesaj kimliğine ve revizyona bağlı 10 dakikalık oturum. İşlem sürerken ikinci etkileşim reddedilir. Eski/başkasına ait/bitmiş panel açıklayıcı özel yanıt verir. Bot sahibi komutları yalnız config'teki sahiplerin özel slash/DM yardımında kategori, arama ve detayda görünür; herkese açık prefix yardımına eklenmez. Yardım görüntüleme bir komutun yetkisini atlatmaz; panel hiçbir yönetim işlemini doğrudan çalıştırmaz.

Modal açma ve submit akışları güncel oturuma bağlanır. Uzun işlemler Discord yanıt süresi içinde defer edilir. Tüm metin/menü/komponent sınırları korunur; mention bildirimleri kapalıdır. Kullanıcı metni güvenli biçimde görüntülenir.

## Kabul ölçütleri

Gerçek katalog ve tekilleştirilmiş sayılar; kategori/sistem gezinmesi; Türkçe arama ve alias; komut/alt komut kullanımı; owner filtreleme; boş katalog/sonuç; uzun kategori/menü sayfalama; sahiplik, mesaj, revizyon, TTL ve modal kontrolleri test edilir. Typecheck/build/diff çalıştırılır, README ve chatgpt belgeleri güncellenir. Canlı masaüstü/mobil Discord görünümü ve slash deploy ayrıca açık bırakılır.
