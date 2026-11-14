import { clip } from "./text.js";
import { randomUUID } from "node:crypto";
import {
  ButtonStyle,
  escapeMarkdown,
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type Message,
  type StringSelectMenuInteraction
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention, type LexnayEmoji } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";
import { checkCategoryPermission } from "./punishmentCategories.js";
import {
  getHoneypotSettings,
  honeypotActionDisplayName,
  honeypotActionEmoji,
  refreshHoneypotWarningMessage,
  saveHoneypotSettings,
  setupHoneypotChannel,
  type HoneypotAction,
  type HoneypotSettings
} from "./honeypotService.js";

const customIdPrefix = "lexnay-hp";
const sessionLifetimeMs = 10 * 60 * 1000;

export interface HoneypotSession {
  id: string;
  guildId: string;
  actorId: string;
  expires: number;
  busy: boolean;
}

const sessions = new Map<string, HoneypotSession>();

export function registerHoneypotSession(session: HoneypotSession): void {
  sessions.set(session.id, session);
}

export function isHoneypotComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

function pruneSessions(): void {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (s.expires < now && !s.busy) {
      sessions.delete(id);
    }
  }
}

function clean(text: string): string {
  return escapeMarkdown(text).replace(/@/g, "@\u200b");
}

function separator(): Record<string, unknown> {
  return {
    type: 14,
    divider: true,
    spacing: 1
  };
}

function row(...components: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 1,
    components
  };
}

function button(
  customId: string,
  label: string,
  emojiData: LexnayEmoji | { id?: string; name: string } | null,
  style = ButtonStyle.Secondary,
  disabled = false
): Record<string, unknown> {
  return {
    type: 2,
    custom_id: customId,
    label,
    style,
    disabled,
    ...(emojiData ? { emoji: emojiData } : {})
  };
}

