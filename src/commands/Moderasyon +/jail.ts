import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { runJailCommand } from "../../utils/jailPanel.js";

const data = new SlashCommandBuilder().setName("jail").setDescription("Kullanıcıyı süreli veya süresiz jail alanına alır.").setDMPermission(false)
  .addUserOption((o) => o.setName("kullanıcı").setDescription("İşlem yapılacak kullanıcı."))
  .addStringOption((o) => o.setName("id").setDescription("Kullanıcı seçilemiyorsa kullanıcı ID'si."));
data.addStringOption((o) => o.setName("süre").setDescription("Örnek: 10dk, 2 gün 5 saat. Boşsa süresiz.").setMaxLength(100));
data.addStringOption((o) => o.setName("sebep").setDescription("İşlem sebebi.").setMaxLength(512));

const command: LexnayCommand = {
  slash: { data: data.toJSON(), async execute(interaction) { await runJailCommand(interaction, "jail"); } },
  prefix: {
    names: ["jail"],
    usage: `${prefixUsage("jail")} <@kullanıcı/id> [süre] [sebep]`,
    async execute(message, args) { await runJailCommand(message, "jail", args); }
  }
};
export default command;
