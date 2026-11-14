import {
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Message
} from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import type { LexnayClient } from "../../client/LexnayClient.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showProtectionPanel } from "../../utils/protectionPanel.js";
import {
  antinukeActionDisplayName,
  getAntinukeSettings,
  saveAntinukeSettings,
  type AntinukeAction
} from "../../utils/antiNukeService.js";
import { emojiler, emojiMention } from "../../emojiler.js";
import { isOwner } from "../../utils/ownerOnly.js";

async function checkPermission(guild: { ownerId: string }, userId: string, memberPermissions?: { has: (bit: bigint) => boolean }): Promise<boolean> {
  if (isOwner(userId) || userId === guild.ownerId) return true;
  return Boolean(memberPermissions?.has(PermissionFlagsBits.Administrator) || memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("antinuke")
      .setDescription("Sunucu baskını ve yetkili kötüye kullanımı (Anti-Nuke) koruma panelini yönetir.")
      .setDMPermission(false)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub.setName("panel").setDescription("Anti-Nuke interaktif yönetim panelini açar.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("durum")
          .setDescription("Anti-Nuke koruma sistemini açar veya kapatır.")
          .addBooleanOption((opt) =>
            opt.setName("aktif").setDescription("Sistem aktif olsun mu?").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("ceza")
          .setDescription("İhlal yapan rogue yetkiliye uygulanacak yaptırımı belirler.")
          .addStringOption((opt) =>
            opt
              .setName("tür")
              .setDescription("Uygulanacak ceza türü.")
              .addChoices(
                { name: "Rolleri Alma (Yetki Sıfırlama)", value: "roles_remove" },
                { name: "Karantina (Jail)", value: "quarantine" },
                { name: "Kalıcı Yasaklama (Ban)", value: "ban" },
                { name: "Sunucudan Atma (Kick)", value: "kick" }
              )
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("güvenli-rol-ekle")
          .setDescription("Whitelist'e muaf rol ekler.")
          .addRoleOption((opt) =>
            opt.setName("rol").setDescription("Eklenecek güvenli rol").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("güvenli-rol-çıkar")
          .setDescription("Whitelist'ten rolü kaldırır.")
          .addRoleOption((opt) =>
            opt.setName("rol").setDescription("Kaldırılacak rol").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("güvenli-kullanıcı-ekle")
          .setDescription("Whitelist'e muaf kullanıcı ekler.")
          .addUserOption((opt) =>
            opt.setName("kullanıcı").setDescription("Eklenecek güvenli kullanıcı").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("güvenli-kullanıcı-çıkar")
          .setDescription("Whitelist'ten kullanıcıyı kaldırır.")
          .addUserOption((opt) =>
            opt.setName("kullanıcı").setDescription("Kaldırılacak kullanıcı").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub.setName("sıfırla").setDescription("Anti-Nuke ihlal istatistiklerini sıfırlar.")
      )
      .toJSON(),
    async execute(interaction: ChatInputCommandInteraction, client: LexnayClient) {
      const guild = interaction.guild;
      if (!guild) {
        await interaction.reply({ content: "Bu komut yalnızca sunucularda kullanılabilir.", ephemeral: true });
        return;
      }

      const hasPerm = await checkPermission(guild, interaction.user.id, interaction.memberPermissions ?? undefined);
      if (!hasPerm) {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.reject)} Bu komutu kullanmak için \`Yönetici\` veya \`Sunucuyu Yönet\` yetkisine sahip olmalısın.`,
          ephemeral: true
        });
        return;
      }

      const sub = interaction.options.getSubcommand(false) ?? "panel";

      if (sub === "panel") {
        await showProtectionPanel(interaction, client, false, "antinuke");
        return;
      }

      if (sub === "durum") {
        const enable = interaction.options.getBoolean("aktif", true);
        await saveAntinukeSettings(guild.id, { enabled: enable });
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Anti-Nuke koruma sistemi: **${enable ? "Açık (Sunucu Korunuyor)" : "Kapalı (Devre Dışı)"}** olarak ayarlandı.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "ceza") {
        const newAction = interaction.options.getString("tür", true) as AntinukeAction;
        await saveAntinukeSettings(guild.id, { action: newAction });
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Anti-Nuke yaptırımı: **${antinukeActionDisplayName(newAction)}** olarak güncellendi.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "güvenli-rol-ekle") {
        const role = interaction.options.getRole("rol", true);
        const settings = await getAntinukeSettings(guild.id);
        if (settings.whitelistRoleIds.includes(role.id)) {
          await interaction.reply({
            content: `${emojiMention(emojiler.protection.warning)} **<@&${role.id}>** zaten güvenli listede bulunuyor.`,
            ephemeral: true
          });
          return;
        }
        await saveAntinukeSettings(guild.id, {
          whitelistRoleIds: [...settings.whitelistRoleIds, role.id]
        });
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **<@&${role.id}>** rolü Anti-Nuke güvenli listesine (whitelist) eklendi.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "güvenli-rol-çıkar") {
        const role = interaction.options.getRole("rol", true);
        const settings = await getAntinukeSettings(guild.id);
        await saveAntinukeSettings(guild.id, {
          whitelistRoleIds: settings.whitelistRoleIds.filter((id) => id !== role.id)
        });
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **<@&${role.id}>** rolü güvenli listeden kaldırıldı.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "güvenli-kullanıcı-ekle") {
        const user = interaction.options.getUser("kullanıcı", true);
        const settings = await getAntinukeSettings(guild.id);
        if (settings.whitelistUserIds.includes(user.id)) {
          await interaction.reply({
            content: `${emojiMention(emojiler.protection.warning)} **<@${user.id}>** zaten güvenli listede bulunuyor.`,
            ephemeral: true
          });
          return;
        }
        await saveAntinukeSettings(guild.id, {
          whitelistUserIds: [...settings.whitelistUserIds, user.id]
        });
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **<@${user.id}>** kullanıcısı Anti-Nuke güvenli listesine (whitelist) eklendi.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "güvenli-kullanıcı-çıkar") {
        const user = interaction.options.getUser("kullanıcı", true);
        const settings = await getAntinukeSettings(guild.id);
        await saveAntinukeSettings(guild.id, {
          whitelistUserIds: settings.whitelistUserIds.filter((id) => id !== user.id)
        });
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **<@${user.id}>** kullanıcısı güvenli listeden kaldırıldı.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "sıfırla") {
        await saveAntinukeSettings(guild.id, {
          incidentCount: 0,
          lastIncidentAt: null,
          lastIncidentUserId: null,
          lastIncidentType: null
        });
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Anti-Nuke ihlal sayaçları ve kayıtları sıfırlandı.`,
          ephemeral: true
        });
      }
    }
  },
  prefix: {
    names: ["antinuke", "anti-nuke", "baskın-koruma", "baskinkoruma"],
    usage: `${prefixUsage("antinuke")} [panel | aç/kapat | ceza <roller/jail/ban/kick> | sıfırla]`,
    async execute(message: Message, args: string[], client: LexnayClient) {
      const guild = message.guild;
      if (!guild) {
        await message.reply("Bu komut yalnızca sunucularda kullanılabilir.");
        return;
      }

      const hasPerm = await checkPermission(guild, message.author.id, message.member?.permissions);
      if (!hasPerm) {
        await message.reply({
          content: `${emojiMention(emojiler.common.reject)} Bu komutu kullanmak için \`Yönetici\` veya \`Sunucuyu Yönet\` yetkisine sahip olmalısın.`
        });
        return;
      }

      const sub = args[0]?.toLowerCase();

      if (!sub || sub === "panel") {
        await showProtectionPanel(message, client, false, "antinuke");
        return;
      }

      if (sub === "aç" || sub === "ac" || sub === "aktif" || sub === "enable" || sub === "on") {
        await saveAntinukeSettings(guild.id, { enabled: true });
        await message.reply({
          content: `${emojiMention(emojiler.common.approve)} Anti-Nuke koruma sistemi: **Açık (Sunucu Korunuyor)** olarak ayarlandı.`
        });
        return;
      }

      if (sub === "kapat" || sub === "pasif" || sub === "disable" || sub === "off") {
        await saveAntinukeSettings(guild.id, { enabled: false });
        await message.reply({
          content: `${emojiMention(emojiler.common.approve)} Anti-Nuke koruma sistemi: **Kapalı (Devre Dışı)** olarak ayarlandı.`
        });
        return;
      }

      if (sub === "ceza") {
        const actionInput = args[1]?.toLowerCase();
        let targetAction: AntinukeAction | null = null;
        if (actionInput === "roller" || actionInput === "rolleri-al" || actionInput === "roles_remove") targetAction = "roles_remove";
        else if (actionInput === "jail" || actionInput === "karantina" || actionInput === "quarantine") targetAction = "quarantine";
        else if (actionInput === "ban" || actionInput === "yasakla") targetAction = "ban";
        else if (actionInput === "kick" || actionInput === "at") targetAction = "kick";

        if (!targetAction) {
          await message.reply({
            content: `${emojiMention(emojiler.protection.warning)} Geçerli bir ceza türü girin: \`rolleri-al\`, \`jail\`, \`ban\`, \`kick\`.\nÖrnek: \`l!antinuke ceza jail\``
          });
          return;
        }

        await saveAntinukeSettings(guild.id, { action: targetAction });
        await message.reply({
          content: `${emojiMention(emojiler.common.approve)} Anti-Nuke yaptırımı: **${antinukeActionDisplayName(targetAction)}** olarak güncellendi.`
        });
        return;
      }

      if (sub === "sıfırla" || sub === "sifirla" || sub === "reset") {
        await saveAntinukeSettings(guild.id, {
          incidentCount: 0,
          lastIncidentAt: null,
          lastIncidentUserId: null,
          lastIncidentType: null
        });
        await message.reply({
          content: `${emojiMention(emojiler.common.approve)} Anti-Nuke ihlal sayaçları ve kayıtları sıfırlandı.`
        });
        return;
      }

      await showProtectionPanel(message, client, false, "antinuke");
    }
  }
};

export default command;