export function buildHoneypotManagementPayload(
  guild: Guild,
  actor: { id: string; username: string },
  settings: HoneypotSettings,
  sessionId: string
): {
  components: Record<string, unknown>[];
  flags: number;
  allowedMentions: { parse: string[]; repliedUser: boolean };
} {
  pruneSessions();
  const idPrefix = `${customIdPrefix}:${sessionId}`;

  const statusEmoji = settings.enabled ? emojiMention(emojiler.common.active) : emojiMention(emojiler.common.reject);
  const statusText = settings.enabled ? "**Aktif (Tuzak Devrede)**" : "**Kapalı (Devre Dışı)**";
  const channelDisplay = settings.channelId ? `<#${settings.channelId}>` : `${emojiMention(emojiler.protection.warning)} *Henüz kanal kurulmadı*`;

  const lines: string[] = [
    `## ${emojiMention(emojiler.protection.shield)} HoneyPot AI • Tuzak Kanal Güvenlik Paneli`,
    `Sunucuya sızan selfbotlar ve zararlı hesaplar tuzak kanala yazdığı anda otomatik cezalandırılır.`,
    "",
    `● **Sistem Durumu:** ${statusEmoji} ${statusText}`,
    `● **Tuzak Kanalı:** ${channelDisplay}`,
    `● **Uygulanacak Ceza:** ${emojiMention(honeypotActionEmoji(settings.action))} **${honeypotActionDisplayName(settings.action)}**`,
    `● **Mesajı Temizle:** ${settings.deleteMessage ? `${emojiMention(emojiler.common.approve)} Açık` : `${emojiMention(emojiler.common.reject)} Kapalı`}`,
    `● **DM Bildirimi:** ${settings.dmNotification ? `${emojiMention(emojiler.common.approve)} Açık` : `${emojiMention(emojiler.common.reject)} Kapalı`}`,
    "",
    `### ${emojiMention(emojiler.common.list)} Güvenlik İstatistikleri`,
    `● **Toplam Yakalanan:** **${settings.triggerCount}** Hesap`,
    `● **Yaptırım Dağılımı:** Ban: \`${settings.banCount}\` • Kick: \`${settings.kickCount}\` • Jail: \`${settings.jailCount}\` • Timeout: \`${settings.timeoutCount}\``,
    `● **Son İhlal:** ${settings.lastTriggeredAt ? `<t:${Math.floor(settings.lastTriggeredAt.getTime() / 1000)}:R>` : "*Henüz ihlal yok*"}`,
    `● **Muaf Roller:** ${settings.exemptRoleIds && settings.exemptRoleIds.length > 0 ? (settings.exemptRoleIds as string[]).map((id: string) => `<@&${id}>`).join(" ") : "*Tanımlı muaf rol yok*"}`
  ];

  const row1 = row(
    button(
      `${idPrefix}:toggle`,
      settings.enabled ? "Sistemi Kapat" : "Sistemi Aç",
      settings.enabled ? emojiler.common.deny : emojiler.common.active,
      settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success
    ),
    button(`${idPrefix}:setup`, "Otomatik Kanal Kur", emojiler.common.approve, ButtonStyle.Primary),
    button(`${idPrefix}:refresh-card`, "Tuzak Kartını Yenile", emojiler.common.refresh, ButtonStyle.Secondary)
  );

  const row2 = row(
    button(
      `${idPrefix}:action:ban`,
      "Ceza: Ban",
      emojiler.moderation.reject,
      settings.action === "ban" ? ButtonStyle.Primary : ButtonStyle.Secondary
    ),
    button(
      `${idPrefix}:action:kick`,
      "Ceza: Kick",
      emojiler.moderation.reject,
      settings.action === "kick" ? ButtonStyle.Primary : ButtonStyle.Secondary
    ),
    button(
      `${idPrefix}:action:jail`,
      "Ceza: Jail",
      emojiler.protection.shield,
      settings.action === "jail" ? ButtonStyle.Primary : ButtonStyle.Secondary
    ),
    button(
      `${idPrefix}:action:timeout`,
      "Ceza: Timeout",
      emojiler.moderation.time,
      settings.action === "timeout" ? ButtonStyle.Primary : ButtonStyle.Secondary
    )
  );

  const row3 = row(
    button(
      `${idPrefix}:toggle-delete`,
      settings.deleteMessage ? "Mesaj Sil: Açık" : "Mesaj Sil: Kapalı",
      emojiler.moderation.edit,
      ButtonStyle.Secondary
    ),
    button(
      `${idPrefix}:toggle-dm`,
      settings.dmNotification ? "DM Bildiri: Açık" : "DM Bildiri: Kapalı",
      emojiler.common.message,
      ButtonStyle.Secondary
    ),
    button(`${idPrefix}:reset-stats`, "İstatistikleri Sıfırla", emojiler.common.reject, ButtonStyle.Danger)
  );

  const row4 = row(
    button(`${idPrefix}:delete-channel`, "Tuzak Kanalını Kaldır", emojiler.common.deny, ButtonStyle.Danger),
    button(`${idPrefix}:refresh`, "Yenile", emojiler.common.refresh, ButtonStyle.Secondary)
  );

  return {
    components: [
      {
        type: 17,
        accent_color: settings.enabled ? 0x00a8fc : 0x747f8d,
        components: [
          textDisplay(lines.join("\n")),
          separator(),
          textDisplay(`-# ${clean(guild.name)} • Yönetici: ${clean(actor.username)} • HoneyPot Güvenlik`)
        ]
      },
      row1,
      row2,
      row3,
      row4
    ],
    flags: componentsV2Flags,
    allowedMentions: { parse: [], repliedUser: false }
  };
}

export async function showHoneypotPanel(
  source: ChatInputCommandInteraction | Message,
  client: LexnayClient
): Promise<void> {
  const guild = source.guild;
  const actor = "author" in source ? source.author : source.user;

  if (!guild) {
    if ("reply" in source && "user" in source) {
      await source.reply({ content: "Bu komut yalnızca sunucularda kullanılabilir.", ephemeral: true });
    } else {
      await source.reply("Bu komut yalnızca sunucularda kullanılabilir.");
    }
    return;
  }

  const isStaff = await checkCategoryPermission(guild, actor.id);
  if (!isStaff) {
    const errorText = `${emojiMention(emojiler.common.reject)} Bu paneli görüntülemek için \`Yönetici\` veya ayarlı moderatör rolüne sahip olmalısın.`;
    if ("reply" in source && "user" in source) {
      await source.reply({ content: errorText, ephemeral: true });
    } else {
      await source.reply(errorText);
    }
    return;
  }

  const settings = await getHoneypotSettings(guild.id);
  const sessionId = clip(randomUUID(), 12);

  const session: HoneypotSession = {
    id: sessionId,
    guildId: guild.id,
    actorId: actor.id,
    expires: Date.now() + sessionLifetimeMs,
    busy: false
  };
  sessions.set(sessionId, session);

  const payload = buildHoneypotManagementPayload(guild, actor, settings, sessionId);

  if ("reply" in source && "user" in source) {
    await source.reply(payload as never);
  } else {
    await source.reply(payload as never);
  }
}

