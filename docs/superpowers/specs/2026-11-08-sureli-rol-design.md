# Süreli Rol Tasarımı

Durum: Kullanıcı tarafından onaylandı ve uygulandı. Kullanıcının istediği temel davranış: süre sonunda rolü geri alma ve restart sonrası takibe devam etme.

## Yaklaşım

Mevcut mute/jail zamanlayıcılarıyla uyumlu SQLite kaydı ve açılışta + 30 saniyede bir tarama önerilir. Bellekteki timeout restart sırasında kaybolur; ayrıca yeni bir kuyruk servisi bu altyapıda gereksiz bağımlılık oluşturur. Aşağıdaki ayrıntılar uygulayıcı önerisidir.

## Kullanım ve panel

`/sureli-rol` ve prefix karşılığı; verme, süre güncelleme, listeleme ve erken sonlandırma. Prefix kullanıcı/rol etiketlerini ve ID kabul eder. Components V2 ve merkezi özel Discord ikonları kullanılır. Hedef `l!sureli-rol @kullanıcı` veya ID ile belirlenir; slash panelinde `kullanici` seçeneği kullanılabilir. Üye dropdown’ı bulunmaz. Panel sahibine bağlıdır; her işlemde güncel yetki yeniden kontrol edilir. Rol seçimi adlarla, gerektiğinde dört dropdown × 15 seçenek ve sayfalama ile sunulur. Liste sayfalıdır; işlemler kullanıcı ve rol bazındadır.

## Yetki ve kapsam

Yönetici için Rolleri Yönet; bot için Rolleri Yönet ve rol/üye hiyerarşisi kontrol edilir. Everyone, yönetilen/entegrasyon rolleri ve yetkilinin yönetemediği roller reddedilir. Genel süreli rol verme içindir; kullanıcıdan geçici rol alma ve sonradan iade ayrı kapsamdır.

## Kalıcılık ve güvenilirlik

Sunucu + kullanıcı + rol başına tek açık kayıt; başlangıç, bitiş, yetkili, sebep, durum ve son hata SQLite'ta tutulur. Mevcut kalıcı rol yeni süreli kayıtla sahiplenilmez. Aynı aktif kaydın süresi açık bir güncelleme işlemiyle değiştirilir. Süre pozitif ve sınırlı olmalıdır; önerilen üst sınır 365 gündür.

Discord işlemi öncesi niyet kaydı oluşturulur. Restart sonrası yarım kalan ekleme ve kaldırma durumları güncel Discord durumu üzerinden uzlaştırılır. Tek süreçte aynı kayıt üzerindeki işlemler seri çalışır. Başarısız API işlemi başarılı gösterilmez; kaydı silip takip kaybettirmez. Botun yönettiği sunucular taranır; çakışan taramalar engellenir.

Süre sonunda güncel üye/rol bilgisi alınır. Rol yoksa işlem tamamlanır. Rol veya üye kalıcı olarak silinmişse kayıt kapatılır. İzin/hiyerarşi/ağ sorununda kayıt korunur ve sonraki taramada yeniden denenir. Kullanıcı ayrılmışsa rolü yeniden katıldığında otomatik verme yoktur. Erken sonlandırma rolü geri alır; rol geri alınamazsa kayıt açık kalır.

## Diğer sistemlerle ilişki

Aynı rolün seviye, tag veya rol paneli tarafından verilmesi ortak sahiplik bilgisi olmadan ayırt edilemez. Bu özellik o rolün süre sonunda kaldırılacağını açıkça bildirir. Başlangıçta zaten bulunan rolü reddetmek mevcut kalıcı rolleri korur; bağımsız sistemler arasında otomatik rol sahipliği aktarımı yapılmaz.

## Doğrulama ve kayıt

Verme, var olan rolü reddetme, güncelleme, erken sonlandırma, süre dolumu, restart/yarım işlem toparlama, izin kaybı ve yeniden deneme, silinen üye/rol, eşzamanlı işlem ve sunucu ayrımı test edilir. Typecheck/build çalıştırılır; README ve chatgpt durum belgeleri güncellenir. Canlı Discord kabulü ayrıca belirtilir.
