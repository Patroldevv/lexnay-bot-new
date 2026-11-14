import { clip } from "./text.js";
import { eq } from "drizzle-orm";
import {
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type ForumChannel,
  type Guild,
  type StringSelectMenuInteraction
} from "discord.js";
import { db, persistDatabase } from "../database/index.js";
import { botSettings } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, section, textDisplay, thumbnail } from "./componentsV2.js";
import { logger } from "./logger.js";
import { queueGuildLog, safeLogText } from "./guildLogDelivery.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { buildMainMenuMessage } from "./mainMenuPanel.js";

const customIdPrefix = "owner-panel";
const ownerSettingsKey = "owner_panel";
const globalLogCategoryName = "⎯⎯⎯⎯⎯⎯⎯⎯・Global Log・⎯⎯⎯⎯⎯⎯⎯⎯";
const giveawayLogForumName = "📁︲lexnay︲çekiliş";
const moderationLogForumName = "📁︲lexnay︲moderasyon";

const emojis = emojiler.owner;

interface OwnerPanelSettings extends Record<string, unknown> {
  giveawayLogChannelId?: string | undefined;
  giveawayLogForumChannelId?: string | undefined;
  giveawayLogThreadIds?: Record<string, string> | undefined;
  moderationLogForumChannelId?: string | undefined;
  moderationLogThreadIds?: Record<string, string> | undefined;
}

