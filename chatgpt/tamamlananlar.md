# Tamamlanan Sistemler

## 7 Kasım 2026 Oto-Cevap & Özel Tetikleyiciler (SİSTEM 15)

- [x] **Components V2 Master Yönetim Paneli:**
  - `!oto-cevap` (veya `l!oto-cevap`, `/oto-cevap`) yazıldığı an sunucu yetkililerine özel Components V2 kontrol merkezi açılır.
  - Sistem Aç/Kapat toggle butonu, toplam/aktif oto-cevap sayaçları, cooldown ve varsayılan mod göstergeleri.
- [x] **Modal Form İle Yanıt Ekleme ve Düzenleme:**
  - `[➕ Oto-Cevap Ekle]` butonu Modal form (`TextInputBuilder`) açarak tetikleyici, yanıt, eşleşme türü ve seçenekleri alır.
  - Seçilen oto-cevap için `[✏️ Düzenle]` butonu mevcut verileri dolu formla getirerek anında güncelleme sağlar.
- [x] **4 Gelişmiş Eşleşme Türü:**
  - Tam Eşleşme (`exact`): Birebir aynı mesajlarda tetiklenir (Türkçe büyük/küçük harf duyarsız veya duyarlı).
  - İçerir (`contains`): Mesajın herhangi bir yerinde tetikleyici kelime/cümle geçtiğinde çalışır.
  - İle Başlar (`startsWith`): Mesaj tetikleyici ile başlıyorsa çalışır.
  - İle Biter (`endsWith`): Mesaj tetikleyici ile sonlanıyorsa çalışır.
- [x] **Dinamik Değişken (Placeholder) Motoru:**
  - `{user}` / `{user.mention}` (kullanıcı etiketi), `{user.name}`, `{user.id}`.
  - `{guild.name}` (sunucu adı), `{guild.memberCount}` (üye sayısı).
  - `{channel}` (kanal etiketi), `{prefix}` (bot prefixi).
- [x] **Esnek Yanıt ve Temizlik Modları:**
  - Mesaja Yanıt (`reply`): Doğrudan mesaja yanıt verir.
  - Kanala Gönder (`send`): Normal bağımsız mesaj atar.
  - Özel Mesaj (`dm`): Kullanıcının DM kutusuna iletir (DM kapalıysa kanala güvenli geri dönüş yapar).
  - Tetikleyici Mesajı Silme (`deleteTrigger`): Tetikleyiciyi algılayınca kullanıcının mesajını anında siler.
- [x] **Performans ve Koruma:**
  - $O(1)$ bellek içi önbellekleme (`guildRespondersCache`) ile veritabanına sıfır yük.
  - Spam & Cooldown koruması: Kullanıcı ve tetikleyici bazlı bekleme süresi filtresi.
  - Bot mesajı, webhook ve komut mesajlarını otomatik filtreleme.
  - Muaf kanal ve muaf rol filtreleme desteği.
- [x] **Hibrit Komut Desteği:**
  - `!oto-cevap` / `/oto-cevap`
  - `!oto-cevap ekle <tetikleyici> | <yanıt>`
  - `!oto-cevap sil <hedef>`
  - `!oto-cevap liste`
  - `!oto-cevap aç` / `!oto-cevap kapat`
- [x] **Test & Derleme:** `tests/autoResponder.test.mjs` (8/8 test), `329/329` projenin tüm testleri sıfır hatayla geçti; `npm run typecheck` ve `npm run build` temiz.

## 6 Kasım 2026 Destek & Bilet Sistemi (SİSTEM 11)

