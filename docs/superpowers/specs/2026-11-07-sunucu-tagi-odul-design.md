# Sunucu Tagı Rol ve Karşılama Tasarımı

Durum: Uygulama ve yerel son kontrol tamamlandı. Canlı Discord kabulü ve slash deploy açık.

## Amaç

Üyenin Discord profilinde bu sunucunun Sunucu Tagı'nı göstermeye başlamasını algıla; panelde etkinleştirilen rolü ver ve/veya Components V2 kanal mesajı gönder. Üye tagı kaldırdığında yalnızca bu özellik tarafından verildiği kaydedilmiş rolü kaldır.

## Kararlar

- Guild başına bağımsız ve varsayılan kapalı ayarlar.
- `UserUpdate`, `GuildMemberUpdate` ve `GuildMemberAvailable` ile olay tabanlı kontrol; `GuildMemberAdd` ile mevcut durumu eşitle. Üye tagı her kontrolde `User.fetch()` ile taze okunur; istek başarısızsa rol değiştirilmez.
- Rol ve mesaj özellikleri ayrı açılıp kapanır. Rol/kanal seçimleri ayrı butonlarla açılan, her sayfada dört dropdown ve her dropdown'da 15 seçenek olan ekranlardan yapılır; ID elle girilmez. Yenileme, temizleme ve ana panele dönüş desteklenir.
- Tag eşleşmesi `primaryGuild.identityEnabled`, `identityGuildId === guild.id` ve boş olmayan tag şartlarının tümünü gerektirir; aynı tag metnini kullanan başka sunucu eşleşmez.
- Botun verdiği roller DB'de izlenir. Tag kalkınca bu roller kaldırılır; kullanıcının zaten sahip olduğu elle verilmiş rol sahipliği izlenmez ve kaldırılmaz.
- Mesaj yalnızca eşleşme yoktan var duruma geçtiğinde gönderilir. Varsayılan şablon `{user}` ve `{tag}` değişkenlerini destekler, mention gönderimi yalnız hedef üyeyle sınırlandırılır.
- Bütün ayarlar Components V2 panelinden yönetilir; her etkileşimde taze yetki ve panel sahibi/mesaj/revizyon kontrolü yapılır.
- Açılışta ve 30 saniyede bir bilinen üye/atama kayıtları sunucu başına en fazla 20 kişiyle dönen sıra üzerinden kontrol edilir. Rol hataları bir sonraki turda tekrar denenir; geçmiş duyurular gönderilmez. Sunucudan ayrılanların geçici tag/atama kayıtları temizlenir.
- Jail rol geri yüklemesi tamamlanana kadar tag rolü işlemleri bekler; rol/mesaj özelliklerinin hata akışları bağımsızdır.

## Yaklaşımlar

1. Profil değişikliklerini olayla işle: hızlı ve düşük istek maliyetli; katılımda uzlaştırma gerekir.
2. Tüm üyeleri aralıklarla tara: olayı kaçırmaya dayanıklı; büyük sunucularda pahalı ve gecikmeli.
3. Önerilen hibrit: olayda taze profil kontrolü ve katılımda kontrol; geniş periyodik tarama yok.

## Kapsam

- Ayarlar/rol atama kaydı için SQLite şeması ve servis.
- Tag profil değişikliği ile katılım event entegrasyonu.
- V2 yönetim paneli, rol/kanal seçimi ve mesaj şablonu modalı.
- Idempotency, tag kalkınca rol kaldırma, rolü elle taşıyan üyeye zarar vermeme, yetkisiz/eski panel etkileşim testleri.

## Sınırlar

- Bu, kullanıcının profilinde gösterdiği Discord Sunucu Tagı'dır; kullanıcı adındaki düz metin taraması yapılmaz.
- Mevcut tag sahipleri için toplu üye taraması yapılmaz. Yeni profil değişikliği, katılım veya mevcut kayıtlara dayanan sınırlı onarım kontrolünde eşitleme yapılır.
- Canlı Discord kabulü ve slash deploy bu değişikliğin yerel doğrulamasından ayrıdır.
