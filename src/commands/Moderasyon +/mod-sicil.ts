import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { cleanUserId } from "../../utils/moderationActions.js";
import { showModerationHistoryPanel } from "../../utils/moderationHistoryPanel.js";

type SicilFilter = "all" | "active" | "warn" | "mute" | "timeout" | "jail" | "ban";

function parseFilterToken(token?: string): SicilFilter {
  if (!token) return "all";
  const normalized = token.toLocaleLowerCase("tr-TR").trim();
  if (normalized === "aktif" || normalized === "active") return "active";
  if (normalized === "warn" || normalized === "uyarı" || normalized === "uyari") return "warn";
  if (normalized === "mute" || normalized === "susturma") return "mute";
  if (normalized === "timeout" || normalized === "zamanaşımı" || normalized === "zamanasimi") return "timeout";
  if (normalized === "jail" || normalized === "karantina") return "jail";
  if (normalized === "ban" || normalized === "yasak" || normalized === "yasaklama") return "ban";
  return "all";
}

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("mod-sicil")
      .setDescription("Kullanıcının ceza sicilini ve geçmişini Components V2 paneliyle görüntüler.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Sicili sorgulanacak kullanıcı. Boş bırakılırsa kendinizi sorgular.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa sicili sorgulanacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("filtre")
          .setDescription("Görüntülenecek ceza filtreleme türü.")
          .setRequired(false)
          .addChoices(
            { name: "Tüm Cezalar", value: "all" },
            { name: "Aktif Cezalar", value: "active" },
            { name: "Uyarılar (Warn)", value: "warn" },
            { name: "Susturmalar (Mute)", value: "mute" },
            { name: "Zaman Aşımları (Timeout)", value: "timeout" },
            { name: "Jail Cezaları", value: "jail" },
            { name: "Yasaklamalar (Ban)", value: "ban" }
          )
      )
      .toJSON(),
    async execute(interaction, client) {
      const targetUser = interaction.options.getUser("kullanıcı");
      const idInput = interaction.options.getString("id");
      const targetId = targetUser?.id ?? (idInput ? cleanUserId(idInput) : null) ?? interaction.user.id;
      const filter = (interaction.options.getString("filtre") as SicilFilter) || "all";

      await showModerationHistoryPanel(interaction, client, targetId, filter);
    }
  },
  prefix: {
    names: ["mod-sicil", "sicil", "ceza-sicil", "cezasicili", "sicilsorgula"],
    usage: `${prefixUsage("sicil")} [@kullanıcı | ID] [filtre]`,
    async execute(message, args, client) {
      let targetId = message.author.id;
      let filter: SicilFilter = "all";

      if (args.length > 0) {
        const potentialTargetId = cleanUserId(args[0]!);
        if (potentialTargetId) {
          targetId = potentialTargetId;
          filter = parseFilterToken(args[1]);
        } else {
          filter = parseFilterToken(args[0]);
        }
      }

      await showModerationHistoryPanel(message, client, targetId, filter);
    }
  }
};

export default command;