interface OwnerGiveawayLogPayload {
  id: string;
  giveawayId: string | null;
  guildId: string;
  actorId: string;
  action: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

interface OwnerModerationLogPayload {
  caseId: string;
  caseNumber: number;
  globalCaseNumber: number;
  guildId: string;
  actorId: string;
  targetId: string;
  action: string;
  reason: string;
  durationMs?: number | null;
  status: string;
  createdAt: Date;
  metadata?: Record<string, unknown>;
}

interface OwnerLogDefinition {
  id: string;
  label: string;
  scope: "giveaway" | "moderation";
  keys: string[];
  description: string;
  emojiData: { id: string; name: string };
}

export function isOwnerPanelComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function buildOwnerPanel(client?: LexnayClient): Promise<Record<string, unknown>[]> {
  const statusLines = client
    ? [
        `Bot: **${client.user?.tag ?? "Lexnay"}**`,
        `Sunucu: **${client.guilds.cache.size}**`,
        `Ping: **${client.ws.ping >= 0 ? `${Math.round(client.ws.ping)}ms` : "Hesaplanıyor"}**`,
        `Uptime: **${formatShortUptime(process.uptime())}**`
      ]
    : ["Bot durumu alınamadı."];

  return [
    container(
      textDisplay(
        [
          `## ${emoji("list")} Bot Sahibi Paneli`,
          "",
          "Bot sahibi genel ayarları bu panelde toplanacak.",
          "Global log yönetimi için `/sahip log` komutunu kullan.",
          "",
          ...statusLines
        ].join("\n")
      ),
      buttonRow(
        button("Paneli Yenile", `${customIdPrefix}:refresh`, ButtonStyle.Secondary, emojis.refresh),
        button("Botu Yeniden Başlat", `${customIdPrefix}:restart-bot`, ButtonStyle.Danger, emojis.reject),
        button("Botu Görüntüle", `${customIdPrefix}:view-bot`, ButtonStyle.Primary, emojis.active)
      )
    )
  ];
}

export async function buildOwnerLogPanel(guildName = "Lexnay", requesterName = "Bilinmiyor"): Promise<Record<string, unknown>[]> {
  const settings = await getOwnerPanelSettings();
  const now = Math.floor(Date.now() / 1000);
  const moderationLogs = ownerLogDefinitions().filter((log) => log.scope === "moderation");
  const generalLogs = ownerLogDefinitions().filter((log) => log.scope === "giveaway");

  return [
    container(
      textDisplay(
        [
          `# ${emoji("list")} ${guildName} Logları`,
          "",
          `## ${emoji("active")} Moderasyon Logları:`,
          moderationLogs.map((log) => logStatusLine(log.label, isLogActive(settings, log))).join("\n"),
          "",
          `## ${emoji("list")} Genel Loglar:`,
          generalLogs.map((log) => logStatusLine(log.label, isLogActive(settings, log))).join("\n"),
          "",
          `-# Sorgulayan: **${requesterName}** | Son güncellenme: <t:${now}:F>`
        ].join("\n")
      ),
      stringSelect(
        `${customIdPrefix}:log-view-menu`,
        "Loglar",
        [
          { label: "Tüm Loglar", value: "all", description: "Tüm log durumlarını görüntüle.", emojiData: emojis.list, default: true },
          { label: "Moderasyon Logları", value: "moderation", description: "Moderasyon log durumlarını görüntüle.", emojiData: emojis.active },
          { label: "Genel Loglar", value: "general", description: "Genel log durumlarını görüntüle.", emojiData: emojis.edit }
        ]
      ),
      stringSelect(
        `${customIdPrefix}:log-settings-menu`,
        "Logları Ayarla",
        ownerLogDefinitions().map((log) => ({
          label: log.label,
          value: log.id,
          description: log.description,
          emojiData: log.emojiData
        }))
      ),
      buttonRow(
        button("Menüyü Güncelle", `${customIdPrefix}:refresh-log`, ButtonStyle.Secondary, emojis.refresh),
        button("Log Kanallarını Kur", `${customIdPrefix}:setup-log-forums`, ButtonStyle.Primary, emojis.active),
        button("Logları Kaldır", `${customIdPrefix}:clear-log-forums`, ButtonStyle.Danger, emojis.reject, !settings.giveawayLogForumChannelId && !settings.moderationLogForumChannelId)
      )
    )
  ];
}

export async function handleOwnerPanelComponent(
  interaction: ButtonInteraction | ChannelSelectMenuInteraction | StringSelectMenuInteraction,
  client?: LexnayClient
): Promise<void> {
  const action = interaction.customId.split(":")[1];

  if (interaction.isStringSelectMenu() && action === "log-view-menu") {
    await interaction.update({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (interaction.isStringSelectMenu() && action === "log-settings-menu") {
    const value = interaction.values[0];
    const selectedLog = findOwnerLogDefinition(value);
    if (selectedLog) {
      await interaction.update({
        components: buildSingleLogSetupPanel(selectedLog, interaction.channelId) as never,
        flags: componentsV2Flags
      });
      return;
    }

    if (value === "setup") {
      const settings = await getOwnerPanelSettings();
      if (settings.giveawayLogForumChannelId || settings.moderationLogForumChannelId) {
        await interaction.update({
          components: buildLogForumsAlreadySetupPanel(settings) as never,
          flags: componentsV2Flags
        });
        return;
      }

      await setupOwnerLogForums(interaction);
      return;
    }

    if (value === "change") {
      await interaction.update({
        components: buildLogForumSelectPanel() as never,
        flags: componentsV2Flags
      });
      return;
    }

    if (value === "clear") {
      await clearLogForums(interaction);
      return;
    }

    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "copy-menu") {
    const selected = parseCopyMenuValue(interaction.values[0]);
    if (!selected) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await interaction.reply({
      content: `**${selected.label}**\n\`\`\`\n${selected.value}\n\`\`\``,
      ephemeral: true
    });
    return;
  }

  if (interaction.isChannelSelectMenu() && action === "giveaway-log-channel-select") {
    await interaction.update({
      components: buildLogForumSelectPanel() as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (interaction.isChannelSelectMenu() && action === "single-log-forum-select") {
    const logId = interaction.customId.split(":")[2];
    const selectedLog = findOwnerLogDefinition(logId);
    const channelId = interaction.values[0];
    if (!selectedLog || !channelId) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await setupSingleLogInForum(interaction, selectedLog, channelId);
    return;
  }

  if (interaction.isChannelSelectMenu() && action === "moderation-log-forum-select") {
    const channelId = interaction.values[0];
    if (!channelId) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await interaction.deferUpdate();
    const forum = await interaction.client.channels.fetch(channelId).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) {
      await interaction.editReply({
        components: buildOwnerNoticePanel("Forum Seçilemedi", "Seçilen kanal forum kanalı değil veya bot bu kanala erişemiyor.") as never,
        flags: componentsV2Flags
      });
      return;
    }

    const moderationLogThreadIds = await createModerationLogStarterPosts(forum);
    await saveOwnerPanelSettings({
      moderationLogForumChannelId: channelId,
      moderationLogThreadIds
    });
    await interaction.editReply({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (interaction.isChannelSelectMenu() && action === "giveaway-log-forum-select") {
    const channelId = interaction.values[0];
    if (!channelId) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await interaction.deferUpdate();
    const forum = await interaction.client.channels.fetch(channelId).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) {
      await interaction.editReply({
        components: buildOwnerNoticePanel("Forum Seçilemedi", "Seçilen kanal forum kanalı değil veya bot bu kanala erişemiyor.") as never,
        flags: componentsV2Flags
      });
      return;
    }

    const giveawayLogThreadIds = await createGiveawayLogStarterPosts(forum);
    await saveOwnerPanelSettings({
      giveawayLogChannelId: undefined,
      giveawayLogForumChannelId: channelId,
      giveawayLogThreadIds
    });
    await interaction.editReply({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (!interaction.isButton()) {
    return;
  }

  if (action === "refresh") {
    await interaction.update({
      components: (await buildOwnerPanel(client)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "view-bot") {
    const activeClient = client ?? interaction.client as LexnayClient;
    const payload = await buildMainMenuMessage(activeClient, "bot", interaction.user.id, interaction.guild?.shardId);
    await interaction.reply({
      embeds: payload.embeds ?? [],
      components: payload.components as never,
      ephemeral: true
    });
    return;
  }

  if (action === "restart-bot") {
    await interaction.update({
      components: buildOwnerNoticePanel(
        "Bot Yeniden Başlatılıyor",
        "Yeniden başlatma isteği alındı. Süreci çalıştıran watch/PM2/panel varsa bot tekrar ayağa kalkacak."
      ) as never,
      flags: componentsV2Flags
    });

    setTimeout(() => {
      process.exit(0);
    }, 1_000).unref();
    return;
  }

  if (action === "refresh-log") {
    await interaction.update({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action?.startsWith("copy-")) {
    await replyCopyValue(interaction, action, interaction.customId.split(":")[2]);
    return;
  }

  if (action === "join-guild") {
    await replyGuildInvite(interaction, interaction.customId.split(":")[2]);
    return;
  }

  if (action === "setup-log-forums") {
    const settings = await getOwnerPanelSettings();
    if (settings.giveawayLogForumChannelId || settings.moderationLogForumChannelId) {
      await interaction.update({
        components: buildLogForumsAlreadySetupPanel(settings) as never,
        flags: componentsV2Flags
      });
      return;
    }

    await setupOwnerLogForums(interaction);
    return;
  }

  if (action === "force-setup-log-forums") {
    await setupOwnerLogForums(interaction);
    return;
  }

  if (action === "change-log-forums") {
    await interaction.update({
      components: buildLogForumSelectPanel() as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "clear-giveaway-log-channel") {
    await clearOwnerPanelSettings(["giveawayLogChannelId"]);
    await interaction.update({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "clear-giveaway-log-forum") {
    await clearOwnerPanelSettings(["giveawayLogForumChannelId", "giveawayLogThreadIds"]);
    await interaction.update({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "clear-moderation-log-forum") {
    await clearOwnerPanelSettings(["moderationLogForumChannelId", "moderationLogThreadIds"]);
    await interaction.update({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "clear-log-forums") {
    await clearLogForums(interaction);
    return;
  }

  if (action === "set-current-log-forum") {
    const selectedLog = findOwnerLogDefinition(interaction.customId.split(":")[2]);
    if (!selectedLog) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await setupSingleLogInForum(interaction, selectedLog, interaction.channelId);
    return;
  }

  if (action === "create-single-log-forum") {
    const selectedLog = findOwnerLogDefinition(interaction.customId.split(":")[2]);
    if (!selectedLog) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await createSingleLogForum(interaction, selectedLog);
    return;
  }

  if (action === "clear-single-log" || action === "disable-single-log") {
    const selectedLog = findOwnerLogDefinition(interaction.customId.split(":")[2]);
    if (!selectedLog) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await clearSingleLog(interaction, selectedLog);
    return;
  }

  if (action === "giveaway-log-channel") {
    await interaction.update({
      components: buildLogForumSelectPanel() as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "giveaway-log-forum") {
    await interaction.update({
      components: buildGiveawayLogForumSelectPanel() as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "moderation-log-forum") {
    await interaction.update({
      components: buildModerationLogForumSelectPanel() as never,
      flags: componentsV2Flags
    });
  }
}

async function setupOwnerLogForums(interaction: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.update({
      components: buildOwnerNoticePanel("Log Kanalları Kurulamadı", "Bu işlem sadece bir sunucu içinde kullanılabilir.") as never,
      flags: componentsV2Flags
    });
    return;
  }

  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.update({
      components: buildOwnerNoticePanel("Log Kanalları Kurulamadı", "Log forumlarını oluşturmak için botta `Kanalları Yönet` izni olmalı.") as never,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.deferUpdate();

  try {
    const category = await findOrCreateGlobalLogCategory(interaction);
    const giveawayForum = await guild.channels.create({
      name: giveawayLogForumName,
      type: ChannelType.GuildForum,
      parent: category?.id ?? null,
      reason: "Lexnay global çekiliş log forumu oluşturuldu."
    });
    const moderationForum = await guild.channels.create({
      name: moderationLogForumName,
      type: ChannelType.GuildForum,
      parent: category?.id ?? null,
      reason: "Lexnay global moderasyon log forumu oluşturuldu."
    });
    const giveawayLogThreadIds = await createGiveawayLogStarterPosts(giveawayForum);
    const moderationLogThreadIds = await createModerationLogStarterPosts(moderationForum);

    await saveOwnerPanelSettings({
      giveawayLogChannelId: undefined,
      giveawayLogForumChannelId: giveawayForum.id,
      giveawayLogThreadIds,
      moderationLogForumChannelId: moderationForum.id,
      moderationLogThreadIds
    });

    await interaction.editReply({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
  } catch (error) {
    logger.error("Owner log forumları oluşturulamadı.", error);
    await interaction.editReply({
      components: buildOwnerNoticePanel(
        "Log Kanalları Kurulamadı",
        "Forum kanalları oluşturulurken bir hata oluştu. Bot yetkilerini ve kanal limitlerini kontrol et."
      ) as never,
      flags: componentsV2Flags
    });
  }
}

async function clearLogForums(interaction: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
  await clearOwnerPanelSettings([
    "giveawayLogChannelId",
    "giveawayLogForumChannelId",
    "giveawayLogThreadIds",
    "moderationLogForumChannelId",
    "moderationLogThreadIds"
  ]);

  await interaction.update({
    components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
    flags: componentsV2Flags
  });
}

async function setupSingleLogInForum(
  interaction: ButtonInteraction | ChannelSelectMenuInteraction,
  log: OwnerLogDefinition,
  channelId: string
): Promise<void> {
  await interaction.deferUpdate();
  const forum = await interaction.client.channels.fetch(channelId).catch(() => null);
  if (!forum || forum.type !== ChannelType.GuildForum) {
    await interaction.editReply({
      components: buildOwnerNoticePanel("Forum Seçilemedi", "Seçilen kanal forum kanalı değil veya bot bu kanala erişemiyor.") as never,
      flags: componentsV2Flags
    });
    return;
  }

  const threadIds = await createSelectedLogStarterPosts(forum, log);
  await saveSelectedLogSettings(log, forum.id, threadIds);
  await interaction.editReply({
    components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
    flags: componentsV2Flags
  });
}

async function createSingleLogForum(interaction: ButtonInteraction, log: OwnerLogDefinition): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.update({
      components: buildOwnerNoticePanel("Log Kanalı Kurulamadı", "Bu işlem sadece bir sunucu içinde kullanılabilir.") as never,
      flags: componentsV2Flags
    });
    return;
  }

  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.update({
      components: buildOwnerNoticePanel("Log Kanalı Kurulamadı", "Yeni forum kanalı oluşturmak için botta `Kanalları Yönet` izni olmalı.") as never,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.deferUpdate();
  try {
    const category = await findOrCreateGlobalLogCategory(interaction);
    const forum = await guild.channels.create({
      name: `📁︲lexnay︲${log.label}`,
      type: ChannelType.GuildForum,
      parent: category?.id ?? null,
      reason: `Lexnay global ${log.label} forumu oluşturuldu.`
    });
    const threadIds = await createSelectedLogStarterPosts(forum, log);
    await saveSelectedLogSettings(log, forum.id, threadIds);
    await interaction.editReply({
      components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
      flags: componentsV2Flags
    });
  } catch (error) {
    logger.error(`Owner ${log.label} forumu oluşturulamadı.`, error);
    await interaction.editReply({
      components: buildOwnerNoticePanel("Log Kanalı Kurulamadı", "Forum kanalı oluşturulurken hata oluştu. Bot yetkilerini ve kanal limitlerini kontrol et.") as never,
      flags: componentsV2Flags
    });
  }
}

async function clearSingleLog(interaction: ButtonInteraction, log: OwnerLogDefinition): Promise<void> {
  const settings = await getOwnerPanelSettings();

  if (log.scope === "giveaway") {
    const giveawayLogThreadIds = { ...(settings.giveawayLogThreadIds ?? {}) };
    for (const key of log.keys) {
      delete giveawayLogThreadIds[key];
    }

    await saveOwnerPanelSettings({
      giveawayLogThreadIds
    });
  } else {
    const moderationLogThreadIds = { ...(settings.moderationLogThreadIds ?? {}) };
    for (const key of log.keys) {
      delete moderationLogThreadIds[key];
    }

    await saveOwnerPanelSettings({
      moderationLogThreadIds
    });
  }

  await interaction.update({
    components: (await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)) as never,
    flags: componentsV2Flags
  });
}

async function createSelectedLogStarterPosts(forum: ForumChannel, log: OwnerLogDefinition): Promise<Record<string, string>> {
  if (log.scope === "giveaway") {
    return createLogStarterPosts(
      forum,
      giveawayLogSeedGroups().filter((group) => log.keys.includes(group.key)),
      "çekiliş",
      "Lexnay owner çekiliş global log gönderisi oluşturuldu."
    );
  }

  return createLogStarterPosts(
    forum,
    moderationLogSeedGroups().filter((group) => log.keys.includes(group.key)),
    "moderasyon",
    "Lexnay owner moderasyon global log gönderisi oluşturuldu."
  );
}

async function saveSelectedLogSettings(log: OwnerLogDefinition, forumId: string, threadIds: Record<string, string>): Promise<void> {
  const settings = await getOwnerPanelSettings();

  if (log.scope === "giveaway") {
    await saveOwnerPanelSettings({
      giveawayLogChannelId: undefined,
      giveawayLogForumChannelId: forumId,
      giveawayLogThreadIds: {
        ...(settings.giveawayLogThreadIds ?? {}),
        ...threadIds
      }
    });
    return;
  }

  await saveOwnerPanelSettings({
    moderationLogForumChannelId: forumId,
    moderationLogThreadIds: {
      ...(settings.moderationLogThreadIds ?? {}),
      ...threadIds
    }
  });
}

async function findOrCreateGlobalLogCategory(interaction: ButtonInteraction | StringSelectMenuInteraction): Promise<{ id: string } | null> {
  const guild = interaction.guild;
  if (!guild) {
    return null;
  }

  const existing = guild.channels.cache.find(
    (channel) =>
      channel.type === ChannelType.GuildCategory &&
      [globalLogCategoryName, "Global Log"].includes(channel.name)
  );
  if (existing) {
    return { id: existing.id };
  }

  const category = await guild.channels.create({
    name: globalLogCategoryName,
    type: ChannelType.GuildCategory,
    reason: "Lexnay global log kategorisi oluşturuldu."
  });
  return { id: category.id };
}

async function createGiveawayLogStarterPosts(forum: ForumChannel): Promise<Record<string, string>> {
  return createLogStarterPosts(
    forum,
    giveawayLogSeedGroups(),
    "çekiliş",
    "Lexnay owner çekiliş global log gönderisi oluşturuldu."
  );
}

async function createModerationLogStarterPosts(forum: ForumChannel): Promise<Record<string, string>> {
  return createLogStarterPosts(
    forum,
    moderationLogSeedGroups(),
    "moderasyon",
    "Lexnay owner moderasyon global log gönderisi oluşturuldu."
  );
}

async function createLogStarterPosts(
  forum: ForumChannel,
  groups: Array<{ key: string; label: string; description: string }>,
  scope: string,
  reason: string
): Promise<Record<string, string>> {
  const threadIds: Record<string, string> = {};

  for (const group of groups) {
    try {
      const thread = await forum.threads.create({
        name: group.label,
        message: buildLogStarterMessage(scope, group.label, group.description) as never,
        reason
      });
      threadIds[group.key] = thread.id;
      await wait(350);
    } catch (error) {
      logger.error(`Owner ${scope} log gönderisi oluşturulamadı: ${group.label}`, error);
    }
  }

  return threadIds;
}

function buildLogStarterMessage(scope: string, label: string, description: string): Record<string, unknown> {
  return {
    components: [
      container(
        textDisplay(
          [
            `## ${emoji("active")} ${label}`,
            "",
            `Bu gönderi Lexnay global ${scope} logları için ayrıldı.`,
            `İşlem türü: **${label}**`,
            description,
            "",
            "Yeni loglar bu gönderinin altına mesaj olarak yazılacak."
          ].join("\n")
        )
      )
    ] as never,
    flags: componentsV2Flags
  };
}

function giveawayLogSeedGroups(): Array<{ key: string; label: string; description: string }> {
  const descriptions: Record<string, string> = {
    "draft-created": "Yeni çekiliş taslakları burada takip edilir.",
    "giveaway-started": "Başlatılan çekilişlerin kanal, ödül ve süre bilgileri burada toplanır.",
    "giveaway-edited": "Aktif veya taslak çekilişlerde yapılan düzenlemeler burada görünür.",
    "giveaway-won": "Kazanan seçilen çekilişler ve kazanan bilgileri burada tutulur.",
    "giveaway-rerolled": "Yeniden çekilen kazanan işlemleri burada tutulur.",
    "draft-removed": "Kaldırılan taslaklar ve iptal edilen taslak işlemleri burada takip edilir.",
    requirements: "Tag, davet, mesaj, rol, boost, durum, seviye, ses ve minimum katılımcı şartı işlemleri burada toplanır.",
    "boost-actions": "Çekiliş boost katsayısı ve boost kuralı değişiklikleri burada takip edilir.",
    "message-settings": "Katılım butonu ve duyuru kanalı gibi çekiliş mesaj ayarları burada tutulur.",
    "draft-prune": "Taslak limiti nedeniyle otomatik temizlenen kayıtlar burada görünür.",
    "giveaway-cancelled": "Minimum katılımcı gibi sebeplerle iptal edilen çekilişler burada tutulur.",
    "template-created": "Kaydedilen şart şablonları burada takip edilir.",
    "template-deleted": "Silinen şart şablonları burada takip edilir.",
    "template-applied": "Çekilişe uygulanan şart şablonları burada takip edilir.",
    "manager-added": "Eklenen çekiliş yetkilisi rolleri burada takip edilir.",
    "manager-removed": "Kaldırılan çekiliş yetkilisi rolleri burada takip edilir."
  };
  const actions = [
    "create",
    "start",
    "edit",
    "end",
    "reroll",
    "cancel",
    "requirement",
    "boost",
    "message-settings",
    "draft-prune",
    "min-entries-cancel",
    "template-save",
    "template-delete",
    "template-apply",
    "manager-add-select",
    "manager-remove-select"
  ];

  return uniqueLogGroups(actions.map(giveawayLogGroup)).map((group) => ({
    ...group,
    description: descriptions[group.key] ?? "Bu çekiliş işlemine ait loglar burada takip edilir."
  }));
}

function moderationLogSeedGroups(): Array<{ key: string; label: string; description: string }> {
  const actions = ["ban", "tempban", "unban", "timeout", "untimeout", "kick", "nick", "clear", "slowmode", "lock", "unlock", "mute", "unmute", "jail", "unjail", "warn", "unwarn"];
  const descriptions: Record<string, string> = {
    ban: "Yasaklama işlemleri ve global/sunucu ceza ID bilgileri burada tutulur.",
    tempban: "Süreli yasaklama işlemleri, süre ve otomatik kaldırma bilgileri burada tutulur.",
    unban: "Yasak kaldırma işlemleri ve ilgili ceza kayıtları burada tutulur.",
    timeout: "Zaman aşımı işlemleri, süre ve sebep bilgileri burada takip edilir.",
    untimeout: "Zaman aşımı kaldırma işlemleri burada takip edilir.",
    kick: "Sunucudan atma işlemleri burada tutulur.",
    nick: "Takma ad değiştirme işlemleri burada tutulur.",
    clear: "Mesaj temizleme işlemleri, kanal ve adet bilgileri burada tutulur.",
    slowmode: "Yavaş mod işlemleri, süre ve kanal bilgileri burada takip edilir.",
    lock: "Kanal kilitleme işlemleri burada takip edilir.",
    unlock: "Kanal kilidi kaldırma işlemleri burada takip edilir.",
    mute: "Susturma işlemleri burada takip edilir.",
    unmute: "Susturma kaldırma işlemleri burada takip edilir.",
    jail: "Jail işlemleri burada takip edilir.",
    unjail: "Jail kaldırma işlemleri burada takip edilir.",
    warn: "Uyarı işlemleri burada takip edilir.",
    unwarn: "Uyarı kaldırma işlemleri burada takip edilir."
  };

  return actions.map((action) => ({
    key: normalizeModerationActionKey(action),
    label: formatModerationAction(action),
    description: descriptions[action] ?? "Bu moderasyon işlemine ait loglar burada takip edilir."
  }));
}

function uniqueLogGroups(groups: Array<{ key: string; label: string }>): Array<{ key: string; label: string }> {
  const seen = new Set<string>();
  return groups.filter((group) => {
    if (seen.has(group.key)) {
      return false;
    }

    seen.add(group.key);
    return true;
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendOwnerGiveawayLog(client: LexnayClient, payload: OwnerGiveawayLogPayload): Promise<void> {
  const guild = client.guilds.cache.get(payload.guildId);
  if (guild) await queueGuildLog(guild, "giveaway", {
    title: formatAction(payload.action), timestamp: payload.createdAt,
    fields: [{ name: "Yetkili", value: formatActor(payload.actorId, client.user?.id) },
      { name: "Çekiliş", value: payload.giveawayId ?? "Genel ayar" },
      { name: "İşlem", value: safeLogText(formatGiveawayEventSummary(payload), 1000) }]
  });
  const settings = await getOwnerPanelSettings();
  if (settings.giveawayLogForumChannelId) {
    await sendOwnerGiveawayForumLog(client, settings, payload);
  }
}

async function sendOwnerGiveawayForumLog(
  client: LexnayClient,
  settings: OwnerPanelSettings,
  payload: OwnerGiveawayLogPayload
): Promise<void> {
  const forum = await client.channels.fetch(settings.giveawayLogForumChannelId!).catch(() => null);
  if (!forum || forum.type !== ChannelType.GuildForum || !("threads" in forum)) {
    logger.warn(`Owner çekiliş log forumu bulunamadı veya forum değil: ${settings.giveawayLogForumChannelId}`);
    return;
  }

  const group = giveawayLogGroup(payload.action);
  const existingThreadId = settings.giveawayLogThreadIds?.[group.key];
  const existingThread = existingThreadId ? await client.channels.fetch(existingThreadId).catch(() => null) : null;
  const messagePayload = buildGiveawayForumLogMessage(client, payload, group.label);

  if (existingThread && "send" in existingThread) {
    await existingThread.send(messagePayload as never).catch((error) => {
      logger.error(`Owner çekiliş log postuna mesaj gönderilemedi: ${existingThreadId}`, error);
    });
    return;
  }

  try {
    const thread = await forum.threads.create({
      name: group.label,
      message: messagePayload as never,
      reason: "Lexnay owner çekiliş global log postu oluşturuldu."
    });

    await saveOwnerPanelSettings({
      giveawayLogThreadIds: {
        ...(settings.giveawayLogThreadIds ?? {}),
        [group.key]: thread.id
      }
    });
  } catch (error) {
    logger.error(`Owner çekiliş log forum postu oluşturulamadı: ${group.label}`, error);
  }
}

function buildGiveawayForumLogMessage(
  client: LexnayClient,
  payload: OwnerGiveawayLogPayload,
  groupLabel: string
): Record<string, unknown> {
  return {
    components: [
      container(
        textDisplay(
          [
            `## ${emoji("active")} ${groupLabel}`,
            `Log ID: \`${payload.id}\``,
            `Sunucu: \`${payload.guildId}\``,
            `Çekiliş: ${payload.giveawayId ? `\`${payload.giveawayId}\`` : "Genel ayar"}`,
            `İşlem: **${formatAction(payload.action)}**`,
            `Yetkili: ${formatActor(payload.actorId, client.user?.id)}`,
            `Zaman: <t:${Math.floor(payload.createdAt.getTime() / 1000)}:F>`,
            "",
            formatGiveawayEventSummary(payload)
          ].join("\n")
        ),
        buttonRow(
          button("Log ID Kopyala", `${customIdPrefix}:copy-log:${payload.id}`, ButtonStyle.Secondary, emojis.copy),
          button("Sunucu ID Kopyala", `${customIdPrefix}:copy-guild:${payload.guildId}`, ButtonStyle.Secondary, emojis.copy),
          button(
            "Çekiliş ID Kopyala",
            `${customIdPrefix}:copy-giveaway:${payload.giveawayId ?? "none"}`,
            ButtonStyle.Secondary,
            emojis.copy,
            !payload.giveawayId
          )
        )
      )
    ] as never,
    flags: componentsV2Flags
  };
}

export async function sendOwnerModerationLog(client: LexnayClient, payload: OwnerModerationLogPayload): Promise<void> {
  const guild = client.guilds.cache.get(payload.guildId);
  if (guild) await queueGuildLog(guild, "moderation", {
    title: formatModerationAction(payload.action), timestamp: payload.createdAt,
    user: client.users.cache.get(payload.actorId) ?? null,
    fields: [{ name: "Yetkili", value: formatActor(payload.actorId, client.user?.id), inline: true },
      { name: "Hedef", value: formatModerationTarget(payload), inline: true },
      { name: "Ceza ID", value: `#${payload.caseNumber}`, inline: true },
      { name: "Sebep", value: safeLogText(payload.reason) },
      { name: "Süre", value: payload.durationMs ? formatDuration(payload.durationMs) : "Yok", inline: true }]
  });
  const settings = await getOwnerPanelSettings();
  if (!settings.moderationLogForumChannelId) {
    return;
  }

  const forum = await client.channels.fetch(settings.moderationLogForumChannelId).catch(() => null);
  if (!forum || forum.type !== ChannelType.GuildForum || !("threads" in forum)) {
    logger.warn(`Owner moderasyon log forumu bulunamadı veya forum değil: ${settings.moderationLogForumChannelId}`);
    return;
  }

  const actionKey = normalizeModerationActionKey(payload.action);
  const threadName = formatModerationAction(payload.action);
  const existingThreadId = settings.moderationLogThreadIds?.[actionKey];
  const existingThread = existingThreadId ? await client.channels.fetch(existingThreadId).catch(() => null) : null;
  const messagePayload = await buildModerationForumLogMessage(client, payload);

  if (existingThread && "send" in existingThread) {
    await existingThread.send(messagePayload as never).catch((error) => {
      logger.error(`Owner moderasyon log postuna mesaj gönderilemedi: ${existingThreadId}`, error);
    });
    return;
  }

  try {
    const thread = await forum.threads.create({
      name: threadName,
      message: messagePayload as never,
      reason: "Lexnay owner moderasyon global log postu oluşturuldu."
    });

    await saveOwnerPanelSettings({
      moderationLogThreadIds: {
        ...(settings.moderationLogThreadIds ?? {}),
        [actionKey]: thread.id
      }
    });
  } catch (error) {
    logger.error(`Owner moderasyon log forum postu oluşturulamadı: ${threadName}`, error);
  }
}

async function buildModerationForumLogMessage(
  client: LexnayClient,
  payload: OwnerModerationLogPayload
): Promise<Record<string, unknown>> {
  const guild = await fetchGuildSafely(client, payload.guildId);
  const guildName = guild?.name ?? payload.guildId;
  const iconUrl = guild?.iconURL({ size: 128 }) ?? null;
  const botAvatarUrl = client.user?.displayAvatarURL({ size: 128 }) ?? undefined;
  const timestamp = Math.floor(payload.createdAt.getTime() / 1000);
  const target = formatModerationTarget(payload);
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("Moderasyon Logu")
    .setThumbnail(iconUrl)
    .addFields(
      { name: "İşlem", value: `**${formatModerationAction(payload.action)}**`, inline: true },
      { name: "Yetkili", value: formatActor(payload.actorId, client.user?.id), inline: true },
      { name: "Hedef", value: target, inline: true },
      { name: "Sebep", value: truncateEmbedValue(payload.reason), inline: false },
      { name: "Süre", value: payload.durationMs ? formatDuration(payload.durationMs) : "Yok", inline: true },
      { name: "İşlem Tarihi", value: `<t:${timestamp}:F>\n<t:${timestamp}:R>`, inline: true },
      { name: "Sunucu", value: `${escapeMarkdown(guildName)}\n\`${payload.guildId}\``, inline: true },
      { name: "Ceza ID", value: `#${payload.caseNumber}`, inline: true },
      { name: "Global ID", value: `#${payload.globalCaseNumber}`, inline: true },
      { name: "Veri", value: truncateEmbedValue(formatPayloadData(payload.metadata ?? {})), inline: false }
    )
    .setFooter(botAvatarUrl ? { text: "Lexnay Log Sistemi", iconURL: botAvatarUrl } : { text: "Lexnay Log Sistemi" })
    .setTimestamp(payload.createdAt);

  return {
    embeds: [embed],
    components: [
      copySelectMenu([
        { label: "Global ID", value: String(payload.globalCaseNumber) },
        { label: "Ceza ID", value: String(payload.caseNumber) },
        { label: "Sunucu ID", value: payload.guildId },
        { label: isChannelModerationAction(payload.action) ? "Kanal ID" : "Kullanıcı ID", value: payload.targetId }
      ]),
      buttonRow(
        button("Sunucuya Katıl", `${customIdPrefix}:join-guild:${payload.guildId}`, ButtonStyle.Primary, emojis.active)
      )
    ] as never
  };
}

async function replyCopyValue(
  interaction: ButtonInteraction,
  action: string,
  value: string | undefined
): Promise<void> {
  if (!value || value === "none") {
    await interaction.reply({
      components: [
        container(textDisplay(`## ${emoji("list")} Kopyalanacak değer yok\nBu log genel ayara ait olduğu için çekiliş ID bulunmuyor.`))
      ] as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components: [
      container(
        textDisplay(
          [
            `## ${emoji("list")} ${copyTitle(action)}`,
            "```",
            value,
            "```"
          ].join("\n")
        )
      )
    ] as never,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function replyGuildInvite(interaction: ButtonInteraction, guildId: string | undefined): Promise<void> {
  if (!guildId) {
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xed4245)
          .setTitle("Davet Oluşturulamadı")
          .setDescription("Sunucu ID bulunamadı.")
      ],
      ephemeral: true
    });
    return;
  }

  const guild = await interaction.client.guilds.fetch(guildId).catch(() => null);
  if (!guild) {
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xed4245)
          .setTitle("Davet Oluşturulamadı")
          .setDescription("Bot bu sunucuya erişemiyor.")
      ],
      ephemeral: true
    });
    return;
  }

  const invite = await getGuildInvite(guild);
  const embed = new EmbedBuilder()
    .setColor(invite.url ? 0x57f287 : 0xed4245)
    .setTitle(invite.url ? `${guild.name} Daveti` : "Davet Oluşturulamadı")
    .setThumbnail(guild.iconURL({ size: 128 }) ?? null)
    .setDescription(invite.url ? `[Sunucuya katılmak için tıkla](${invite.url})` : "Vanity URL bulunamadı ve bot tek kullanımlık davet oluşturamadı.")
    .addFields(
      { name: "Sunucu", value: `${guild.name}\n\`${guild.id}\``, inline: true },
      { name: "Davet Türü", value: invite.type, inline: true },
      { name: "Geçerlilik", value: invite.expiresAt ? `<t:${Math.floor(invite.expiresAt.getTime() / 1000)}:F>\n<t:${Math.floor(invite.expiresAt.getTime() / 1000)}:R>` : invite.url ? "Süresiz" : "Yok", inline: false }
    )
    .setTimestamp();

  await interaction.reply({
    embeds: [embed],
    ephemeral: true
  });
}

async function getGuildInvite(guild: Guild): Promise<{ url: string | null; type: string; expiresAt: Date | null }> {
  if (guild.vanityURLCode) {
    return {
      url: `https://discord.gg/${guild.vanityURLCode}`,
      type: "Vanity URL",
      expiresAt: null
    };
  }

  const selfMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!selfMember) {
    return { url: null, type: "Yok", expiresAt: null };
  }

  const channels = guild.channels.cache.filter(
    (channel) =>
      channel.type === ChannelType.GuildText ||
      channel.type === ChannelType.GuildAnnouncement ||
      channel.type === ChannelType.GuildVoice
  );

  for (const channel of channels.values()) {
    if (!("createInvite" in channel)) {
      continue;
    }

    const permissions = channel.permissionsFor(selfMember);
    if (!permissions?.has(PermissionFlagsBits.CreateInstantInvite)) {
      continue;
    }

    const invite = await channel.createInvite({
      maxAge: 300,
      maxUses: 1,
      unique: true,
      reason: "Lexnay global log paneli üzerinden tek kullanımlık davet oluşturuldu."
    });

    return {
      url: invite.url,
      type: "Tek kullanımlık davet",
      expiresAt: invite.expiresAt ?? new Date(Date.now() + 300_000)
    };
  }

  return { url: null, type: "Yok", expiresAt: null };
}

async function fetchGuildSafely(client: LexnayClient, guildId: string): Promise<Guild | null> {
  return client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
}

function escapeMarkdown(value: string): string {
  return value.replace(/([\\`*_{}[\]()#+\-.!|>])/g, "\\$1");
}

function truncateEmbedValue(value: string): string {
  return value.length > 1024 ? `${clip(value, 1021)}...` : value;
}

function buildLogForumsAlreadySetupPanel(settings: OwnerPanelSettings): Record<string, unknown>[] {
  return [
    container(
      textDisplay(
        [
          `## ${emoji("active")} Log Kanalları Zaten Kurulu`,
          "",
          "Ben bu log kanallarını zaten kurdum.",
          "",
          `Çekiliş Log Forumu: ${settings.giveawayLogForumChannelId ? `<#${settings.giveawayLogForumChannelId}>` : "Ayarlı değil"}`,
          `Moderasyon Log Forumu: ${settings.moderationLogForumChannelId ? `<#${settings.moderationLogForumChannelId}>` : "Ayarlı değil"}`,
          "",
          "Başka bir kanalla değiştirmemi veya yeniden oluşturmamı ister misin?"
        ].join("\n")
      ),
      buttonRow(
        button("Log Kanallarını Yeniden Kur", `${customIdPrefix}:force-setup-log-forums`, ButtonStyle.Danger, emojis.refresh),
        button("Log Kanallarını Değiştir", `${customIdPrefix}:change-log-forums`, ButtonStyle.Primary, emojis.edit),
        button("Panele Dön", `${customIdPrefix}:refresh`, ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

function buildOwnerNoticePanel(title: string, description: string): Record<string, unknown>[] {
  return [
    container(
      textDisplay(
        [
          `## ${emoji("reject")} ${title}`,
          "",
          description
        ].join("\n")
      ),
      buttonRow(
        button("Panele Dön", `${customIdPrefix}:refresh`, ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

function buildLogForumSelectPanel(): Record<string, unknown>[] {
  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Log Kanallarını Değiştir`,
          "",
          "Çekiliş ve moderasyon global loglarının gönderileceği forum kanallarını aşağıdan seç.",
          "Seçtiğin forum için eski post eşleşmeleri temizlenir ve yeni loglar yeni forumda açılır."
        ].join("\n")
      ),
      channelSelect(`${customIdPrefix}:giveaway-log-forum-select`, "Çekiliş log forumunu seç", [ChannelType.GuildForum]),
      channelSelect(`${customIdPrefix}:moderation-log-forum-select`, "Moderasyon log forumunu seç", [ChannelType.GuildForum]),
      buttonRow(
        button("Panele Dön", `${customIdPrefix}:refresh`, ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

function buildSingleLogSetupPanel(log: OwnerLogDefinition, currentChannelId?: string | null): Record<string, unknown>[] {
  return [
    container(
      textDisplay(
        [
          `## ${emoji("active")} ${log.label}`,
          "",
          `${emoji("list")} **${log.label}** sistemini hangi kanala kurmak istiyorsunuz?`
        ].join("\n")
      ),
      channelSelect(`${customIdPrefix}:single-log-forum-select:${log.id}`, log.label, [ChannelType.GuildForum]),
      buttonRow(
        button("Bu kanala ayarla", `${customIdPrefix}:set-current-log-forum:${log.id}`, ButtonStyle.Primary, emojis.active, !currentChannelId),
        button("Log için yeni kanal oluştur", `${customIdPrefix}:create-single-log-forum:${log.id}`, ButtonStyle.Secondary, emojis.edit),
        button("Log Kanalını Sil", `${customIdPrefix}:clear-single-log:${log.id}`, ButtonStyle.Danger, emojis.reject),
        button("Logu Deaktif Et", `${customIdPrefix}:disable-single-log:${log.id}`, ButtonStyle.Secondary, emojis.reject)
      )
    )
  ];
}

function buildGiveawayLogForumSelectPanel(): Record<string, unknown>[] {
  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Çekiliş Log Forumu`,
          "",
          "Aşağıdaki menüden global çekiliş loglarının gönderileceği forum kanalını seç.",
          "Her log türü forum içinde ayrı gönderi altında toplanır."
        ].join("\n")
      ),
      channelSelect(`${customIdPrefix}:giveaway-log-forum-select`, "Çekiliş log forumunu seç", [ChannelType.GuildForum]),
      buttonRow(
        button("Panele Dön", `${customIdPrefix}:refresh`, ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

function buildModerationLogForumSelectPanel(): Record<string, unknown>[] {
  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Moderasyon Log Forumu`,
          "",
          "Aşağıdaki menüden global moderasyon loglarının gönderileceği forum kanalını seç.",
          "Her işlem türü için forum içinde ayrı gönderi oluşturulur."
        ].join("\n")
      ),
      channelSelect(`${customIdPrefix}:moderation-log-forum-select`, "Log forumunu seç", [ChannelType.GuildForum]),
      buttonRow(
        button("Panele Dön", `${customIdPrefix}:refresh`, ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function getOwnerPanelSettings(): Promise<OwnerPanelSettings> {
  const [row] = await db.select().from(botSettings).where(eq(botSettings.key, ownerSettingsKey)).limit(1);
  return parseOwnerPanelSettings(row?.value);
}

async function saveOwnerPanelSettings(nextSettings: OwnerPanelSettings): Promise<void> {
  const currentSettings = await getOwnerPanelSettings();
  const hasGiveawayThreadIds = Object.prototype.hasOwnProperty.call(nextSettings, "giveawayLogThreadIds");
  const hasModerationThreadIds = Object.prototype.hasOwnProperty.call(nextSettings, "moderationLogThreadIds");
  const mergedSettings = {
    ...currentSettings,
    ...nextSettings,
    giveawayLogThreadIds: hasGiveawayThreadIds
      ? nextSettings.giveawayLogThreadIds
      : currentSettings.giveawayLogThreadIds,
    moderationLogThreadIds: hasModerationThreadIds
      ? nextSettings.moderationLogThreadIds
      : currentSettings.moderationLogThreadIds
  };
  const settingsToSave = compactOwnerSettings(mergedSettings);

  await db
    .insert(botSettings)
    .values({
      key: ownerSettingsKey,
      value: settingsToSave,
      updatedAt: new Date()
    })
    .onConflictDoUpdate({
      target: botSettings.key,
      set: {
        value: settingsToSave,
        updatedAt: new Date()
      }
    });
  persistDatabase();
}

function compactOwnerSettings(settings: OwnerPanelSettings): OwnerPanelSettings {
  const nextSettings: OwnerPanelSettings = {};
  for (const [key, value] of Object.entries(settings)) {
    if (value !== undefined) {
      nextSettings[key] = value;
    }
  }

  return nextSettings;
}

async function clearOwnerPanelSettings(keys: Array<keyof OwnerPanelSettings>): Promise<void> {
  const nextSettings = await getOwnerPanelSettings();
  for (const key of keys) {
    delete nextSettings[key];
  }

  await db
    .insert(botSettings)
    .values({
      key: ownerSettingsKey,
      value: nextSettings,
      updatedAt: new Date()
    })
    .onConflictDoUpdate({
      target: botSettings.key,
      set: {
        value: nextSettings,
        updatedAt: new Date()
      }
    });
  persistDatabase();
}

function parseOwnerPanelSettings(value: unknown): OwnerPanelSettings {
  if (!value || typeof value !== "object") {
    return {};
  }

  const source = value as Record<string, unknown>;
  return {
    giveawayLogChannelId: typeof source.giveawayLogChannelId === "string" ? source.giveawayLogChannelId : undefined,
    giveawayLogForumChannelId: typeof source.giveawayLogForumChannelId === "string" ? source.giveawayLogForumChannelId : undefined,
    giveawayLogThreadIds: isStringRecord(source.giveawayLogThreadIds) ? source.giveawayLogThreadIds : undefined,
    moderationLogForumChannelId: typeof source.moderationLogForumChannelId === "string" ? source.moderationLogForumChannelId : undefined,
    moderationLogThreadIds: isStringRecord(source.moderationLogThreadIds) ? source.moderationLogThreadIds : undefined
  };
}

function formatAction(action: string): string {
  const labels: Record<string, string> = {
    create: "Taslak Oluşturuldu",
    edit: "Çekiliş Düzenlendi",
    start: "Çekiliş Başlatıldı",
    end: "Çekiliş Kazanıldı",
    reroll: "Yeniden Çekildi",
    cancel: "Taslak Kaldırıldı",
    requirement: "Şart İşlemi",
    boost: "Boost İşlemi",
    "message-settings": "Mesaj Ayarları",
    "draft-prune": "Taslak Sınırı Temizliği",
    "min-entries-cancel": "Çekiliş İptal Edildi",
    "template-save": "Şablon Oluşturuldu",
    "template-delete": "Şablon Silindi",
    "template-apply": "Şablon Uygulandı",
    "manager-add-select": "Yetkili Rol Eklendi",
    "manager-remove-select": "Yetkili Rol Kaldırıldı"
  };

  return labels[action] ?? action;
}

function giveawayLogGroup(action: string): { key: string; label: string } {
  if (action === "requirement") {
    return { key: "requirements", label: "Şart İşlemleri" };
  }

  const groups: Record<string, { key: string; label: string }> = {
    create: { key: "draft-created", label: "Taslak Oluşturuldu" },
    start: { key: "giveaway-started", label: "Çekiliş Başlatıldı" },
    edit: { key: "giveaway-edited", label: "Çekiliş Düzenlendi" },
    end: { key: "giveaway-won", label: "Çekiliş Kazanıldı" },
    reroll: { key: "giveaway-rerolled", label: "Yeniden Çekildi" },
    cancel: { key: "draft-removed", label: "Taslak Kaldırıldı" },
    boost: { key: "boost-actions", label: "Boost İşlemleri" },
    "message-settings": { key: "message-settings", label: "Mesaj Ayarları" },
    "draft-prune": { key: "draft-prune", label: "Taslak Sınırı Temizliği" },
    "min-entries-cancel": { key: "giveaway-cancelled", label: "Çekiliş İptal Edildi" },
    "template-save": { key: "template-created", label: "Şablon Oluşturuldu" },
    "template-delete": { key: "template-deleted", label: "Şablon Silindi" },
    "template-apply": { key: "template-applied", label: "Şablon Uygulandı" },
    "manager-add-select": { key: "manager-added", label: "Yetkili Rol Eklendi" },
    "manager-remove-select": { key: "manager-removed", label: "Yetkili Rol Kaldırıldı" }
  };

  return groups[action] ?? { key: normalizeModerationActionKey(action), label: formatAction(action) };
}

function formatGiveawayEventSummary(payload: OwnerGiveawayLogPayload): string {
  const data = payload.data;
  const lines = [
    data.prize ? `• Ödül: **${formatInlineValue(data.prize)}**` : "",
    data.winnerCount ? `• Kazanan Sayısı: **${formatInlineValue(data.winnerCount)}**` : "",
    data.durationInput ? `• Süre: **${formatInlineValue(data.durationInput)}**` : "",
    data.channelId ? `• Kanal: ${formatDataValueForKey("channelId", data.channelId)}` : "",
    data.messageId ? `• Mesaj ID: \`${String(data.messageId)}\`` : "",
    data.entryButtonLabel ? `• Katılım Butonu: **${formatInlineValue(data.entryButtonLabel)}**` : "",
    data.roleId ? `• Rol: ${formatDataValueForKey("roleId", data.roleId)}` : "",
    data.roleIds ? `• Roller: ${formatRoleList(data.roleIds)}` : "",
    data.name ? `• Şablon: **${formatInlineValue(data.name)}**` : "",
    data.value !== undefined ? `• Değer: **${formatInlineValue(data.value)}**` : "",
    data.minEntries ? `• Minimum Katılımcı: **${formatInlineValue(data.minEntries)}**` : "",
    data.entryCount !== undefined ? `• Katılımcı Sayısı: **${formatInlineValue(data.entryCount)}**` : "",
    data.reason ? `• Sebep: **${formatInlineValue(data.reason)}**` : ""
  ].filter(Boolean);

  if (lines.length > 0) {
    return lines.join("\n");
  }

  return formatPayloadData(data);
}

function copyTitle(action: string): string {
  const labels: Record<string, string> = {
    "copy-log": "Log ID",
    "copy-guild": "Sunucu ID",
    "copy-giveaway": "Çekiliş ID",
    "copy-global": "Global ID",
    "copy-case": "Ceza ID",
    "copy-target": "Kullanıcı ID"
  };

  return labels[action] ?? "Kopyalanacak Değer";
}

function formatActor(actorId: string, botId?: string): string {
  if (actorId === "system" || actorId === botId) {
    return "**Sistem**";
  }

  return `<@${actorId}>`;
}

function formatPayloadData(value: Record<string, unknown>): string {
  const lines = Object.entries(value).map(([key, item]) => `• **${formatDataKey(key)}:** ${formatDataValueForKey(key, item)}`);
  return lines.length > 0 ? lines.join("\n") : "• Veri yok";
}

function formatDataKey(key: string): string {
  const labels: Record<string, string> = {
    prize: "Ödül",
    reason: "Sebep",
    channelId: "Kanal",
    messageId: "Mesaj",
    durationInput: "Süre",
    winnerCount: "Kazanan Sayısı",
    entryButtonLabel: "Katılım Butonu",
    roleId: "Rol",
    roleIds: "Roller",
    name: "Şablon",
    value: "Değer",
    replaced: "Üzerine Yazıldı",
    metadata: "Mesaj Ayarları",
    entryCount: "Katılımcı Sayısı",
    minEntries: "Minimum Katılımcı"
  };

  return labels[key] ?? key;
}

function formatDataValue(value: unknown): string {
  if (typeof value === "string" && /^\d{17,20}$/.test(value)) {
    return `\`${value}\``;
  }

  if (typeof value === "boolean") {
    return value ? "Evet" : "Hayır";
  }

  if (typeof value === "number") {
    return String(value);
  }

  if (value === null || value === undefined) {
    return "Yok";
  }

  if (typeof value === "object") {
    return `\`\`\`json\n${JSON.stringify(value, null, 2).slice(0, 1_200)}\n\`\`\``;
  }

  return String(value);
}

function formatInlineValue(value: unknown): string {
  if (typeof value === "string") {
    return clip(value.replace(/\s+/g, " ").trim(), 180) || "Yok";
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return formatDataValue(value);
  }

  if (value === null || value === undefined) {
    return "Yok";
  }

  return clip(JSON.stringify(value), 180);
}

function formatRoleList(value: unknown): string {
  if (!Array.isArray(value)) {
    return formatDataValue(value);
  }

  const roles = value
    .filter((item): item is string => typeof item === "string")
    .map((roleId) => `<@&${roleId}>`);

  return roles.length > 0 ? roles.join(", ") : "Yok";
}

function formatDataValueForKey(key: string, value: unknown): string {
  if (typeof value === "string" && /^\d{17,20}$/.test(value)) {
    if (key === "channelId") {
      return `<#${value}>`;
    }

    if (key === "roleId") {
      return `<@&${value}>`;
    }

    if (key === "messageId") {
      return `\`${value}\``;
    }
  }

  return formatDataValue(value);
}

function buttonRow(...buttons: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 1,
    components: buttons
  };
}

function stringSelect(
  customId: string,
  placeholder: string,
  options: Array<{
    label: string;
    value: string;
    description: string;
    emojiData: { id: string; name: string };
    default?: boolean;
  }>
): Record<string, unknown> {
  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: customId,
        placeholder,
        min_values: 1,
        max_values: 1,
        options: options.map((option) => ({
          label: option.label,
          value: option.value,
          description: option.description,
          emoji: emojiObject(option.emojiData),
          default: option.default ?? false
        }))
      }
    ]
  };
}

function copySelectMenu(options: Array<{ label: string; value: string }>): Record<string, unknown> {
  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: `${customIdPrefix}:copy-menu`,
        placeholder: "Kopyalanacak ID bilgisini seç",
        min_values: 1,
        max_values: 1,
        options: options.map((option) => ({
          label: option.label,
          value: encodeCopyMenuValue(option.label, option.value),
          description: `${option.label} değerini gösterir.`,
          emoji: emojiObject(emojis.copy)
        }))
      }
    ]
  };
}

function channelSelect(
  customId: string,
  placeholder: string,
  channelTypes: ChannelType[] = [ChannelType.GuildText, ChannelType.GuildAnnouncement]
): Record<string, unknown> {
  return {
    type: 1,
    components: [
      {
        type: 8,
        custom_id: customId,
        placeholder,
        min_values: 1,
        max_values: 1,
        channel_types: channelTypes
      }
    ]
  };
}

function button(
  label: string,
  customId: string,
  style: ButtonStyle,
  emojiData: { id: string; name: string },
  disabled = false
): Record<string, unknown> {
  return {
    type: 2,
    label,
    style,
    custom_id: customId,
    emoji: emojiObject(emojiData),
    disabled
  };
}

function emoji(key: keyof typeof emojis): string {
  return emojiMention(emojis[key]);
}

function formatShortUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  return [
    days ? `${days} gün` : "",
    hours ? `${hours} saat` : "",
    minutes ? `${minutes} dakika` : "",
    `${seconds} saniye`
  ].filter(Boolean).join(" ");
}

function encodeCopyMenuValue(label: string, value: string): string {
  return `${Buffer.from(label, "utf8").toString("base64url")}.${Buffer.from(value, "utf8").toString("base64url")}`;
}

function parseCopyMenuValue(rawValue: string | undefined): { label: string; value: string } | null {
  if (!rawValue) {
    return null;
  }

  const [label, value] = rawValue.split(".");
  if (!label || !value) {
    return null;
  }

  try {
    return {
      label: Buffer.from(label, "base64url").toString("utf8"),
      value: Buffer.from(value, "base64url").toString("utf8")
    };
  } catch {
    return null;
  }
}

function logStatusLine(label: string, active: boolean): string {
  return `• ${emoji(active ? "active" : "reject")} **${label}:** ${active ? "`Aktif`" : "`Deaktif`"}`;
}

function isLogActive(settings: OwnerPanelSettings, log: OwnerLogDefinition): boolean {
  if (log.scope === "giveaway") {
    return Boolean(settings.giveawayLogForumChannelId) && log.keys.some((key) => Boolean(settings.giveawayLogThreadIds?.[key]));
  }

  return Boolean(settings.moderationLogForumChannelId) && log.keys.some((key) => Boolean(settings.moderationLogThreadIds?.[key]));
}

function findOwnerLogDefinition(logId: string | undefined): OwnerLogDefinition | undefined {
  return ownerLogDefinitions().find((log) => log.id === logId);
}

function ownerLogDefinitions(): OwnerLogDefinition[] {
  return [
    {
      id: "ban-log",
      label: "ban-log",
      scope: "moderation",
      keys: ["ban", "unban"],
      description: "Yasaklama ve yasak kaldırma logları.",
      emojiData: emojis.list
    },
    {
      id: "mute-log",
      label: "mute-log",
      scope: "moderation",
      keys: ["timeout", "untimeout"],
      description: "Timeout ve timeout kaldırma logları.",
      emojiData: emojis.active
    },
    {
      id: "mod-log",
      label: "mod-log",
      scope: "moderation",
      keys: ["kick", "clear"],
      description: "Kick ve mesaj temizleme logları.",
      emojiData: emojis.edit
    },
    {
      id: "çekiliş-log",
      label: "çekiliş-log",
      scope: "giveaway",
      keys: giveawayLogSeedGroups().map((group) => group.key),
      description: "Çekiliş ve çekiliş ayar logları.",
      emojiData: emojis.active
    }
  ];
}

function normalizeModerationActionKey(action: string): string {
  return action.toLocaleLowerCase("tr-TR").replace(/[^a-z0-9_-]/gi, "-");
}

function formatModerationAction(action: string): string {
  const labels: Record<string, string> = {
    ban: "Yasaklama",
    tempban: "Geçici Yasaklama",
    unban: "Yasak Kaldırma",
    timeout: "Zaman Aşımı",
    untimeout: "Zaman Aşımı Kaldırma",
    kick: "Sunucudan Atma",
    nick: "Takma Ad Değiştirme",
    clear: "Mesaj Temizleme",
    slowmode: "Yavaş Mod",
    lock: "Kanal Kilidi",
    unlock: "Kanal Kilidi Kaldırma",
    mute: "Susturma",
    unmute: "Susturma Kaldırma",
    jail: "Jail",
    unjail: "Jail Kaldırma",
    warn: "Uyarı",
    unwarn: "Uyarı Kaldırma"
  };

  return labels[action] ?? action;
}

function isChannelModerationAction(action: string): boolean {
  return action === "clear" || action === "slowmode" || action === "lock" || action === "unlock";
}

function formatModerationTarget(payload: OwnerModerationLogPayload): string {
  if (isChannelModerationAction(payload.action)) {
    return `<#${payload.targetId}>\n\`${payload.targetId}\``;
  }

  return `<@${payload.targetId}>\n\`${payload.targetId}\``;
}

function formatModerationStatus(status: string): string {
  const labels: Record<string, string> = {
    active: "Aktif",
    revoked: "Kaldırıldı",
    completed: "Tamamlandı"
  };

  return labels[status] ?? status;
}

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(Math.floor(milliseconds / 1_000), 1);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return [
    days ? `${days} Gün` : "",
    hours ? `${hours} Saat` : "",
    minutes ? `${minutes} Dakika` : "",
    seconds ? `${seconds} Saniye` : ""
  ].filter(Boolean).join(" ");
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object") {
    return false;
  }

  return Object.values(value as Record<string, unknown>).every((item) => typeof item === "string");
}
