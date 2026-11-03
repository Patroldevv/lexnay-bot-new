# Jail Teknik Notları

## Akış

`jail-ayar` yönetici veya sunucu sahibi tarafından açılır. Ana panelde aktiflik ve karantina ilk satırda yan yana, rol/kanal yönetimi aynı satırda, kurulum-ceza-bildirim-yenileme-sıfırlama işlemleri ikinci satırdadır. Rol/kanal seçimi String Select ile sayfalıdır: her sayfada en fazla üç dropdown, her dropdown'da 25 seçenek, toplam 75 seçenek. 150 normal rol iki sayfada listelenir. Yetkili/üye/jail rolü ve sohbet/log kanal hedefleri ayrı düğmelerden seçilir. Roller hiyerarşi sırasıyla, metin kanalları kategori/konum sırasıyla gösterilir; benzer adları ayırmak için seçenek açıklamasında ID bulunur. @everyone ve yönetilen entegrasyon rolleri listelenmez; normal roller hiyerarşileri nedeniyle gizlenmez, seçimde geçerlilik kontrol edilir.

Yetkili listesi toplam en fazla 25 roldür. Bir dropdown yalnız kendi seçeneklerini değiştirir; diğer dropdown/sayfa seçimlerini korur. Gösterilen ID'ler oturumda saklanır, rol sırası değişse bile yanlış sayfa güncellenmez. Kapasite dolduğunda yeni rol ekleyen menüler pasifleşir; seçili rollerin bulunduğu menüler kaldırma için açık kalır. Aynı rol/kanal yeniden seçilirse ayar revizyonu, aktif durum ve hazır kurulum değişmez. Listeler REST yanıtından alınır; eski cache girdileri listeye eklenmez. Silinen sayfalar yenilemede son geçerli sayfaya çekilir; boş dropdown gönderilmez.

Jail uygulama/kaldırma için sunucu sahibi, Administrator veya ayarlı jail yetkili rolü gerekir; hedef hiyerarşisi ayrıca kontrol edilir. Bot sahibine ayrı bir yetki bypass'ı eklenmedi.

Kurulum başlamadan önce üye rolü ve jail yetkili rolü zorunlu olarak kontrol edilir; eksikse kaynak oluşturulmadan kullanıcıya hangi ayarın eksik olduğu söylenir. Jail/üye rolü normal sunucu rolü olmalı, @everyone veya entegrasyon rolü olmamalı ve bot rolünün altında bulunmalıdır. Üye rolü Administrator ya da ManageRoles taşımamalıdır; bu durum seçim aşamasında da reddedilir. Kurulum rol ve kanal ID'lerini oluşturdukça kaydeder. Bilinen kaynaklar tekrar kullanılır; silinen sohbet/log yeniden oluşturulabilir. Mevcut jail rolünün tüm üyeleri sayfalı REST listesinde kontrol edilir; kayıt dışı taşıyıcısı olan rol kurulumda reddedilir. Jail rolü, üye ve yetkili rolleri farklı olmalıdır. Kanal düzenleme yarıda kalırsa sistem aktif gösterilmez; İzinleri Onar / Otomatik Kur ile tekrar denenir.