export async function handleHoneypotComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  const parts = interaction.customId.split(":");
  const sessionId = parts[1];

  if (!sessionId) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  const prefixAndSession = `${customIdPrefix}:${sessionId}:`;
  const action = interaction.customId.startsWith(prefixAndSession)
    ? interaction.customId.slice(prefixAndSession.length)
    : (parts[2] ?? "");

  if (!action) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  const session = sessions.get(sessionId);
  if (!session || Date.now() > session.expires) {
    sessions.delete(sessionId);
    await interaction.reply({
      content: `${emojiMention(emojiler.common.reject)} Bu oturumun süresi dolmuş. Komutu tekrar kullanmalısın.`,
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return;
  }

  if (interaction.user.id !== session.actorId && !isOwner(interaction.user.id)) {
    await interaction.reply({
      content: `${emojiMention(emojiler.common.reject)} Bu panel sana ait değil.`,
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return;
  }

  const guild = interaction.guild;
  if (!guild || guild.id !== session.guildId) {
    await interaction.reply({
      content: `${emojiMention(emojiler.common.reject)} Bu işlem yalnızca ilgili sunucuda yapılabilir.`,
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return;
  }

  if (session.busy) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  session.busy = true;

  try {
    let settings = await getHoneypotSettings(guild.id);

    if (action === "toggle") {
      settings.enabled = !settings.enabled;
      settings = await saveHoneypotSettings(guild.id, settings);
      refreshHoneypotWarningMessage(client, guild, settings).catch(() => null);
    } else if (action === "setup") {
      try {
        const { channel } = await setupHoneypotChannel(guild, client);
        settings = await getHoneypotSettings(guild.id);
        await interaction.followUp({
          content: `${emojiMention(emojiler.common.approve)} HoneyPot tuzak kanalı başarıyla kuruldu: <#${channel.id}>`,
          flags: MessageFlags.Ephemeral
        }).catch(() => null);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Kanal oluşturulamadı.";
        await interaction.followUp({
          content: `${emojiMention(emojiler.common.reject)} **Kurulum Başarısız:** ${msg}`,
          flags: MessageFlags.Ephemeral
        }).catch(() => null);
      }
    } else if (action === "refresh-card") {
      await refreshHoneypotWarningMessage(client, guild, settings);
      await interaction.followUp({
        content: `${emojiMention(emojiler.common.approve)} Tuzak kanalındaki uyarı kartı ve istatistikler güncellendi.`,
        flags: MessageFlags.Ephemeral
      }).catch(() => null);
    } else if (action.startsWith("action:")) {
      const targetAction = action.slice("action:".length) as HoneypotAction;
      if (["ban", "kick", "jail", "timeout"].includes(targetAction)) {
        settings.action = targetAction;
        settings = await saveHoneypotSettings(guild.id, settings);
        refreshHoneypotWarningMessage(client, guild, settings).catch(() => null);
      }
    } else if (action === "toggle-delete") {
      settings.deleteMessage = !settings.deleteMessage;
      settings = await saveHoneypotSettings(guild.id, settings);
    } else if (action === "toggle-dm") {
      settings.dmNotification = !settings.dmNotification;
      settings = await saveHoneypotSettings(guild.id, settings);
    } else if (action === "reset-stats") {
      settings.triggerCount = 0;
      settings.banCount = 0;
      settings.kickCount = 0;
      settings.jailCount = 0;
      settings.timeoutCount = 0;
      settings.lastTriggeredAt = null;
      settings.lastTriggeredUserId = null;
      settings = await saveHoneypotSettings(guild.id, settings);
      refreshHoneypotWarningMessage(client, guild, settings).catch(() => null);
    } else if (action === "delete-channel") {
      if (settings.channelId) {
        const ch = guild.channels.cache.get(settings.channelId) ?? await guild.channels.fetch(settings.channelId).catch(() => null);
        if (ch) {
          await ch.delete("HoneyPot kanalı yetkili tarafından kaldırıldı").catch(() => null);
        }
        settings.channelId = null;
        settings.warningMessageId = null;
        settings.enabled = false;
        settings = await saveHoneypotSettings(guild.id, settings);
      }
    }

    const payload = buildHoneypotManagementPayload(guild, interaction.user, settings, sessionId);
    await interaction.update(payload as never);
  } catch (error) {
    logger.error("HoneyPot bileşen işlemi başarısız:", error);
    await interaction.followUp({
      content: `${emojiMention(emojiler.common.reject)} İşlem sırasında bir hata oluştu.`,
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
  } finally {
    session.busy = false;
  }
}
