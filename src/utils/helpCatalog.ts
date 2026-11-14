import { clip } from "./text.js";
import { PermissionsBitField } from "discord.js";
import type { LexnayCommand } from "../types/command.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { config } from "../config.js";
import { emojiler, type LexnayEmoji } from "../emojiler.js";
export interface HelpEntry { name: string; category: string; description: string; aliases: string[]; command: LexnayCommand }
const categories: Record<string,string> = {"Karşılama":"Karşılama","Temel Altyapı":"Genel","Moderasyon":"Moderasyon","Koruma":"Koruma","Seviye":"Seviye ve Tag","Yardımcı":"Rol Panelleri","Destek":"Destek ve Bilet","Çekiliş":"Çekiliş","Oto-Cevap":"Oto-Cevap","Bot Sahibi Paneli":"Bot Sahibi"};
export const normalizeHelp = (value: string) => value.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu,"").replace(/ı/g,"i").trim().replace(/^[!/]+/,"").trim();
export function helpCatalog(client: Pick<LexnayClient,"commands"|"prefixCommands">,owner: string): HelpEntry[] {
 const commands=new Set([...client.commands.values(),...client.prefixCommands.values()]);
 return [...commands].filter(c=>!c.ownerOnly||config.ownerIds.includes(owner)).map(command=>{
  const name=command.slash?.data.name??command.prefix?.names[0]??"";
  const raw=command.help?.category??"Diğer";
  return {name,category:clip(categories[raw]??raw,100),description:command.help?.description??command.slash?.data.description??"Prefix komutu; kullanım bilgisi detayda gösterilir.",aliases:command.prefix?.names??[],command};
 }).filter(e=>e.name).sort((a,b)=>a.category.localeCompare(b.category,"tr")||a.name.localeCompare(b.name,"tr"));
}
export function searchHelp(entries: HelpEntry[],query: string) {
 const trimmed=query.trim();
 const hasPrefix=trimmed.toLocaleLowerCase("tr-TR").startsWith(config.prefix.toLocaleLowerCase("tr-TR"));
 const q=normalizeHelp(hasPrefix?trimmed.slice(config.prefix.length):trimmed);
 if(!q)return [];
 const exact=entries.filter(e=>[e.name,...e.aliases].some(n=>normalizeHelp(n)===q));
 const matches=entries.filter(e=>!exact.includes(e)&&normalizeHelp([e.name,...e.aliases,e.description,e.category].join(" ")).includes(q));
 return [...exact,...matches];
}
export function categoryIcon(category: string): LexnayEmoji {
 if(category.includes("Moderasyon"))return emojiler.common.moderationUser;
 if(category.includes("Koruma"))return emojiler.protection.shield;
 if(category.includes("Seviye"))return emojiler.common.active;
 if(category.includes("Destek"))return emojiler.common.message;
 if(category.includes("Çekiliş"))return emojiler.giveaway.gift;
 if(category.includes("Rol"))return emojiler.common.user;
 if(category.includes("Oto"))return emojiler.common.edit;
 if(category.includes("Sahibi"))return emojiler.bot.icon;
 return emojiler.common.list;
}
export function prefixHelpUsage(e: HelpEntry) {
 const usage=e.command.prefix?.usage??e.aliases[0];
 if(!usage)return "Bu komutun prefix girişi yok.";
 return usage.startsWith(config.prefix)?usage:`${config.prefix}${usage}`;
}
interface Option {name:string;description?:string;type:number;required?:boolean;options?:Option[];choices?:{name:string}[]}
export function commandHelpLines(e: HelpEntry): string[] {
 const lines=[e.description,`Prefix kullanımı: ${prefixHelpUsage(e)}`,`Takma adlar: ${e.aliases.join(", ")||"Yok"}`];
 const data=e.command.slash?.data;
 if(data) {
  const options=(data.options??[]) as Option[];
  const render=(path:string,opts:Option[])=>{
   const branches=opts.filter(o=>o.type===1||o.type===2);
   if(branches.length)for(const branch of branches){lines.push(`${path} ${branch.name} — ${branch.description??""}`);render(`${path} ${branch.name}`,branch.options??[]);}
   else {lines.push(`Slash: ${path}${opts.map(o=>` ${o.required?"<":"["}${o.name}${o.required?">":"]"}`).join("")}`);for(const o of opts) lines.push(`${o.required?"Zorunlu":"İsteğe bağlı"} • ${o.name}: ${o.description??""}${o.choices?.length?` • Seçenekler: ${o.choices.map(c=>c.name).join(", ")}`:""}`);}
  };render(`/${e.name}`,options);
  const perms=data.default_member_permissions;
  lines.push(e.command.ownerOnly?"Yetki: yalnız bot sahibi.":perms&&perms!=="0"?`Varsayılan slash yetkisi: ${new PermissionsBitField(BigInt(perms)).toArray().map(p=>({ Administrator:"Yönetici",ManageGuild:"Sunucuyu Yönet",ManageRoles:"Rolleri Yönet",BanMembers:"Üyeleri Yasakla",KickMembers:"Üyeleri At",ModerateMembers:"Üyelere Zamanaşımı Uygula",ManageChannels:"Kanalları Yönet",ManageMessages:"Mesajları Yönet",ViewAuditLog:"Denetim Kaydını Görüntüle" } as Record<string,string>)[p]??p).join(", ")}. Sunucu izinleri ve komut içi kontroller de geçerlidir.`:"Yetki: komutun kendi yetki ve rol kontrolleri geçerlidir; yardım görüntülemek işlem yetkisi vermez.");
  if(data.dm_permission===false) lines.push("Yalnız sunucuda kullanılabilir.");
 } else lines.push(e.command.ownerOnly?"Yetki: yalnız bot sahibi.":"Yetki: komutun kendi kontrolleri geçerlidir.");
 for(const example of e.command.help?.examples??[])lines.push(`Örnek: ${example}`);
 return lines;
}
export interface HelpGuide {id:string;title:string;commands:string[];steps:string[];example:string;permission:string}
const guides:HelpGuide[]=[
 {id:"welcome",title:"Karşılama ve Ayrılma",commands:["karsilama"],steps:["karşılama-panel ile yönetimi açın; giriş ve ayrılma kanallarını seçin.","Kanal, ayrılma ve DM bildirimlerini ayrı ayrı ayarlayın; şablon ve görünümü düzenleyin.","Önizleme/Deneme ekranında kontrol edip sistemi etkinleştirin."],example:"karşılama-panel",permission:"Sunucuyu Yönet ve hedef kanalda botun Kanalı Gör/Mesaj Gönder izinleri gerekir."},
 {id:"moderation",title:"Moderasyon",commands:["yetkili-ayarla","ban","warn","timeout","mod-sicil","ceza-bilgi"],steps:["Yetkili rollerini yetkili-ayarla ile yapılandırın.","İşlem komutunda hedef, süre ve sebebi belirtin; onay ekranını kontrol edin.","Geçmişi mod-sicil ve ceza-bilgi ile inceleyin."],example:"warn @kullanıcı Kural ihlali",permission:"İşlem türüne uygun Discord yetkisi/yetkili rolü ve hiyerarşi gerekir."},
 {id:"cases",title:"Ceza Kategorileri ve DM",commands:["ceza-kategori","ceza-uygula","ceza-dm"],steps:["ceza-kategori panelinde kategori ve ceza kademelerini oluşturun.","ceza-uygula ile hedef ve kategori seçin.","ceza-dm panelinden bildirimleri ve şablonu düzenleyin."],example:"ceza-dm",permission:"Ceza DM ayarları Sunucuyu Yönet; ceza işlemleri kendi yetkilerini gerektirir."},
 {id:"mute",title:"Mute ve Jail",commands:["mute-ayar","mute","unmute","jail-ayar","jail","unjail"],steps:["Önce mute-ayar veya jail-ayar panelinden rolleri ve kanalları yapılandırın.","Hedefe süre ve sebeple işlem uygulayın.","Kaldırma komutları ve aktif ceza ekranlarıyla takip edin."],example:"jail @kullanıcı 1 saat Kural ihlali",permission:"Yönetim yetkisi, bot rol sırası ve kanal/rol izinleri denetlenir."},
 {id:"timed",title:"Süreli Rol",commands:["sureli-rol"],steps:["Hedefi komutta etiket veya ID ile belirtin.","Panelden rolü ve süreyi seçip Rolü Ver kullanın.","Aktif Kayıtlar ekranından süreyi güncelleyin veya erken sonlandırın. Takip restart sonrası sürer."],example:"sureli-rol @kullanıcı",permission:"Rolleri Yönet ve rol/üye hiyerarşisi gerekir; mevcut kalıcı rol sahiplenilmez."},
 {id:"protection",title:"Koruma ve Sunucu Sağlığı",commands:["koruma","sunucu-saglik"],steps:["koruma panelinde gerekli korumaları açın ve istisnaları ayarlayın.","sunucu-saglik ile eksik izin ve yapılandırmaları kontrol edin."],example:"koruma",permission:"Yönetim yetkisi ve ilgili bot izinleri gerekir."},
 {id:"antinuke",title:"AntiNuke",commands:["antinuke"],steps:["antinuke panelinden sistemi, eşikleri ve güvenilir aktörleri yapılandırın.","Botun rol sırasını ve audit log erişimini kontrol edin."],example:"antinuke",permission:"Panelde güncel yönetim/yapılandırma yetkisi denetlenir."},
 {id:"honeypot",title:"HoneyPot",commands:["honeypot"],steps:["HoneyPot panelinden tuzak kanalını ve işlem türünü belirleyin.","Muafiyetleri ve bildirim ayarlarını kontrol ederek etkinleştirin."],example:"honeypot",permission:"Yönetim yetkisi ve seçilen ceza için bot izinleri gerekir."},
 {id:"logs",title:"Log Sistemi",commands:["log-ayar"],steps:["log-ayar panelinden hedef kanalı ve olay türlerini yapılandırın.","Botun kanalı görebildiğini ve mesaj gönderebildiğini kontrol edin."],example:"log-ayar",permission:"Sunucu yönetim yetkisi ve hedef kanalda bot izinleri gerekir."},
 {id:"stats",title:"İstatistik",commands:["u","me","t","istatistik"],steps:["l!me ile kendi, l!u @üye ile başka bir üyenin mesaj ve ses istatistik kartını görün.","l!top ile en aktif üyeleri ve kanalları (1/7/14 gün) menüden inceleyin; /istatistik aynı kartları slash ile açar.","Veriler son 14 gün için gösterilir ve 30 gün saklanır; sunucu bilgilendirmeyi onaylamadan toplanmaz."],example:"me",permission:"Herkes kullanabilir."},
 {id:"profanity",title:"Küfür Filtresi",commands:["kufur"],steps:["kufur panelinden filtreyi açın; hazır liste varsayılan olarak açıktır, kendi kelimelerinizi ekleyin.","İşlemleri (sil, uyar, zamanaşımı) ve muaf rol/kanalları seçin; Mesajı Test Et ile deneyin.","Oda adı filtresi açıksa özel oda adları da denetlenir."],example:"kufur",permission:"Sunucuyu Yönet."},
 {id:"tempvoice",title:"Özel Oda",commands:["ozeloda","oda"],steps:["ozeloda panelinde Otomatik Kurulum ile oluşturma kanalını ve kategoriyi açın; rol ve limitleri ayarlayın.","Üyeler oluşturma kanalına girince kendi odalarını alır; oda sohbetindeki panelden veya oda komutlarından isim, limit, kilit ve izinleri yönetirler.","Sahip ayrılırsa oda otomatik devredilir, oda boşalınca silinir."],example:"oda panel",permission:"Kurulum için Sunucuyu Yönet; oda yönetimi oda sahibine ve yönetici rollere aittir."},
 {id:"levels",title:"Seviye ve Rank",commands:["seviye","rank","sıralama"],steps:["seviye panelinde XP, bildirim kanalı ve ödül rollerini yapılandırın.","rank ile kartınızı, sıralama ile seviye sıralamasını görün."],example:"rank @kullanıcı",permission:"Görüntüleme komutları ve yönetim işlemleri farklı yetki kontrollerine tabidir."},
 {id:"tag",title:"Sunucu Tag Ödülü",commands:["tag-odul"],steps:["tag-odul panelinden sistemi ve rol/mesaj özelliklerini ayrı ayrı açın.","Ödül rolü ve bildirim kanalını seçin. Discord sunucu tagı kullanılır."],example:"tag-odul",permission:"Sunucuyu Yönet ve ödül rolü için bot rol hiyerarşisi gerekir."},
 {id:"roles",title:"Menü Rol ve Buton Rol",commands:["rol-panel"],steps:["rol-panel ile panel oluşturun ve rol seçeneklerini belirleyin.","Seçim modunu ve uygunluk koşullarını ayarlayıp kanala yayınlayın."],example:"rol-panel",permission:"Panel yönetimi yetkililere aittir; botun vereceği roller botun altında olmalıdır."},
 {id:"tickets",title:"Destek ve Bilet",commands:["destek"],steps:["destek ayarlar ile yetkilileri, departmanları ve log hedefini yapılandırın.","destek panel ile bilet açılış panelini kanala yayınlayın.","Bilet içindeki üstlenme/kapatma araçlarıyla talepleri yönetin."],example:"destek ayarlar",permission:"Panel yönetimi ve bilet yetkileri sistemin kendi kontrolleriyle belirlenir."},
 {id:"giveaways",title:"Çekiliş",commands:["cekilis"],steps:["cekilis komutundan çekiliş oluşturun; ödül, süre ve koşulları belirleyin.","Katılımlar yayınlanan panelden yapılır; yönetim araçlarından sonucu takip edin."],example:"cekilis",permission:"Çekiliş yönetimi yetkisi ve yayın kanalında bot izinleri gerekir."},
 {id:"auto",title:"Oto-Cevap",commands:["oto-cevap"],steps:["oto-cevap panelinden tetikleyici ve yanıt oluşturun.","Eşleşme türünü, kanal/rol kapsamını ve bekleme süresini ayarlayın."],example:"oto-cevap",permission:"Panel yönetim yetkisi ve yanıt kanalında bot izinleri gerekir."}
];
export function helpGuides(entries: HelpEntry[]) {
 return guides.map(g=>({...g,commands:[...new Set(g.commands.flatMap(name=>{
  const entry=entries.find(e=>[e.name,...e.aliases].some(alias=>normalizeHelp(alias)===normalizeHelp(name)));
  return entry?[entry.name]:[];
 }))]})).filter(g=>g.commands.length>0);
}
