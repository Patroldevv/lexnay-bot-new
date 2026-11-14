import { clip } from "./text.js";
import { randomUUID } from "node:crypto";
import { ChannelType, PermissionFlagsBits as P, escapeMarkdown, type Guild, type GuildMember, type PartialGuildMember } from "discord.js";
import { sqlite } from "../database/index.js";
import { componentsV2Flags, container, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { logger } from "./logger.js";
export type WelcomeKind="join"|"leave"|"dm";
export type WelcomeMember=GuildMember|PartialGuildMember;
export interface WelcomeConfig {
 enabled:boolean;joinEnabled:boolean;leaveEnabled:boolean;dmEnabled:boolean;includeBots:boolean;mention:boolean;avatar:boolean;info:boolean;
 format:"card"|"text";joinChannel:string|null;leaveChannel:string|null;joinTemplate:string;leaveTemplate:string;dmTemplate:string;color:number;
}
export interface WelcomeSettings extends WelcomeConfig {revision:number}
export const welcomeVariables=["uye","uye_adi","uye_id","sunucu","uye_sayisi","hesap_tarihi","katilim_tarihi"] as const;
export const defaultWelcome:WelcomeConfig={format:"card",enabled:false,joinEnabled:true,leaveEnabled:false,dmEnabled:false,includeBots:false,mention:false,avatar:true,info:true,joinChannel:null,leaveChannel:null,joinTemplate:"{uye}, **{sunucu}** sunucusuna hoş geldin! Seninle birlikte **{uye_sayisi}** üyeyiz.",leaveTemplate:"{uye_adi}, **{sunucu}** sunucusundan ayrıldı. Sunucuda **{uye_sayisi}** üye kaldı.",dmTemplate:"Merhaba {uye_adi}, **{sunucu}** sunucusuna hoş geldin! Kuralları incelemeyi unutma.",color:0x5865f2};
export function getWelcomeSettings(guildId:string):WelcomeSettings {
 const r=sqlite.prepare("SELECT config_json,revision FROM welcome_settings WHERE guild_id=?").get(guildId);
 return {...defaultWelcome,...(r?JSON.parse(String(r.config_json)):{}),revision:Number(r?.revision??0)};
}
export function validateWelcomeTemplate(value:string) {
 if(typeof value!=="string"||!value.trim()||value.length>1200)throw Error("Mesaj şablonu 1–1200 karakter olmalı.");
 for(const m of value.matchAll(/\{([^{}\n]+)\}/g))if(!welcomeVariables.includes(m[1] as typeof welcomeVariables[number]))throw Error(`Bilinmeyen değişken: {${m[1]}}`);
}
export function saveWelcomeSettings(guildId:string,patch:Partial<WelcomeConfig>,expected:number):WelcomeSettings {
 sqlite.exec("BEGIN IMMEDIATE");
 try {
  const current=getWelcomeSettings(guildId);if(current.revision!==expected)throw Error("Ayarlar başka panelden değişti. Önce Yenile kullanın.");
  const next:WelcomeSettings={...current,...patch,revision:current.revision+1};
  for(const k of ["enabled","joinEnabled","leaveEnabled","dmEnabled","includeBots","mention","avatar","info"] as const)if(typeof next[k]!=="boolean")throw Error("Geçersiz açık/kapalı ayarı.");
  for(const k of ["joinTemplate","leaveTemplate","dmTemplate"] as const)validateWelcomeTemplate(next[k]);
  for(const k of ["joinChannel","leaveChannel"] as const)if(next[k]!==null&&!/^\d{17,20}$/.test(next[k]!))throw Error("Geçerli kanal seçin.");
  if(!["card","text"].includes(next.format))throw Error("Mesaj biçimi Normal Metin veya V2 Kart olmalı.");
  if(!Number.isInteger(next.color)||next.color<0||next.color>0xffffff)throw Error("Geçerli HEX renk girin.");
  if(next.enabled){if(!next.joinEnabled&&!next.leaveEnabled&&!next.dmEnabled)throw Error("Önce en az bir bildirim türünü açın.");if(next.joinEnabled&&!next.joinChannel||next.leaveEnabled&&!next.leaveChannel)throw Error("Açık kanal bildirimleri için önce kanal seçin.");}
  const {revision,...data}=next;
  sqlite.prepare("INSERT INTO welcome_settings(guild_id,config_json,revision) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET config_json=excluded.config_json,revision=excluded.revision").run(guildId,JSON.stringify(data),revision);
  sqlite.exec("COMMIT");return next;
 }catch(error){sqlite.exec("ROLLBACK");throw error;}
}
export async function welcomeManager(guild:Guild,id:string) {
 await guild.roles.fetch();
 const member=await guild.members.fetch({user:id,force:true});
 if(id!==guild.ownerId&&!member.permissions.has(P.ManageGuild))throw Error("Karşılama ayarları için Sunucuyu Yönet yetkisi gerekir.");return member;
}
export async function welcomeChannel(guild:Guild,id:string,actorId?:string) {
 const channel=await guild.channels.fetch(id,{force:true});
 if(!channel||channel.guild.id!==guild.id||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(channel.type)||!channel.isTextBased()||!channel.isSendable())throw Error("Uygun metin veya duyuru kanalı bulunamadı.");
 const bot=await guild.members.fetchMe({force:true});
 if(!channel.permissionsFor(bot)?.has([P.ViewChannel,P.SendMessages]))throw Error("Botun Kanalı Gör ve Mesaj Gönder izinleri eksik.");
 if(actorId){const actor=await guild.members.fetch({user:actorId,force:true});if(!channel.permissionsFor(actor)?.has(P.ViewChannel))throw Error("Bu kanalı görüntüleme izniniz yok.");}
 return channel;
}
const safe=(value:string)=>escapeMarkdown(value).replace(/@/g,"@\u200b");
const date=(value:number|null|undefined)=>value&&Number.isFinite(value)?`<t:${Math.floor(value/1000)}:F>`:"Bilinmiyor";
export function renderWelcomeCard(settings:WelcomeConfig,member:WelcomeMember,kind:WelcomeKind,test=false) {
 const vars:Record<string,string>={uye:`<@${member.id}>`,uye_adi:safe(clip(member.user.username??"Bilinmeyen kullanıcı",100)),uye_id:member.id,sunucu:safe(clip(member.guild.name, 100)),uye_sayisi:String(member.guild.memberCount??0),hesap_tarihi:date(member.user.createdTimestamp),katilim_tarihi:date(member.joinedTimestamp)};
 const template=kind==="leave"?settings.leaveTemplate:kind==="dm"?settings.dmTemplate:settings.joinTemplate;
 const text=clip(template.replace(/\{([^{}\n]+)\}/g,(token,key:string)=>Object.hasOwn(vars,key)?vars[key]!:token),2600);
 const allowedMentions={parse:[] as never[],users:!test&&kind==="join"&&settings.mention?[member.id]:[],repliedUser:false};
 if(settings.format==="text"){
  const prefix=test?`Deneme • ${kind==="leave"?"Güle Güle":"Hoş Geldin"}\n`:"";
  return {content:prefix+text.slice(0,2000-prefix.length),flags:0,allowedMentions};
 }
 const heading=textDisplay(`## ${emojiMention(kind==="leave"?emojiler.common.user:emojiler.common.message)} ${test?"Deneme • ":""}${kind==="leave"?"Güle Güle":"Hoş Geldin"}`);
 const info=settings.info?`\n**Üye:** ${safe(member.user.username??member.id)} • ${member.id}\n**Hesap oluşturma:** ${vars.hesap_tarihi}\n**Katılım:** ${vars.katilim_tarihi}\n**Üye sayısı:** ${vars.uye_sayisi}`:"";
 // Keep message and details in one text block: thumbnail height must not separate them.
 const body:Record<string,unknown>[]=[heading],details=textDisplay(text+info);
 const avatar=member.user.displayAvatarURL({size:256});
 if(settings.avatar&&avatar)body.push(section(thumbnail(avatar,"Üye avatarı"),details));else body.push(details);
 body.push(textDisplay(`-# ${safe(clip(member.guild.name, 100))} • Karşılama Sistemi${test?" • Gerçek katılım/ayrılma değildir":""}`));
 return {flags:componentsV2Flags,components:[{...container(...body),accent_color:settings.color}],allowedMentions};
}
export function welcomeLastIssue(guildId:string) {
 return sqlite.prepare("SELECT message,error_code,target,created_at FROM welcome_deliveries WHERE guild_id=? AND (status='failed' OR status='pending') ORDER BY created_at DESC LIMIT 1").get(guildId);
}
function claim(guildId:string,id:string,userId:string,kind:string,target:string,status="pending") {
 return Number(sqlite.prepare("INSERT OR IGNORE INTO welcome_deliveries(guild_id,id,user_id,kind,target,status,message,error_code,created_at) VALUES(?,?,?,?,?,?,?,?,?)").run(guildId,id,userId,kind,target,status,status==="pending"?"Sonuç bekleniyor/belirsiz; otomatik tekrar gönderilmez.":"Olay kaydedildi.",null,Date.now()).changes)>0;
}
function finish(guildId:string,id:string,status:string,message:string,errorCode:number|null=null) {sqlite.prepare("UPDATE welcome_deliveries SET status=?,message=?,error_code=? WHERE guild_id=? AND id=?").run(status,message,errorCode,guildId,id);}
export interface WelcomeResult {status:string;message:string}
async function deliver(member:WelcomeMember,kind:WelcomeKind,eventKey:string,test=false,channelId?:string,expectedSession?:string):Promise<WelcomeResult> {
 const guild=member.guild,id=`${eventKey}:${kind}`,target=kind==="dm"?"dm":channelId??"kanal-yok";
 if(!claim(guild.id,id,member.id,kind,target)){const r=sqlite.prepare("SELECT status,message FROM welcome_deliveries WHERE guild_id=? AND id=?").get(guild.id,id)!;return {status:String(r.status),message:String(r.message)};}
 let attempted=false;
 try {
  let destination;
  if(kind!=="dm")destination=await welcomeChannel(guild,channelId??"");
  const settings=getWelcomeSettings(guild.id);
  if(!test&&(!settings.enabled||!settings[`${kind}Enabled` as "joinEnabled"]||(member.user.bot&&!settings.includeBots)||kind!=="dm"&&settings[kind==="join"?"joinChannel":"leaveChannel"]!==channelId)){
   finish(guild.id,id,"disabled","Gönderimden önce özellik kapatıldı veya hedef değişti.");return {status:"disabled",message:"Bildirim kapalı veya hedef değişti."};
  }
  if(!test){
   const live=sqlite.prepare("SELECT session,present FROM welcome_members WHERE guild_id=? AND user_id=?").get(guild.id,member.id);
   const expectedPresent=kind!=="leave";
   if(!live||Boolean(live.present)!==expectedPresent||String(live.session)!==expectedSession){finish(guild.id,id,"skipped","Üyelik durumu veya katılım oturumu değişti.");return {status:"skipped",message:"Üyelik durumu veya katılım oturumu değişti."};}
  }
  const card=renderWelcomeCard(settings,member,kind,test);
  attempted=true;
  if(kind==="dm")await member.user.send(card as never);else await destination!.send(card as never);
  finish(guild.id,id,"sent","Gönderildi.");return {status:"sent",message:"Gönderildi."};
 }catch(error){const code=Number((error as {code?:number})?.code),message=code===50007?"DM gönderilemiyor: gizlilik, engelleme veya erişim kısıtı olabilir.":error instanceof Error?clip(error.message, 500):"Discord/API gönderimi başarısız.";const status=attempted&&!Number.isFinite(code)?"pending":"failed",detail=status==="pending"?`Gönderim sonucu belirsiz: ${message}. Otomatik tekrar gönderilmez.`:message;finish(guild.id,id,status,detail,Number.isFinite(code)?code:null);logger.warn(`Karşılama (${guild.id}/${member.id}/${target}): ${detail}${Number.isFinite(code)?` (${code})`:""}`);return {status,message:detail};}
}
let lastPrune=0;
function prune() {
 if(Date.now()-lastPrune<3600_000)return;lastPrune=Date.now();const cutoff=Date.now()-90*86400_000;
 sqlite.prepare("DELETE FROM welcome_deliveries WHERE rowid IN (SELECT rowid FROM welcome_deliveries WHERE created_at<? LIMIT 1000)").run(cutoff);
 sqlite.prepare("DELETE FROM welcome_members WHERE rowid IN (SELECT rowid FROM welcome_members WHERE updated_at<? LIMIT 1000)").run(cutoff);
}
function eventSession(member:WelcomeMember,kind:"join"|"leave") {
 const guild=member.guild.id,user=member.id,old=sqlite.prepare("SELECT session,present FROM welcome_members WHERE guild_id=? AND user_id=?").get(guild,user);
 const session=member.joinedTimestamp?String(member.joinedTimestamp):old&&(kind==="leave"||Boolean(old.present))?String(old.session):randomUUID();
 return session;
}
export async function handleWelcomeEvent(member:WelcomeMember,kind:"join"|"leave"):Promise<void> {
 let key="";
 try {
  prune();
  if(kind==="leave"&&!member.joinedTimestamp){
   const current=await member.guild.members.fetch({user:member.id,force:true}).catch(error=>{if(Number(error?.code)===10007)return null;throw error;});
   if(current)return; // A timestamp-less old leave must not invalidate a current rejoin.
  }
  const session=eventSession(member,kind);key=`event:${kind}:${member.id}:${session}`;
  if(!claim(member.guild.id,key,member.id,kind,"event","received"))return;
  const old=sqlite.prepare("SELECT session FROM welcome_members WHERE guild_id=? AND user_id=?").get(member.guild.id,member.id);
  const comparable=old&&/^\d+$/.test(String(old.session))&&/^\d+$/.test(session);
  if(kind==="leave"&&comparable&&Number(old.session)>Number(session)){finish(member.guild.id,key,"skipped","Eski katılım oturumuna ait ayrılma atlandı.");return;}
  const newerLeave=kind==="leave"&&old&&String(old.session)!==session&&(!comparable||Number(session)>Number(old.session));
  const newer=kind==="join"&&(!old||!/^\d+$/.test(String(old.session))||!/^\d+$/.test(session)||Number(session)>=Number(old.session));
  if(!old||newer||newerLeave||String(old.session)===session)sqlite.prepare("INSERT INTO welcome_members(guild_id,user_id,session,present,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET session=excluded.session,present=excluded.present,updated_at=excluded.updated_at").run(member.guild.id,member.id,session,kind==="join"?1:0,Date.now());
  const settings=getWelcomeSettings(member.guild.id);
  if(!settings.enabled||member.user.bot&&!settings.includeBots){finish(member.guild.id,key,"disabled","Sistem kapalı veya bot filtresi.");return;}
  let current=member;
  if(kind==="join"){
   const fresh=await member.guild.members.fetch({user:member.id,force:true}).catch(error=>{if(Number(error?.code)===10007)return null;throw error;});
   if(!fresh)sqlite.prepare("UPDATE welcome_members SET present=0 WHERE guild_id=? AND user_id=? AND session=?").run(member.guild.id,member.id,session);
   if(!fresh||member.joinedTimestamp&&fresh.joinedTimestamp!==member.joinedTimestamp){finish(member.guild.id,key,"skipped","Üye ayrıldı veya katılım oturumu değişti.");return;}current=fresh;
  }
  if(settings[kind==="join"?"joinEnabled":"leaveEnabled"])await deliver(current,kind,key,false,settings[kind==="join"?"joinChannel":"leaveChannel"]??undefined,session);
  if(kind==="join"&&settings.dmEnabled&&!current.user.bot)await deliver(current,"dm",key,false,undefined,session);
  finish(member.guild.id,key,"processed","Olay işlendi; kanal/DM sonuçları ayrı kayıtlarda.");
 }catch(error){
  if(key)try{const code=Number((error as {code?:number})?.code);finish(member.guild.id,key,"failed",error instanceof Error?clip(error.message, 500):"Üye/olay bilgisi doğrulanamadı.",Number.isFinite(code)?code:null);}catch{/* Terminal log remains available on database failure. */}
  logger.error(`Karşılama olayı tamamlanamadı (${member.guild.id}/${member.id}).`,error);
 }
}
const cooldowns=new Map<string,number>();
export async function testWelcome(guild:Guild,actorId:string,kind:WelcomeKind):Promise<WelcomeResult> {
 const member=await welcomeManager(guild,actorId),key=`${guild.id}:${actorId}`,now=Date.now();
 if(now-(cooldowns.get(key)??0)<15_000)throw Error("Yeni deneme için 15 saniye bekleyin.");
 for(const [k,at] of cooldowns)if(now-at>15_000)cooldowns.delete(k);
 if(cooldowns.size>=1000)cooldowns.delete(cooldowns.keys().next().value!);cooldowns.set(key,now);
 const settings=getWelcomeSettings(guild.id),channelId=kind==="join"?settings.joinChannel:settings.leaveChannel;
 if(kind!=="dm"){if(!channelId)throw Error("Önce deneme kanalı seçin.");await welcomeChannel(guild,channelId,actorId);}
 prune();return deliver(member,kind,`test:${randomUUID()}`,true,channelId??undefined);
}
