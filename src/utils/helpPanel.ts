import { clip } from "./text.js";
import { randomBytes } from "node:crypto";
import { MessageFlags, escapeMarkdown, version, type Message, type ChatInputCommandInteraction, type ButtonInteraction, type StringSelectMenuInteraction, type Interaction } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { inviteUrl } from "./invite.js";
import { config } from "../config.js";
import { componentsV2Flags, container, textDisplay, section, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention, emojiObject, type LexnayEmoji } from "../emojiler.js";
import { categoryIcon, commandHelpLines, helpCatalog, helpGuides, searchHelp, type HelpEntry } from "./helpCatalog.js";

type View = "home"|"category"|"system"|"detail"|"search"|"info";
interface Session { private:boolean; owner:string; guild:string|null; message:string; revision:number; expires:number; busy:boolean; view:View; key:string; page:number; query:string }
const sessions=new Map<string,Session>();
const prefix="lexnay-help:";
export const isHelpComponent=(id:string)=>id.startsWith(prefix);
const safe=(text:string)=>escapeMarkdown(text).replace(/@/g,"@\u200b");
const row=(...components:Record<string,unknown>[])=>({type:1,components});
const divider=()=>({type:14,divider:true,spacing:1});
const cid=(token:string,s:Session,action:string)=>`${prefix}${token}:${s.revision}:${action}`;
function button(token:string,s:Session,action:string,label:string,icon:LexnayEmoji,disabled=false) {return {type:2,style:2,custom_id:cid(token,s,action),label,emoji:emojiObject(icon),disabled};}
function select(token:string,s:Session,action:string,placeholder:string,options:Record<string,unknown>[]) {return row({type:3,custom_id:cid(token,s,action),placeholder,min_values:1,max_values:1,options});}
export function safeHelpUrl(value:string):string|null {try{const u=new URL(value);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password&&u.href.length<=512?u.href:null;}catch{return null;}}
function links() {
 const buttons:Record<string,unknown>[]=[{type:2,style:5,label:"Botu Davet Et",emoji:emojiObject(emojiler.bot.icon),url:inviteUrl()}];
 const support=safeHelpUrl(config.links.supportServerUrl),vote=safeHelpUrl(config.links.voteUrl);
 if(support)buttons.push({type:2,style:5,label:"Destek Sunucusu",emoji:emojiObject(emojiler.common.message),url:support});
 if(vote)buttons.push({type:2,style:5,label:"Oy Ver",emoji:emojiObject(emojiler.common.active),url:vote});
 return row(...buttons);
}
// Budget after escaping, below the total V2 message limit including navigation.
export function helpTextPages(lines:string[]):string[] {
 const pages:string[]=[];let current="";
 for(const line of lines){const escaped=safe(line);for(let at=0;at<Math.max(1,escaped.length);at+=900){const part=escaped.slice(at,at+900)||" ";if(current.length+part.length+2>2400){pages.push(current);current="";}current+=(current?"\n\n":"")+part;}}
 if(current)pages.push(current);return pages.length?pages:["İçerik bulunamadı."];
}
function paged<T>(items:T[],s:Session,size=8) {const pages=Math.max(1,Math.ceil(items.length/size));s.page=Math.max(0,Math.min(s.page,pages-1));return {items:items.slice(s.page*size,s.page*size+size),pages};}
function listBody(entries:HelpEntry[],token:string,s:Session,title:string,empty:string) {
 const page=paged(entries,s);
 const body=[textDisplay(`### ${title}\n${entries.length} komut • Sayfa ${s.page+1}/${page.pages}`),textDisplay(page.items.map(e=>`**${safe(e.name)}**\n${safe(clip(e.description, 160))}`).join("\n\n")||empty)];
 if(page.items.length)body.push(select(token,s,"command","Komut detayını seç",page.items.map(e=>({label:clip(e.name, 100),value:e.name,description:clip(e.description, 100),emoji:emojiObject(categoryIcon(e.category))}))));
 return {body,pages:page.pages};
}
export function renderHelpPanel(client:LexnayClient,token:string,s:Session) {
 const entries=helpCatalog(client,s.private?s.owner:""),guides=helpGuides(entries),categories=[...new Set(entries.map(e=>e.category))];
 const content:Record<string,unknown>[]=[];let pages=1;
 const title=textDisplay(`## ${emojiMention(emojiler.navigation.help)} ${safe(config.botName)} Yardım`);
 const avatar=client.user?.displayAvatarURL({size:128});
 content.push(avatar?section(thumbnail(avatar,"Bot avatarı"),title):title);
 if(s.view==="home") {
  const catPage=paged(categories,s,10);pages=catPage.pages;
  content.push(textDisplay(`**${entries.length} komut • ${categories.length} kategori • ${guides.length} sistem rehberi**\nPrefix: \`${safe(config.prefix)}\` • Slash: \`/yardım\`\nKategoriyle komutları inceleyin; sistem rehberinden kurulum adımlarına ulaşın. Belirli bir komutu bulmak için **Komut Ara** kullanın.`),divider(),textDisplay(`### ${emojiMention(emojiler.common.list)} Kategoriler\n${catPage.items.map(c=>`${emojiMention(categoryIcon(c))} ${safe(clip(c, 40))} **(${entries.filter(e=>e.category===c).length})**`).join("\n")||"Henüz komut yüklenmedi."}`));
  if(catPage.items.length)content.push(select(token,s,"category","Kategori seç",catPage.items.map(c=>({label:clip(c, 100),value:c,emoji:emojiObject(categoryIcon(c)),description:`${entries.filter(e=>e.category===c).length} komut`}))));
  content.push(divider(),textDisplay(`### ${emojiMention(emojiler.protection.system)} Sistem Rehberleri\n${guides.map(g=>`${emojiMention(categoryIcon(entries.find(e=>g.commands.includes(e.name))?.category??""))} ${g.title}`).join("\n")||"Kurulu sistem rehberi bulunmuyor."}`));
  if(guides.length)content.push(select(token,s,"system","Sistem rehberi seç",guides.map(g=>({label:g.title,value:g.id,emoji:emojiObject(categoryIcon(entries.find(e=>g.commands.includes(e.name))?.category??""))}))));
  content.push(select(token,s,"info","Bot bilgileri",[{label:"Bot Özeti",value:"summary",emoji:emojiObject(emojiler.bot.icon)},{label:"Kullanım ve Yetkiler",value:"usage",emoji:emojiObject(emojiler.common.user)}]));
 } else if(s.view==="category"||s.view==="search") {
  const result=s.view==="search"?searchHelp(entries,s.query):entries.filter(e=>e.category===s.key);
  const listing=listBody(result,token,s,s.view==="search"?`Arama: ${safe(clip(s.query, 80))}`:safe(s.key),"Sonuç bulunamadı. Komut adını veya takma adını deneyin.");content.push(...listing.body);pages=listing.pages;
 } else if(s.view==="system") {
  const guide=guides.find(g=>g.id===s.key);
  if(!guide)content.push(textDisplay("Bu sistem artık katalogda bulunmuyor. Ana sayfayı açın."));
  else {
   const text=helpTextPages([...guide.steps.map((line,i)=>`${i+1}. ${line}`),`Örnek: ${config.prefix}${guide.example}`,`Yetki notu: ${guide.permission}`]);const page=paged(text,s,1);pages=page.pages;
   content.push(textDisplay(`### ${safe(guide.title)}\nSayfa ${s.page+1}/${pages}`),textDisplay(page.items[0]!));
   const commands=entries.filter(e=>guide.commands.includes(e.name));if(commands.length)content.push(select(token,s,"command","İlgili komutun detayını aç",commands.map(e=>({label:e.name,value:e.name,description:clip(e.description, 100)}))));
  }
 } else if(s.view==="detail") {
  const entry=entries.find(e=>e.name===s.key);
  if(!entry)content.push(textDisplay("Komut görünür katalogda bulunamadı. Ana sayfayı açın."));
  else {const related=guides.filter(g=>g.commands.includes(entry.name));const lines=commandHelpLines(entry);for(const guide of related)lines.push(`Rehber başlangıcı (${guide.title}): ${config.prefix}${guide.example}`);const chunks=helpTextPages(lines),page=paged(chunks,s,1);pages=page.pages;content.push(textDisplay(`### ${safe(entry.name)}\n${safe(entry.category)} • Sayfa ${s.page+1}/${pages}`),textDisplay(page.items[0]!));if(related.length)content.push(select(token,s,"system","İlgili sistem rehberi",related.map(g=>({label:g.title,value:g.id}))));}
 } else {
  if(s.key==="usage")content.push(textDisplay(`### Kullanım ve Yetkiler\n\`${safe(config.prefix)}yardım komut-adı\` veya \`/yardım arama:komut-adı\` ile arayın.\n\nDetaylardaki <alan> zorunlu, [alan] isteğe bağlıdır. Prefix ve slash sözdizimi farklı olabilir; ikisini ayrı inceleyin.\n\nBir komutun yardımda görünmesi onu çalıştırma yetkisi vermez. Sunucu izinleri, yetkili rolleri, bot izinleri ve rol hiyerarşisi işlem sırasında denetlenir. Bot sahibi komutları yalnız sahiplerine görünür.\n\nDestek bağlantısı yapılandırılmışsa panelin altında bulunur.`));
  else {const guilds=[...client.guilds.cache.values()],ping=client.ws.ping;content.push(textDisplay(`### Bot Özeti\nBot: **${safe(client.user?.tag??config.botName)}**\nKomut: **${entries.length}** • Rehber: **${guides.length}**\nPrefix: \`${safe(config.prefix)}\`\nGecikme: **${ping>=0?`${Math.round(ping)} ms`:"Ölçülüyor"}**\nÇalışma süresi: **${Math.floor(process.uptime()/3600)} saat ${Math.floor(process.uptime()/60)%60} dakika**\n\n**Bu süreç/shard:** ${guilds.length} sunucu, ${guilds.reduce((n,g)=>n+g.memberCount,0).toLocaleString("tr-TR")} üye\nDiscord.js: ${version}\n\nGörünen sayılar yüklenen komutları ve bu sürecin önbelleğini temel alır.`));}
 }
 content.push(divider(),row(button(token,s,"home","Ana Sayfa",emojiler.common.list,s.view==="home"&&s.page===0),button(token,s,"search","Komut Ara",emojiler.common.search),button(token,s,"refresh","Yenile",emojiler.common.refresh),button(token,s,"close","Kapat",emojiler.common.reject)));
 if(pages>1)content.push(row(button(token,s,"prev","Önceki",emojiler.common.list,s.page===0),button(token,s,"next","Sonraki",emojiler.common.active,s.page>=pages-1)));
 content.push(links(),textDisplay("-# Bu panel komutu açan kişiye aittir • Oturum 10 dakika • Komutlar işlem anında kendi yetki kontrollerini yapar."));
 return {components:[container(...content)],flags:componentsV2Flags,allowedMentions:{parse:[]}};
}
export type HelpSource=Message|ChatInputCommandInteraction|ButtonInteraction|StringSelectMenuInteraction;
export async function showHelpPanel(source:HelpSource,client:LexnayClient,query="") {
 const interactive="user" in source;
 if(interactive&&!source.deferred&&!source.replied)await source.deferReply({flags:MessageFlags.Ephemeral});
 for(const [key,s] of sessions)if(s.expires<Date.now())sessions.delete(key);
 if(sessions.size>=500)sessions.delete(sessions.keys().next().value!);
 const owner=interactive?source.user.id:source.author.id;
 const token=randomBytes(8).toString("hex"),s:Session={private:interactive?source.ephemeral===true:source.guildId===null,owner,guild:source.guildId,message:"",revision:0,expires:Date.now()+600_000,busy:false,view:query.trim()?"search":"home",key:"",page:0,query:clip(query.trim(), 100)};
 if(s.query){const results=searchHelp(helpCatalog(client,s.private?owner:""),s.query);if(results.length===1){s.view="detail";s.key=results[0]!.name;}}
 const p=renderHelpPanel(client,token,s),sent=interactive?await source.editReply(p as never):await source.reply(p as never);
 s.message=interactive?(await source.fetchReply()).id:(sent as Message).id;sessions.set(token,s);
}
export async function handleHelpComponent(i:Interaction,client:LexnayClient) {
 if(!i.isButton()&&!i.isStringSelectMenu()&&!i.isModalSubmit())return;
 const [,token,rev,action]=i.customId.split(":"),s=sessions.get(token??"");
 const reject=()=>i.reply({components:[container(textDisplay("Bu yardım paneli size ait değil, süresi dolmuş veya güncelliğini yitirmiş. Yardım komutunu yeniden açın."))],flags:componentsV2Flags|MessageFlags.Ephemeral,allowedMentions:{parse:[]}} as never);
 if(!s||s.owner!==i.user.id||s.guild!==i.guildId||s.message!==i.message?.id||s.revision!==Number(rev)||s.busy||s.expires<Date.now()){await reject();return;}
 const previous={...s};
 s.busy=true;
 try {
  if(i.isButton()&&action==="search") {await i.showModal({custom_id:cid(token!,s,"search-submit"),title:"Komut Ara",components:[row({type:4,custom_id:"query",label:"Komut adı, takma ad veya anahtar kelime",style:1,required:true,max_length:100,...(s.query?{value:s.query}:{})})]} as never);return;}
  await i.deferUpdate();
  const entries=helpCatalog(client,s.private?s.owner:"");
  if(i.isButton()) {
   if(action==="close"){await i.editReply({components:[container(textDisplay("Yardım paneli kapatıldı. Yeniden açmak için yardım komutunu kullanın."))],flags:componentsV2Flags,allowedMentions:{parse:[]}} as never);sessions.delete(token!);return;}
   if(action==="home"){s.view="home";s.page=0;}
   else if(action==="prev")s.page--;
   else if(action==="next")s.page++;
   else if(action!=="refresh")throw Error("Geçersiz yardım işlemi.");
  } else if(i.isStringSelectMenu()) {
   const value=i.values[0]??"";
   if(action==="category"&&entries.some(e=>e.category===value)){s.view="category";s.key=value;}
   else if(action==="command"&&entries.some(e=>e.name===value)){s.view="detail";s.key=value;}
   else if(action==="system"&&helpGuides(entries).some(g=>g.id===value)){s.view="system";s.key=value;}
   else if(action==="info"&&["summary","usage"].includes(value)){s.view="info";s.key=value;}
   else throw Error("Bu seçim artık katalogda bulunmuyor. Yardım komutunu yeniden açın.");s.page=0;
  } else if(action==="search-submit") {s.query=clip(i.fields.getTextInputValue("query").trim(), 100);s.view="search";s.page=0;const results=searchHelp(entries,s.query);if(results.length===1){s.view="detail";s.key=results[0]!.name;}}
  else throw Error("Geçersiz yardım formu.");
  s.revision++;await i.editReply(renderHelpPanel(client,token!,s) as never);
 } catch(error) {
  Object.assign(s,previous,{busy:true});
  const message=error instanceof Error?error.message:"Yardım paneli güncellenemedi.";
  const errorPayload={components:[container(textDisplay(helpTextPages([message])[0]!))],flags:componentsV2Flags|MessageFlags.Ephemeral,allowedMentions:{parse:[]}};
  if(i.deferred||i.replied)await i.followUp(errorPayload as never);else await i.reply(errorPayload as never);
 } finally{s.busy=false;}
}
