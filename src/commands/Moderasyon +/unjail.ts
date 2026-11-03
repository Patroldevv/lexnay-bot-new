import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { runJailCommand } from "../../utils/jailPanel.js";

const data = new SlashCommandBuilder().setName("unjail").setDescription("Jail cezasını kaldırır ve kayıtlı rolleri geri verir.").setDMPermission(false)
  .addUserOption((o) => o.setName("kullanıcı").setDescription("İşlem yapılacak kullanıcı."))
  .addStringOption((o) => o.setName("id").setDescription("Kullanıcı seçilemiyorsa kullanıcı ID'si."));
data.addStringOption((o) => o.setName("sebep").setDescription("İşlem sebebi.").setMaxLength(512));

const command: LexnayCommand = {
  slash: { data: data.toJSON(), async execute(interaction) { await runJailCommand(interaction, "unjail"); } },
  prefix: {
    names: ["unjail"],
    usage: `${prefixUsage("unjail")} <@kullanıcı/id> [sebep]`,
    async execute(message, args) { await runJailCommand(message, "unjail", args); }
  }
};
export default command;
