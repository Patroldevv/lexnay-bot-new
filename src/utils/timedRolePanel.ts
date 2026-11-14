import { clip } from "./text.js";
import { randomBytes } from "node:crypto";
import { MessageFlags, escapeMarkdown, type Message, type ChatInputCommandInteraction, type Interaction, type Guild } from "discord.js";
import { container, textDisplay, componentsV2Flags } from "./componentsV2.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { giveTimedRole, updateTimedRole, endTimedRole, listTimedRoles, timedRoleManager, manageableTimedRole, maxTimedRoleDuration } from "./timedRoleService.js";
import { prefixUsage } from "./commandUsage.js";
import { parseModerationDuration } from "./moderationActions.js";
interface Session { owner: string; guild: string; message: string; revision: number; expires: number; busy: boolean; view: "main" | "roles" | "list"; page: number; user: string; role: string; duration: number; selected: string; offered: string[]; records: { user: string; role: string; version: string }[]; notice: string }
const sessions = new Map<string,Session>();
const prefix = "lexnay-timed-role:";
export const isTimedRoleComponent = (id: string) => id.startsWith(prefix);
const row = (...components: Record<string,unknown>[]) => ({ type:1,components });
const payload = (body: Record<string,unknown>[]) => ({ flags:componentsV2Flags,allowedMentions:{parse:[]},components:[container(...body)] });
const clean = (s: string) => escapeMarkdown(s).replace(/@/g,"@\u200b");
const id = (token: string,s: Session,a: string) => `${prefix}${token}:${s.revision}:${a}`;
function button(token: string,s: Session,a: string,label: string,icon: keyof typeof emojiler.common = "list",disabled = false) { return {type:2,style:2,custom_id:id(token,s,a),label,emoji:emojiObject(emojiler.common[icon]),disabled}; }
async function render(guild: Guild,token: string,s: Session) {
 const body: Record<string,unknown>[] = [textDisplay(`## ${emojiMention(emojiler.common.list)} Süreli Rol`),textDisplay(`Kullanıcı: ${s.user ? `<@${s.user}>` : "Seçilmedi"}\nRol: ${s.role ? `<@&${s.role}>` : "Seçilmedi"}\nSüre: ${s.duration ? `${s.duration/1000} saniye` : "Seçilmedi"}\n${s.notice ? `\n${clean(s.notice)}` : ""}`)];
 if(s.view === "roles") {
  const actor = await timedRoleManager(guild,s.owner),bot = await guild.members.fetchMe({ force: true });
  await guild.roles.fetch();
  const roles = [...guild.roles.cache.values()].filter(r=>manageableTimedRole(guild,actor,bot,r)).sort((a,b)=>b.position-a.position || a.id.localeCompare(b.id));
  const pages = Math.max(1,Math.ceil(roles.length/60));s.page=Math.max(0,Math.min(s.page,pages-1));
  s.offered=roles.slice(s.page*60,s.page*60+60).map(r=>r.id);
  body.push(textDisplay(`Rol seçimi • Sayfa ${s.page+1}/${pages}\nHer listede en fazla 15 rol bulunur. Seçiminiz sayfa değiştirirken korunur.`));
  for(let i=0;i<4;i++) { const chunk=roles.slice(s.page*60+i*15,s.page*60+i*15+15);if(chunk.length) body.push(row({type:3,custom_id:id(token,s,`role-${i}`),placeholder:`Rol seç (${i*15+1}–${i*15+chunk.length})`,min_values:1,max_values:1,options:chunk.map(r=>({label:clip(r.name, 100),value:r.id,description:`ID: ${r.id}`,default:r.id===s.role}))})); }
  if(!roles.length) body.push(textDisplay("Yönetebileceğiniz rol bulunamadı."));
  body.push(row(button(token,s,"prev","Önceki","list",s.page===0),button(token,s,"next","Sonraki","list",s.page>=pages-1),button(token,s,"main","Geri")));
 } else if(s.view === "list") {
  const records=listTimedRoles(guild.id),pages=Math.max(1,Math.ceil(records.length/10));s.page=Math.max(0,Math.min(s.page,pages-1));
  const page=records.slice(s.page*10,s.page*10+10);s.records=page.map(r=>({user:r.user_id,role:r.role_id,version:r.version}));
  if(!page.some(r=>`${r.user_id}/${r.role_id}/${r.version}`===s.selected)) s.selected="";
  body.push(textDisplay(`### Aktif kayıtlar (${records.length}) • ${s.page+1}/${pages}\n${page.map((r,i)=>`${i+1}. <@${r.user_id}> → <@&${r.role_id}> • <t:${Math.floor(r.expires_at/1000)}:R>\nDurum: ${r.state}${r.issue ? ` • ${clean(clip(r.issue, 120))}` : ""}`).join("\n") || "Kayıt bulunmuyor."}`));
  if(page.length) body.push(row({type:3,custom_id:id(token,s,"record"),placeholder:"İşlem yapılacak kaydı seç",options:page.map((r,i)=>({label:clip(`${guild.members.cache.get(r.user_id)?.user.username ?? r.user_id} • ${guild.roles.cache.get(r.role_id)?.name ?? r.role_id}`,100),value:String(i),default:`${r.user_id}/${r.role_id}/${r.version}`===s.selected}))}));
  body.push(row(button(token,s,"update","Süreyi Güncelle","edit",!s.selected),button(token,s,"end","Erken Sonlandır","reject",!s.selected)));
  body.push(row(button(token,s,"prev","Önceki","list",s.page===0),button(token,s,"next","Sonraki","list",s.page>=pages-1),button(token,s,"refresh","Yenile","refresh"),button(token,s,"main","Geri")));
 } else {
  body.push(textDisplay("Hedef kullanıcı için komutu etiket veya ID ile açın; sonra rol ve süre seçip Rolü Ver butonuna basın. Süre 1 saniye–365 gün arasındadır. Süre bitince rol kaldırılır; başka sistemin de kullandığı rolü seçerken bunu dikkate alın. Üyede zaten bulunan roller süreli kayda alınmaz. Kontrol aralığı 30 saniyedir."));
  if(!s.user) body.push(textDisplay(`Hedef belirlemek için: \`${prefixUsage("sureli-rol")} @kullanıcı\` veya \`${prefixUsage("sureli-rol")} kullanıcı-ID\``));
  body.push(row(button(token,s,"roles","Rol Seç"),button(token,s,"duration","Süre Belirle","edit"),button(token,s,"give","Rolü Ver","approve",!s.user||!s.role||!s.duration)));
  body.push(row(button(token,s,"list","Aktif Kayıtlar"),button(token,s,"refresh","Yenile","refresh")));
 }
 return payload(body);
}
export async function showTimedRolePanel(source: Message | ChatInputCommandInteraction, targetId = "") {
 if("user" in source) await source.deferReply({flags:MessageFlags.Ephemeral});
 const send = (p: unknown) => "user" in source ? source.editReply(p as never) : source.reply(p as never);
 if(!source.guild) { await send(payload([textDisplay("Bu komut yalnızca sunucuda kullanılabilir.")]));return; }
 const owner="user" in source ? source.user.id : source.author.id;
 try {
  await timedRoleManager(source.guild,owner);
  if(targetId) {
   if(!/^\d{17,20}$/.test(targetId)) throw Error("Geçerli bir kullanıcı etiketi veya ID girin.");
   const member = await source.guild.members.fetch({user:targetId,force:true}).catch(error=>{if(Number(error?.code)===10007) return null;throw error;});
   if(!member) throw Error("Hedef üye sunucuda bulunamadı.");
  }
  for(const [key,s] of sessions) if(s.expires<Date.now()) sessions.delete(key);
  if(sessions.size>=500) sessions.delete(sessions.keys().next().value!);
  const token=randomBytes(8).toString("hex"),s:Session={owner,guild:source.guild.id,message:"",revision:0,expires:Date.now()+600_000,busy:false,view:"main",page:0,user:targetId,role:"",duration:0,selected:"",offered:[],records:[],notice:""};
  const sent=await send(await render(source.guild,token,s));s.message="user" in source ? (await source.fetchReply()).id : (sent as Message).id;sessions.set(token,s);
 } catch(error) { await send(payload([textDisplay(clean(error instanceof Error ? error.message : "Panel açılamadı."))])); }
}
export async function handleTimedRoleComponent(i: Interaction) {
 if(!i.isButton()&&!i.isStringSelectMenu()&&!i.isModalSubmit()) return;
 const [,token,revision,action]=i.customId.split(":"),s=sessions.get(token??"");
 if(!s||s.owner!==i.user.id||s.guild!==i.guildId||s.message!==i.message?.id||s.revision!==Number(revision)||s.busy||s.expires<Date.now()||!i.guild) {
  await i.reply({...payload([textDisplay("Bu panel eski, size ait değil veya işlem sürüyor. Komutu yeniden açın.")]),flags:componentsV2Flags|MessageFlags.Ephemeral} as never);return;
 }
 s.busy=true;
 try {
  const modal=i.isButton()&&(action==="duration"||action==="update");
  if(!modal) await i.deferUpdate();
  await timedRoleManager(i.guild,s.owner);
  if(modal) {
   if(action==="update"&&!s.selected) throw Error("Önce kayıt seçin.");
   await i.showModal({custom_id:id(token!,s,action==="update"?"save-update":"save-duration"),title:action==="update"?"Süreyi Şu Andan İtibaren Güncelle":"Süre Belirle",components:[row({type:4,custom_id:"duration",label:"Süre (örnek: 2 gün 5 saat)",style:1,required:true,max_length:100})]} as never);return;
  }
  s.notice="";
  if(i.isStringSelectMenu()&&action?.startsWith("role-")) { const role=i.values[0]??"";if(!s.offered.includes(role)) throw Error("Rol listesi değişti; yenileyin.");s.role=role; }
  else if(i.isStringSelectMenu()&&action==="record") {const record=s.records[Number(i.values[0])];if(!record) throw Error("Geçersiz kayıt.");s.selected=`${record.user}/${record.role}/${record.version}`;}
  else if(i.isModalSubmit()&&(action==="save-duration"||action==="save-update")) {
   const ms=parseModerationDuration(i.fields.getTextInputValue("duration"),maxTimedRoleDuration);if(!ms) throw Error("Geçerli süre girin: 1 saniye–365 gün.");
   if(action==="save-duration") s.duration=ms;
   else { const [user,role,version]=s.selected.split("/");if(!user||!role) throw Error("Önce kayıt seçin.");await updateTimedRole(i.guild,s.owner,user,role,ms,version);s.notice="Süre şu andan itibaren güncellendi."; }
  } else if(i.isButton()) {
   if(action==="roles"||action==="list"||action==="main") {s.view=action==="roles"?"roles":action==="list"?"list":"main";s.page=0;}
   else if(action==="next") s.page++;
   else if(action==="prev") s.page--;
   else if(action==="give") { await giveTimedRole(i.guild,s.owner,s.user,s.role,s.duration);s.notice="Rol verildi; süre takibi başladı."; }
   else if(action==="end") {const [user,role,version]=s.selected.split("/");if(!user||!role) throw Error("Önce kayıt seçin.");await endTimedRole(i.guild,s.owner,user,role,version);s.notice="Süreli rol sonlandırıldı.";s.selected="";}
   else if(action!=="refresh") throw Error("Geçersiz işlem.");
  } else throw Error("Geçersiz seçim.");
  s.revision++;await i.editReply(await render(i.guild,token!,s) as never);
 } catch(error) {
  s.notice=error instanceof Error?error.message:"İşlem tamamlanamadı.";
  const p=payload([textDisplay(clean(s.notice)),row(button(token!,s,"refresh","Yenile","refresh"))]);
  if(i.deferred||i.replied) await i.editReply(p as never); else if(i.isButton()) await i.update(p as never); else await i.reply({...p,flags:componentsV2Flags|MessageFlags.Ephemeral} as never);
 } finally {s.busy=false;}
}