Panel Components V2 container yapısıyla render edilir. Ana panel yetkili/rol/kanal/karantina özeti ve iki düğme sırası kullanır: durum/roller/kanallar/karantina, ardından kurulum veya onarım/cezalar/bildirim/yenile/sıfırla. Kullanım düğmesi kurulum özetindedir. Çok sayıda yetkili rolünün tamamı Roller bölümünde görülür; ana özette ilk üçü ve kalan sayı gösterilir. Oturumlar kullanıcı + sunucu + kanal + mesaj + revizyona bağlıdır; 10 dakika yaşar, en fazla 1000 oturum tutulur. İşlem sırasında kontroller kaldırılır. Ayar revizyonu sunucu genelidir, ikinci panel eski ayarla birinci paneli ezemez. Restart sonrası panel yeniden açılır; ceza ve ayarlar kaybolmaz. Bileşen sınırları: [Discord Component Reference](https://docs.discord.com/developers/components/reference).

## Yeni Hesap Karantinası

`jail-ayar > Karantina` üzerinden açılır; varsayılan kapalı, hesap yaşı sınırı 30 gündür. Eşik 1-365 tam gün arasında değiştirilebilir. Ölçüt üyelik süresi değil, katılım anındaki `joinedTimestamp - user.createdTimestamp` farkıdır; eşiğe tam eşit hesap karantinaya alınmaz. Karantina süresizdir, hesabın yaşının sonradan eşiği geçmesi otomatik unjail yapmaz. Botlar, sunucu sahibi, Administrator ve jail yetkili rolleri muaftır; bot hiyerarşisi ve mevcut jail izolasyonu kontrolleri ayrıca uygulanır.

`quarantine_enabled`, `quarantine_days`, `quarantine_since` mevcut SQLite ayarlarını koruyan migration ile eklenir. Etkinleştirme veya aktifken yaş eşiği değişikliği kapsam başlangıcını yeniler. Önceki katılımlar ve henüz uygulanmamış eski kapsam işleri yeni kuralla geriye dönük cezalandırılmaz; mevcut jail cezaları korunur. Jail kurulumu hazır ve aktif olmadan yeni karantina uygulanmaz; panel bekleyen durumu açık gösterir.

Katılım adayı `jail_quarantines` tablosuna sunucu/üye anahtarıyla, rol değişikliklerinden ve sunucu kilidinden önce yazılır. Eşzamanlı katılım veya başka bir kurulum/ceza işlemi adayı kaybettirmez. İlk açılış kontrolü her etkin sunucunun üyelerini REST üzerinden 1000'lik sayfalarla tarar; yalnız kapsam başlangıcından sonraki katılımları ele alır. Listeleme hatası sonraki turda yeniden denenir. Başarılı tam tarama süreçte hatırlanır; 30 saniyelik sonraki turlar kalıcı bekleyen işleri ve normal jail kayıtlarını işler. Bot kapalıyken katılan, o zaman eşikten yeni olan hesap bugün daha eski olsa da bulunur.

Otomatik uygulama normal jail günlüğü, rol/kişisel izin yedeği ve yeniden deneme mekanizmasını kullanır; moderatör olarak bot, metadata içinde `source: quarantine`, katılım/hesap açılış tarihleri ve eşik tutulur. Sohbette Hesap İncelemesi, logda Yeni Hesap Karantinası başlığı vardır; log açıklaması kullanıcı, yetkili, sebep, ceza ID'leri, bitiş, hesap açılışı, sunucuya katılım ve karantina sınırını gösterir. Yetkili `unjail` ile mevcut güvenli rol iadesini başlatır; kalıcı `approved` kaydı yeniden katılımda veya açılış taramasında otomatik jaili engeller. Üye sunucuda değilse onay korunur, rol iadesi dönüşte tamamlanır. Bu onay manuel jail komutunu engellemez. Sıfırlama, karantina ayarlarını, kuyruğunu ve onaylarını da temizler; ceza sicili kalır. Karantinayı kapatmak aktif jail kayıtlarını kaldırmaz.

## Sıfırlama

`jail-ayar > Sıfırla`, silinecek/korunacak kaynakları onaydan önce gösterir; uzun listeler 10'ar sayfalanır. Yalnız sunucu sahibi/yöneticiler sıfırlayabilir. `applying`, `active` veya `releasing` kaydı varsa işlem başlamaz; önce unjail ve rol iadeleri tamamlanmalıdır. Ceza sicili silinmez. Sıfırlamayı silinecek jail kanalından veya onun thread'inden başlatmak reddedilir.

Kurulumun oluşturduğu rol/kanal/kategori ID'leri `managed_resources` alanında kalıcı tutulur; seçimleri sonradan değiştirmek sahiplik bilgisini kaybettirmez. Elle seçilen kaynaklar ve onların mevcut izinleri korunur; geçmiş izinleri yedeklenmemiş bu alanlar için izin geri alma yapılmaz. İçinde başka kanal bulunan kategori korunur. Silinecek rolün üyeleri ve izinleri yeniden kontrol edilir; rol başka amaçla kullanılıyorsa işlem durur.

Eski kurulumlar için yalnız tam hedef ID, bu botun executor ID'si, RoleCreate/ChannelCreate ve Jail kurulumu sebebi eşleşen denetim kaydı sahiplik kanıtı sayılır. Her tür için en fazla 10 x 100 kayıt taranır. Kayıt/erişim yoksa veya eşleşme doğrulanamıyorsa kaynak silinmez; özette korunacağı belirtilir. Discord denetim kayıtlarını 45 gün tutar ve okuma izni ister: [Audit Logs](https://docs.discord.com/developers/resources/audit-log).

Silme öncesi sistem kapatılır ve `reset_pending` yazılır. API hatası/restart sonrasında kalan ID'ler korunur; kurulum yeniden kaynak oluşturamaz, panelde Sıfırlamayı Tamamla görünür. Kullanıcı yeniden onaylayarak kalanları temizler; arka planda otomatik silme yapılmaz. Sadece Unknown Role/Channel silinmiş kabul edilir, izin ve bağlantı hataları yarım işlem olarak tutulur. Tamamlanınca ayarlar varsayılana döner, revizyon artmaya devam eder; eski panel ve onaylar yeniden yetkili hale gelmez. Şema eklemeleri mevcut SQLite verisini koruyan transaction içinde uygulanır.

## İzolasyon ve İade

Discord rol izinlerinde başka bir rolün kanal izni ve kişisel izinler jail rolündeki yasağı aşabilir. Bu nedenle kaldırılabilir roller önce SQLite'a yazılır, sonra yalnız jail ve yönetilen entegrasyon rolleri bırakılır. Yönetim izni taşıyan kaldırılamayan rol, yönetici, sunucu sahibi ve bot hedefleri reddedilir. Gerekirse kullanıcıya özel ViewChannel/Connect engeli uygulanır; değiştirilen izin bitleri ayrıca yedeklenir. Thread'ler üst kanalın görünürlüğünü takip eder. Referans: [Discord Permissions](https://docs.discord.com/developers/topics/permissions).

Kanal izinlerinin REST güncellemesi Gateway önbelleğini anında güncellemez. Değişiklikten sonra REST'ten yeniden okunarak izolasyon doğrulanır. Normal denetim turunda kanal listesi sunucu başına paylaşılır. Kişisel izin geri yüklenirken yalnız halen botun verdiği değerde duran bitler geri alınır; alakasız sonraki izin değişiklikleri korunur.

`jail_entries` tablosunun bileşik anahtarı guild_id/user_id'dir. `applying` durumu, rol değişikliğinden önce kaydedilir; `active` izolasyon doğrulandıktan sonra yazılır. `releasing` iade tamamlanana kadar tutulur. Süre bittiğinde üye yoksa kayıt silinmez; geri geldiğinde roller iade edilir. Discord 10007 dışındaki API hataları 'üye yok' kabul edilmez.

Botun üstüne taşınmış eski rolün iadesi bekler ve yeniden denenir. Silinmiş roller veya izinleri ceza başlangıcına göre artırılmış roller otomatik verilmez; sonuç ceza metadata/loguna yazılır. Süresi bitmiş mute geri gelmez, devam eden mute korunur. Jail kaldırılması native timeout'u kaldırmaz. Kullanıcının ceza sırasında aldığı yeni normal roller jail izolasyonunda kaldırılır; iade jail başlangıcındaki yedeğe dayanır.

Sunucu bazlı süreç kilidi kurulum/ceza/panel mutasyonlarını çakıştırmaz; mevcut sharding yapısında sunucuyu sahiplenen shard işlem yapar. Tek bir sunucuyu aynı anda iki bağımsız bot sürecinin yönetmesi desteklenen dağıtım modeli değildir. Kaynak oluşturma yanıtı Discord'dan hiç alınamazsa henüz ID'si yazılamamış kaynak otomatik eşleştirilmez; kurulum logundan manuel kontrol gerekir.

## Doğrulama

- Son doğrulama: 67 jail testi dahil 193/193 entegrasyon testi başarılı. Yeni hesap yaşı sınırı, eşzamanlı katılım kuyruğu, 1000'i aşan üye sayfası, bot kapalıyken katılım, API hatası/restart toparlama, unjail onayının gerçek yeni süreçte korunması, muafiyetler, panel yetkisi/revizyonu, eşik değişikliği ve sıfırlama doğrulandı.
- `npm run build`: başarılı.
- Gerçek Discord erişimi/rol silme, canlı panel testi, slash deploy, git commit veya push yapılmadı.

Canlı testte: bot rolü seçilecek jail/üye rollerinin üzerinde olmalı. Botun Rolleri Yönet ve Kanalları Yönet izinleri, düzenlenen tüm kanallara erişimi ve ses kullanıcısını çıkarmak için Üyeleri Taşı izni kontrol edilmeli. `l!jail-ayar` ile seçimler yapıldıktan sonra kurulum özeti onaylanmalı.

Karantina canlı kabulü: yeni hesabın gerçek katılımında sohbet/ses izolasyonu, normal üye rolü olan ve henüz rolü olmayan katılımcının unjail sonrası erişimi, bot kapalıyken katılım ve sonrasında tarama, yetkili onayından sonra yeniden katılım kontrol edilmeli. Karantina otomatik üye rolü dağıtmaz; jail başlangıcında mevcut uygun roller iade edilir. Spam şüphesi veya yalnız çok yeni üyelik üzerinden karantina bu kapsamda uygulanmadı.
