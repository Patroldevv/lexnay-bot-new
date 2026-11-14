import { clip } from "./text.js";
import {randomBytes} from "node:crypto";
import {ChannelType,MessageFlags,PermissionFlagsBits as P,escapeMarkdown,type Message,type ChatInputCommandInteraction,type Interaction,type Guild,type TextChannel,type NewsChannel} from "discord.js";
import {componentsV2Flags,container,textDisplay} from "./componentsV2.js";
import {emojiler,emojiMention,emojiObject} from "../emojiler.js";
import {defaultWelcome,getWelcomeSettings,saveWelcomeSettings,welcomeManager,welcomeChannel,welcomeVariables,welcomeLastIssue,renderWelcomeCard,testWelcome,type WelcomeKind,type WelcomeConfig} from "./welcomeService.js";
type View="main"|"join"|"leave"|"dm"|"appearance"|"channels"|"test"|"reset";
interface Session {owner:string;guild:string;message:string;revision:number;configRevision:number;expires:number;busy:boolean;view:View;target:"join"|"leave";page:number;offered:string[]}
const sessions=new Map<string,Session>();
const prefix="lexnay-welcome:";
export const isWelcomeComponent=(id:string)=>id.startsWith(prefix);
const row=(...components:Record<string,unknown>[])=>({type:1,components});
const safe=(v:string)=>escapeMarkdown(v).replace(/@/g,"@\u200b");
const cid=(token:string,s:Session,action:string)=>`${prefix}${token}:${s.revision}:${action}`;
function button(token:string,s:Session,action:string,label:string,icon:keyof typeof emojiler.common="list",disabled=false,style=2){return {type:2,style,label,custom_id:cid(token,s,action),emoji:emojiObject(emojiler.common[icon]),disabled};}
const payload=(body:Record<string,unknown>[])=>({flags:componentsV2Flags,allowedMentions:{parse:[]},components:[container(...body)]});
const status=(value:boolean)=>value?"Açık":"Kapalı";
async function render(guild:Guild,token:string,s:Session){
 const settings=getWelcomeSettings(guild.id);s.configRevision=settings.revision;
 const body=[textDisplay(`## ${emojiMention(emojiler.common.message)} Karşılama Yönetimi`)];
 if(s.view==="main"){
  const issue=welcomeLastIssue(guild.id);
  body.push(textDisplay(`**Sistem:** ${status(settings.enabled)}\n**Giriş mesajı:** ${status(settings.joinEnabled)} • ${settings.joinChannel?`<#${settings.joinChannel}>`:"Kanal seçilmedi"}\n**Ayrılma mesajı:** ${status(settings.leaveEnabled)} • ${settings.leaveChannel?`<#${settings.leaveChannel}>`:"Kanal seçilmedi"}\n**Karşılama DM:** ${status(settings.dmEnabled)}\n**Botlar:** ${settings.includeBots?"Dahil":"Hariç"}\n**Giriş mention bildirimi:** ${status(settings.mention)}\n${issue?`\n**Son sorun/belirsiz teslimat:** ${safe(clip(String(issue.message), 300))}${issue.error_code?` (Discord ${issue.error_code})`:""}\n<t:${Math.floor(Number(issue.created_at)/1000)}:R>`:""}`));
  body.push(row(button(token,s,"toggle-enabled",settings.enabled?"Sistemi Kapat":"Sistemi Aç",settings.enabled?"reject":"active",false,1),button(token,s,"toggle-includeBots",settings.includeBots?"Botları Hariç Tut":"Botları Dahil Et","user")));
  body.push(row(button(token,s,"join","Giriş Ayarları","user"),button(token,s,"leave","Ayrılma Ayarları","channel"),button(token,s,"dm","DM Ayarları","message")));
  body.push(row(button(token,s,"appearance","Görünüm","edit"),button(token,s,"test","Önizleme ve Deneme","search"),button(token,s,"reset","Sıfırla","reject")));
 }else if(s.view==="join"||s.view==="leave"||s.view==="dm"){
  const kind=s.view,template=settings[kind==="join"?"joinTemplate":kind==="leave"?"leaveTemplate":"dmTemplate"],enabled=settings[kind==="join"?"joinEnabled":kind==="leave"?"leaveEnabled":"dmEnabled"];
  body.push(textDisplay(`### ${kind==="join"?"Giriş":kind==="leave"?"Ayrılma":"Karşılama DM"} Ayarları\nDurum: **${status(enabled)}**\n${kind==="dm"?"DM yeni katılan kişiye gönderilir. Gizlilik/erişim hataları kaydedilir; kanal bildirimi bağımsızdır.":`Kanal: ${settings[kind==="join"?"joinChannel":"leaveChannel"]?`<#${settings[kind==="join"?"joinChannel":"leaveChannel"]}>`:"Seçilmedi"}`}\n\n**Mesaj şablonu**\n${template}\n\n**Değişkenler:** ${welcomeVariables.map(v=>`\`{${v}}\``).join(", ")}`));
  body.push(row(button(token,s,`toggle-${kind}Enabled`,enabled?"Bildirimi Kapat":"Bildirimi Aç",enabled?"reject":"active"),button(token,s,`template-${kind}`,"Mesajı Düzenle","edit"),...(kind!=="dm"?[button(token,s,`channel-${kind}`,"Kanal Seç","channel")]:[])));
  body.push(row(button(token,s,`preview-${kind}`,"Önizle","search"),...(kind==="join"?[button(token,s,"toggle-mention",settings.mention?"Üye Mention Kapat":"Üye Mention Aç","user")]:[])));
 }else if(s.view==="appearance"){
  body.push(textDisplay(`### Mesaj Görünümü\nBiçim: **${settings.format==="text"?"Normal Metin":"V2 Kart"}**\nNormal Metin yalnız mesaj şablonunu gönderir. Avatar, bilgi alanları ve renk V2 Kart içindir.\n\nAvatar: **${status(settings.avatar)}**\nBilgi alanları: **${status(settings.info)}**\nRenk: **#${settings.color.toString(16).padStart(6,"0").toUpperCase()}**\nBilgi alanları üye kimliğini, hesap/katılım tarihini ve üye sayısını gösterir.`));
  body.push(row(button(token,s,"format-text","Normal Metin","message",settings.format==="text"),button(token,s,"format-card","V2 Kart","list",settings.format==="card")));
  body.push(row(button(token,s,"toggle-avatar","Avatar Aç/Kapat","user"),button(token,s,"toggle-info","Bilgi Alanları Aç/Kapat","list"),button(token,s,"color","Renk Düzenle","edit")));
 }else if(s.view==="channels"){
  await guild.channels.fetch();const bot=await guild.members.fetchMe({force:true}),actor=await welcomeManager(guild,s.owner);
  const channels=[...guild.channels.cache.values()].filter((c):c is TextChannel|NewsChannel=>[ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(c.type)&&c.permissionsFor(bot)?.has([P.ViewChannel,P.SendMessages])&&c.permissionsFor(actor)?.has(P.ViewChannel)).sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id));
  const pages=Math.max(1,Math.ceil(channels.length/60));s.page=Math.max(0,Math.min(s.page,pages-1));
  const selected=settings[s.target==="join"?"joinChannel":"leaveChannel"];
  body.push(textDisplay(`### ${s.target==="join"?"Giriş":"Ayrılma"} Kanalı • ${s.page+1}/${pages}\nSeçili: ${selected?`<#${selected}>`:"Yok"}\nHer listede 15, sayfada en fazla 60 kanal. Seçiminiz sayfa değiştirirken korunur.`));
  s.offered=channels.slice(s.page*60,s.page*60+60).map(c=>c.id);
  for(let n=0;n<4;n++){const part=channels.slice(s.page*60+n*15,s.page*60+n*15+15);if(part.length)body.push(row({type:3,custom_id:cid(token,s,`select-${n}`),placeholder:`Kanal seç (${n*15+1}–${n*15+part.length})`,min_values:1,max_values:1,options:part.map(c=>({label:clip(c.name, 100),value:c.id,description:`ID: ${c.id}`,default:c.id===selected}))}));}
  if(!channels.length)body.push(textDisplay("Görüntüleyebildiğiniz ve botun mesaj gönderebildiği uygun kanal yok."));
  body.push(row(button(token,s,"prev","Önceki","list",s.page===0),button(token,s,"next","Sonraki","active",s.page>=pages-1),button(token,s,s.target,"Ayarlara Dön")));
 }else if(s.view==="test"){
  body.push(textDisplay("### Önizleme ve Deneme\nÖnizleme yalnız size görünür. Kanal denemesi seçili gerçek kanala, DM denemesi yalnız size gönderilir; başlıkta Deneme yazar. Sistem kapalıyken de ayarı açmadan denenebilir. Her kişi/sunucu için 15 saniye aralık gerekir. Gerçek olay kayıtlarına karıştırılmaz."));
  body.push(row(...(["join","leave","dm"] as const).map(k=>button(token,s,`preview-${k}`,`${k==="join"?"Giriş":k==="leave"?"Ayrılma":"DM"} Önizle`,"search"))));
  body.push(row(button(token,s,"test-join","Giriş Kanalına Deneme","message"),button(token,s,"test-leave","Ayrılma Kanalına Deneme","channel"),button(token,s,"test-dm","Kendime DM Deneme","user")));
 }else{
  body.push(textDisplay("### Ayarları Sıfırla\nSistem kapanır; kanal seçimleri, şablonlar ve görünüm varsayılana döner. Eski teslimatlar silinmez veya yeniden gönderilmez. Onaylıyor musunuz?"));
  body.push(row(button(token,s,"reset-confirm","Onayla ve Sıfırla","reject",false,4),button(token,s,"main","Vazgeç","list")));
 }
 body.push(row(button(token,s,"main","Ana Sayfa","list",s.view==="main"),button(token,s,"refresh","Yenile","refresh")),textDisplay("-# Sunucuyu Yönet yetkisi gerekir • Oturum 10 dakika • Ayarlar sunucuya özeldir"));
 return payload(body);
}
export async function showWelcomePanel(source:Message|ChatInputCommandInteraction){
 if("user" in source)await source.deferReply({flags:MessageFlags.Ephemeral});
 const send=(p:unknown)=>"user" in source?source.editReply(p as never):source.reply(p as never);
 if(!source.guild){await send(payload([textDisplay("Bu komut yalnızca sunucuda kullanılabilir.")]));return;}
 const owner="user" in source?source.user.id:source.author.id;
 try{
  await welcomeManager(source.guild,owner);
  for(const [id,s]of sessions)if(s.expires<Date.now())sessions.delete(id);if(sessions.size>=500)sessions.delete(sessions.keys().next().value!);
  const token=randomBytes(8).toString("hex"),s:Session={owner,guild:source.guild.id,message:"",revision:0,configRevision:0,expires:Date.now()+600_000,busy:false,view:"main",target:"join",page:0,offered:[]};
  const sent=await send(await render(source.guild,token,s));s.message="user" in source?(await source.fetchReply()).id:(sent as Message).id;sessions.set(token,s);
 }catch(error){await send(payload([textDisplay(safe((error instanceof Error?error.message:"Panel açılamadı.").slice(0,700)))]));}
}
export async function handleWelcomeComponent(i:Interaction){
 if(!i.isButton()&&!i.isStringSelectMenu()&&!i.isModalSubmit())return;
 const [,token,rev,action]=i.customId.split(":"),s=sessions.get(token??"");
 if(!s||!i.guild||s.owner!==i.user.id||s.guild!==i.guildId||s.message!==i.message?.id||s.revision!==Number(rev)||s.expires<Date.now()||s.busy){await i.reply({...payload([textDisplay("Bu panel size ait değil, eski veya işlem sürüyor. Karşılama komutunu yeniden açın.")]),flags:componentsV2Flags|MessageFlags.Ephemeral} as never);return;}
 const previous={...s,offered:[...s.offered]};
 s.busy=true;
 try{
  const modal=i.isButton()&&(action?.startsWith("template-")||action==="color");
  if(!modal)await i.deferUpdate();
  const actor=await welcomeManager(i.guild,s.owner),settings=getWelcomeSettings(i.guild.id);
  if(action!=="refresh"&&settings.revision!==s.configRevision)throw Error("Ayarlar başka panelden değişti. Önce Yenile kullanın.");
  const save=async(patch:Partial<WelcomeConfig>)=>{
   const next={...settings,...patch};
   if(next.enabled){if(next.joinEnabled&&next.joinChannel)await welcomeChannel(i.guild!,next.joinChannel,s.owner);if(next.leaveEnabled&&next.leaveChannel)await welcomeChannel(i.guild!,next.leaveChannel,s.owner);}
   return saveWelcomeSettings(i.guild!.id,patch,s.configRevision);
  };
  if(modal){
   if(action==="color")await i.showModal({custom_id:cid(token!,s,"save-color"),title:"Kart Rengi",components:[row({type:4,custom_id:"value",label:"HEX renk (örnek: #5865F2)",style:1,value:`#${settings.color.toString(16).padStart(6,"0")}`,required:true,max_length:7})]} as never);
   else{const kind=action!.slice(9) as WelcomeKind;if(!["join","leave","dm"].includes(kind))throw Error("Geçersiz mesaj türü.");await i.showModal({custom_id:cid(token!,s,`save-template-${kind}`),title:"Karşılama Mesajı",components:[row({type:4,custom_id:"value",label:"Mesaj (değişkenler ayar ekranında)",style:2,required:true,value:settings[kind==="join"?"joinTemplate":kind==="leave"?"leaveTemplate":"dmTemplate"],max_length:1200})]} as never);}return;
  }
  if(i.isStringSelectMenu()&&action?.startsWith("select-")){
   const channel=i.values[0]??"";if(!s.offered.includes(channel))throw Error("Kanal listesi değişti; yenileyin.");await welcomeChannel(i.guild,channel,s.owner);await save({[s.target==="join"?"joinChannel":"leaveChannel"]:channel});
  }else if(i.isModalSubmit()){
   const value=i.fields.getTextInputValue("value").trim();
   if(action==="save-color"){if(!/^#?[0-9a-f]{6}$/i.test(value))throw Error("6 haneli HEX renk girin.");await save({color:parseInt(value.replace(/^#/,""),16)});}
   else if(action?.startsWith("save-template-")){const kind=action.slice(14);if(!["join","leave","dm"].includes(kind))throw Error("Geçersiz şablon.");await save({[kind==="join"?"joinTemplate":kind==="leave"?"leaveTemplate":"dmTemplate"]:value});}
   else throw Error("Geçersiz form.");
  }else if(i.isButton()){
   if(["main","join","leave","dm","appearance","test","reset"].includes(action??"")){s.view=action as View;s.page=0;}
   else if(action==="prev")s.page--;
   else if(action==="next")s.page++;
   else if(action==="channel-join"||action==="channel-leave"){s.target=action==="channel-join"?"join":"leave";s.view="channels";s.page=0;}
   else if(action==="format-text"||action==="format-card"){await save({format:action==="format-text"?"text":"card"});}
   else if(action?.startsWith("toggle-")){const field=action.slice(7);if(!["enabled","joinEnabled","leaveEnabled","dmEnabled","includeBots","mention","avatar","info"].includes(field))throw Error("Geçersiz ayar.");const key=field as "enabled";await save({[key]:!settings[key]});}
   else if(action==="reset-confirm"){if(s.view!=="reset")throw Error("Önce sıfırlama onayını açın.");saveWelcomeSettings(i.guild.id,{...defaultWelcome},s.configRevision);s.view="main";}
   else if(action?.startsWith("preview-")||action?.startsWith("test-")){
    const preview=action.startsWith("preview-"),kind=action.slice(preview?8:5) as WelcomeKind;if(!["join","leave","dm"].includes(kind))throw Error("Geçersiz tür.");
    if(preview){const card=renderWelcomeCard(settings,actor,kind,true);await i.followUp({...card,flags:card.flags|MessageFlags.Ephemeral} as never);}
    else{const result=await testWelcome(i.guild,s.owner,kind);await i.followUp({...payload([textDisplay(`Deneme sonucu: ${safe(clip(result.message, 700))}`)]),flags:componentsV2Flags|MessageFlags.Ephemeral} as never);}
   }else if(action!=="refresh")throw Error("Geçersiz işlem.");
  }else throw Error("Geçersiz seçim.");
  s.revision++;await i.editReply(await render(i.guild,token!,s) as never);
 }catch(error){
  Object.assign(s,previous,{busy:true});
  const message=error instanceof Error?error.message:"İşlem tamamlanamadı.";
  const p=payload([textDisplay(safe(clip(message, 700))),row(button(token!,s,"refresh","Yenile","refresh"))]);
  if(i.deferred||i.replied)await i.editReply(p as never);else if(i.isButton())await i.update(p as never);else await i.reply({...p,flags:componentsV2Flags|MessageFlags.Ephemeral} as never);
 }finally{s.busy=false;}
}
