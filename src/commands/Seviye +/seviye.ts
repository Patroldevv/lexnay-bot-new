import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { showLevelRank, showLevelSettings, confirmLevelAdjustment, levelPayload } from "../../utils/levelPanel.js";
import { prefixUsage } from "../../utils/commandUsage.js";
const data = new SlashCommandBuilder().setName("seviye").setDescription("Seviye sistemini yönetir.").setDMPermission(false)
  .addSubcommand(s => s.setName("panel").setDescription("Seviye yönetim panelini açar."))
  .addSubcommand(s => s.setName("kart").setDescription("Üyenin V2 rank kartını gösterir.").addUserOption(o => o.setName("üye").setDescription("Profil sahibi")));
for (const action of ["xp-ver", "xp-al", "sıfırla"]) data.addSubcommand(s => { s.setName(action).setDescription(action === "sıfırla" ? "Üyenin XP profilini onayla sıfırlar." : "Üyenin XP miktarını onayla değiştirir.").addUserOption(o => o.setName("üye").setDescription("Hedef üye").setRequired(true)); if (action !== "sıfırla") s.addIntegerOption(o => o.setName("miktar").setDescription("XP miktarı").setMinValue(1).setMaxValue(1000000).setRequired(true)); return s.addStringOption(o => o.setName("sebep").setDescription("İşlem sebebi").setMaxLength(300)); });
const command: LexnayCommand = {
  slash: { data: data.toJSON(), async execute(i) { const action = i.options.getSubcommand(); if (action === "panel") await showLevelSettings(i); else if (action === "kart") await showLevelRank(i, i.options.getUser("üye")?.id); else await confirmLevelAdjustment(i, i.options.getUser("üye", true).id, action, i.options.getInteger("miktar") ?? 0, i.options.getString("sebep") ?? "Yetkili işlemi"); } },
  prefix: { names: ["seviye", "seviye-ayar", "level"], usage: `${prefixUsage("seviye")} [@üye | ID | panel | kart [@üye] | xp-ver/xp-al @üye miktar [sebep] | sıfırla @üye]`, async execute(m, args) {
    const action = args[0]?.toLocaleLowerCase("tr-TR");
    const invoked = m.content?.trim().split(/\s+/)[0]?.toLocaleLowerCase("tr-TR");
    if (!action) {
      if (invoked === prefixUsage("seviye-ayar")) await showLevelSettings(m);
      else await showLevelRank(m);
      return;
    }
    const directTarget = /^<@!?\d{17,20}>$/.test(action) ? action.replace(/[<@!>]/g, "") : /^\d{17,20}$/.test(action) ? action : undefined;
    if (directTarget) { await showLevelRank(m, directTarget); return; }
    if (["panel", "ayarlar"].includes(action)) { await showLevelSettings(m); return; }
    const target = m.mentions.users.first()?.id ?? args[1]?.replace(/[<@!>]/g, "");
    if (action === "kart") { await showLevelRank(m, target); return; }
    if (!target || !["xp-ver", "xp-al", "sıfırla", "sifirla"].includes(action)) { await m.reply(levelPayload("Seviye Kullanımı", [
      `**Profil görüntüle**`,
      `\`${prefixUsage("seviye")}\` — kendi rank kartın`,
      `\`${prefixUsage("seviye")} @üye\` — başka bir üyenin kartı (ID de kullanılabilir)`,
      `**Sunucuyu yönet**`,
      `\`${prefixUsage("seviye")} panel\` — seviye ayarları`,
      `\`${prefixUsage("seviye")} xp-ver @üye 100 sohbet etkinliği\` — 100 XP ekle`,
      `\`${prefixUsage("seviye")} xp-al @üye 100\` — 100 XP çıkar`,
      `\`${prefixUsage("seviye")} sıfırla @üye\` — profili onayla sıfırla`
    ].join("\n")) as never); return; }
    await confirmLevelAdjustment(m, target, action === "sifirla" ? "sıfırla" : action, action === "sıfırla" || action === "sifirla" ? 0 : Number(args[2]), args.slice(action === "sıfırla" || action === "sifirla" ? 2 : 3).join(" ") || "Yetkili işlemi");
  } }
};
export default command;