- [x] Gelişmiş Destek & Bilet Sistemi Tamamlandı:
  - `/destek` slash komutu ve `destek`, `ticket`, `bilet`, `talep` prefix komut seti:
    - Alt komutlar: `panel [kanal]`, `ayarlar`, `kapat [sebep]`, `kategori-ekle`, `kategori-sil`, `kategori-liste`, `üstlen`, `bırak`, `kilitle`, `aç`, `ekle <@üye>`, `çıkar <@üye>`, `öncelik <seviye>`, `transcript`, `karaliste-ekle`, `karaliste-çıkar`, `istatistik`.
  - **Dinamik Çoklu Kategori & Bağımsız Discord Kategori Kanalları:**
    - Her departman için bağımsız Discord Üst Kategori ID'si (`parentCategoryId`) bağlama desteği.
    - Master Dashboard üzerinden `[📁 Kategori ID Bağla]` butonu ile canlı ID girişi veya kaldırma.
    - Yeni departman ekleme modalında (`cat_parent_id`) opsiyonel Discord Kategori ID girişi.
    - `/destek kategori-bağla` ve `l!destek kategori-bağla <departman_id> <kategori_id>` hibrit komutları.
    - Departmanlara özel roller, Discord üst kategorileri (Parent Categories) ve form modalları (`modalPrompt`).
    - Varsayılan 4 departman: Genel Destek, Şikayet & Bildirim, Yetkili Başvurusu, Satın Alım / VIP.
  - **Components V2 İnteraktif Arayüzler:**
    - Ana açılış paneli (`buildTicketOpenPanel`) Container Type 17 kartı ve StringSelectMenu departman seçici.
    - Bilet içi karşılama kartı (`buildTicketWelcomeCard`) dinamik durum etiketleri (Boşta, Üstlenen, Kilitli), öncelik rozetleri ve aksiyon butonları: `[Bileti Üstlen/Bırak]`, `[Kilitle/Aç]`, `[Üye Yönet]`, `[Transcript]`, `[Bileti Kapat]`.
    - Çift aşamalı kapatma onay kartı (`buildCloseConfirmationCard`): `Evet Kapat`, `Sebep Belirt` (Modal) ve `İptal`.
    - DM 5 Yıldızlı Memnuniyet Anketi (`buildFeedbackSurveyCard`): Bilet kapandığında kullanıcıya DM ile ⭐ değerlendirme anketi.
  - **Tek Panelden Merkezi Yönetim (All-in-One Master Dashboard - `showTicketMasterPanel`):**
    - `l!destek` veya `/destek` yazıldığı an tüm sistemi tek ekrandan yöneten Components V2 kontrol merkezi açılır.
    - **Açılış Paneli Kurulumu:** `ChannelSelectMenu` ile metin kanalı seçilerek tek tıkla bilet açılış kartı gönderilir/sabitlenir.
    - **Departman Yönetimi Sekmesi:** Departmanları listeleme, modal ile anında yeni kategori ekleme (`cat-add-modal`) ve seçim menüsüyle departman silme (`cat-delete-select`).
    - **Karaliste (Blacklist) Sekmesi:** Engelli üyeleri inceleme, modal ile üye engelleme (`bl-add-modal`) ve menüden tek tıkla engel kaldırma (`bl-remove-select`).
    - **Yetkili & Log Seçicileri:** `RoleSelectMenu` ile yetkili rollerini, `ChannelSelectMenu` ile log kanalını panelden seçip anında kaydetme.
    - **Sayısal Ayar Modalı:** Bilet limiti (1-5) ve kanal isim formatı (`talep-{number}`) modal üzerinden anında güncellenir.
    - **Detaylı Analitik Sekmesi:** Toplam açılan, aktif, kapatılan biletler, kullanıcı geri bildirimleri ve 5 yıldız memnuniyet dağılımı.
    - 1.000 mesaja kadar sayfalı güvenli mesaj çekimi (`fetchTicketMessages`).
    - Discord Dark Mode temalı HTML transcript derleyicisi (avatarlar, ekler, lazy-loading, Discord embedleri, tam XSS sanitizasyonu) ve TXT dökümü.
    - Log kanalına ve bilet sahibine DM ile iletim.
  - **Dayanıklılık & Arka Plan Korumaları:**
    - In-memory `ticketCreationLocks` ve `closingTickets` ile yarış durumu (race condition) ve çift tıklama önleme.
    - Discord 50 kategori kanal sınırında otomatik taşma koruması (auto-failover).
    - Manuel silinen bilet kanalları için `channelDelete` kurtarma kancası (kullanıcının hakkı kilitli kalmaz).
    - Kapalı DM'lerde sessiz loglama ve çökme koruması.
  - **Gelişmiş Kapatma & Arşivleme Yaşam Döngüsü (Staff Closed Control Panel):**
    - Bilet kapatıldığında kanal artık anında silinmez.
    - Talep sahibinin ve davet edilen diğer üyelerin kanal erişimi (`ViewChannel: false`, `SendMessages: false`) anında iptal edilir ve kanal adı `kapalı-0001` olarak güncellenir.
    - Kanala yetkililere özel **Bilet Kapatıldı & Kontrol Paneli** gönderilir:
      - `[🔓 Bileti Yeniden Aç]` butonu (`lexnay-tk:reopen`): Talep sahibinin erişimini geri yükler, kanal adını eski haline getirir ve bileti tekrar açar.
      - `[📑 Transcript İndir]` butonu (`lexnay-tk:transcript`): Anlık HTML ve TXT dökümünü kanala iletir.
      - `[🗑️ Logla & Sil]` butonu (`lexnay-tk:delete-confirm`): Son konuşmaları log kanalına arşivleyip 5 saniyelik geri sayımla kanalı kalıcı olarak siler.
    - `/destek sil`, `l!destek sil`, `/destek aç` ve `l!destek aç` komutları kapatılmış kanalları yönetmek üzere entegre edildi.
  - **Canlı Yetkili Memnuniyet Logu & Performans Karnesi (Staff Feedback & Leaderboard):**
    - Kullanıcı bilet kapandığında 1-5 ⭐ arası puan verdiğinde, sonuç anında sunucunun **Log Kanalına** renk kodlu (yeşil/sarı/kırmızı) şık bir Embed ile canlı düşer (`⭐ Yeni Destek Değerlendirmesi`).
    - Hangi kullanıcının hangi yetkiliye kaç puan verdiği, bilet numarası, departmanı ve zamanı anlık olarak loglanır.
    - Yetkili ataması (`claimedByUserId` veya `closedByUserId`) otomatik algılanarak yetkili profiline işlenir.
    - **Yetkili Karnesi & Sıralama:**
      - `/destek istatistik yetkili:@üye` veya `l!destek istatistik @üye` ile o yetkilinin ortalama puanı, ilgilendiği toplam bilet, 5-1 yıldız dağılımı ve aldığı son yorumlar listelenir.
      - Genel istatistiklerde ve Master Panel İstatistik sekmesinde en yüksek puanlı yetkililer (🥇, 🥈, 🥉) ve son değerlendirmeler canlı listelenir.
  - **Evrensel DM İletim Mimarisi (DM Transcript & Yıldız Anketi Onarımı):**
    - Discord DM'lerinde Type 17 Components V2 (Container) desteklenmediği için DM gönderimi evrensel `EmbedBuilder` + standart `ActionRowBuilder<ButtonBuilder>` (1-5 ⭐) mimarisine uyarlandı.
    - Kullanıcının DM'sine HTML & TXT konuşma geçmişi ve etkileşimli değerlendirme butonları sorunsuz şekilde iletilir.
    - Hata loglaması şeffaflaştırıldı: Yalnızca Discord 50007 (kullanıcı DM'si gerçekten kapalı) hatası durumunda DM kapalı bilgisi verilir; diğer durumlarda gerçek API hata kodu loglanır.

## 6 Kasım 2026 Anti-Nuke & Sunucu Baskını Koruması (SİSTEM 4)

- [x] `/honeypot` slash komutu ve `honeypot`, `tuzak-kanal`, `tuzakkanal`, `bal-kupu`, `balkupu` prefix komutları oluşturuldu:
  - Alt komutlar: `panel`, `kur [isim] [ceza]`, `ceza <tür>`, `durum <aktif>`, `kart-yenile`, `sıfırla`.
  - Prefix komut desteği: `l!honeypot [panel | kur | ceza <ban/kick/jail/timeout> | aç/kapat | yenile | sıfırla]`.
- [x] Components V2 AI Destekli HoneyPot Uyarı Kartı (`buildHoneypotWarningPayload`):
  - Referans görsel tasarımıyla birebir uyumlu Type 17 Container.
  - Başlık: `🤖 HONEYPOT AI - BURAYA MESAJ GÖNDERMEYİN`.
  - Açıklama metni: AI destekli koruma, botlar ve çalınmış hesap uyarısı, belirlenen ceza vurgusu (`SUNUCUDAN YASAKLANMAK / ATILMAK`).
  - Bot thumbnail/avatarı ve canlı sayaç butonları (`Kicks: X` / `Bans: X`, `🤖 AI: Aktif`, `Toplam: X`).
- [x] Otomatik Tuzak Kanalı Kurulumu (`setupHoneypotChannel`):
  - Tek tıkla veya komutla `#🍯・honeypot` kanalını oluşturur.
  - İzinleri otomatik ayarlar: `@everyone` kanalı görür ve yazar, tepki/thread açamaz. Bot tam yetkili olur.
  - Uyarı kartını kanala gönderir ve veritabanına mesaj ID'sini sabitler.
- [x] HoneyPot Dinleme ve İnfaz Motoru (`handleHoneypotMessage`):
  - Bellek içi $O(1)$ kanal ID önbelleklemesi (`honeypotChannelCache`) ile normal sohbet kanallarına sıfır gecikme/sıfır veritabanı yükü.
  - Muafiyet filtreleri: Bot Sahibi (`isOwner`), Sunucu Sahibi, `Administrator`, `ManageGuild` yetkilileri ve `exemptRoleIds` muaf roller tuzağa düşmez.
  - Tetiklenme anında mesaj derhal silinir (`deleteMessage`).
  - Ayarlı yaptırım uygulanır: `ban`, `kick`, `jail` (Lexnay jail servisi) veya `timeout`.
  - Hedef kullanıcıya DM ile güvenlik uyarısı ve gerekçe iletilir.
  - Moderasyon siciline (`moderation_cases` ve `moderation_case_logs`) HoneyPot metadata'sı ile ceza kaydı yazılır.
  - Bot sahibi global moderasyon log kanalına olay iletilir.
  - Tuzak kanalındaki uyarı kartı ve istatistik butonları arka planda canlı güncellenir.
- [x] Components V2 HoneyPot Yönetim Paneli (`honeypotPanel.ts`):
  - Sunucu yöneticileri için interaktif dashboard: Durum, tuzak kanalı, aktif ceza, yakalanan istatistikleri, son tetiklenme zamanı ve muaf roller.
  - Butonlar: `Sistemi Aç/Kapat`, `Otomatik Kanal Kur`, `Tuzak Kartını Yenile`, `Ceza: Ban/Kick/Jail/Timeout`, `Mesaj Sil Aç/Kapat`, `DM Bildiri Aç/Kapat`, `İstatistikleri Sıfırla`, `Tuzak Kanalını Kaldır`, `Yenile`.
- [x] 6 otomatik birim ve entegrasyon testi (`tests/honeypot.test.mjs`), `npm run typecheck`, `npm run build` ve tüm test süiti (228/228 test) %100 başarıyla geçti.

## 4 Kasım 2026 Seçmeli Ceza Kategorileri & Otomatik Katlanan Ceza Zinciri Sistemi (Geliştirilmiş Sürüm)

- [x] `/ceza-kategori` slash ve `ceza-kategori`, `cezakategori`, `kategori-ayar`, `ceza-zinciri`, `cezazinciri` prefix komutları geliştirildi:
  - Alt komutlar: `panel`, `varsayılan-yükle [şablon]`, `detay <id>`, `zorunlu <durum>`, `ekle <id> <isim> <zincir>`, `düzenle <id> [isim] [zincir]`, `sil <id>`, `sıfırla`.
  - Slash komutlarında `id` seçenekleri için anlık kategori arama destekli Discord Autocomplete entegrasyonu.
  - Prefix komutlarında tam fonksiyonel alt parametreler (`varsayılan [standart|katı|hafif]`, `detay <id>`, `düzenle <id> ...`, `sıfırla`, `sil <id>`).
- [x] `/ceza-uygula` slash ve `ceza-uygula`, `cezauygula`, `cezalandır`, `cezalandir`, `inflict`, `punish`, `ceza-kes` prefix komutları:
  - `kategori` parametresinde Discord Autocomplete desteği ile yetkili yazarken canlı kategori listesi ve arama.
- [x] Genişletilmiş Kategori Havuzu & Süre Optimizasyonları:
  - **Spam ve Flood:** 2. basamak timeout süresi kullanıcının talebine uygun olarak **10 dakika** olarak ayarlandı (önceki 15dk optimize edildi).
  - Toplam 11 kapsamlı varsayılan kategori: `spam` (Spam ve Flood), `kufur` (Küfür ve Hakaret), `reklam` (Reklam ve Tanıtım), `troll` (Troll ve Kışkırtma), `nsfw` (NSFW İçerik), `saygisizlik` (Yetkiliye Saygısızlık), `dini-milli` (Dini/Milli Değerler), `doxxing` (Tehdit/Doxxing), `ses-troll` (Ses Kanalı Troll & Soundpad), `hile-bot` (Hile/Selfbot), `etiket-spam` (Rol/Yetkili Etiketleme).
- [x] Hazır Ceza Şablonları (Presets):
  - `Standart Şablon`: 11 kategori, dengeli ve katlanan zincirler.
  - `Katı Şablon`: Yüksek moderasyon gerektiren sunucular için direkt ağır timeout, jail ve ban yaptırımları.
  - `Hafif Şablon`: Topluluk odaklı sunucular için uyarı ve kademeli kısa timeoutlar.
- [x] Components V2 Ceza Kategori Yönetim & Detay Paneli:
  - Sayfalı kategori listesi, kategori arama/inceleme String Select Menüsü.
  - Şablon yükleme butonları (`Standart`, `Katı`, `Hafif`) ve `Sıfırla` butonu.
  - Kategori Detay Kartı (`buildCategoryDetailPayload`): Kategori durumu, toplam basamak sayısı, tüm ceza kademelerinin emoji ve süre dökümü, tek tıkla `Aktif/Pasif Yap`, `Kategoriyi Sil` ve `Listeye Dön` butonları.
- [x] Ceza İnfaz Motoru Güvenliği ve Entegrasyonları:
  - `mute` yaptırımı: Ayarlı `muteRoleId` varsa rolü atar, yoksa Discord timeout'a güvenle düşer.
  - `jail` yaptırımı: `applyJail` servisini çağırır; jail sistemi aktif değilse otomatik timeout yaptırımına dönüştürür.
  - `tempban` ve `ban` yaptırımı: Ban atılır, süreli ban ise `expiresAt` ile zamanlayıcıya devredilir.
  - `moderationPermissionError` ile rol hiyerarşisi, bot yetkisi ve sunucu sahibi koruma denetimi.
- [x] 6 otomatik test (`tests/punishmentCategories.test.mjs`), `npm run typecheck`, `npm run build` ve tüm test süiti (222/222 test) %100 başarıyla geçti.

## 23 Ekim 2026 Ceza Detay / Bilgi (Ceza-Bilgi) Sistemi

- [x] `/ceza-bilgi` slash komutu ve `ceza-bilgi`, `ceza`, `cezabilgi`, `ceza-detay`, `cezabilgisi` prefix aliasları eklendi.
- [x] Ceza ID (#5) veya Global ID (g:100, global:100, global 100) üzerinden dinamik sorgulama motoru geliştirildi.
- [x] Components V2 mimarisi ve Discord custom ikonları (`src/emojiler.ts`) ile modern kart görünümü:
  - Hedef kullanıcı avatar thumbnail'i ve kullanıcı adı / ID'si.
  - İşlem türü rozeti (`emojiler.protection.warning`, `shield`, `approve`, `time`, vb.) ve ceza durumu rozeti (`active`, `revoked`, `expired`, `completed`).
  - Yetkili, sunucu (mevcut sunucu veya farklı sunucu), işlem tarihi, ceza süresi, bitiş tarihi, kaldırılma tarihi ve kaldıran yetkili bilgileri.
  - Kod bloğu içerisinde tam ceza sebebi.
  - `moderation_case_logs` tablosundan çekilen zaman sıralı Ceza İşlem Geçmişi (Action Timeline).
  - Tek tıkla kopyalanabilir Ceza ID, Global ID, Hedef Kullanıcı ID, Yetkili ID ve DB UUID bloğu.
- [x] Etkileşimli Butonlar:
  - `Sicili Görüntüle`: Tek tıkla hedef kullanıcının `/mod-sicil` geçmişini açar.
  - `Yenile`: Paneli en güncel durumla tazeler.
- [x] Yetki ve Gizlilik Mantığı: Kullanıcı kendi ceza detayını serbestçe ve gizli (ephemeral) olarak görebilir; başkasına ait cezayı görmek için `ModerateMembers` yetkisi veya moderasyon yöneticisi rolü aranır.
- [x] 5 otomatik test (`tests/cezaBilgi.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 23 Ekim 2026 Moderasyon Sicil (Mod-Sicil) Sistemi ve Discord İkon Standardizasyonu

- [x] Unicode emojiler yerine `src/emojiler.ts` içindeki Discord özel ikonları (`emojiMention(...)` / `emojiObject(...)`) standartlaştırıldı.
- [x] `/mod-sicil` slash komutu ve `mod-sicil`, `sicil`, `ceza-sicil`, `cezasicili`, `sicilsorgula` prefix aliasları eklendi.
- [x] Components V2 mimarisiyle hazırlandı: Üye avatar thumbnail'i, kullanıcı bilgisi, sunucu adı ve ceza özeti istatistikleri (Toplam Ceza, Aktif Ceza, Uyarı, Mute, Timeout, Jail, Ban).
- [x] Sayfalı yapı: Sayfa başı 4 kayıt, İlk / Önceki / Sayfa Göstergesi / Sonraki / Son butonlarıyla hızlı navigasyon.
- [x] Ceza Türü Filtreleme: String Select Menu ile Tüm Cezalar, Aktif Cezalar, Uyarılar, Susturmalar, Timeoutlar, Jail ve Yasaklamalar arasında anında geçiş.
- [x] Ceza Detayı ve ID Kopyalama: Sayfadaki cezaları listeleyen hızlı seçim menüsüyle tek tıkla Ceza ID, Global ID, yetkili, tarih, süre ve sebep kod bloğu olarak ephemeral döndürülür.
- [x] Yetki ve Gizlilik Koruması: Kullanıcı kendi ceza geçmişini serbestçe ve gizli (ephemeral) olarak görüntüleyebilir; başka bir üyenin sicilini sorgulamak için `ModerateMembers` yetkisi veya moderasyon yöneticisi rolü zorunludur.
- [x] Panel Güvenliği: Oturum bazlı kilitleme (paneli açan kullanıcıya kilitli), revizyon takibi ve 10 dakikalık zaman aşımı ile çift tıklama koruması.
- [x] 4 otomatik test (`tests/modSicil.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 22 Ekim 2026 Uyarı Kaldırma (Unwarn) Sistemi

- [x] `/unwarn` slash komutu ve `unwarn`, `uyarıkaldır`, `uyarikaldir`, `uyarısil`, `uyarisil` prefix aliasları eklendi.
- [x] Ceza ID (`ceza_id`, örn: `5` veya `#5`) veya kullanıcı mention/ID (`kullanıcı`, `@üye`) ile esnek hedef belirleme desteği. Ceza ID girilmezse kullanıcının en son aktif uyarısı otomatik hedeflenir.
- [x] `ModerateMembers` veya ayarlı moderasyon yetkilisi rolü kontrol edilir; botun, sunucunun ve yetkilinin rol hiyerarşisi denetlenir. Sunucu sahibi, bot sahibi ve yetkilinin kendi uyarısını kaldırması engellenir.
- [x] Onay paneli yeşil (#2ecc71) renkte açılarak hedefin mevcut aktif uyarı sayısını, işlem sonrası kalacak uyarı sayısını, Ceza ID'yi ve orijinal uyarı sebebini gösterir.
- [x] İşlem onaylandığında hedef kullanıcının ilgili warn kaydı `status: "revoked"`, `revoked_at` ve `revoked_by` ile pasife alınır.
- [x] Kullanıcıya DM üzerinden bilgilendirme embed'i (`${guild.name} Sunucusundaki Uyarın Kaldırıldı`) iletilir; DM kapalıysa hata verilmeden akış sürdürülür.
- [x] `moderation_cases` tablosuna `type: "unwarn"`, `status: "revoked"` olarak yeni işlem kaydı yazılır; hem yeni kayıt hem de orijinal warn kaydı için `moderation_case_logs` logları üretilir.
- [x] Eşzamanlı çift tıklama veya önceden kaldırılmış uyarının tekrar kaldırılması engellenir.
- [x] 5 otomatik test (`tests/unwarn.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 22 Ekim 2026 Uyarı (Warn) Sistemi

- [x] `/warn` slash komutu ve `warn`, `uyar`, `uyarı`, `uyari` prefix aliasları eklendi.
- [x] Kullanıcı mention veya ID ile hedef alma desteği; opsiyonel veya zorunlu sebep girişi.
- [x] `ModerateMembers` veya ayarlı moderasyon yetkilisi rolü kontrol edilir; botun, sunucunun ve yetkilinin rol hiyerarşisi denetlenir. Sunucu sahibi, bot sahibi, botun kendisi veya yetkilinin kendisini uyarması engellenir.
- [x] Klasik amber (#f1c40f) renkli Onay Paneli (Evet/Hayır butonları) ile işlem teyidi; hedef kullanıcının aktif uyarı sayısı önceden sorgulanıp onay panelinde gösterilir.
- [x] İşlem onaylandığında kullanıcıya DM üzerinden bilgilendirme embed'i (`${guild.name} Sunucusunda Uyarıldın`) iletilir; kapalı DM'ler hata vermeden güvenle yakalanır.
- [x] `moderation_cases` tablosuna `type: "warn"`, `status: "active"`, sunucuya özel `case_number` ve bot geneli `global_case_number` ile yazılır; metadata içinde toplam uyarı sayısı (`warnCount`) saklanır.
- [x] `moderation_case_logs` tablosuna işlem logu kaydedilir ve ayarlı global moderasyon log kanalına iletilir.
- [x] 5 otomatik test (`tests/warn.test.mjs`), `npm run typecheck` ve `npm run build` başarılı.

## 8 Eylül 2026 Sunucu Sağlık Paneli

- [x] `/sunucu-saglik` slash komutu ve `saglik/sağlık/health` prefixleri eklendi. Sunucuyu Yönet veya Yönetici izni ister.
- [x] Components V2 panelde Genel, Koruma, Cezalar ve Üyeler görünümleri; panel sahibi/mesaj/revizyon kontrolü ve yenileme var.
- [x] `guild_health_events` tablosu koruma ihlali, yeni üye ve karantina uygulamalarını 30 gün tutulan hafif sayaç olarak saklar. Moderasyon sayıları mevcut sicilden okunur.
- [x] Son 24 saat şüpheli hareket, link/spam/caps/emoji/mention/webhook/@everyone dağılımı, yeni üye, karantina, aktif ceza, yoğun kanal/kullanıcı ve ayar durumu gösterilir.

## 8 Eylül 2026 Jail

- [x] Yeni hesap karantinası: Components V2 ayar bölümü, varsayılan kapalı/30 gün, 1-365 günlük eşik, yeni katılımda otomatik süresiz jail, yetkili unjail onayının kalıcı muafiyeti, bot kapalıyken katılım taraması ve hata sonrası tekrar deneme. 67 jail testi dahil 193/193 entegrasyon testi ve build başarılı; canlı kabul ayrı.

- [x] Slash/prefix jail, unjail ve jail-ayar; prefix jail-setup aliası, ilk kullanım kurulum ve sonraki kullanım yardım akışı.
- [x] Yöneticiye özel kompakt Components V2 paneli; sayfa başına 3 x 25 rol/kanal seçeneği, sayfalar arasında korunan en fazla 25 yetkili rolü, bildirim/sebep/görsel ayarı, beş kayıtlık ceza sayfaları.
- [x] Onaylı otomatik Jailed/Jail/jail-sohbet/jail-log kurulumu, kanal/rol ID'lerinden tekrar devam etme, izinleri onarma ve kurulum hatasında kapalı kalma.
- [x] Tüm metin/ses/kategori kanallarında jail rolü erişim engeli; jail sohbetine yazma, özel log, yeni kanal/rol/kişisel izin değişimi kontrolü ve ses bağlantısını kesme.
- [x] SQLite işlem günlüğü: Discord değişikliğinden önce rol ve kişisel izin yedekleri, süre dolması/açılış/30 saniyelik kontrol, sunucuya yeniden giriş, ayrılmış üyede bekleyen rol iadesi.
- [x] Panel sahipliği, eski/eşzamanlı tıklama, gerçek izin/rol hiyerarşisi, tekrar ceza, aktif mute ve yükseltilmiş rol izinleri kontrolleri.
- [x] Onaylı jail sıfırlama: botun oluşturduğu kaynakların kalıcı takibi, manuel kaynakları koruma, aktif/bekleyen cezada engelleme, yarım temizlikten devam, ceza sicilini koruma.
- [x] Otomatik kurulum ön koşulları net: üye rolü ve jail yetkili rolü seçilmeden kaynak oluşturulmaz; jail/üye rolü normal sunucu rolü ve bot rolünün altında olmalıdır.
- [x] 54 jail testi, 180/180 geniş entegrasyon testi ve derleme başarılı. Canlı Discord kabul testi yapılacaklarda.

- [x] [SİSTEM 1] Temel Altyapı & Bot Çekirdeği
  - Discord.js v14 + TypeScript proje iskeleti kuruldu.
  - Sharding prod/dev ayrımı yapıldı.
  - Dev mode watch olarak ayarlandı.
  - `.env` ve `src/config.ts` ayrımı yapıldı.
  - Client ID, owner ID ve prefix `src/config.ts` içinde yönetiliyor.
  - Drizzle ORM + SQLite bağlantı temeli eklendi.
  - RAM optimizasyonlu cache/sweeper ayarları eklendi.
  - Slash/prefix hibrit komut altyapısı eklendi.
  - Components V2 panelli `/yardım` ve `/ping` komutları eklendi.
  - Bot presence rotasyonu config üzerinden yönetiliyor.
  - `npm run typecheck` ve `npm run build` başarılı.

## Tamamlanan Alt İş Notları

- [x] [SİSTEM 3] Ban/unban temel moderasyon akışı kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/ban`, prefix `ban`, `/unban` ve prefix `unban` komutları eklendi.
  - Ban ve unban işlemleri ID tabanlı çalışır.
  - Sebep desteği, klasik embed onay paneli ve Evet/Hayır butonları eklendi.
  - `onay`, `carpi`, `icons_uptime`, `ca_mesaj` ve `kullanici` emojileri kullanıldı.
  - Yetki, bot yetkisi, rol hiyerarşisi, sunucu sahibi, bot sahibi, botun kendisi ve kendine işlem korumaları eklendi.
  - Zaten banlı kullanıcıya ban ve banlı olmayan kullanıcıya unban paneli açılması engellendi.
  - Unban embedinde sunucu katılım tarihi kaldırıldı; ban durumu ve mevcut ban sebebi gösterilecek şekilde düzenlendi.
  - Hatalı kullanım, yetki hatası, süresi dolan buton ve Discord API hata cevapları embed'e taşındı.
  - `moderation_cases` ve `moderation_case_logs` SQLite tabloları eklendi; ban/unban işlemleri sicile yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Timeout temel moderasyon akışı kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/timeout`, prefix `timeout`, `zamanaşımı` ve `zamanasimi` aliasları eklendi.
  - Timeout işlemi ID tabanlı çalışır ve hedef kullanıcının sunucuda bulunmasını zorunlu tutar.
  - Esnek süre parser desteği eklendi: `10dk`, `1 saat`, `2 gün 5 saat`, `5sn 10dk` gibi parçalı formatlar desteklenir.
  - Discord native timeout sınırı olan maksimum 28 gün kontrol edilir.
  - Kullanıcı zaten timeoutluysa yeni timeout paneli açılmaz.
  - Timeout işlemi klasik embed onay paneliyle Evet/Hayır akışına bağlandı.
  - `ModerateMembers` yetkisi, bot yetkisi, rol hiyerarşisi, sunucu sahibi, bot sahibi, botun kendisi ve kendine işlem korumaları eklendi.
  - Timeout süresi, bitiş zamanı, hedef kullanıcı ve sebep ceza siciline yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Kanal moderasyon komutları kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/slowmode`, prefix `slowmode`, `yavaşmod` ve `yavasmod` komutları eklendi.
  - `/lock`, prefix `lock` ve `kilit` komutları eklendi.
  - `/unlock`, prefix `unlock`, `kilitaç` ve `kilitac` komutları eklendi.
  - Slowmode süresi `10sn`, `5dk`, `1 saat`, `0` ve `kapat` gibi formatlarla ayarlanabilir.
  - Kanal seçilmezse komutun kullanıldığı kanal hedef alınır.
  - Bot için `Kanalları Yönet`, kullanıcı için `Kanalları Yönet` veya ayarlı moderasyon rolü kontrol edilir.
  - Zaten kilitli kanala tekrar lock, açık kanala tekrar unlock ve aynı slowmode değeri tekrar verilirse işlem yapılmaz; gereksiz sicil/log üretilmez.
  - `duzenle` ve `kanal` emojileri merkezi emoji dosyasına eklendi ve kanal moderasyon cevaplarında kullanıldı.
  - Kanal işlemleri `moderation_cases`, `moderation_case_logs` ve global moderasyon log forumuna yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Mute/unmute temel moderasyon akışı kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/mute`, prefix `mute`, `/unmute`, prefix `unmute` ve `/mute-ayar` / prefix `mute-ayar` komutları eklendi.
  - İlk prefix `mute` kullanımı hedef verilmezse Components V2 mute ayar panelini açar.
  - Mute ayar panelinden manuel mute rolü seçilebilir veya otomatik mute rolü kurulabilir.
  - Mute ayar panelindeki roller çok rollü sunucular için sayfalı string select yapısına taşındı; her sayfada 3 dropdown ile 75 rol gösterilir.
  - Panel butonları kullanıcıya kilitlidir; işlem sırasında eski buton/dropdownlar kaldırılıp geçici işlem ekranı gösterilir.
  - Duplicate `custom_id` riskleri için sayfa göstergesi, yenile, önceki ve sonraki butonları ayrı aksiyon ID'leri kullanır.
  - Bot restart sonrası mute ayarı okunurken rol listesi taze çekilir; silinmiş mute/referans rol kayıtları SQLite içinden temizlenir.
  - Otomatik kurulum seçilen referans rolün üstüne `Muted` rolü açar ve kanallarda mesaj/thread/tepki/ses konuşma izinlerini kapatmaya çalışır.
  - Rol mute süresiz veya süreli çalışır; timeout için ayrı `/timeout` ve prefix `timeout` komutları kullanılır.
  - Unmute komutu kullanıcıdaki rol mute durumunu temizler.
  - Süreli mute kayıtları bot açılışında ve 30 saniyelik moderasyon scheduler içinde kontrol edilip otomatik kaldırılır.
  - Mute/unmute işlemleri `moderation_cases`, `moderation_case_logs` ve global moderasyon log forumuna yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Nick moderasyon komutu kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/nick`, prefix `nick`, `isim`, `takmaad` ve `takma-ad` aliasları eklendi.
  - Slash komutta kullanıcı seçimi veya ID desteği vardır; prefix kullanımında sadece ID/mention ve takma ad alınır.
  - Kendi takma adını değiştiren kullanıcı için `Takma Ad Değiştir` yetkisi kontrol edilir.
  - Başka kullanıcının takma adını değiştirmek için `Takma Adları Yönet` yetkisi veya ayarlı moderasyon rolü gerekir.
  - Botun `Takma Adları Yönet` yetkisi, bot rol hiyerarşisi ve yetkili rol hiyerarşisi kontrol edilir.
  - Hedefin sunucuda olması, bot/sunucu sahibi/owner koruması ve 32 karakter takma ad sınırı uygulanır.
  - İşlem klasik onay panelinden sonra yapılır; eski/yeni takma ad metadata olarak sicile ve global moderasyon loguna yazılır.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 3] Tempban moderasyon komutu kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - `/tempban`, prefix `tempban`, `geçiciban`, `geciciban`, `süreliban` ve `sureliban` aliasları eklendi.
  - Süre zorunludur; `10dk`, `1 saat`, `7 gün` gibi esnek süre formatlarını destekler.
  - Slash komutta kullanıcı seçimi veya ID desteği vardır; prefix kullanımında mention/ID, süre ve opsiyonel sebep alınır.
  - Mesaj silme ayarı ban komutuyla aynı seçenekleri destekler.
  - İşlem klasik onay panelinden sonra uygulanır ve `tempban` tipiyle sicile yazılır.
  - Süresi dolan `ban` ve `tempban` kayıtları bot açılışında ve 30 saniyelik scheduler içinde otomatik unban edilir.
  - Bot kapalıyken biriken süresi dolmuş kayıtlar 100'lük batch döngüsüyle tamamı bitene kadar kontrol edilir.
  - Moderasyon sweep'i üst üste binmeyecek şekilde runtime kilidine alındı.
  - Owner global moderasyon log forumu için `tempban` log grubu eklendi.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 4] Koruma genel paneli kod tarafında eklendi; koruma motorları sonraki adımlarda bağlanacak.
  - `/koruma` slash komutu ve prefix `koruma`, `protection` aliası eklendi.
  - Genel durum klasik embed ile gösterilir; altına koruma sistemi seçme dropdown'ı gelir.
  - Link Engel, Spam Engel, Büyük Harf, Emoji Spam, Mention Spam, Webhook Engel, @everyone/@here Engel, Anti-Nuke, Yönetici Bildirim ve Log Kanalı seçenekleri eklendi.
  - Panelde `ca_mesaj`, `uyari`, `link`, `sistem` ve `dt_koruma` custom emojileri kullanıldı.
  - Seçilen sistem aynı mesaj üzerinde detay paneline döner; tüm seçenekler şimdilik `Kapalı` ve motor bekliyor olarak gösterilir.
  - Dropdown paneli açan kullanıcıya kilitlendi.
  - `npm run typecheck`, `npm run build` ve slash command deploy başarılı.

- [x] [SİSTEM 4] Link Engel, Spam Engel, Büyük Harf, Mention Spam, Webhook Engel ve @everyone/@here Engel koruma motorları kod tarafında tamamlandı; canlı Discord testi bekliyor.
  - 6 Eylül son kontrolü: yeni/düzenlenen mesajlar, kesintisiz spam, birden fazla ihlalde ortak işlemler ve uzun timeout'u koruma düzeltildi.
  - Mod/işlem seçimi Türkçe menülere alındı; sayısal formlar, gerçek yardım, yenileme ve oturum güvenliği eklendi. Hazır olmayan sistemler Yakında olarak ayrıldı.
  - Webhook audit hedefi, kanal bazlı izinler, thread, application/follower ayrımı ve gerçek silme sonucu kontrolleri eklendi. Koruma/log paketleri toplam 69 otomatik testle doğrulandı.
  - Link Engel `all` ve `discord` modlarıyla çalışır.
  - Link Engel aksiyonları `delete`, `warn` ve `timeout` olarak ayarlanabilir.
  - Link Engel aktif/pasif butonu duruma göre gri/yeşil görünür.
  - Link Engel uyarı mesajı düz yazı yerine klasik embed olarak gönderilir ve kısa süre sonra silinir.
  - Spam Engel kısa süreli mesaj yoğunluğunu ve aynı mesaj tekrarını kullanıcı + kanal bazlı takip eder.
  - Spam Engel için mesaj limiti, zaman penceresi, aynı mesaj tekrar limiti, `delete`/`warn`/`timeout` aksiyonları ve timeout süresi ayarlanabilir.
  - Büyük Harf Engel mesajdaki harf oranını analiz eder; link, mention ve custom emoji parçalarını oran dışı bırakır.
  - Büyük Harf Engel için oran, minimum harf sayısı, `delete`/`warn`/`timeout` aksiyonları ve timeout süresi ayarlanabilir.
  - Mention Spam için mention limiti, aksiyonlar ve timeout süresi ayarlanabilir.
  - Webhook Engel `webhooksUpdate` eventi ve webhook mesaj akışı üzerinden çalışır; sunucu sahibi/yönetici olsa bile şüpheli webhook oluşturma, düzenleme ve webhook mesajlarını temizleyebilir.
  - Webhook Engel için `strict`/`suspicious` modları, `delete`/`warn`/`timeout` aksiyonları, timeout süresi ve yeni webhook zaman penceresi ayarlanabilir.
  - @everyone/@here Engel normal mesajlarda toplu bildirim etiketlerini yakalar; sunucu sahibi/yönetici olsa bile sistem açıksa politika uygulanır.
  - @everyone/@here Engel webhook mesajlarına da uygulanır; webhook üzerinden toplu bildirim atılırsa mesajı ve webhook'u temizlemeye çalışır.
  - Mention sayımı ham mesajdaki kullanıcı/rol mention tokenlarını sayar; aynı kullanıcıyı tekrar tekrar etiketleme limite dahil edilir.
  - Koruma ayarları `protection_settings` SQLite tablosunda guild bazlı tutulur ve bot restart sonrası sıfırlanmaz.
  - Prefix `koruma` dahil paneli açma ve panel buton/modal kullanımı bot owner, sunucu sahibi, admin veya `Sunucuyu Yönet` yetkisiyle sınırlandırıldı.
  - `npm run typecheck`, `npm run build` ve `git diff --check` başarılı.

- [x] [SİSTEM 4] Emoji Spam kod tarafında tamamlandı (7 Eylül 2026); canlı Discord testi bekliyor.
  - Koruma menüsünden aktif/pasif durum, silme/uyarı/timeout ve sayısal limitler ayarlanır. Varsayılan: 10 emoji/mesaj, 20 emoji/5 saniye; ilk kurulumda kapalıdır.
  - Unicode, ten rengi, bayrak, birleşik diziler ve hareketli/statik özel emojiler sayılır. Düzenleme ve tekrar teslim edilen olaylar toplamı şişirmez; kısa süreli sayaç kullanıcı/kanal/sunucu bazlıdır.
  - Yetkili, bot ve webhook muafiyetleri mevcut mesaj filtreleriyle uyumludur. Ortak aksiyon sistemi tek silme/uyarı ve en uzun timeout uygular; hata durumunda silindi denmez.
  - Eski ayarlar korunarak SQLite sütunları eklenir; eşzamanlı shard açılışı transaction ile güvence altına alınır. Ayarlar restart sonrası korunur.
  - 85 otomatik test, typecheck ve build başarılı; testler geçici veritabanı ve sahte Discord nesneleri kullanır.

- [x] [SİSTEM 4] Yönetici Bildirim kod tarafında tamamlandı (7 Eylül 2026); canlı Discord testi bekliyor.
  - Sunucu sahibi ve admin DM'leri, bildirim aralığı, Test DM, teslim sonucu ve 25 olaylık seçim menüsü eklendi.
  - DM üzerinden süre seçimi ve onaylı timeout; webhook için ayrı silme onayı. Güncel yetki/hiyerarşi, mesaj/alıcı/olay bağı, revizyon ve çift işlem denetimleri uygulanır.
  - Ayarlar, DM yetkilendirmeleri ve işlem rezervasyonları kalıcıdır; 30 saniyelik kontrol bekleyen bildirimleri ve restart sonrası yarım müdahaleleri kontrol eder. Belirsiz sonuçlar tekrar cezaya dönüştürülmez.
  - Shard yönlendirmesi, bildirim yoğunluğu, kapalı DM, 1000'den fazla üye, rol/yetki kaybı, onay atlatma ve yeniden açılan sistemde eski DM denemeleri test edildi.
  - 22 yeni yönetici bildirimi testi dahil toplam 107 test başarılı; typecheck, build ve diff kontrolü geçti. Canlı botta DM gönderilmedi, slash kayıt şeması değişmedi.

- [x] [SİSTEM 4] Sistem bazlı muaf roller eklendi (8 Eylül 2026); canlı Discord testi bekliyor.
  - `koruma > ilgili sistem > Muaf Roller`: Link, Spam, Büyük Harf, Emoji, Mention ve @everyone/@here için bağımsız, kalıcı listeler. Webhooklar ve manuel moderasyon kapsam dışıdır; mevcut yetkili muafiyetleri korunur.
  - Aranabilir native rol menüsüyle 25'er ekleme, toplam 100 rol, 25'li kaldırma sayfaları, silinen rol temizliği ve tümünü kaldırmadan önce onay var. Yenile güncel rol adlarını alır; işlem sırasında kontroller kaldırılır.
  - Muaf trafik sayaçlara katılmaz veya yönetici DM'si üretmez. Yeni rol/ayar değişimi işlem öncesinde yeniden kontrol edilir; başka sistemin muafiyeti ortak timeout süresini etkilemez. Yetki kaybı, eski panel/seçim, eşzamanlı tıklama ve @everyone seçimi engellenir.
  - 19 yeni test dahil 126/126 test ve build başarılı. Testler geçici SQLite ve sahte Discord nesneleriyle çalıştı; eski şema, ikinci süreçte kalıcılık ve eşzamanlı shard açılışı doğrulandı.

- [x] [SİSTEM 4] Anti-Nuke sonraki aşamaya net şekilde alındı (8 Eylül 2026).
  - Koruma panelinde aktif sistem gibi görünmemesi için genel durum ve detay metni `Planlandı` olarak güncellendi.
  - Yapılacaklara rol/kanal silme, toplu ban/kick, webhook, bot ekleme, yetki yükseltme, güvenli liste, limit, geri alma ve restart dayanıklılığı kapsamları yazıldı.

- [x] [SİSTEM 17] Normal log sistemi kod tarafında tamamlandı; kapsamlı canlı Discord testi bekliyor.
  - Koruma panelindeki Log Kanalı ve `log-ayar` komutu, genel/türe özel kanal ve olay aç/kapat ayarlarına bağlandı.
  - Mesaj, ses, üye, moderasyon, rol, kanal/konu, sunucu, koruma ve çekiliş logları eklendi.
  - Kanal seçimi dört menü / 100 kanal sayfalı çalışır; etkileşimler panel sahibine kilitli ve işlem sırasında kaldırılır.
  - Otomatik Kur önizleme/onay akışı, en altta özel kategori ve 11 ayrı log kanalı eklendi. Kalıcı kurulum kaydıyla yeniden denemede kanallar kullanılır, silinenler tamamlanır; mevcut kanal izinleri ve kapalı olay türleri korunur.
  - Mesaj arşivi SQLite'ta kalıcıdır; açılış/ilk kurulum/manual geçmiş taraması, 30 gün saklama ve kapasite temizliği var.
  - Silme denetim kayıtlarında gerçek yetkili gösterilir; tahmini mesaj-yetkili eşleştirmesi yapılmaz.
  - Silme denetimine gecikmeli REST kontrolü ve audit ID/sayaç bazlı tekrar engeli eklendi. Artan sayaçlar, geç event, izin yokluğu ve denetim kaydı olmayan silme senaryoları otomatik test edildi.
  - Uzun içerik, hızlı düzenleme/silme, izin kaybı, eksik kanal, guild izolasyonu ve yoğun gönderim kontrolleri otomatik test kapsamındadır.

- [x] [SİSTEM 12] Çekiliş sistemi temel akışı tamamlandı; sistem tamamen bitmiş sayılmayacak, kalan işler `chatgpt/yapilacaklar.md` içinde takip edilecek.
  - Prefix çekiliş komutu ve `/çekiliş` Components V2 yönetim paneli eklendi.
  - Yeni çekiliş taslak olarak oluşturuluyor; başlat butonuna basılmadan public çekiliş mesajı gönderilmiyor.
  - Genel ayarlar, şart ayarları ve boost ayarları panel geçişleri hazırlandı.
  - Taslaklardan şart şablonu kaydetme, şablonları çekilişe uygulama ve şablon silme akışı eklendi.
  - Tag, davet, mesaj, rol, boost, durum ve ses aktifliği şartları panelden ayarlanabilir hale getirildi.
  - Seviye şartı ilerideki seviye sistemi için UI'da tutuldu fakat butonu kapalı bırakıldı.
  - Mesaj ve ses aktifliği şartlarında kanal filtresi desteklendi.
  - Katılım, katılımcı sayacı, iki sütunlu/sayfalı katılımcı paneli, erken bitirme ve yeniden çekme akışları eklendi.
  - Bot açılışında ve 30 saniyelik aralıklarla süresi dolan çekilişleri SQLite üzerinden kontrol edip bitiren zamanlayıcı eklendi.
  - Yönetim panelleri paneli açan kullanıcıya kilitlendi; public katılım/katılımcı butonları açık bırakıldı.
  - Çift başlatma, hızlı çift katılım, süresi dolmuş çekilişe katılım ve yarım kalan `starting` kayıtları için güvenlik/kararlılık düzeltmeleri yapıldı.
  - `npm run typecheck` ve `npm run build` başarılı.

- [x] [SİSTEM 12] Çekiliş sistemi gelişmiş panel ve kayıt akışları tamamlandı; canlı Discord tüm akış testi bekliyor.
  - Çekiliş yetkilisi rol ekleme/kaldırma/listeleme paneli tamamlandı.
  - Taslaklar kişiye özel hale getirildi; kullanıcı başına maksimum 3 taslak tutuluyor.
  - Şart şablonları kişiye özel hale getirildi; kullanıcı başına maksimum 3 şablon tutuluyor.
  - Şart paneli dropdown/select menüsüne taşındı; aktif şartlar tikli görünür ve tik kaldırılınca DB'den silinir.
  - Rol şartı ve boost rol seçimleri role select menüsüyle çalışır.
  - Minimum katılımcı şartı eklendi; minimum sağlanmazsa çekiliş iptal edilip mesaj/duyuru güncellenir.
  - Rol boost sistemi birden fazla rolü ve her rol için ayrı kazanma katsayısını destekler.
  - Çekiliş düzenleme paneli ve taslak listesi buton kalabalığı azaltılarak dropdown/select menülerine taşındı.
  - Çekiliş mesajlarına aktif/bitmiş durumuna göre kapalı/açık hediye kutusu görseli eklendi.
  - Runtime SQLite katmanı Node yerleşik `node:sqlite` + Drizzle `sqlite-proxy` sürücüsüne taşındı; `sql.js` bellek kopyası kaynaklı shard veri tutarsızlığı riski kapatıldı.
  - Bot sahibi `/sahip` paneli, owner log kanalı seçimi ve çekiliş log ID kopyalama butonları eklendi.
  - Ping/shard panelleri sadeleştirildi; ping prefix-only, shard slash+prefix olarak ayrıldı.

- [x] [SİSTEM 12] Çekiliş sistemi canlı Discord üzerinde temel akışta çalıştı.
  - Çekiliş oluşturma, katılım, otomatik bitirme ve sonuçlanma akışı doğrulandı.
  - Aktif çekiliş mesajında katılımcı görüntüleme butonu eklendi.
  - Tag şartı yeni Discord guild tag sistemine göre metin istemeden çalışacak şekilde ayarlandı.
  - Süresi dolan veya mesajı eski kalan çekilişler için 30 saniyelik zamanlayıcı/senkron onarımı güçlendirildi.

- [x] [SİSTEM 4] Anti-Nuke & Sunucu Baskını Koruması (Zirve Koruma Modülü) tamamlandı.
  - `l!koruma` ve `/koruma` genel paneline tam interaktif olarak entegre edildi; ayrıca `/antinuke` ve `l!antinuke` hibrit komutları eklendi.
  - Kapsamlı Baskın Tespiti: Hızlı kanal silme/açma, rol silme/açma, tehlikeli yönetici yetkisi açma, toplu ban/kick, yetkisiz bot ekleme ve webhook saldırıları.
  - Kayan zaman penceresi (sliding window rate limiter) ile anlık seri işlemler tespit edilir.
  - İnfaz & Yaptırım: `Rolleri Alma` (yetki sıfırlama), `Karantina (Jail)`, `Kalıcı Yasaklama (Ban)` veya `Sunucudan Atma (Kick)`.
  - Otomatik Geri Alma (Revert): Sunucuya sızdırılan yetkisiz botlar anında banlanır, rollere verilen tehlikeli izinler otomatik geri alınır.
  - Güvenli Liste (Whitelist): Kullanıcı ve rol muafiyeti; sunucu sahibi ve bot sahipleri tam muaf.
  - Acil Durum Yönetici Uyarısı (`notifyAdminsAntinuke`): Saldırı anında sunucu sahibi ve yöneticilere Discord kalkan ikonuyla acil durum DM'si iletilir.
  - `tests/antinuke.test.mjs` (8/8), `tests/protection.test.mjs` (55/55), `npm run typecheck`, `npm run build` ve tüm test süiti (237/237 test) %100 başarıyla doğrulandı.

## 7 Kasım 2026 Canvas Rank Kartı Alt Modülü

- [x] Canvas PNG tasarımı, Türkçe fontlar/lisansı, avatar ve baş harf dönüşü.
- [x] Components V2 Media Gallery, aynı mesajda görsel yenileme ve sıralamaya geçerken ek temizleme.
- [x] Dosya ekleme izni/renderer hatası durumunda V2 metin profili; avatar CDN sınırları ve eşzamanlı üretim sınırı.
- [x] PNG boyutu, Türkçe/uzun isim, avatar çizimi, XP eşiği ve etkileşim testleri; typecheck/build.
- Canlı Discord kabulü SİSTEM 8 listesinde açık tutuluyor.

## [x] SİSTEM 8 Seviye / Rank Sistemi

- Guild bazlı mesaj/ses XP, atomik cooldown ve ses süresi uzlaştırması, günlük tavan, özelleştirilebilir seviye eğrisi ve üyelik kontrollü sıralama tamamlandı.
- Components V2 yönetim ve profil akışları; tek kullanımlık onaylı XP düzeltme/sıfırlama; sayfalı kanal/rol seçimleri ve adla rol ödülü yönetimi tamamlandı.
- Kalıcı rol ödülü tekrar kuyruğu, çekilişlerin gerçek profil seviyesini okuması ve Canvas rank kartı eklendi.
- Uçtan uca yerel gözden geçirme sonrası tüm otomatik testler 295/295 geçti; `npm run typecheck` ve `npm run build` başarılı.
- Canlı Discord slash deploy, gerçek rol/izin kontrolü, masaüstü/mobil görünüm ve çoklu shard/restart kabulü yayın öncesi açık.

## [x] Sunucu Tagı Ödül Modülü — Yerel Uygulama Tamamlandı

- [x] Discord profilindeki `primaryGuild.identityGuildId` ile tag eşleşmesi doğrulanır; düz tag metni araması yapılmaz.
- [x] Sunucu başına V2 panel; sistem, rol ödülü ve duyuru ayrı ayrı açılıp kapanır; rol/kanal menüsü ve şablon düzenleme bulunur.
- [x] Tag kaldırılınca yalnızca DB'de bu özellik tarafından verildiği izlenen rol alınır; elle verilen rol korunur.
- [x] Üye profil güncelleme ve sunucuya katılım eventleri; idempotency ve stale panel/yetki testleri.
- [x] Son kontrol: userUpdate/cache dışı üye olayları, taze profil hatasında rol koruma, bağımsız rol/mesaj akışları, jail izolasyonu ve sınırlı yeniden deneme/restart kontrolü. 309/309 test, typecheck ve build başarılı.
- [ ] Canlı Discord test ve slash deploy.

## Menü Rol ve Buton Rol — Yerel Uygulama Tamamlandı

- [x] Guild bazlı 25 panel, 100 rol/panel; kalıcı public V2 mesajları ve özel Discord ikonları.
- [x] Çoklu, tek rol, yalnız verme/kaldırma; seçim sınırı, gerekli/yasaklı roller ve log kanalı.
- [x] Taslak/yayın ayrımı, önizleme, güncelleme, durdurma ve onaylı silme. Yönetim 4×15 seçim, üye menü 60/buton 20 rol/sayfa ve kişisel gezinme.
- [x] Yetki/hiyerarşi, jail, stale yayın/oturum, yinelenen etkileşim ve kısmi API hatası kontrolleri.
- [x] 329/329 test, typecheck/build ve diff kontrolü başarılı.
- [ ] Canlı Discord kabulü ve slash deploy.

### 8 Kasım Menü/Buton Rol Hata Taraması

- [x] Rol sayısı sınırı, önkoşul kaybı, yayın/durdurma yarışları, ekran hata dönüşü ve etkileşim kilidi düzeltmeleri.
- [x] 20 odak testi, 337/337 toplam test, typecheck/build ve diff kontrolü.
- Canlı Discord kabulü ve slash deploy açık.

## 8 Kasım 2026 Ceza DM Ayarları

- [x] `/ceza-dm` ve prefix karşılıklarıyla V2 ayar paneli; aç/kapat, şablon, önizleme, kendine deneme ve varsayılana dönüş.
- [x] Sunucu bazlı SQLite ayarları, revizyon/CAS, sahip/mesaj/guild/TTL/yetki kontrolü; tek geçişli güvenli değişkenler.
- [x] Ban/tempban/kick işlem öncesi; warn/timeout/mute/jail ve kaldırmaları işlem sonrası ortak göndericiye bağlandı. Kategori/HoneyPot çift jail DM'si engellendi.
- [x] Gönderilememe nedeni ve Discord kodu kalıcı teslimat kaydı ve mevcut Moderasyon loguna V2 olarak yazılıyor. DM hatası ceza işlemini durdurmuyor.
- [x] 26 dosyada 351 test, typecheck/build ve diff kontrolü başarılı.
- [ ] Slash deploy ve canlı Discord kabulü.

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

- [x] `/afk [sebep]` ve `l!afk [sebep]` hibrit komutu oluşturuldu; kullanıcı küresel olarak AFK moduna geçer.
- [x] `afk_users` SQLite tablosu, başlangıç önbelleği (`afkCache`), Drizzle şeması ve yerel migration eklendi.
- [x] İsim yönetimi: Botun yetkisi ve hiyerarşisi uygunsa takma adın başına `[AFK]` eklenir (32 karaktere göre kırpılır), sunucu sahibi veya yetki kısıtında sessizce devam eder. Dönüşte orijinal takma ad iade edilir.
- [x] Çıkış koruması: 5 saniyelik minimum koruma süresi (`AFK_GRACE_PERIOD_MS`), `l!afk` komutuyla bozulmama, 8 saniyede otomatik silinen hoş geldin kartı.
- [x] Mention bildirimi: AFK üye etiketlendiğinde sebep ve süre kartı gönderilir, 8 saniyede otomatik silinir; aynı kanalda 10 saniyelik spam cooldown koruması uygulanır.
- [x] Doğrulama: 9 AFK testi + 421 genel entegrasyon testi başarılı; typecheck ve build tam başarı. Canlı Discord kabulü ve slash deploy açık.

