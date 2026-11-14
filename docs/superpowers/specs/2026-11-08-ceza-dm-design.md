# Ceza DM Ayarları

Durum: Yerel uygulama ve doğrulama tamamlandı (351 senaryo, typecheck/build). Slash deploy ve canlı Discord kabulü açık.

Kullanıcı sunucu bazlı aç/kapat, mesaj özelleştirme ve gönderilemeyen DM'yi loglama istedi. Mevcut warn/unwarn ve kategori bildirimleri hataları yutuyor; mute/jail bildirimi ortak ayara bağlı değil.

## Tasarım

Ortak teslimat servisi seçildi; komutlara ayrı ayrı ayar/şablon kodu eklemek farklı davranışları sürdürecekti. Ayar paneli ve bildirimler Components V2, ikonlar src/emojiler.ts üzerinden. Ek paket yok.

- `/ceza-dm` ve prefix `ceza-dm`: sunucu sahibi veya Administrator/ManageGuild. Aç/kapat, şablon modalı, önizleme, yalnız kendine test ve varsayılan şablona dönüş. Her etkileşimde sahip/guild/mesaj/TTL/revizyon ve taze yetki; CAS.
- Varsayılan açık: mevcut uyarı DM davranışı korunur. Ban/tempban/kick öncesi bildirimin henüz uygulanacak olduğu açık yazılır; timeout/mute/warn/jail ve kaldırmaları başarıdan sonra bildirilir. DM hatası cezayı durdurmaz. Nick/clear/kanal yönetimi DM kapsamında değildir.
- Türkçe değişkenler: {sunucu}, {uye}, {yetkili}, {islem}, {sebep}, {sure}, {durum}, {tarih}, {ceza_id}. Bilinmeyen değişken reddedilir. Sabit üst sınır, tek geçişli interpolasyon ve allowedMentions kapalı.
- SQLite ayar ve teslimat kayıtları: idempotent işlem anahtarı, hedef/guild/islem/faz, gönderildi/başarısız/kapalı/sonucu belirsiz durumu, API hata kodu, zaman ve ceza bağlantısı.
- 50007 yalnızca 'DM gönderilemiyor (gizlilik/engelleme/erişim)' diye açıklanır; diğer hatalar kendi koduyla görünür. Hata mevcut moderasyon log kuyruğuna V2 olay olarak verilir; kanal yoksa DB ve terminalde kalır.
- Denenen mesaj otomatik tekrar yollanmaz; yanıt kaybında çift DM riski yaratılmaz. Panel testi yalnız çağıranın kendisine, sınırlı sıklıkla ve global kapalı durumunu değiştirmeden çalışır.
- Ana moderasyon komutları, mute/jail, ceza kategorisi ve mevcut HoneyPot hedef DM akışları ortak göndericiyi kullanır. Yönetici güvenlik uyarıları bu hedef bildiriminden bağımsızdır. Aynı jail cezasının kategori/HoneyPot'tan iki DM oluşturması bastırılır.
- Canlı Discord denemesi ve slash deploy ayrıca açık kalır.

## Son entegrasyon kontrolleri

Öncesi/sonrası başlığı şablondan bağımsızdır. İşlem öncesi teslimat daha sonra oluşan ceza kaydına bağlanır. Süresi dolan tempban/mute/jail kaldırmaları ortak ayara bağlıdır. HoneyPot hedefi yoksa veya API cezası başarısızsa başarı DM/case kaydı oluşturulmaz. Eski şablon panelinin Yenile kontrolü aynı bağlı mesajda kalır.
