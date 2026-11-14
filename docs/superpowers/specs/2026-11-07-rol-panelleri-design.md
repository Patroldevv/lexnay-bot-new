# Menü Rol ve Buton Rol

Durum: Uygulama ve son hata taraması tamamlandı (337/337 test, typecheck/build). Slash deploy ve canlı Discord kabulü açık.

## Amaç ve yaklaşım

Guild bazlı kalıcı rol panelleri oluştur, düzenle, önizle, yayınla ve durdur. Aynı rol motoru menü ve buton görünümünü destekler. Ayrı motorlar doğrulama ve hata davranışını çoğaltacağı için ortak motor seçildi. Mevcut SQLite/Drizzle, Components V2 ve src/emojiler.ts kullanılır; ek bağımlılık yok.

## Yönetim

`/rol-panel` ve prefix `rol-panel`, `menü-rol`, `buton-rol`. Sunucu sahibi veya Sunucuyu Yönet + Rolleri Yönet izinleri gerekir. Birden çok panel; panel adı, başlık/açıklama, görünüm, davranış, en az/en fazla seçim, sunulan roller, gerekli/yasaklı roller, yayın ve log kanalı düzenlenir. Rol/kanal seçimleri ayrı ekranlarda, dört dropdown × 15 seçenek ve sayfalama kullanır. Seçimler diğer menü ve sayfalarda korunur. Sunulan rol başlığı rolün güncel adından gelir; ikonlar merkezi özel Discord ikonlarıdır.

Taslak düzenlemesi yayınlanmış ayarları değiştirmez; Yayınla/Güncelle ile uygulanır. Paneli durdurma anında üyelerin etkileşimlerini keser. Silme onaylıdır; mevcut üye rolleri korunur ve eski mesaj etkileşimleri iptal edilir. Yeni kanala yayınlandığında önceki mesaj yetkisiz hale gelir.

## Üyeler

Herkese açık mesaj ilk sayfayı gösterir: menü görünümünde 60 rol (4×15), butonda 20 rol (4×5). Rollerimi Yönet butonu kullanıcıya özel geçici V2 görünüm açar. Seçimlerin sonucu ve sonraki sayfalar yalnız bu üyeye görünür; ortak mesaj değiştirilmez.

- Çoklu: buton tıklandığında rol alınır/kaldırılır; menü gönderimi yalnız o menünün 15 rolünü yeni seçime göre değiştirir.
- Tek rol: yeni seçim bu paneldeki diğer rolleri kaldırır; sayfalar arasında tek seçim kuralı korunur.
- Yalnız ver: seçilen roller eklenir.
- Yalnız kaldır: seçilen roller kaldırılır.
- Min/max panelin tüm rollerine uygulanır; min=0 ise temizleme mümkündür. Gerekli rollerden en az biri gerekir; yasaklı rollerden herhangi biri varsa işlem reddedilir.
- Alt sınır butonda 0–1, menüde 0–15 ile sınırlıdır; üye başlangıçta bu alt sınıra ulaşabilir. Yönetimde yöneticinin ve botun hiyerarşisi, üye işlemlerinde botun hiyerarşisi esas alınır. Tek rol moduna geçildiğinde birden fazla mevcut rolü olan üyenin menüsü yalnız ilk rolü varsayılan gösterir; yeni seçim diğerlerini kaldırır.
- Üst sınır sonradan düşürülmüşse mevcut fazla roller yalnız azaltma yönünde adım adım temizlenebilir; sınır üzerinde yeni rol eklenmez. Kanal erişimi/gerekli rol ilk mutasyondan hemen önce tekrar doğrulanır. İşlemin kendi onaylı kaldırmaları önkoşul rolünü veya kanal erişimini düşürdüyse aynı geçişin devamı engellenmez; başka gerekli rol kaybı, yasaklı rol veya jail durumu güncel olarak denetlenir.

## Dayanıklılık ve güvenlik

Guild/mesaj/kanal/yayın revizyonu bağlamı doğrulanır. Üye yalnız kendi rollerini değiştirir. Bot ve aktör hiyerarşisi, managed/@everyone ve yönetim/moderasyon yetkili roller yayın öncesi ve her uygulamada kontrol edilir. Jail işlemi/geri yüklemesi açık üyelerin rol değişimleri engellenir. Kullanıcı ve panel işlemleri kilitlenir; etkileşim ID'si kalıcı işlem kaydıyla yinelenemez. Sadece ilgili rol add/remove uçları kullanılır; diğer roller değiştirilmez. Çoklu API çağrısı kısmen başarılıysa gerçek değişiklikler kayıt altına alınır ve kullanıcıya dürüst durum verilir; otomatik ters işlem başka sistem rollerini riske atmaz.

Public panel konfigürasyonu ve mesaj bağlamı DB'de; kişisel/yönetim oturumları sınırlı RAM ve TTL. Yeniden başlatmada public mesaj çalışır, geçici paneller yeniden açılır. Yayın işlemi önce DB'de devre dışı yayın bağlamını kaydeder, sonra mesajı oluşturur/günceller, başarıda aktifleştirir. Başarısız yayın rol değişikliğine izin vermez; tekrar Yayınla ile onarılır.

## Kabul

Modlar, min/max, menü grupları ve sayfalar arasında seçim koruma, farklı üyenin oturumu/eski mesaj/başka guild reddi, tehlikeli rol/hiyerarşi, jail, API kısmi hata, restart ve taslak/yayın ayrımı test edilir. Typecheck/build ve uygun regresyon paketi çalıştırılır. Canlı Discord kabulü ayrı açık bırakılır.

8 Kasım hata taraması: üst sınır azaltılınca kilitlenme, yavaş API öncesi yönetim etkileşimi onayı, başarısız kişisel onayda busy kilidi, başarılı rol işleminden sonra ekran hatasında sonuç kaybı ve yayın sırasında yetki/durdurma yarışları düzeltildi. Sonuç ekranının hata yolu da aynı oturum sayısı/TTL sınırlarını kullanır.
