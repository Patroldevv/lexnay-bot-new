import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type Message } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { showTimedRolePanel } from "../../utils/timedRolePanel.js";
import { giveTimedRole,updateTimedRole,endTimedRole,maxTimedRoleDuration } from "../../utils/timedRoleService.js";
import { parseModerationDuration } from "../../utils/moderationActions.js";
import { componentsV2Flags,infoPanel } from "../../utils/componentsV2.js";
import { emojiler,emojiMention } from "../../emojiler.js";
const cleanId=(s:string)=>s.replace(/[<@&!>]/g,"");
async function run(source: Message|ChatInputCommandInteraction,action:string,user:string,role:string,duration:string,reason:string) {
 if("user" in source) await source.deferReply({flags:MessageFlags.Ephemeral});
 let message="";
 try {
  if(!source.guild) throw Error("Bu komut yalnızca sunucuda kullanılabilir.");
  if(!/^\d{17,20}$/.test(user)||!/^\d{17,20}$/.test(role)) throw Error("Geçerli kullanıcı ve rol seçin veya ID girin.");
  const actor="user" in source?source.user.id:source.author.id;
  if(action==="sonlandir") await endTimedRole(source.guild,actor,user,role);
  else {
   const ms=parseModerationDuration(duration,maxTimedRoleDuration);if(!ms) throw Error("Süre 1 saniye–365 gün arasında olmalı. Örnek: 2 gün 5 saat.");
   if(action==="guncelle") await updateTimedRole(source.guild,actor,user,role,ms);
   else await giveTimedRole(source.guild,actor,user,role,ms,reason||"Sebep belirtilmedi");
  }
  message=action==="sonlandir"?"Rol geri alındı ve kayıt kapatıldı.":action==="guncelle"?"Süre şu andan itibaren güncellendi.":"Rol verildi; kalıcı süre takibi başladı.";
 } catch(error) {message=error instanceof Error?error.message:"İşlem tamamlanamadı.";}
 const p={flags:componentsV2Flags,components:infoPanel(`${emojiMention(emojiler.common.list)} Süreli Rol`,[message]),allowedMentions:{parse:[]}};
 if("user" in source) await source.editReply(p as never);else await source.reply(p as never);
}
const data=new SlashCommandBuilder().setName("sureli-rol").setDescription("Süreli rol verme ve süre takibi.").setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles);
data.addSubcommand(s=>s.setName("panel").setDescription("Süreli rol panelini açar.").addUserOption(o=>o.setName("kullanici").setDescription("Rol verilecek hedef üye")));
for(const name of ["ver","guncelle","sonlandir"]) data.addSubcommand(s=>{
 s.setName(name).setDescription(name==="ver"?"Rolü süreli verir.":name==="guncelle"?"Süreyi şu andan itibaren günceller.":"Rolü geri alır ve kaydı kapatır.").addUserOption(o=>o.setName("kullanici").setDescription("Hedef üye").setRequired(true)).addRoleOption(o=>o.setName("rol").setDescription("İşlem yapılacak rol").setRequired(true));
 if(name!=="sonlandir") s.addStringOption(o=>o.setName("sure").setDescription("Örnek: 2 gün 5 saat").setRequired(true));
 if(name==="ver") s.addStringOption(o=>o.setName("sebep").setDescription("İşlem sebebi").setMaxLength(512));return s;
});
const command:LexnayCommand={slash:{data:data.toJSON(),async execute(i){const action=i.options.getSubcommand();if(action==="panel") await showTimedRolePanel(i,i.options.getUser("kullanici")?.id);else await run(i,action,i.options.getUser("kullanici",true).id,i.options.getRole("rol",true).id,i.options.getString("sure")??"",i.options.getString("sebep")??"");}},prefix:{names:["sureli-rol","süreli-rol","surelirol"],usage:"sureli-rol @üye veya sureli-rol [ver/guncelle/sonlandir] @üye @rol [süre]",async execute(m,args){
 if(!args.length||args[0]==="panel"||args[0]==="liste") {await showTimedRolePanel(m,cleanId(args[1]??""));return;}
 if(/^<@!?\d{17,20}>$/.test(args[0]??"") || /^\d{17,20}$/.test(args[0]??"")) {await showTimedRolePanel(m,cleanId(args[0]!));return;}
 const action=args[0];if(!["ver","guncelle","sonlandir"].includes(action??"")){await showTimedRolePanel(m);return;}
 await run(m,action!,cleanId(args[1]??""),cleanId(args[2]??""),args.slice(3).join(" "),"");
}}};
export default command;
