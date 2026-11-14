import { clip } from "./text.js";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  AuditLogEvent,
  ActionRowBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  WebhookType,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildBasedChannel,
  type Guild,
  type GuildMember,
  type Message,
  type ModalActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type PartialUser,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction,
  type User,
  type Webhook
} from "discord.js";
import { db, persistDatabase } from "../database/index.js";
import {
  protectionSettings,
  type ProtectionRoleExemptions,
  type RoleExemptionKey,
  type CapsProtectionAction,
  type EmojiProtectionAction,
  type EveryoneProtectionAction,
  type LinkProtectionAction,
  type LinkProtectionMode,
  type MentionProtectionAction,
  type SpamProtectionAction,
  type WebhookProtectionAction,
  type WebhookProtectionMode
} from "../database/schema/index.js";
import { emojiler, emojiMention, type LexnayEmoji } from "../emojiler.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { config } from "../config.js";
import { isOwner } from "./ownerOnly.js";
import { getAdvancedProtection } from "./advancedProtection.js";
import { findProfanity, getProfanitySettings, type ProfanitySettings } from "./profanity.js";
import { applyViolationConsequences } from "./protectionEscalation.js";
import { logger } from "./logger.js";
import { showGuildLogPanel } from "./guildLogPanel.js";
import { getGuildLogSettings, logChannelSummary } from "./guildLogSettings.js";
import { logProtectionEvent, safeLogText } from "./guildLogDelivery.js";
import {
  getAntinukeSettings,
  saveAntinukeSettings,
  antinukeActionDisplayName,
  type AntinukeAction,
  type AntinukeSettings
} from "./antiNukeService.js";
import { EmojiSpamTracker, clampEmojiLimit, emojiLimits, type EmojiHit } from "./emojiSpam.js";
import { clearManagerAlerts, managerAlertStatus, recordManagerAlert, requireAlertAdministrator, sendManagerAlertTest } from "./managerAlerts.js";
import { acquireProtectionAction } from "./protectionActionLock.js";
import { exemptionPageSize, hasExemptRole, isRoleExemptionKey, maxExemptRoles, normalizeRoleExemptions } from "./protectionExemptions.js";
import { recordHealthEvent } from "./serverHealth.js";

const customIdPrefix = "lexnay-protection";
const defaultLinkActions: LinkProtectionAction[] = ["delete"];
const defaultMentionActions: MentionProtectionAction[] = ["delete"];
const defaultSpamActions: SpamProtectionAction[] = ["delete"];
const defaultCapsActions: CapsProtectionAction[] = ["delete"];
const defaultWebhookActions: WebhookProtectionAction[] = ["delete", "warn"];
const defaultEveryoneActions: EveryoneProtectionAction[] = ["delete", "warn"];
const maxTimeoutSeconds = 28 * 24 * 60 * 60;
const maxMentionLimit = 50;
const maxSpamMessageLimit = 20;
const maxSpamWindowSeconds = 60;
const maxSpamDuplicateLimit = 10;
const minCapsPercent = 50;
const maxCapsPercent = 100;
const minCapsLetters = 4;
const maxCapsLetters = 100;
const minWebhookRecentSeconds = 5;
const maxWebhookRecentSeconds = 120;
const settingsCacheTtlMs = 15_000;

type ProtectionSource = ChatInputCommandInteraction | Message;

type ProtectionComponentInteraction =
  | ButtonInteraction
  | ModalSubmitInteraction
  | RoleSelectMenuInteraction
  | StringSelectMenuInteraction;

type ProtectionKey =
  | "link"
  | "spam"
  | "caps"
  | "emoji"
  | "mention"
  | "webhook"
  | "everyone"
  | "antinuke"
  | "manager-alert"
  | "log";

type LinkProtectionSettings = {
  guildId: string;
  roleExemptions: ProtectionRoleExemptions;
  managerAlertsEnabled: boolean;
  managerAlertCooldownSeconds: number;
  managerAlertGeneration: number;
  linkEnabled: boolean;
  linkMode: LinkProtectionMode;
  linkActions: LinkProtectionAction[];
  linkTimeoutSeconds: number;
  spamEnabled: boolean;
  spamMessageLimit: number;
  spamWindowSeconds: number;
  spamDuplicateLimit: number;
  spamActions: SpamProtectionAction[];
  spamTimeoutSeconds: number;
  capsEnabled: boolean;
  capsPercent: number;
  capsMinLetters: number;
  capsActions: CapsProtectionAction[];
  capsTimeoutSeconds: number;
  emojiEnabled: boolean;
  emojiMessageLimit: number;
  emojiWindowLimit: number;
  emojiWindowSeconds: number;
  emojiActions: EmojiProtectionAction[];
  emojiTimeoutSeconds: number;
  webhookEnabled: boolean;
  webhookMode: WebhookProtectionMode;
  webhookActions: WebhookProtectionAction[];
  webhookTimeoutSeconds: number;
  webhookRecentSeconds: number;
  everyoneEnabled: boolean;
  everyoneActions: EveryoneProtectionAction[];
  everyoneTimeoutSeconds: number;
  everyoneAffectWebhooks: boolean;
  mentionEnabled: boolean;
  mentionLimit: number;
  mentionActions: MentionProtectionAction[];
  mentionTimeoutSeconds: number;
  updatedAt: Date;
};

type SpamHit = {
  triggered: boolean;
  reason: string;
  messageCount: number;
  duplicateCount: number;
};

type CapsHit = {
  triggered: boolean;
  totalLetters: number;
  uppercaseLetters: number;
  percent: number;
};

type WebhookAuditContext = {
  id: string;
  action: "create" | "update";
  targetId: string | null;
  executor: User | PartialUser | null;
  createdTimestamp: number;
};

type EveryoneHit = {
  target: "@everyone" | "@here" | "@everyone/@here";
};

const settingsCache = new Map<string, { settings: LinkProtectionSettings; expiresAt: number }>();
const spamBuckets = new Map<string, Array<{ at: number; content: string }>>();
const emojiTracker = new EmojiSpamTracker();
const messageChecks = new Map<string, { version: string; result: boolean; expires: number }>();
const messageWork = new Map<string, Promise<boolean>>();
const warningTimes = new Map<string, number>();

const emojis = {
  shield: emojiMention(emojiler.protection.shield),
  reject: emojiMention(emojiler.protection.reject),
  list: emojiMention(emojiler.protection.list),
  link: emojiMention(emojiler.protection.link),
  warning: emojiMention(emojiler.protection.warning),
  message: emojiMention(emojiler.protection.message),
  system: emojiMention(emojiler.protection.system)
} as const;

const protectionItems: Array<{
  key: ProtectionKey;
  title: string;
  summary: string;
  description: string;
}> = [
  {
    key: "link",
    title: "Link Engel",
    summary: "Link engelleme ayarları",
    description: "Mesajlardaki linkleri ve Discord davetlerini seçilen moda göre engeller."
  },
  {
    key: "spam",
    title: "Spam Engel",
    summary: "Spam engelleme ayarları",
    description: "Kısa sürede çok mesaj veya aynı mesaj tekrarı atan kullanıcıları yakalar."
  },
  {
    key: "caps",
    title: "Büyük Harf",
    summary: "Büyük harf engelleme ayarları",
    description: "Mesajdaki büyük harf oranı belirlenen sınırı aşarsa işlem uygular."
  },
  {
    key: "emoji",
    title: "Emoji Spam",
    summary: "Emoji spam engelleme ayarları",
    description: "Mesaj başına ve kısa sürede gönderilen toplam emoji sayısını sınırlar."
  },
  {
    key: "mention",
    title: "Mention Spam",
    summary: "Mention spam engelleme ayarları",
    description: "Bir mesajdaki kullanıcı ve rol etiketlerini sınırlayarak mention spamini engeller."
  },
  {
    key: "webhook",
    title: "Webhook Engel",
    summary: "Webhook engelleme ayarları",
    description: "İzinsiz webhook oluşturma, düzenleme ve webhook mesajı saldırılarını temizler."
  },
  {
    key: "everyone",
    title: "@everyone/@here Engel",
    summary: "Toplu etiket engelleme ayarları",
    description: "@everyone ve @here kullanımını normal mesajlarda ve webhook mesajlarında sınırlar."
  },
  {
    key: "antinuke",
    title: "Anti-Nuke",
    summary: "Sunucu baskını ve yetkili koruması",
    description: "Rol/kanal silme, toplu ban/kick, bot ekleme ve tehlikeli yetki açma saldırılarını anında engeller."
  },
  {
    key: "manager-alert",
    title: "Yönetici Bildirim",
    summary: "Yetkili bilgilendirme ayarları",
    description: "Koruma ihlallerini yöneticilere DM ile bildirir; doğrulanmış hedeflere DM üzerinden müdahale edilir."
  },
  {
    key: "log",
    title: "Log Kanalı",
    summary: "Sunucu olayları ve log kanalları",
    description: "Mesaj, ses, üye, moderasyon ve koruma kayıtlarını yönetir."
  }
];

export function isProtectionComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

const activeKeys = ["link", "spam", "caps", "emoji", "mention", "webhook", "everyone"] as const;
type ActiveProtectionKey = typeof activeKeys[number];
type EnabledSetting = "linkEnabled" | "spamEnabled" | "capsEnabled" | "emojiEnabled" | "mentionEnabled" | "webhookEnabled" | "everyoneEnabled";
type ActionSetting = "linkActions" | "spamActions" | "capsActions" | "emojiActions" | "mentionActions" | "webhookActions" | "everyoneActions";
type ProtectionSession = {
  id: string; ownerId: string; guildId: string; messageId: string; revision: number;
  expires: number; key: ProtectionKey | null; editing: boolean; help: boolean; settingsVersion: string;
  roleView: boolean; rolePage: number; rolePageIds: string[]; confirmRoleClear: boolean;
};
const protectionSessions = new Map<string, ProtectionSession>();
const protectionLocks = new Set<string>();
const panelLifetime = 15 * 60_000;

function newProtectionSession(guildId: string, ownerId: string): ProtectionSession {
  for (const [id, value] of protectionSessions) if (value.expires <= Date.now()) protectionSessions.delete(id);
  if (protectionSessions.size >= 1000) protectionSessions.delete(protectionSessions.keys().next().value!);
  const session: ProtectionSession = { id: randomBytes(6).toString("hex"), guildId, ownerId, messageId: "",
    revision: 0, expires: Date.now() + panelLifetime, key: null, editing: false, help: false, settingsVersion: "",
    roleView: false, rolePage: 0, rolePageIds: [], confirmRoleClear: false };
  protectionSessions.set(session.id, session);
  return session;
}

function protectionId(session: ProtectionSession, action: string): string {
  return [customIdPrefix, action, session.ownerId, session.id, session.revision].join(":");
}

function settingsVersion(settings: LinkProtectionSettings): string {
  const { updatedAt: _updatedAt, ...values } = settings;
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

async function requireProtectionManager(guild: Guild, userId: string): Promise<void> {
  const member = await guild.members.fetch({ user: userId, force: true });
  if (!isOwner(userId) && userId !== guild.ownerId && !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
    throw new Error("Koruma ayarları için Sunucuyu Yönet yetkisi gerekiyor.");
  }
}

function protectionNotice(user: User, description: string, success = false): EmbedBuilder {
  return new EmbedBuilder().setColor(success ? 0x2ecc71 : 0xe74c3c)
    .setTitle(emojiMention(success ? emojiler.common.approve : emojiler.protection.warning) + " Koruma Paneli")
    .setDescription(safeLogText(description, 2000)).setFooter({ text: user.username, iconURL: user.displayAvatarURL({ size: 128 }) });
}

export async function showProtectionPanel(source: ProtectionSource, _client: LexnayClient, help = false, initialKey?: ProtectionKey): Promise<void> {
  const user = "author" in source ? source.author : source.user;
  if (!source.guild) {
    await source.reply({ embeds: [protectionNotice(user, "Koruma paneli yalnızca sunucuda kullanılabilir.")] });
    return;
  }
  const loading = { embeds: [protectionNotice(user, "Ayarlar yükleniyor...", true)], components: [], allowedMentions: { parse: [] as never[] } };
  const message = "author" in source ? await source.reply(loading) : null;
  if (!("author" in source)) await source.deferReply();
  try {
    await requireProtectionManager(source.guild, user.id);
    const session = newProtectionSession(source.guild.id, user.id);
    session.help = help;
    if (initialKey) session.key = initialKey;
    const payload = await renderProtectionPanel(source.guild, user, session);
    const sent = message ? await message.edit(payload) : !("author" in source) ? await source.editReply(payload) : null;
    if (sent) session.messageId = sent.id;
  } catch (error) {
    const payload = { embeds: [protectionNotice(user, formatError(error))], components: [] };
    if (message) await message.edit(payload);
    else if (!("author" in source)) await source.editReply(payload);
  }
}

export async function handleProtectionComponent(interaction: ProtectionComponentInteraction, _client: LexnayClient): Promise<void> {
  const [, action, ownerId, token, revision] = interaction.customId.split(":");
  const deny = async (text: string) => {
    await interaction.reply({ embeds: [protectionNotice(interaction.user, text)], flags: MessageFlags.Ephemeral });
  };
  if (!ownerId || ownerId !== interaction.user.id) { await deny("Bu koruma paneli sana ait değil."); return; }
  if (!interaction.guild) { await deny("Bu panel yalnızca sunucuda kullanılabilir."); return; }
  let session = token ? protectionSessions.get(token) : undefined;
  // The log panel's return button creates a new session bound to that message.
  if (!token && action === "back" && interaction.isButton()) {
    session = newProtectionSession(interaction.guild.id, ownerId);
    session.messageId = interaction.message.id;
  }
  if (!session || session.expires <= Date.now()) { await deny("Panelin süresi doldu. Koruma panelini yeniden açın."); return; }
  if (session.guildId !== interaction.guild.id || session.ownerId !== ownerId || session.messageId !== interaction.message?.id) {
    await deny("Bu panel bu mesajda kullanılamaz."); return;
  }
  if ((token && String(session.revision) !== revision) || protectionLocks.has(session.guildId)) {
    await deny("Panel değişti veya bir işlem sürüyor. Güncel paneli kullanın."); return;
  }
  protectionLocks.add(session.guildId);
  const modalOpening = (action === "numbers" || action === "antinuke-numbers") && interaction.isButton();
  try {
    if (!modalOpening) {
      if (interaction.isModalSubmit()) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await interaction.message!.edit({ embeds: [protectionNotice(interaction.user, "Ayarlar kaydediliyor...", true)], components: [] });
      }
      else await interaction.update({ embeds: [protectionNotice(interaction.user, "Güncelleniyor...", true)], components: [] });
    }
    await requireProtectionManager(interaction.guild, ownerId);
    let settings = await getLinkProtectionSettings(session.guildId, true);
    const mutating = [
      "toggle", "mode", "actions", "save-numbers", "alert-toggle", "alert-cooldown",
      "roles-add", "roles-remove", "roles-clear-confirm",
      "antinuke-toggle", "antinuke-action", "antinuke-revert", "antinuke-dm", "antinuke-save-numbers", "antinuke-wl-role"
    ].includes(action ?? "");
    if ((mutating || modalOpening) && session.settingsVersion !== settingsVersion(settings)) {
      throw new Error("Ayarlar başka bir panelde değişti. Yenile ile güncel ayarları alın.");
    }
    const key = session.key && isActiveProtectionKey(session.key) ? session.key : null;
    if (modalOpening) {
      if (action === "antinuke-numbers") {
        const an = await getAntinukeSettings(session.guildId, true);
        const modal = new ModalBuilder().setCustomId(protectionId(session, "antinuke-save-numbers")).setTitle("Anti-Nuke Limit Ayarları");
        modal.addComponents(
          modalRow(new TextInputBuilder().setCustomId("chLimit").setLabel("Kanal Silme Limiti (Adet)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3).setValue(String(an.channelDeleteLimit))),
          modalRow(new TextInputBuilder().setCustomId("rLimit").setLabel("Rol Silme Limiti (Adet)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3).setValue(String(an.roleDeleteLimit))),
          modalRow(new TextInputBuilder().setCustomId("bLimit").setLabel("Toplu Ban Limiti (Adet)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3).setValue(String(an.banLimit))),
          modalRow(new TextInputBuilder().setCustomId("kLimit").setLabel("Toplu Kick Limiti (Adet)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3).setValue(String(an.kickLimit))),
          modalRow(new TextInputBuilder().setCustomId("winSec").setLabel("Zaman Penceresi (Saniye)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3).setValue(String(an.windowSeconds)))
        );
        await interaction.showModal(modal);
        return;
      }
      if (!key || !session.editing || session.roleView) throw new Error("Önce bir sistemin ayarlarını açın.");
      const fields = numericFields(key, settings);
      if (!fields.length) throw new Error("Bu işlem için süre veya limit ayarı yok.");
      const modal = new ModalBuilder().setCustomId(protectionId(session, "save-numbers")).setTitle("Süre ve Limit Ayarları");
      for (const field of fields) modal.addComponents(modalRow(new TextInputBuilder().setCustomId(field.id)
        .setLabel(field.label).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10)
        .setValue(String(settings[field.setting]))));
      await interaction.showModal(modal);
      return;
    }
    session.revision++;
    if (action === "select" && interaction.isStringSelectMenu()) {
      const selected = protectionItems.find((item) => item.key === interaction.values[0]);
      if (!selected) throw new Error("Geçersiz koruma sistemi.");
      if (selected.key === "log") {
        await showGuildLogPanel(interaction);
        protectionSessions.delete(session.id);
        return;
      }
      session.key = selected.key; session.editing = false; session.help = false;
      session.roleView = false; session.rolePage = 0; session.rolePageIds = []; session.confirmRoleClear = false;
    } else if (action === "back") {
      if (session.confirmRoleClear) session.confirmRoleClear = false;
      else if (session.roleView) { session.roleView = false; session.rolePageIds = []; }
      else if (session.editing) session.editing = false;
      else { session.key = null; session.help = false; }
    } else if (action === "help") session.help = true;
    else if (action?.startsWith("roles") && key && isRoleExemptionKey(key)) {
      if (action === "roles" && interaction.isButton()) {
        session.roleView = true; session.rolePage = 0; session.confirmRoleClear = false;
      } else {
        if (!session.roleView) throw new Error("Önce Muaf Roller bölümünü açın.");
        const changingRoles = ["roles-add", "roles-remove", "roles-clear-confirm"].includes(action);
        const currentRoles = changingRoles ? await interaction.guild.roles.fetch() : null;
        if (changingRoles) await requireProtectionManager(interaction.guild, ownerId);
        const current = settings.roleExemptions[key] ?? [];
        if (action === "roles-clear" && interaction.isButton() && current.length) session.confirmRoleClear = true;
        else if (action === "roles-clear-confirm" && interaction.isButton() && session.confirmRoleClear) {
          settings = await saveLinkProtectionSettings({ ...settings, roleExemptions: { ...settings.roleExemptions, [key]: [] } });
          session.confirmRoleClear = false; session.rolePage = 0;
        } else if (session.confirmRoleClear) throw new Error("Önce temizleme işlemini onaylayın veya geri dönün.");
        else if (action === "roles-add" && interaction.isRoleSelectMenu()) {
          const selected = [...new Set(interaction.values)];
          if (!selected.length || interaction.values.length > exemptionPageSize) throw new Error("Bir seferde 1-25 rol seçin.");
          if (selected.some((id) => id === session.guildId)) throw new Error("@everyone muaf rol seçilemez. Tüm üyeler için durdurmak istersen korumayı kapatabilirsin.");
          if (selected.some((id) => !/^\d{17,20}$/.test(id) || !currentRoles!.has(id))) throw new Error("Seçilen rollerden biri silinmiş veya bu sunucuya ait değil. Rolleri yenileyin.");
          const next = [...new Set([...current, ...selected])];
          if (next.length > maxExemptRoles) throw new Error("Bir korumaya en fazla " + maxExemptRoles + " muaf rol eklenebilir.");
          settings = await saveLinkProtectionSettings({ ...settings, roleExemptions: { ...settings.roleExemptions, [key]: next } });
        } else if (action === "roles-remove" && interaction.isStringSelectMenu()) {
          const selected = [...new Set(interaction.values)];
          if (!selected.length || interaction.values.length > exemptionPageSize || selected.some((id) => !session.rolePageIds.includes(id) || !current.includes(id))) {
            throw new Error("Yalnız bu sayfada gösterilen muaf roller kaldırılabilir. Paneli yenileyin.");
          }
          settings = await saveLinkProtectionSettings({ ...settings, roleExemptions: { ...settings.roleExemptions, [key]: current.filter((id) => !selected.includes(id)) } });
        } else if ((action === "roles-prev" || action === "roles-next") && interaction.isButton()) {
          session.rolePage += action === "roles-prev" ? -1 : 1;
        } else throw new Error("Geçersiz muaf rol işlemi.");
      }
    }
    else if (session.key === "manager-alert" && ["alert-toggle", "alert-cooldown", "alert-test"].includes(action ?? "")) {
      await requireAlertAdministrator(interaction.guild, ownerId);
      if (action === "alert-toggle") {
        settings = await saveLinkProtectionSettings({ ...settings, managerAlertsEnabled: !settings.managerAlertsEnabled });
        await clearManagerAlerts(interaction.guild.id);
      } else if (action === "alert-cooldown" && interaction.isStringSelectMenu()) {
        const seconds = Number(interaction.values[0]);
        if (![30, 60, 120, 300, 600, 1800, 3600].includes(seconds)) throw new Error("Geçersiz bildirim aralığı.");
        settings = await saveLinkProtectionSettings({ ...settings, managerAlertCooldownSeconds: seconds });
      } else if (action === "alert-test") {
        await sendManagerAlertTest(interaction.guild, interaction.user);
        await interaction.followUp({ embeds: [protectionNotice(interaction.user, "Test bildirimi DM'ne gönderildi.", true)], flags: MessageFlags.Ephemeral });
      } else throw new Error("Geçersiz bildirim ayarı.");
    }
    else if (session.key === "antinuke" || action?.startsWith("antinuke")) {
      if (action === "antinuke-toggle" && interaction.isButton()) {
        const an = await getAntinukeSettings(session.guildId, true);
        await saveAntinukeSettings(session.guildId, { enabled: !an.enabled });
      } else if (action === "antinuke-action" && interaction.isStringSelectMenu()) {
        const newAction = interaction.values[0] as AntinukeAction;
        await saveAntinukeSettings(session.guildId, { action: newAction });
      } else if (action === "antinuke-revert" && interaction.isButton()) {
        const an = await getAntinukeSettings(session.guildId, true);
        await saveAntinukeSettings(session.guildId, { revertChanges: !an.revertChanges });
      } else if (action === "antinuke-dm" && interaction.isButton()) {
        const an = await getAntinukeSettings(session.guildId, true);
        await saveAntinukeSettings(session.guildId, { dmAlerts: !an.dmAlerts });
      } else if (action === "antinuke-wl-role" && interaction.isRoleSelectMenu()) {
        const selected = [...new Set(interaction.values)];
        const an = await getAntinukeSettings(session.guildId, true);
        let next = [...an.whitelistRoleIds];
        for (const id of selected) {
          if (id === session.guildId) continue;
          if (next.includes(id)) {
            next = next.filter((r) => r !== id);
          } else {
            next.push(id);
          }
        }
        await saveAntinukeSettings(session.guildId, { whitelistRoleIds: next });
      } else if (action === "antinuke-save-numbers" && interaction.isModalSubmit()) {
        const chLimit = Math.max(1, Math.min(50, parseInt(interaction.fields.getTextInputValue("chLimit")) || 3));
        const rLimit = Math.max(1, Math.min(50, parseInt(interaction.fields.getTextInputValue("rLimit")) || 3));
        const bLimit = Math.max(1, Math.min(50, parseInt(interaction.fields.getTextInputValue("bLimit")) || 3));
        const kLimit = Math.max(1, Math.min(50, parseInt(interaction.fields.getTextInputValue("kLimit")) || 3));
        const winSec = Math.max(1, Math.min(60, parseInt(interaction.fields.getTextInputValue("winSec")) || 10));
        await saveAntinukeSettings(session.guildId, {
          channelDeleteLimit: chLimit,
          channelCreateLimit: chLimit,
          roleDeleteLimit: rLimit,
          roleCreateLimit: rLimit,
          banLimit: bLimit,
          kickLimit: kLimit,
          windowSeconds: winSec
        });
      }
    }
    else if (action === "options" && key && !session.roleView) session.editing = true;
    else if (action === "toggle" && key && !session.roleView) {
      const field = (key + "Enabled") as EnabledSetting;
      settings = await saveLinkProtectionSettings({ ...settings, [field]: !settings[field] });
    } else if (action === "mode" && session.editing && !session.roleView && interaction.isStringSelectMenu() && (key === "link" || key === "webhook")) {
      const value = interaction.values[0];
      if (key === "link" ? value !== "all" && value !== "discord" : value !== "strict" && value !== "suspicious") throw new Error("Geçersiz mod.");
      settings = await saveLinkProtectionSettings({ ...settings, [key + "Mode"]: value });
    } else if (action === "actions" && session.editing && !session.roleView && key && interaction.isStringSelectMenu()) {
      const actions = parseActions(interaction.values.join(","));
      if (!actions.length || interaction.values.length > 3) throw new Error("En az bir geçerli işlem seçin.");
      settings = await saveLinkProtectionSettings({ ...settings, [key + "Actions"]: actions });
    } else if (action === "save-numbers" && session.editing && !session.roleView && key && interaction.isModalSubmit()) {
      const next = { ...settings };
      for (const field of numericFields(key, settings)) {
        const raw = interaction.fields.getTextInputValue(field.id).trim();
        const value = Number(raw);
        if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < field.min || value > field.max) {
          throw new Error(field.label + ": " + field.min + "-" + field.max + " arasında tam sayı girin.");
        }
        next[field.setting] = value;
      }
      settings = await saveLinkProtectionSettings(next);
    } else if (action !== "refresh") throw new Error("Geçersiz panel işlemi.");
    if (action === "refresh") session.confirmRoleClear = false;
    session.expires = Date.now() + panelLifetime;
    const payload = await renderProtectionPanel(interaction.guild, interaction.user, session);
    if (interaction.isModalSubmit()) {
      await interaction.message!.edit(payload);
      await interaction.editReply({ embeds: [protectionNotice(interaction.user, "Ayarlar kaydedildi.", true)] });
    } else await interaction.editReply(payload);
  } catch (error) {
    const notice = protectionNotice(interaction.user, formatError(error));
    if (interaction.isModalSubmit() && interaction.deferred) {
      await interaction.editReply({ embeds: [notice] });
      const payload = await renderProtectionPanel(interaction.guild, interaction.user, session);
      await interaction.message?.edit(payload).catch(() => null);
    } else if (interaction.replied || interaction.deferred) {
      await interaction.editReply({ embeds: [notice], components: [protectionButtons([
        protectionButton(session, "refresh", "Yenile", emojiler.common.refresh),
        protectionButton(session, "back", "Geri", emojiler.common.list)
      ])] as never });
    } else await deny(formatError(error));
  } finally { protectionLocks.delete(session.guildId); }
}

export async function handleProtectionMessage(message: Message, _client: LexnayClient, edited = false): Promise<boolean> {
  if (!message.guild || message.author.id === message.client.user?.id) return false;
  const key = message.guild.id + ":" + message.id;
  const version = (message.editedTimestamp ?? 0) + ":" + createHash("sha256").update(message.content).digest("hex");
  const previous = messageChecks.get(key);
  if (previous?.version === version && previous.expires > Date.now()) return previous.result;
  const task = (messageWork.get(key) ?? Promise.resolve(false)).catch(() => false).then(async () => {
    const checked = messageChecks.get(key);
    if (checked?.version === version && checked.expires > Date.now()) return checked.result;
    const result = await processProtectionMessage(message, edited);
    if (messageChecks.size >= 10_000) messageChecks.delete(messageChecks.keys().next().value!);
    messageChecks.set(key, { version, result, expires: Date.now() + 60_000 });
    return result;
  });
  messageWork.set(key, task);
  try { return await task; }
  finally { if (messageWork.get(key) === task) messageWork.delete(key); }
}

async function processProtectionMessage(message: Message, edited: boolean): Promise<boolean> {
  if (message.webhookId) return handleWebhookProtectionMessage(message);
  if (isOwner(message.author.id)) return false;
  const advanced = getAdvancedProtection(message.guild!.id);
  if (message.author.bot) {
    // Bots are scanned only when enabled, never for allowed bots, and never for replies to a user's command.
    const interactionReply = (message as { interactionMetadata?: unknown }).interactionMetadata ?? message.interaction;
    if (!advanced.bots.enabled || advanced.bots.allowedBotIds.includes(message.author.id) || interactionReply) return false;
  }
  const settings = await getLinkProtectionSettings(message.guild!.id);
  const profanity = getProfanitySettings(message.guild!.id);
  if (!profanity.enabled && !activeKeys.some((key) => settings[(key + "Enabled") as EnabledSetting])) return false;
  // New messages carry member roles; edits can refer to a stale or swept member.
  const member = edited && Object.values(settings.roleExemptions).some((ids) => ids.length)
    ? await message.guild!.members.fetch({ user: message.author.id, force: true, cache: false }).catch(() => null)
    : message.member ?? await message.guild!.members.fetch(message.author.id).catch(() => null);
  const rules: MessageProtectionRule[] = [];
  const botRules: readonly RoleExemptionKey[] = ["link", "spam", "mention", "everyone"]; // Bots are also checked for profanity below.
  const eligible = (key: RoleExemptionKey) => (!message.author.bot || botRules.includes(key)) && settings[(key + "Enabled") as EnabledSetting] && !isMessageRuleBypassed(member, key, settings);
  // Staff are exempt from normal limits but still answer to a much higher flood limit.
  const staffFlood = !message.author.bot && !edited && advanced.staff.enabled && settings.spamEnabled && member !== null &&
    member.id !== message.guild!.ownerId && !isOwner(member.id) && isProtectionBypassed(member) &&
    !hasExemptRole(member, settings.guildId, settings.roleExemptions.spam ?? []);
  if (!eligible("spam") && !staffFlood) spamBuckets.delete(`${message.guildId}:${message.channelId}:${message.author.id}`);
  if (!eligible("emoji")) emojiTracker.resetChannelMember(message.guild!.id, message.channelId, message.author.id);
  const everyone = eligible("everyone") ? detectEveryoneMention(message.content) : null;
  if (everyone) rules.push({ key: "everyone", reason: "Toplu Etiket",
    warning: (deleted) => sendEveryoneWarning(message, settings, everyone, deleted) });
  if (eligible("link") && matchesLinkMode(message.content, settings.linkMode)) rules.push({
    key: "link", reason: "Link Engel",
    warning: (deleted) => sendLinkWarning(message, settings, deleted)
  });
  if (eligible("spam") && !edited) {
    const hit = recordSpamMessage(message, settings);
    if (hit.triggered) rules.push({ key: "spam", reason: "Spam Engel",
      warning: (deleted) => sendSpamWarning(message, settings, hit, deleted) });
  }
  if (staffFlood) {
    const limit = (value: number) => Math.min(maxSpamMessageLimit, value * advanced.staff.multiplier);
    const scaled = { ...settings, spamMessageLimit: limit(settings.spamMessageLimit), spamDuplicateLimit: limit(settings.spamDuplicateLimit) };
    const hit = recordSpamMessage(message, scaled);
    if (hit.triggered) rules.push({ key: "spam", reason: "Yetkili Flood", staff: true,
      warning: (deleted) => sendSpamWarning(message, scaled, hit, deleted) });
  }
  if (eligible("mention") && countMentions(message) > settings.mentionLimit) rules.push({
    key: "mention", reason: "Mention Spam",
    warning: (deleted) => sendMentionWarning(message, settings, countMentions(message), deleted)
  });
  if (eligible("caps")) {
    const hit = detectCapsMessage(message.content, settings);
    if (hit.triggered) rules.push({ key: "caps", reason: "Büyük Harf",
      warning: (deleted) => sendCapsWarning(message, settings, hit, deleted) });
  }
  if (eligible("emoji")) {
    const hit = emojiTracker.check(message, settings);
    if (hit.triggered) rules.push({ key: "emoji",
      reason: "Emoji Spam (" + hit.messageCount + "/" + settings.emojiMessageLimit + " emoji" +
        (settings.emojiWindowLimit ? "; " + settings.emojiWindowSeconds + " sn: " + hit.windowCount + "/" + settings.emojiWindowLimit : "") + ")",
      warning: (deleted) => sendEmojiWarning(message, settings, hit, deleted) });
  }
  if (profanity.enabled && !isProfanityExempt(message, member, profanity) && findProfanity(message.content, profanity)) rules.push({
    key: "profanity", reason: "Küfür Filtresi",
    custom: {
      actions: profanity.actions, timeoutSeconds: profanity.timeoutSeconds,
      // Settings can change while the message is being handled, so the exemptions are checked again at the end.
      stillApplies: (current) => { const latest = getProfanitySettings(message.guild!.id); return latest.enabled && !isProfanityExempt(message, current, latest); }
    },
    warning: (deleted) => sendProfanityWarning(message, deleted)
  });
  if (!rules.length) return false;
  return applyMessageActions(message, rules, member, edited);
}

type MessageProtectionRule = {
  key: RoleExemptionKey | "profanity"; reason: string; staff?: boolean;
  /** Rules with their own settings (not stored with the link/spam/caps settings). */
  custom?: { actions: readonly LinkProtectionAction[]; timeoutSeconds: number; stillApplies: (member: GuildMember | null) => boolean };
  warning: (deleted: DeletionResult) => Promise<void>;
};

/** Staff (moderation permissions), exempt roles and exempt channels or categories are never filtered. */
function isProfanityExempt(message: Message, member: GuildMember | null, settings: ProfanitySettings): boolean {
  if (isOwner(message.author.id)) return true;
  const channel = message.channel as { id: string; parentId?: string | null; parent?: { parentId?: string | null } | null };
  const places = [channel.id, channel.parentId, channel.parent?.parentId].filter((id): id is string => Boolean(id));
  if (places.some((id) => settings.exemptChannelIds.includes(id))) return true;
  if (!member) return false;
  if (settings.exemptRoleIds.some((id) => member.roles.cache.has(id))) return true;
  return !member.user.bot && isProtectionBypassed(member);
}

async function sendProfanityWarning(message: Message, deleted: DeletionResult): Promise<void> {
  const embed = new EmbedBuilder().setColor(0xe74c3c).setTitle(emojis.warning + " Uygunsuz Dil")
    .setDescription(`${message.author}, bu sunucuda küfür ve hakaret içeren mesajlar yasaktır.`)
    .addFields({ name: "Mesaj İşlemi", value: deletionText(deleted) })
    .setFooter({ text: `${message.guild?.name ?? "Lexnay"} Koruma`, iconURL: message.author.displayAvatarURL({ size: 128 }) }).setTimestamp();
  await sendProtectionWarning(message.channel, embed, message.guildId + ":" + message.channelId + ":" + message.author.id);
}

function isMessageRuleBypassed(member: GuildMember | null, key: RoleExemptionKey, settings: LinkProtectionSettings): boolean {
  if (!member) return false;
  // Bots never inherit the permission-based staff bypass; only owners and role exemptions apply.
  if (member.user.bot) return isOwner(member.id) || hasExemptRole(member, settings.guildId, settings.roleExemptions[key] ?? []);
  return (key === "everyone" ? isOwner(member.id) : isProtectionBypassed(member)) ||
    hasExemptRole(member, settings.guildId, settings.roleExemptions[key] ?? []);
}

const webhookEventWork = new Map<string, { again: boolean; done: Promise<void> }>();
const webhookDeletes = new Map<string, Promise<boolean>>();
const webhookAuditSeen = new Map<string, number>();

async function deleteProtectedWebhook(webhook: Webhook, reason: string): Promise<boolean> {
  const existing = webhookDeletes.get(webhook.id);
  if (existing) return existing;
  const task = webhook.delete(reason).then(() => true).catch((error) => {
    if ((error as { code?: number }).code === 10015) return true;
    logger.warn("Webhook silinemedi: " + formatError(error));
    return false;
  });
  webhookDeletes.set(webhook.id, task);
  try { return await task; } finally { webhookDeletes.delete(webhook.id); }
}

async function handleWebhookProtectionMessage(message: Message): Promise<boolean> {
  if (!message.guild || !message.webhookId || message.applicationId === message.client.user?.id) return false;
  const settings = await getLinkProtectionSettings(message.guild.id);
  const everyoneHit = settings.everyoneEnabled ? detectEveryoneMention(message.content) : null;
  if (!settings.webhookEnabled && !everyoneHit) return false;
  const sourceChannel = message.channel.isThread() ? message.channel.parent : message.channel;
  const bot = message.guild.members.me ?? await message.guild.members.fetchMe().catch(() => null);
  const canManage = Boolean(bot && sourceChannel && "permissionsFor" in sourceChannel &&
    sourceChannel.permissionsFor(bot)?.has(PermissionFlagsBits.ManageWebhooks));
  const hooks = canManage && sourceChannel && canFetchChannelWebhooks(sourceChannel as GuildBasedChannel)
    ? await (sourceChannel as GuildBasedChannel & { fetchWebhooks: () => Promise<Map<string, Webhook>> }).fetchWebhooks().catch(() => null) : null;
  const webhook = hooks?.get(message.webhookId);
  if (!everyoneHit && (message.applicationId || (webhook && webhook.type !== WebhookType.Incoming))) return false;
  if (webhook && (webhook.applicationId === message.client.user?.id || (webhook.owner && isOwner(webhook.owner.id)))) return false;
  const recent = webhook && webhook.createdTimestamp >= Date.now() - settings.webhookRecentSeconds * 1000;
  if (!everyoneHit && settings.webhookMode === "suspicious" && !recent) return false;
  const actions = everyoneHit ? settings.everyoneActions : settings.webhookActions;
  const deletion = everyoneHit || actions.includes("delete") ? await deleteProtectionMessage(message) : "skipped";
  const deletedNames: string[] = [];
  if ((everyoneHit || actions.includes("delete")) && webhook?.type === WebhookType.Incoming && canManage) {
    if (await deleteProtectedWebhook(webhook, "Lexnay webhook mesajı koruması")) deletedNames.push(webhook.name ?? webhook.id);
  }
  if (actions.includes("warn")) {
    await sendWebhookResultWarning(message.channel as GuildBasedChannel, settings, deletedNames, {
      title: everyoneHit ? "Webhook Toplu Etiket İhlali" : "Webhook Mesajı Engeli",
      description: deletionText(deletion) + ". Webhook: " + (deletedNames.length ? "silindi." : canManage ? "silinmedi veya erişilemedi." : "Webhookları Yönet izni yok."),
      executor: null
    });
  }
  await logProtectionEvent(message.guild, everyoneHit ? "Webhook Toplu Etiket İhlali" : "Webhook Mesajı Engeli", [
    { name: "Kanal", value: "<#" + message.channelId + ">" },
    { name: "Webhook ID", value: message.webhookId },
    { name: "Mesaj İşlemi", value: deletionText(deletion) },
    { name: "Webhook İşlemi", value: deletedNames.length ? "Silindi" : "Silinmedi / erişilemedi" }
  ], message.author);
  await recordManagerAlert(message.guild, { channelId: message.channelId, targetName: webhook?.name ?? message.author.username,
    webhookId: message.webhookId, reason: everyoneHit ? "Webhook Toplu Etiket İhlali" : "Webhook Mesajı Engeli",
    content: message.content, outcome: deletionText(deletion) + ". Webhook: " + (deletedNames.length ? "silindi." : "silinmedi / erişilemedi.") });
  await recordHealthEvent(message.guild.id, "protection", everyoneHit ? "everyone" : "webhook", {
    channelId: message.channelId,
    userId: message.author.id,
    metadata: { webhookId: message.webhookId, deleted: deletion, webhookDeleted: deletedNames.length > 0 }
  });
  return true;
}

export async function handleWebhookProtectionEvent(channel: GuildBasedChannel, client: LexnayClient): Promise<void> {
  const key = channel.guild.id + ":" + channel.id;
  const running = webhookEventWork.get(key);
  if (running) { running.again = true; return running.done; }
  const state = { again: true, done: Promise.resolve() };
  state.done = (async () => {
    while (state.again) {
      state.again = false;
      await processWebhookProtectionEvent(channel, client);
    }
  })();
  webhookEventWork.set(key, state);
  try { await state.done; } finally { webhookEventWork.delete(key); }
}

async function processWebhookProtectionEvent(channel: GuildBasedChannel, client: LexnayClient): Promise<void> {
  const settings = await getLinkProtectionSettings(channel.guild.id);
  if (!settings.webhookEnabled || !canFetchChannelWebhooks(channel)) return;
  const bot = channel.guild.members.me ?? await channel.guild.members.fetchMe().catch(() => null);
  if (!bot || !channel.permissionsFor(bot)?.has(PermissionFlagsBits.ManageWebhooks)) return;
  const hooks = await channel.fetchWebhooks().catch((error) => {
    logger.warn("Webhook listesi alınamadı: " + formatError(error)); return null;
  });
  if (!hooks) return;
  const eligible = [...hooks.values()].filter((hook) => hook.type === WebhookType.Incoming && hook.applicationId !== client.user?.id &&
    !(hook.owner && (hook.owner.id === client.user?.id || isOwner(hook.owner.id))));
  const context = await findRecentWebhookAuditContext(channel, new Set(eligible.map((hook) => hook.id)));
  const targets = selectWebhookTargets(eligible, settings, context)
    .filter((hook) => !(context?.targetId === hook.id && context.executor && (context.executor.id === client.user?.id || isOwner(context.executor.id))));
  if (!targets.length) return;
  const deletedNames: string[] = [];
  const deletedIds = new Set<string>();
  if (settings.webhookActions.includes("delete")) {
    for (const hook of targets) if (await deleteProtectedWebhook(hook, "Lexnay Webhook Engel")) {
      deletedNames.push(hook.name ?? hook.id);
      deletedIds.add(hook.id);
    }
  }
  if (context && settings.webhookActions.includes("timeout") && context.executor && targets.some((hook) => hook.id === context.targetId)) {
    const auditKey = channel.guild.id + ":" + context.id;
    if ((webhookAuditSeen.get(auditKey) ?? 0) < Date.now()) {
      if (webhookAuditSeen.size >= 5000) webhookAuditSeen.delete(webhookAuditSeen.keys().next().value!);
      webhookAuditSeen.set(auditKey, Date.now() + 60_000);
      const member = await channel.guild.members.fetch(context.executor.id).catch(() => null);
      if (member) await applyProtectionTimeoutToMember(member, settings.webhookTimeoutSeconds, "Lexnay Webhook Engel", "Webhook Engel");
    }
  }
  if (settings.webhookActions.includes("warn")) await sendWebhookResultWarning(channel, settings, deletedNames, {
    title: "Webhook Koruması", description: targets.length + " webhook algılandı; " + deletedNames.length + " silindi.", executor: context?.executor ?? null, targetId: context?.targetId
  });
  await logProtectionEvent(channel.guild, "Webhook Koruması Tetiklendi", [
    { name: "Kanal", value: "<#" + channel.id + ">" },
    { name: "Doğrulanan İşlem", value: context?.executor ? "Webhook: " + context.targetId + "\nYetkili: <@" + context.executor.id + ">" : "Doğrulanmış denetim kaydı yok." },
    { name: "Algılanan / Silinen", value: targets.length + " / " + deletedNames.length }
  ], context?.executor);
  for (const hook of targets) await recordManagerAlert(channel.guild, { channelId: channel.id, webhookId: hook.id,
    targetId: context?.targetId === hook.id ? context.executor?.id ?? null : null,
    targetName: context?.targetId === hook.id && context.executor ? context.executor.username ?? hook.name ?? hook.id : hook.name ?? hook.id,
    reason: "Webhook Koruması", outcome: deletedIds.has(hook.id) ? "Webhook silindi." : "Webhook silinmedi. Kanal izinleri ve ayarlı işlemler kontrol edilmeli." });
  await recordHealthEvent(channel.guild.id, "protection", "webhook", {
    channelId: channel.id,
    userId: context?.executor?.id ?? null,
    count: targets.length,
    metadata: { deleted: deletedIds.size, targetIds: targets.slice(0, 10).map((hook) => hook.id) }
  });
}

async function logMessageProtection(message: Message, reason: string, actions: string[], deleted: DeletionResult): Promise<void> {
  if (!message.guild) return;
  await logProtectionEvent(message.guild, "Koruma İhlali Algılandı", [
    { name: "Kural", value: safeLogText(reason) },
    { name: "Mesaj İşlemi", value: deletionText(deleted) },
    { name: "Kullanıcı", value: `<@${message.author.id}>`, inline: true },
    { name: "Kanal", value: `<#${message.channelId}>`, inline: true },
    { name: "Ayarlı İşlemler", value: actions.map((action) => ({ delete: "Mesaj silme", warn: "Uyarı", timeout: "Timeout" })[action] ?? action).join(", ") },
    { name: "Mesaj", value: safeLogText(message.content) || "Metin yok" }
  ], message.author);
  await recordManagerAlert(message.guild, { channelId: message.channelId, targetId: message.author.id, targetName: message.author.username,
    reason, content: message.content, outcome: deletionText(deleted) +
      (message.member?.communicationDisabledUntilTimestamp && message.member.communicationDisabledUntilTimestamp > Date.now()
        ? ". Kullanıcıda aktif timeout var." : actions.includes("timeout") ? ". Timeout istendi; güncel durum müdahalede kontrol edilir." : "") });
}

type DeletionResult = "skipped" | "deleted" | "failed";

async function deleteProtectionMessage(message: Message): Promise<DeletionResult> {
  try { await message.delete(); return "deleted"; }
  catch (error) {
    if ((error as { code?: number }).code === 10008) return "deleted";
    logger.warn("Koruma mesajı silemedi: " + formatError(error));
    return "failed";
  }
}

function deletionText(result: DeletionResult): string {
  return result === "deleted" ? "Mesaj silindi" : result === "failed" ? "Mesaj silinemedi; erişim ve izinleri kontrol edin" : "Mesaj silme seçilmedi";
}

async function applyMessageActions(
  message: Message, rules: MessageProtectionRule[], initialMember: GuildMember | null, edited: boolean
): Promise<boolean> {
  let settings = await getLinkProtectionSettings(message.guild!.id);
  const settingKey = (rule: MessageProtectionRule) => rule.key as RoleExemptionKey;
  const member = rules.some((rule) => !rule.custom && settings.roleExemptions[settingKey(rule)]?.length)
    ? await message.guild!.members.fetch({ user: message.author.id, force: true, cache: false }).catch(() => null)
    : message.member ?? initialMember;
  settings = await getLinkProtectionSettings(message.guild!.id);
  const advanced = getAdvancedProtection(message.guild!.id);
  const staffStillApplies = (current: GuildMember | null, latest: LinkProtectionSettings) => advanced.staff.enabled && latest.spamEnabled && current !== null &&
    !hasExemptRole(current, latest.guildId, latest.roleExemptions.spam ?? []);
  const applies = (rule: MessageProtectionRule, current: GuildMember | null, latest: LinkProtectionSettings) => rule.custom
    ? rule.custom.stillApplies(current)
    : latest[(rule.key + "Enabled") as EnabledSetting] && (rule.staff ? staffStillApplies(current, latest) : !isMessageRuleBypassed(current, settingKey(rule), latest));
  const applicable = rules.filter((rule) => applies(rule, member, settings));
  if (!applicable.length) return false;
  const staffActions: LinkProtectionAction[] = ["delete", "timeout"];
  const actions = uniqueActions(applicable.flatMap((rule) => rule.custom ? [...rule.custom.actions] : rule.staff ? staffActions : settings[(rule.key + "Actions") as ActionSetting]));
  const timeoutSeconds = async (current: GuildMember) => {
    const latest = await getLinkProtectionSettings(message.guild!.id);
    return Math.max(0, ...applicable
      .filter((rule) => applies(rule, current, latest) && (rule.custom ? rule.custom.actions.includes("timeout") : rule.staff || latest[(rule.key + "Actions") as ActionSetting].includes("timeout")))
      .map((rule) => rule.custom ? rule.custom.timeoutSeconds : rule.staff ? advanced.staff.timeoutSeconds : latest[(rule.key + "TimeoutSeconds") as NumericSetting]));
  };
  const reason = "Lexnay " + applicable.map((rule) => rule.reason).join(", ");
  const deleted = actions.includes("delete") ? await deleteProtectionMessage(message) : "skipped";
  if (actions.includes("timeout") && member) await applyProtectionTimeoutToMember(member, 0, reason, reason, timeoutSeconds);
  const warning = applicable.find((rule) => rule.custom ? rule.custom.actions.includes("warn") : !rule.staff && settings[(rule.key + "Actions") as ActionSetting].includes("warn"))?.warning
    ?? applicable.find((rule) => rule.staff)?.warning;
  if (warning) await warning(deleted);
  await logMessageProtection(message, reason, actions, deleted);
  for (const rule of applicable) await recordHealthEvent(message.guild!.id, "protection", rule.key, {
    userId: message.author.id,
    channelId: message.channelId,
    metadata: { edited, deleted, actions: actions.join(","), reason: rule.reason }
  });
  await applyViolationConsequences({
    guild: message.guild!, member, userId: message.author.id, isBot: message.author.bot,
    reason, actions, ruleKeys: applicable.map((rule) => rule.key), channelId: message.channelId
  }).catch((error) => logger.error("Koruma ceza basamağı uygulanamadı.", error));
  return true;
}


type NumericSetting = { [K in keyof LinkProtectionSettings]: LinkProtectionSettings[K] extends number ? K : never }[keyof LinkProtectionSettings];
type NumericField = { id: string; setting: NumericSetting; label: string; min: number; max: number };

function isActiveProtectionKey(key: string): key is ActiveProtectionKey {
  return (activeKeys as readonly string[]).includes(key);
}

function numericFields(key: ActiveProtectionKey, settings: LinkProtectionSettings): NumericField[] {
  const fields: NumericField[] = [];
  if (key === "spam") fields.push(
    { id: "messageLimit", setting: "spamMessageLimit", label: "Mesaj limiti (2-20)", min: 2, max: maxSpamMessageLimit },
    { id: "windowSeconds", setting: "spamWindowSeconds", label: "Zaman aralığı, saniye (2-60)", min: 2, max: maxSpamWindowSeconds },
    { id: "duplicateLimit", setting: "spamDuplicateLimit", label: "Aynı mesaj limiti (2-10)", min: 2, max: maxSpamDuplicateLimit }
  );
  if (key === "caps") fields.push(
    { id: "percent", setting: "capsPercent", label: "Büyük harf eşiği, yüzde (50-100)", min: minCapsPercent, max: maxCapsPercent },
    { id: "minLetters", setting: "capsMinLetters", label: "En az harf sayısı (4-100)", min: minCapsLetters, max: maxCapsLetters }
  );
  if (key === "mention") fields.push({ id: "limit", setting: "mentionLimit", label: "İzin verilen etiket sayısı (1-50)", min: 1, max: maxMentionLimit });
  if (key === "emoji") fields.push(
    { id: "messageLimit", setting: "emojiMessageLimit", label: "Mesaj başına emoji limiti (1-100)", min: emojiLimits.message.min, max: emojiLimits.message.max },
    { id: "windowLimit", setting: "emojiWindowLimit", label: "Toplam emoji limiti (0: kapalı, en fazla 500)", min: emojiLimits.window.min, max: emojiLimits.window.max },
    { id: "windowSeconds", setting: "emojiWindowSeconds", label: "Zaman aralığı, saniye (2-60)", min: emojiLimits.seconds.min, max: emojiLimits.seconds.max }
  );
  if (key === "webhook") fields.push({ id: "recent", setting: "webhookRecentSeconds", label: "Yeni webhook süresi, saniye (5-120)", min: minWebhookRecentSeconds, max: maxWebhookRecentSeconds });
  if (settings[(key + "Actions") as ActionSetting].includes("timeout")) fields.push({
    id: "timeout", setting: (key + "TimeoutSeconds") as NumericSetting, label: "Timeout süresi, saniye (en fazla 28 gün)", min: 1, max: maxTimeoutSeconds
  });
  return fields;
}

function protectionButton(session: ProtectionSession, action: string, label: string, emoji: LexnayEmoji, style = ButtonStyle.Secondary, disabled = false) {
  return { type: 2, custom_id: protectionId(session, action), label, emoji, style, disabled };
}

function protectionButtons(buttons: Record<string, unknown>[]): Record<string, unknown> {
  return { type: 1, components: buttons };
}

function protectionSystemMenu(session: ProtectionSession): Record<string, unknown> {
  return { type: 1, components: [{ type: 3, custom_id: protectionId(session, "select"), placeholder: "Koruma sistemi seç",
    min_values: 1, max_values: 1, options: protectionItems.map((item) => ({
      label: item.title + (!isActiveProtectionKey(item.key) && item.key !== "log" && item.key !== "manager-alert" && item.key !== "antinuke" ? " (Yakında)" : ""),
      value: item.key, description: item.summary, default: item.key === session.key,
      emoji: protectionMenuEmoji(item.key)
    })) }] };
}

function protectionMenuEmoji(key: ProtectionKey): typeof emojiler.protection[keyof typeof emojiler.protection] | typeof emojiler.common.user {
  if (key === "link") return emojiler.protection.link;
  if (key === "spam" || key === "emoji" || key === "log") return emojiler.protection.message;
  if (key === "caps" || key === "everyone" || key === "manager-alert") return emojiler.protection.warning;
  if (key === "mention") return emojiler.common.user;
  if (key === "webhook") return emojiler.protection.system;
  return emojiler.protection.shield;
}

async function renderExemptRoles(guild: Guild, settings: LinkProtectionSettings, key: RoleExemptionKey, session: ProtectionSession) {
  const roles = await guild.roles.fetch();
  const ids = [...(settings.roleExemptions[key] ?? [])].sort((a, b) =>
    (roles.get(b)?.position ?? -1) - (roles.get(a)?.position ?? -1) || a.localeCompare(b));
  const pages = Math.max(1, Math.ceil(ids.length / exemptionPageSize));
  session.rolePage = Math.max(0, Math.min(pages - 1, session.rolePage));
  const pageIds = ids.slice(session.rolePage * exemptionPageSize, (session.rolePage + 1) * exemptionPageSize);
  session.rolePageIds = pageIds;
  const title = protectionItems.find((item) => item.key === key)!.title;
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(emojiMention(emojiler.common.user) + " " + title + " • Muaf Roller")
    .setDescription("**" + ids.length + " / " + maxExemptRoles + " rol** • Sayfa " + (session.rolePage + 1) + "/" + pages)
    .addFields({ name: "Muaf Roller", value: pageIds.length ? pageIds.map((id) => roles.has(id) ? `<@&${id}>` : "Silinmiş rol • `" + id + "`").join("\n") : "Henüz muaf rol seçilmedi." },
      { name: "Kapsam", value: "Seçilen rollerden birini taşıyan üyelere yalnız **" + title + "** otomatik işlemleri uygulanmaz. Diğer korumalar ve yetkililerin manuel komutları etkilenmez." });
  if (key === "everyone") embed.addFields({ name: "Webhooklar", value: "Rol muafiyeti kullanıcı mesajları içindir. Webhook mesajları bu muafiyete dahil değildir." });
  const rows: Record<string, unknown>[] = [];
  if (session.confirmRoleClear) {
    embed.setColor(0xe74c3c).addFields({ name: "Temizleme Onayı", value: "**" + title + "** için " + ids.length + " rolün muafiyeti kaldırılacak." });
    rows.push(protectionButtons([
      protectionButton(session, "roles-clear-confirm", "Muafiyetleri Temizle", emojiler.common.reject, ButtonStyle.Danger),
      protectionButton(session, "back", "Vazgeç", emojiler.common.list)
    ]));
    return { embed, rows };
  }
  if (ids.length < maxExemptRoles) rows.push({ type: 1, components: [{ type: 6,
    custom_id: protectionId(session, "roles-add"), placeholder: "Muafiyet eklenecek rolleri seç",
    min_values: 1, max_values: Math.min(exemptionPageSize, maxExemptRoles - ids.length) }] });
  if (pageIds.length) rows.push({ type: 1, components: [{ type: 3,
    custom_id: protectionId(session, "roles-remove"), placeholder: "Muafiyeti kaldırılacak rolleri seç",
    min_values: 1, max_values: pageIds.length,
    options: pageIds.map((id) => ({ value: id, label: clip(roles.get(id)?.name ?? "Silinmiş rol", 100),
      description: "Rol ID: " + id, emoji: emojiler.common.user })) }] });
  if (pages > 1) rows.push(protectionButtons([
    protectionButton(session, "roles-prev", "Önceki", emojiler.common.list, ButtonStyle.Secondary, session.rolePage === 0),
    protectionButton(session, "roles-next", "Sonraki", emojiler.common.list, ButtonStyle.Secondary, session.rolePage === pages - 1)
  ]));
  rows.push(protectionButtons([
    protectionButton(session, "roles-clear", "Tümünü Temizle", emojiler.common.reject, ButtonStyle.Danger, !ids.length),
    protectionButton(session, "refresh", "Yenile", emojiler.common.refresh),
    protectionButton(session, "back", "Geri", emojiler.common.list)
  ]));
  return { embed, rows };
}

async function renderProtectionPanel(guild: Guild, user: User, session: ProtectionSession) {
  const settings = await getLinkProtectionSettings(guild.id, true);
  session.settingsVersion = settingsVersion(settings);
  const avatar = user.displayAvatarURL({ size: 128 });
  const key = session.key && isActiveProtectionKey(session.key) ? session.key : null;
  const builders = { link: buildLinkProtectionEmbed, spam: buildSpamProtectionEmbed, caps: buildCapsProtectionEmbed,
    emoji: buildEmojiProtectionEmbed,
    mention: buildMentionProtectionEmbed, webhook: buildWebhookProtectionEmbed, everyone: buildEveryoneProtectionEmbed };
  let embed: EmbedBuilder;
  const rows: Record<string, unknown>[] = [];
  if (session.help) {
    embed = new EmbedBuilder().setColor(0x5865f2).setTitle(emojis.list + " Koruma Yardımı")
      .addFields(
        { name: "Panel", value: "Koruma menüsünden sistemi seçin. Ayarla bölümünde mod ve uygulanacak işlemler seçilir; Süre / Limit sayısal ayarları açar." },
        { name: "Yetkiler", value: "Panel Sunucuyu Yönet yetkisi ister. Silme için Mesajları Yönet, timeout için Üyeleri Zaman Aşımına Uğrat, webhook silmek için Webhookları Yönet gerekir." },
        { name: "Kapsam", value: "Link, spam, büyük harf, emoji ve mention filtrelerinde yetkililer muaftır. Toplu etiket ve webhook koruması sunucu sahibi/yöneticilere de uygulanır; bot sahipleri muaftır." },
        { name: "Muaf Roller", value: "Mesaj korumalarının Muaf Roller bölümünde sistem bazlı rol ekleme/kaldırma bulunur. Üyenin rollerinden birinin seçili olması yeterlidir. Webhook mesajları ve manuel moderasyon işlemleri kapsam dışıdır." },
        { name: "Kayıtlar", value: "Ayarlar yeniden başlatmada korunur. Log Kanalı bölümünden sunucuya özel kayıt kanallarını yönetebilirsiniz." }
      );
  } else if (key && session.roleView && isRoleExemptionKey(key)) {
    const rolePanel = await renderExemptRoles(guild, settings, key, session);
    embed = rolePanel.embed;
    rows.push(...rolePanel.rows);
  } else if (key) {
    const actions = settings[(key + "Actions") as ActionSetting];
    const enabled = settings[(key + "Enabled") as EnabledSetting];
    embed = builders[key](settings, guild.name, user.username, avatar);
    if (session.editing) {
      if (key === "link" || key === "webhook") {
        const modes = key === "link" ? [{ label: "Tüm Linkler", value: "all" }, { label: "Discord Linkleri", value: "discord" }]
          : [{ label: "Sıkı Koruma", value: "strict" }, { label: "Yeni / Değişen Webhooklar", value: "suspicious" }];
        rows.push({ type: 1, components: [{ type: 3, custom_id: protectionId(session, "mode"), placeholder: "Koruma modu",
          options: modes.map((mode) => ({ ...mode, default: settings[key === "link" ? "linkMode" : "webhookMode"] === mode.value, emoji: emojiler.protection.system })) }] });
      }
      rows.push({ type: 1, components: [{ type: 3, custom_id: protectionId(session, "actions"), placeholder: "Uygulanacak işlemler",
        min_values: 1, max_values: 3, options: [
          { label: key === "webhook" ? "Webhook'u Sil" : "Mesajı Sil", value: "delete", emoji: emojiler.common.reject },
          { label: "Uyarı Gönder", value: "warn", emoji: emojiler.protection.warning },
          { label: "Timeout Uygula", value: "timeout", emoji: emojiler.common.time }
        ].map((option) => ({ ...option, default: actions.includes(option.value as LinkProtectionAction) })) }] });
      rows.push(protectionButtons([
        protectionButton(session, "numbers", "Süre / Limit", emojiler.common.time, ButtonStyle.Primary, !numericFields(key, settings).length),
        ...(isRoleExemptionKey(key) ? [protectionButton(session, "roles", "Muaf Roller", emojiler.common.user)] : []),
        protectionButton(session, "refresh", "Yenile", emojiler.common.refresh),
        protectionButton(session, "back", "Geri", emojiler.common.list)
      ]));
    } else {
      rows.push(protectionButtons([
        protectionButton(session, "options", "Ayarla", emojiler.moderation.edit, ButtonStyle.Primary),
        ...(isRoleExemptionKey(key) ? [protectionButton(session, "roles", "Muaf Roller", emojiler.common.user)] : []),
        protectionButton(session, "toggle", enabled ? "Aktif" : "Aktif Et", enabled ? emojiler.common.active : emojiler.common.reject,
          enabled ? ButtonStyle.Success : ButtonStyle.Secondary),
        protectionButton(session, "refresh", "Yenile", emojiler.common.refresh),
        protectionButton(session, "back", "Geri", emojiler.common.list)
      ]));
    }
    const bot = await guild.members.fetchMe();
    const missing: string[] = [];
    if ((actions.includes("delete") || key === "everyone") && !bot.permissions.has(PermissionFlagsBits.ManageMessages)) missing.push("Mesajları Yönet");
    if ((key === "webhook" || key === "everyone") && !bot.permissions.has(PermissionFlagsBits.ManageWebhooks)) missing.push("Webhookları Yönet");
    if (actions.includes("timeout") && !bot.permissions.has(PermissionFlagsBits.ModerateMembers)) missing.push("Üyeleri Zaman Aşımına Uğrat");
    if (key === "webhook" && !bot.permissions.has(PermissionFlagsBits.ViewAuditLog)) missing.push("Denetim Kaydını Gör");
    if (missing.length) embed.addFields({ name: emojis.warning + " İzin Kontrolü", value: missing.join(", ") + ". Kanal izinlerini de kontrol edin; izin eksik işlemler uygulanamaz." });
  } else if (session.key === "manager-alert") {
    embed = new EmbedBuilder().setColor(settings.managerAlertsEnabled ? 0x2ecc71 : 0x5865f2)
      .setTitle(emojis.warning + " Yönetici Bildirimleri")
      .setDescription(statusEmoji(settings.managerAlertsEnabled) + " **" + (settings.managerAlertsEnabled ? "Aktif" : "Kapalı") + "**")
      .addFields(
        { name: "Alıcılar", value: "Sunucu sahibi ve Yönetici yetkili üyeler. Bot hesapları hariç." },
        { name: "Bildirim Aralığı", value: settings.managerAlertCooldownSeconds + " saniye. İlk ihlal hemen, sonraki olaylar toplu gönderilir." },
        { name: "DM'den Müdahale", value: "Süre seçerek timeout veya saldıran webhook'u silme. Her işlem onay ve güncel yetki kontrolü ister. Müdahale süresi: 1 saat." },
        { name: "Son Gönderim", value: await managerAlertStatus(guild.id) }
      );
    rows.push({ type: 1, components: [{ type: 3, custom_id: protectionId(session, "alert-cooldown"), placeholder: "Bildirim aralığı",
      options: [30, 60, 120, 300, 600, 1800, 3600].map((seconds) => ({ label: seconds < 60 ? "30 saniye" : (seconds / 60) + " dakika",
        value: String(seconds), default: settings.managerAlertCooldownSeconds === seconds, emoji: emojiler.common.time })) }] });
    rows.push(protectionButtons([
      protectionButton(session, "alert-toggle", settings.managerAlertsEnabled ? "Aktif" : "Aktif Et", settings.managerAlertsEnabled ? emojiler.common.active : emojiler.common.reject,
        settings.managerAlertsEnabled ? ButtonStyle.Success : ButtonStyle.Secondary),
      protectionButton(session, "alert-test", "Test DM", emojiler.common.message)
    ]));
  } else if (session.key === "antinuke") {
    const an = await getAntinukeSettings(guild.id);
    const enabled = an.enabled;
    embed = new EmbedBuilder()
      .setColor(enabled ? 0x2ecc71 : 0xe74c3c)
      .setTitle(`${emojis.shield} Anti-Nuke • Sunucu Baskını & Yetkili Koruması`)
      .setDescription(
        `${statusEmoji(enabled)} **Durum: ${enabled ? "Aktif (Sunucu Koruma Altında)" : "Kapalı (Devre Dışı)"}**\n` +
        `Sunucuyu sabote etmeye veya yetkilerini kötüye kullanmaya kalkan rogue yetkililer, bot saldırıları ve yetki yükseltmeleri anında tespit edilip engellenir.`
      )
      .addFields(
        {
          name: "⚔️ Uygulanacak Ceza",
          value: `**${antinukeActionDisplayName(an.action)}**`,
          inline: true
        },
        {
          name: "⏱️ Kayan Zaman Penceresi",
          value: `\`${an.windowSeconds} saniye\``,
          inline: true
        },
        {
          name: "🔄 Geri Alma (Revert)",
          value: an.revertChanges ? "✅ Açık (Botu at / yetkiyi çek)" : "❌ Kapalı",
          inline: true
        },
        {
          name: "📊 Eşik & Limit Ayarları",
          value: [
            `• **Kanal Silme:** ${an.channelDeleteLimit} kanal / ${an.windowSeconds}sn`,
            `• **Kanal Açma:** ${an.channelCreateLimit} kanal / ${an.windowSeconds}sn`,
            `• **Rol Silme:** ${an.roleDeleteLimit} rol / ${an.windowSeconds}sn`,
            `• **Rol Açma:** ${an.roleCreateLimit} rol / ${an.windowSeconds}sn`,
            `• **Tehlikeli Yetki Açma:** ${an.roleUpdateProtect ? "✅ Engellenir" : "❌ Kapalı"}`,
            `• **Toplu Ban:** ${an.banLimit} ban / ${an.windowSeconds}sn`,
            `• **Toplu Kick:** ${an.kickLimit} kick / ${an.windowSeconds}sn`,
            `• **İzinsiz Bot Ekleme:** ${an.botAddProtect ? "✅ Engellenir (Otomatik Ban)" : "❌ Kapalı"}`,
            `• **Webhook Saldırısı:** ${an.webhookLimit} webhook / ${an.windowSeconds}sn`
          ].join("\n"),
          inline: false
        },
        {
          name: "🛡️ Güvenli Liste (Whitelist)",
          value:
            `• **Muaf Kullanıcılar (${an.whitelistUserIds.length}):** ${an.whitelistUserIds.length > 0 ? an.whitelistUserIds.map((id) => `<@${id}>`).join(" ") : "*Tanımlı kullanıcı yok*"}\n` +
            `• **Muaf Roller (${an.whitelistRoleIds.length}):** ${an.whitelistRoleIds.length > 0 ? an.whitelistRoleIds.map((id) => `<@&${id}>`).join(" ") : "*Tanımlı rol yok*"}\n` +
            `-# Sunucu sahibi ve bot sahipleri her zaman tam muaftır.`,
          inline: false
        },
        {
          name: "🚨 Güvenlik İstatistikleri",
          value:
            `• **Toplam Engellenen İhlal:** **${an.incidentCount}** adet\n` +
            `• **Son İhlal:** ${an.lastIncidentAt ? `<t:${Math.floor(an.lastIncidentAt.getTime() / 1000)}:R> (${an.lastIncidentType ?? ""})` : "*Henüz ihlal yok*"}`,
          inline: false
        }
      );

    rows.push({
      type: 1,
      components: [
        {
          type: 3,
          custom_id: protectionId(session, "antinuke-action"),
          placeholder: "Uygulanacak ceza türünü seçin",
          options: [
            { label: "Rolleri Alma (Yetki Sıfırlama)", value: "roles_remove", default: an.action === "roles_remove", description: "Saldırgan yetkilinin tüm yönetici ve yetkili rollerini sıfırlar" },
            { label: "Karantina (Jail)", value: "quarantine", default: an.action === "quarantine", description: "Tüm rollerini alıp karantinaya hapseder" },
            { label: "Kalıcı Yasaklama (Ban)", value: "ban", default: an.action === "ban", description: "Sunucudan kalıcı olarak banlar ve mesajlarını siler" },
            { label: "Sunucudan Atma (Kick)", value: "kick", default: an.action === "kick", description: "Sunucudan atar" }
          ]
        }
      ]
    });

    rows.push(
      protectionButtons([
        protectionButton(session, "antinuke-toggle", enabled ? "Devre Dışı Bırak" : "Sistemi Aç", enabled ? emojiler.common.deny : emojiler.common.active, enabled ? ButtonStyle.Danger : ButtonStyle.Success),
        protectionButton(session, "antinuke-numbers", "Limitleri Ayarla", emojiler.moderation.edit, ButtonStyle.Primary),
        protectionButton(session, "antinuke-revert", an.revertChanges ? "Geri Alma: Açık" : "Geri Alma: Kapalı", emojiler.common.refresh, an.revertChanges ? ButtonStyle.Success : ButtonStyle.Secondary),
        protectionButton(session, "antinuke-dm", an.dmAlerts ? "Yönetici DM: Açık" : "Yönetici DM: Kapalı", emojiler.common.message, an.dmAlerts ? ButtonStyle.Success : ButtonStyle.Secondary)
      ])
    );

    rows.push({
      type: 1,
      components: [
        {
          type: 6,
          custom_id: protectionId(session, "antinuke-wl-role"),
          placeholder: "Whitelist'e rol ekle veya çıkar...",
          min_values: 0,
          max_values: 10
        }
      ]
    });
  } else if (session.key) {
    embed = buildProtectionDetailEmbed(protectionItems.find((item) => item.key === session.key)!, guild.name, user.username, avatar);
  } else embed = await buildProtectionOverviewEmbed(guild.id, guild.name, user.username, avatar, settings);
  if (!key) rows.push(protectionButtons([
    protectionButton(session, "refresh", "Yenile", emojiler.common.refresh),
    protectionButton(session, session.help || session.key ? "back" : "help", session.help || session.key ? "Geri" : "Yardım", emojiler.common.list)
  ]));
  if (!session.help) rows.unshift(protectionSystemMenu(session));
  embed.setFooter({ text: clip(guild.name, 100) + " • " + user.username, iconURL: avatar }).setTimestamp();
  return { embeds: [embed], components: rows as never, allowedMentions: { parse: [] as never[], repliedUser: false } };
}

export async function getLinkProtectionSettings(guildId: string, fresh = false): Promise<LinkProtectionSettings> {
  const fallback: LinkProtectionSettings = {
    guildId,
    roleExemptions: {},
    managerAlertsEnabled: false,
    managerAlertCooldownSeconds: 120,
    managerAlertGeneration: 0,
    linkEnabled: false,
    linkMode: "all",
    linkActions: defaultLinkActions,
    linkTimeoutSeconds: 60,
    spamEnabled: false,
    spamMessageLimit: 5,
    spamWindowSeconds: 5,
    spamDuplicateLimit: 3,
    spamActions: defaultSpamActions,
    spamTimeoutSeconds: 60,
    capsEnabled: false,
    capsPercent: 70,
    capsMinLetters: 8,
    capsActions: defaultCapsActions,
    capsTimeoutSeconds: 60,
    emojiEnabled: false,
    emojiMessageLimit: emojiLimits.message.fallback,
    emojiWindowLimit: emojiLimits.window.fallback,
    emojiWindowSeconds: emojiLimits.seconds.fallback,
    emojiActions: ["delete"],
    emojiTimeoutSeconds: 60,
    webhookEnabled: false,
    webhookMode: "strict",
    webhookActions: defaultWebhookActions,
    webhookTimeoutSeconds: 60,
    webhookRecentSeconds: 20,
    everyoneEnabled: false,
    everyoneActions: defaultEveryoneActions,
    everyoneTimeoutSeconds: 60,
    everyoneAffectWebhooks: true,
    mentionEnabled: false,
    mentionLimit: 5,
    mentionActions: defaultMentionActions,
    mentionTimeoutSeconds: 60,
    updatedAt: new Date()
  };

  if (!guildId) {
    return fallback;
  }

  const cached = settingsCache.get(guildId);
  if (!fresh && cached && cached.expiresAt > Date.now()) {
    return cached.settings;
  }

  const [row] = await db.select().from(protectionSettings).where(eq(protectionSettings.guildId, guildId)).limit(1);

  const settings = row
    ? {
      guildId: row.guildId,
      roleExemptions: normalizeRoleExemptions(row.roleExemptions, row.guildId),
      managerAlertsEnabled: Boolean(row.managerAlertsEnabled),
      managerAlertCooldownSeconds: Math.min(3600, Math.max(30, row.managerAlertCooldownSeconds ?? 120)),
      managerAlertGeneration: row.managerAlertGeneration,
      linkEnabled: Boolean(row.linkEnabled),
      linkMode: parseMode(row.linkMode) ?? "all",
      linkActions: normalizeActions(row.linkActions),
      linkTimeoutSeconds: clampTimeoutSeconds(row.linkTimeoutSeconds),
      spamEnabled: Boolean(row.spamEnabled),
      spamMessageLimit: clampSpamMessageLimit(row.spamMessageLimit),
      spamWindowSeconds: clampSpamWindowSeconds(row.spamWindowSeconds),
      spamDuplicateLimit: clampSpamDuplicateLimit(row.spamDuplicateLimit),
      spamActions: normalizeSpamActions(row.spamActions),
      spamTimeoutSeconds: clampTimeoutSeconds(row.spamTimeoutSeconds),
      capsEnabled: Boolean(row.capsEnabled),
      capsPercent: clampCapsPercent(row.capsPercent),
      capsMinLetters: clampCapsMinLetters(row.capsMinLetters),
      capsActions: normalizeCapsActions(row.capsActions),
      capsTimeoutSeconds: clampTimeoutSeconds(row.capsTimeoutSeconds),
      emojiEnabled: Boolean(row.emojiEnabled),
      emojiMessageLimit: clampEmojiLimit(row.emojiMessageLimit, "message"),
      emojiWindowLimit: clampEmojiLimit(row.emojiWindowLimit, "window"),
      emojiWindowSeconds: clampEmojiLimit(row.emojiWindowSeconds, "seconds"),
      emojiActions: normalizeActions(row.emojiActions),
      emojiTimeoutSeconds: clampTimeoutSeconds(row.emojiTimeoutSeconds),
      webhookEnabled: Boolean(row.webhookEnabled),
      webhookMode: parseWebhookMode(row.webhookMode) ?? "strict",
      webhookActions: normalizeWebhookActions(row.webhookActions),
      webhookTimeoutSeconds: clampTimeoutSeconds(row.webhookTimeoutSeconds),
      webhookRecentSeconds: clampWebhookRecentSeconds(row.webhookRecentSeconds),
      everyoneEnabled: Boolean(row.everyoneEnabled),
      everyoneActions: normalizeEveryoneActions(row.everyoneActions),
      everyoneTimeoutSeconds: clampTimeoutSeconds(row.everyoneTimeoutSeconds),
      everyoneAffectWebhooks: true,
      mentionEnabled: Boolean(row.mentionEnabled),
      mentionLimit: clampMentionLimit(row.mentionLimit),
      mentionActions: normalizeMentionActions(row.mentionActions),
      mentionTimeoutSeconds: clampTimeoutSeconds(row.mentionTimeoutSeconds),
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt : new Date()
    }
    : fallback;

  if (settingsCache.size >= 5000) settingsCache.delete(settingsCache.keys().next().value!);
  settingsCache.set(guildId, { settings, expiresAt: Date.now() + settingsCacheTtlMs });
  return settings;
}

export async function saveLinkProtectionSettings(settings: LinkProtectionSettings): Promise<LinkProtectionSettings> {
  const normalized: LinkProtectionSettings = {
    ...settings,
    roleExemptions: normalizeRoleExemptions(settings.roleExemptions, settings.guildId),
    managerAlertsEnabled: Boolean(settings.managerAlertsEnabled),
    managerAlertCooldownSeconds: Number.isSafeInteger(settings.managerAlertCooldownSeconds) ? Math.min(3600, Math.max(30, settings.managerAlertCooldownSeconds)) : 120,
    linkMode: parseMode(settings.linkMode) ?? "all",
    linkActions: normalizeActions(settings.linkActions),
    linkTimeoutSeconds: clampTimeoutSeconds(settings.linkTimeoutSeconds),
    spamMessageLimit: clampSpamMessageLimit(settings.spamMessageLimit),
    spamWindowSeconds: clampSpamWindowSeconds(settings.spamWindowSeconds),
    spamDuplicateLimit: clampSpamDuplicateLimit(settings.spamDuplicateLimit),
    spamActions: normalizeSpamActions(settings.spamActions),
    spamTimeoutSeconds: clampTimeoutSeconds(settings.spamTimeoutSeconds),
    capsPercent: clampCapsPercent(settings.capsPercent),
    capsMinLetters: clampCapsMinLetters(settings.capsMinLetters),
    capsActions: normalizeCapsActions(settings.capsActions),
    capsTimeoutSeconds: clampTimeoutSeconds(settings.capsTimeoutSeconds),
    emojiEnabled: Boolean(settings.emojiEnabled),
    emojiMessageLimit: clampEmojiLimit(settings.emojiMessageLimit, "message"),
    emojiWindowLimit: clampEmojiLimit(settings.emojiWindowLimit, "window"),
    emojiWindowSeconds: clampEmojiLimit(settings.emojiWindowSeconds, "seconds"),
    emojiActions: normalizeActions(settings.emojiActions),
    emojiTimeoutSeconds: clampTimeoutSeconds(settings.emojiTimeoutSeconds),
    webhookMode: parseWebhookMode(settings.webhookMode) ?? "strict",
    webhookActions: normalizeWebhookActions(settings.webhookActions),
    webhookTimeoutSeconds: clampTimeoutSeconds(settings.webhookTimeoutSeconds),
    webhookRecentSeconds: clampWebhookRecentSeconds(settings.webhookRecentSeconds),
    everyoneActions: normalizeEveryoneActions(settings.everyoneActions),
    everyoneTimeoutSeconds: clampTimeoutSeconds(settings.everyoneTimeoutSeconds),
    everyoneAffectWebhooks: true,
    mentionLimit: clampMentionLimit(settings.mentionLimit),
    mentionActions: normalizeMentionActions(settings.mentionActions),
    mentionTimeoutSeconds: clampTimeoutSeconds(settings.mentionTimeoutSeconds),
    updatedAt: new Date()
  };

  const [existing] = await db.select().from(protectionSettings).where(eq(protectionSettings.guildId, normalized.guildId)).limit(1);
  normalized.managerAlertGeneration = (existing?.managerAlertGeneration ?? 0) +
    (Boolean(existing?.managerAlertsEnabled) !== normalized.managerAlertsEnabled ? 1 : 0);

  if (existing) {
    await db.update(protectionSettings)
      .set({
        roleExemptions: normalized.roleExemptions,
        managerAlertsEnabled: normalized.managerAlertsEnabled,
        managerAlertCooldownSeconds: normalized.managerAlertCooldownSeconds,
        managerAlertGeneration: normalized.managerAlertGeneration,
        linkEnabled: normalized.linkEnabled,
        linkMode: normalized.linkMode,
        linkActions: normalized.linkActions,
        linkTimeoutSeconds: normalized.linkTimeoutSeconds,
        spamEnabled: normalized.spamEnabled,
        spamMessageLimit: normalized.spamMessageLimit,
        spamWindowSeconds: normalized.spamWindowSeconds,
        spamDuplicateLimit: normalized.spamDuplicateLimit,
        spamActions: normalized.spamActions,
        spamTimeoutSeconds: normalized.spamTimeoutSeconds,
        capsEnabled: normalized.capsEnabled,
        capsPercent: normalized.capsPercent,
        capsMinLetters: normalized.capsMinLetters,
        capsActions: normalized.capsActions,
        capsTimeoutSeconds: normalized.capsTimeoutSeconds,
        emojiEnabled: normalized.emojiEnabled,
        emojiMessageLimit: normalized.emojiMessageLimit,
        emojiWindowLimit: normalized.emojiWindowLimit,
        emojiWindowSeconds: normalized.emojiWindowSeconds,
        emojiActions: normalized.emojiActions,
        emojiTimeoutSeconds: normalized.emojiTimeoutSeconds,
        webhookEnabled: normalized.webhookEnabled,
        webhookMode: normalized.webhookMode,
        webhookActions: normalized.webhookActions,
        webhookTimeoutSeconds: normalized.webhookTimeoutSeconds,
        webhookRecentSeconds: normalized.webhookRecentSeconds,
        everyoneEnabled: normalized.everyoneEnabled,
        everyoneActions: normalized.everyoneActions,
        everyoneTimeoutSeconds: normalized.everyoneTimeoutSeconds,
        everyoneAffectWebhooks: normalized.everyoneAffectWebhooks,
        mentionEnabled: normalized.mentionEnabled,
        mentionLimit: normalized.mentionLimit,
        mentionActions: normalized.mentionActions,
        mentionTimeoutSeconds: normalized.mentionTimeoutSeconds,
        updatedAt: normalized.updatedAt
      })
      .where(eq(protectionSettings.guildId, normalized.guildId));
  } else {
    await db.insert(protectionSettings).values(normalized);
  }

  persistDatabase();
  const previousExemptions = normalizeRoleExemptions(existing?.roleExemptions, normalized.guildId);
  const changedExemptions = JSON.stringify(previousExemptions) !== JSON.stringify(normalized.roleExemptions);
  if (changedExemptions) {
    for (const key of messageChecks.keys()) if (key.startsWith(normalized.guildId + ":")) messageChecks.delete(key);
  }
  if (!existing || existing.spamEnabled !== normalized.spamEnabled || existing.spamMessageLimit !== normalized.spamMessageLimit ||
      existing.spamWindowSeconds !== normalized.spamWindowSeconds || existing.spamDuplicateLimit !== normalized.spamDuplicateLimit ||
      JSON.stringify(previousExemptions.spam) !== JSON.stringify(normalized.roleExemptions.spam)) {
    for (const key of spamBuckets.keys()) if (key.startsWith(normalized.guildId + ":")) spamBuckets.delete(key);
  }
  settingsCache.set(normalized.guildId, { settings: normalized, expiresAt: Date.now() + settingsCacheTtlMs });
  if (!existing || existing.emojiEnabled !== normalized.emojiEnabled || existing.emojiMessageLimit !== normalized.emojiMessageLimit ||
      existing.emojiWindowLimit !== normalized.emojiWindowLimit || existing.emojiWindowSeconds !== normalized.emojiWindowSeconds ||
      JSON.stringify(previousExemptions.emoji) !== JSON.stringify(normalized.roleExemptions.emoji)) {
    emojiTracker.resetGuild(normalized.guildId);
  }
  return normalized;
}

async function buildProtectionOverviewEmbed(
  guildId: string, guildName: string, requesterName: string, requesterAvatarUrl: string, settings: LinkProtectionSettings | null
): Promise<EmbedBuilder> {
  const logs = settings ? await getGuildLogSettings(settings.guildId) : null;
  const antinuke = settings ? await getAntinukeSettings(settings.guildId) : null;
  const enabled = activeKeys.filter((key) => settings?.[(key + "Enabled") as EnabledSetting]).length;
  const details: Record<ActiveProtectionKey, string> = {
    link: formatLinkMode(settings?.linkMode ?? "all"),
    spam: (settings?.spamMessageLimit ?? 5) + " mesaj / " + (settings?.spamWindowSeconds ?? 5) + " sn",
    caps: "%" + (settings?.capsPercent ?? 70) + " eşik",
    emoji: (settings?.emojiMessageLimit ?? emojiLimits.message.fallback) + " emoji / mesaj",
    mention: (settings?.mentionLimit ?? 5) + " etiket",
    webhook: formatWebhookMode(settings?.webhookMode ?? "strict"),
    everyone: "Webhook dahil"
  };
  const line = (key: ActiveProtectionKey) => {
    const on = Boolean(settings?.[(key + "Enabled") as EnabledSetting]);
    return statusEmoji(on) + " **" + protectionItems.find((item) => item.key === key)!.title + "** — " + (on ? details[key] : "Kapalı · " + details[key]);
  };
  const advanced = getAdvancedProtection(guildId);
  const raidOn = advanced.raid.enabled, escalationOn = advanced.escalation.enabled, botsOn = advanced.bots.enabled, staffOn = advanced.staff.enabled;
  const profanitySettings = getProfanitySettings(guildId), profanityOn = profanitySettings.enabled;
  const advancedLines = [
    statusEmoji(raidOn) + " **Raid Koruması** — " + (raidOn ? advanced.raid.windowSeconds + " sn / " + advanced.raid.joinLimit + " katılım → jail" : "Kapalı"),
    statusEmoji(escalationOn) + " **Kademeli Ceza** — " + (escalationOn ? advanced.escalation.steps.length + " basamak" : "Kapalı"),
    statusEmoji(botsOn) + " **Bot Taraması** — " + (botsOn ? advanced.bots.allowedBotIds.length + " izinli bot" : "Kapalı"),
    statusEmoji(staffOn) + " **Yetkili Flood Sınırı** — " + (staffOn ? advanced.staff.multiplier + "× spam limiti" : "Kapalı"),
    statusEmoji(profanityOn) + " **Küfür Filtresi** — " + (profanityOn ? (profanitySettings.words.length + " özel kelime") + (profanitySettings.useBuiltin ? " + hazır liste" : "") : "Kapalı"),
    "*Ayarlar için* `/koruma-gelismis` · `/kufur`"
  ];
  return new EmbedBuilder().setColor(0x5865f2).setTitle(emojis.shield + " Koruma Sistemleri")
    .setDescription("**" + enabled + " / " + activeKeys.length + " koruma aktif**\nDetay ve ayar için aşağıdaki menüden bir sistem seçin.")
    .addFields(
      { name: emojis.message + " Mesaj Filtreleri", value: (["link", "spam", "caps", "emoji", "mention"] as const).map(line).join("\n") },
      { name: emojis.warning + " Etiket ve Webhook", value: (["everyone", "webhook"] as const).map(line).join("\n") },
      { name: emojis.shield + " Anti-Nuke", value: statusEmoji(Boolean(antinuke?.enabled)) + " " + (antinuke?.enabled ? "Aktif\n" + antinukeActionDisplayName(antinuke.action) : "Kapalı"), inline: true },
      { name: emojis.warning + " Yönetici Bildirim", value: statusEmoji(Boolean(settings?.managerAlertsEnabled)) + " " + (settings?.managerAlertsEnabled ? "Aktif\nYönetici DM'leri" : "Kapalı"), inline: true },
      { name: emojis.list + " Log Kanalı", value: logs ? logChannelSummary(logs) : "Ayarlanmamış", inline: true },
      { name: emojis.system + " Gelişmiş Koruma", value: advancedLines.join("\n") }
    )
    .setFooter({ text: clip(guildName, 100) + " • " + requesterName, iconURL: requesterAvatarUrl }).setTimestamp();
}

function buildRuleEmbed(settings: LinkProtectionSettings, key: ActiveProtectionKey, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  const enabled = settings[(key + "Enabled") as EnabledSetting];
  const actions = settings[(key + "Actions") as ActionSetting];
  const labels = { delete: key === "webhook" ? "Webhook silme" : "Mesaj silme", warn: "Uyarı gönderme", timeout: "Timeout" };
  const values: Record<ActiveProtectionKey, string> = {
    link: formatLinkMode(settings.linkMode),
    spam: settings.spamMessageLimit + " mesaj / " + settings.spamWindowSeconds + " saniye\nAynı içerik: en fazla " + settings.spamDuplicateLimit + " tekrar",
    caps: "En az " + settings.capsMinLetters + " harf • %" + settings.capsPercent + " ve üzeri büyük harf",
    emoji: "Mesaj başına en fazla " + settings.emojiMessageLimit + " emoji\n" +
      (settings.emojiWindowLimit ? settings.emojiWindowSeconds + " saniyede en fazla " + settings.emojiWindowLimit + " emoji (kullanıcı + kanal)" : "Kısa süreli toplam sınırı kapalı"),
    mention: "Mesaj başına en fazla " + settings.mentionLimit + " kullanıcı/rol etiketi",
    webhook: formatWebhookMode(settings.webhookMode) + "\nYeni webhook aralığı: " + settings.webhookRecentSeconds + " saniye",
    everyone: "@everyone ve @here • Webhook mesajları dahil"
  };
  const scopes: Record<ActiveProtectionKey, string> = {
    link: "Yeni ve düzenlenen mesajlar kontrol edilir. Yetkililer muaftır.",
    spam: "Kullanıcı ve kanal bazlıdır. Limit dolduktan sonraki mesajlar pencere boşalana kadar işlenir. Yetkililer muaftır.",
    caps: "Sayılar, etiketler, özel emojiler ve adresler oran dışında tutulur. Yetkililer muaftır.",
    emoji: "Normal ve hareketli özel emojiler dahildir. Birleşik emojiler tek sayılır; tekrarlar ayrı sayılır. Yeni ve düzenlenen mesajlar kontrol edilir.\nYetkililer, botlar ve webhooklar muaftır. Tepkiler ve çıkartmalar sayılmaz.",
    mention: "Tekrarlanan etiketler de sayılır. Toplu bildirim etiketleri ayrı korumadadır. Yetkililer muaftır.",
    webhook: "Sıkı Koruma, eski webhookların mesajlarını da kapsar. Diğer mod yeni veya denetim kaydıyla değiştiği doğrulanan webhookları kapsar.\nSunucu sahibi/yönetici muaf değildir. Timeout yalnızca doğrulanmış işlem sahibine uygulanır; tokenı kullanan kişi tahmin edilmez.",
    everyone: "Sunucu sahibi/yönetici için otomatik muafiyet yoktur; seçili muaf roller kullanıcı mesajlarında geçerlidir. Webhook mesajında silme zorunludur; webhook da izin varsa silinir. Bot sahipleri muaftır."
  };
  let actionText = actions.map((action) => labels[action]).join(" • ");
  if (actions.includes("timeout")) actionText += "\nTimeout: " + settings[(key + "TimeoutSeconds") as NumericSetting] + " saniye";
  return new EmbedBuilder().setColor(enabled ? 0x2ecc71 : 0x5865f2)
    .setTitle(protectionEmoji(key) + " " + protectionItems.find((item) => item.key === key)!.title)
    .setDescription(statusEmoji(enabled) + " **" + (enabled ? "Aktif" : "Kapalı") + "**")
    .addFields({ name: "Kural", value: values[key] }, { name: "Uygulanacak İşlemler", value: actionText }, { name: "Kapsam", value: scopes[key] },
      ...(isRoleExemptionKey(key) ? [{ name: "Muaf Roller", value: settings.roleExemptions[key]?.length
        ? settings.roleExemptions[key]!.slice(0, 10).map((id) => `<@&${id}>`).join(", ") +
          (settings.roleExemptions[key]!.length > 10 ? "\n+" + (settings.roleExemptions[key]!.length - 10) + " rol" : "")
        : "Ek rol muafiyeti yok." }] : []))
    .setFooter({ text: clip(guildName, 100) + " • " + requesterName, iconURL: avatar }).setTimestamp();
}

function buildLinkProtectionEmbed(settings: LinkProtectionSettings, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  return buildRuleEmbed(settings, "link", guildName, requesterName, avatar);
}

function buildSpamProtectionEmbed(settings: LinkProtectionSettings, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  return buildRuleEmbed(settings, "spam", guildName, requesterName, avatar);
}

function buildCapsProtectionEmbed(settings: LinkProtectionSettings, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  return buildRuleEmbed(settings, "caps", guildName, requesterName, avatar);
}

function buildMentionProtectionEmbed(settings: LinkProtectionSettings, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  return buildRuleEmbed(settings, "mention", guildName, requesterName, avatar);
}

function buildEmojiProtectionEmbed(settings: LinkProtectionSettings, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  return buildRuleEmbed(settings, "emoji", guildName, requesterName, avatar);
}

function buildWebhookProtectionEmbed(settings: LinkProtectionSettings, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  return buildRuleEmbed(settings, "webhook", guildName, requesterName, avatar);
}

function buildEveryoneProtectionEmbed(settings: LinkProtectionSettings, guildName: string, requesterName: string, avatar: string): EmbedBuilder {
  return buildRuleEmbed(settings, "everyone", guildName, requesterName, avatar);
}

function buildProtectionDetailEmbed(
  item: (typeof protectionItems)[number],
  guildName: string,
  requesterName: string,
  requesterAvatarUrl: string
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`${protectionEmoji(item.key)} ${item.title}`)
    .setDescription([
      item.description,
      "",
      `${emojis.warning} **Planlandı**`,
      "Şu anda sunucuda aksiyon almaz. Rol/kanal/toplu işlem güvenliği ayrı kurulum ve log akışıyla eklenecek."
    ].join("\n"))
    .setFooter({
      text: `${guildName} Koruma • ${formatDateTime(new Date())}`,
      iconURL: requesterAvatarUrl
    })
    .setAuthor({
      name: requesterName,
      iconURL: requesterAvatarUrl
    })
    .setTimestamp(new Date());
}

function modalRow(input: TextInputBuilder): ActionRowBuilder<ModalActionRowComponentBuilder> {
  return new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(input);
}

function protectionEmoji(key: ProtectionKey): string {
  if (key === "link") return emojis.link;
  if (key === "emoji" || key === "mention" || key === "log") return emojis.message;
  if (key === "webhook") return emojis.system;
  if (key === "everyone" || key === "manager-alert") return emojis.warning;
  return emojis.shield;
}

function matchesLinkMode(content: string, mode: LinkProtectionMode): boolean {
  return mode === "discord" ? containsDiscordLink(content) : containsAnyLink(content);
}

function linkTokens(content: string): string[] {
  return content.match(/(?:https?:\/\/|www\.)[^\s<>()]+|(?<![\p{L}\p{N}_@.-])(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,63}(?::\d+)?(?:[/?#][^\s<>)]*)?/giu) ?? [];
}

function linkHosts(content: string): string[] {
  const normalized = content.normalize("NFKC").replace(/[\u200B-\u200F\u2060\uFEFF]/g, "");
  return linkTokens(normalized).flatMap((token) => {
    try { return [new URL(/^https?:\/\//i.test(token) ? token : "https://" + token).hostname.toLowerCase().replace(/\.$/, "")]; }
    catch { return []; }
  });
}

function containsDiscordLink(content: string): boolean {
  return linkHosts(content).some((host) => ["discord.gg", "discord.com", "discordapp.com"].some((domain) => host === domain || host.endsWith("." + domain)));
}

function containsAnyLink(content: string): boolean {
  return linkHosts(content).length > 0;
}

function isProtectionBypassed(member: GuildMember): boolean {
  if (isOwner(member.id) || member.id === member.guild.ownerId) {
    return true;
  }

  return member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions.has(PermissionFlagsBits.ManageMessages);
}


async function applyProtectionTimeoutToMember(member: GuildMember, seconds: number, reason: string, systemName: string, currentSeconds?: (member: GuildMember) => number | Promise<number>): Promise<void> {
  const release = acquireProtectionAction(member.guild.id, member.id, "timeout");
  if (!release) return;
  try {
    const current = await member.guild.members.fetch({ user: member.id, force: true }).catch(() => null);
    const botMember = member.guild.members.me ?? await member.guild.members.fetchMe().catch(() => null);
    if (!current || !botMember?.permissions.has(PermissionFlagsBits.ModerateMembers) || !current.moderatable) return;
    const allowedSeconds = currentSeconds ? await currentSeconds(current) : seconds;
    if (allowedSeconds <= 0) return;
    const duration = clampTimeoutSeconds(allowedSeconds) * 1000;
    if ((current.communicationDisabledUntilTimestamp ?? 0) >= Date.now() + duration - 1000) return;
    await current.timeout(duration, reason).catch((error) => logger.warn(systemName + " timeout uygulayamadı: " + formatError(error)));
  } finally { release(); }
}

async function findRecentWebhookAuditContext(channel: GuildBasedChannel, targetIds: Set<string>): Promise<WebhookAuditContext | null> {
  const botMember = channel.guild.members.me ?? await channel.guild.members.fetchMe().catch(() => null);
  if (!botMember?.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
    return null;
  }

  const now = Date.now();
  const maxAgeMs = 15_000;
  const contexts: WebhookAuditContext[] = [];

  for (const [type, action] of [
    [AuditLogEvent.WebhookCreate, "create"],
    [AuditLogEvent.WebhookUpdate, "update"]
  ] as const) {
    const logs = await channel.guild.fetchAuditLogs({ type, limit: 5 }).catch((error) => {
      logger.warn(`Webhook Engel audit log okuyamadı: ${channel.guild.id}/${channel.id} ${formatError(error)}`);
      return null;
    });

    if (!logs) {
      continue;
    }

    for (const entry of logs.entries.values()) {
      if (now - entry.createdTimestamp > maxAgeMs || entry.createdTimestamp > now + 5000 || !entry.targetId || !targetIds.has(entry.targetId)) {
        continue;
      }

      const extraChannelId = getAuditExtraChannelId(entry.extra);
      if (extraChannelId && extraChannelId !== channel.id) {
        continue;
      }

      contexts.push({
        id: entry.id,
        action,
        targetId: entry.targetId ?? null,
        executor: entry.executor ?? null,
        createdTimestamp: entry.createdTimestamp
      });
    }
  }

  return contexts.sort((left, right) => right.createdTimestamp - left.createdTimestamp)[0] ?? null;
}

function getAuditExtraChannelId(extra: unknown): string | null {
  if (!extra || typeof extra !== "object") {
    return null;
  }

  const maybeChannel = (extra as { channel?: { id?: unknown }; channelId?: unknown });
  if (typeof maybeChannel.channelId === "string") {
    return maybeChannel.channelId;
  }

  if (typeof maybeChannel.channel?.id === "string") {
    return maybeChannel.channel.id;
  }

  return null;
}

function selectWebhookTargets(webhooks: Webhook[], settings: LinkProtectionSettings, auditContext: WebhookAuditContext | null): Webhook[] {
  const recentCutoff = Date.now() - clampWebhookRecentSeconds(settings.webhookRecentSeconds) * 1000;
  return webhooks.filter((webhook) => webhook.id === auditContext?.targetId || webhook.createdTimestamp >= recentCutoff);
}

function canFetchChannelWebhooks(channel: GuildBasedChannel): channel is GuildBasedChannel & {
  fetchWebhooks: () => Promise<Awaited<ReturnType<Extract<GuildBasedChannel, { fetchWebhooks: unknown }>["fetchWebhooks"]>>>;
} {
  return "fetchWebhooks" in channel && typeof channel.fetchWebhooks === "function";
}

async function sendWebhookResultWarning(
  channel: GuildBasedChannel, settings: LinkProtectionSettings, deletedNames: string[],
  result: { title: string; description: string; executor: User | PartialUser | null; targetId?: string | null | undefined }
): Promise<void> {
  const icon = result.executor?.displayAvatarURL({ size: 128 }) ?? channel.guild.iconURL({ size: 128 });
  const embed = new EmbedBuilder().setColor(0xf1c40f).setTitle(emojis.system + " " + result.title)
    .setDescription(result.description)
    .addFields({ name: "Mod", value: formatWebhookMode(settings.webhookMode), inline: true },
      { name: "Doğrulanan İşlem Sahibi", value: result.executor ? "<@" + result.executor.id + ">" : "Doğrulanamadı", inline: true })
    .setFooter({ text: clip(channel.guild.name, 100) + " Koruma", ...(icon ? { iconURL: icon } : {}) }).setTimestamp();
  if (deletedNames.length) embed.addFields({ name: "Silinen Webhooklar", value: safeLogText(deletedNames.slice(0, 5).join(", "), 800) });
  if (result.targetId) embed.addFields({ name: "Denetim Kaydındaki Webhook", value: result.targetId });
  await sendProtectionWarning(channel, embed, channel.guild.id + ":" + channel.id + ":webhook");
}

async function sendProtectionWarning(channel: Message["channel"] | GuildBasedChannel, embed: EmbedBuilder, key: string): Promise<void> {
  if (!("send" in channel) || typeof channel.send !== "function") return;
  if ((warningTimes.get(key) ?? 0) > Date.now()) return;
  if (warningTimes.size >= 5_000) warningTimes.delete(warningTimes.keys().next().value!);
  warningTimes.set(key, Date.now() + 8_000);
  await channel.send({ embeds: [embed], allowedMentions: { parse: [], repliedUser: false } })
    .then((sent) => { setTimeout(() => sent.delete().catch(() => null), 8_000).unref(); })
    .catch((error) => logger.warn("Koruma uyarısı gönderilemedi: " + formatError(error)));
}

async function sendLinkWarning(message: Message, settings: LinkProtectionSettings, deleted: DeletionResult): Promise<void> {
  const warningEmbed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`${emojis.link} Link Engellendi`)
    .setDescription(`${message.author}, bu sunucuda link paylaşımı engelleniyor.`)
    .addFields(
      {
        name: `${emojis.list} Mod`,
        value: `**${formatLinkMode(settings.linkMode)}**`,
        inline: true
      },
      {
        name: `${emojis.warning} İşlem`,
        value: deletionText(deleted),
        inline: true
      }
    )
    .setFooter({
      text: `${message.guild?.name ?? "Lexnay"} Koruma • Bu uyarı kısa süre içinde silinir`,
      iconURL: message.author.displayAvatarURL({ size: 128 })
    })
    .setTimestamp(new Date());

  await sendProtectionWarning(message.channel, warningEmbed, message.guildId + ":" + message.channelId + ":" + message.author.id);
}

async function sendMentionWarning(message: Message, settings: LinkProtectionSettings, mentionCount: number, deleted: DeletionResult): Promise<void> {
  const warningEmbed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`${emojis.message} Mention Spam Engellendi`)
    .setDescription(`${message.author}, bu sunucuda toplu etiket kullanımı sınırlandırılıyor.`)
    .addFields(
      {
        name: `${emojis.list} Limit`,
        value: `**${mentionCount}/${settings.mentionLimit} mention**`,
        inline: true
      },
      {
        name: `${emojis.warning} İşlem`,
        value: deletionText(deleted),
        inline: true
      }
    )
    .setFooter({
      text: `${message.guild?.name ?? "Lexnay"} Koruma • Bu uyarı kısa süre içinde silinir`,
      iconURL: message.author.displayAvatarURL({ size: 128 })
    })
    .setTimestamp(new Date());

  await sendProtectionWarning(message.channel, warningEmbed, message.guildId + ":" + message.channelId + ":" + message.author.id);
}

async function sendSpamWarning(message: Message, settings: LinkProtectionSettings, spamHit: SpamHit, deleted: DeletionResult): Promise<void> {
  const warningEmbed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`${emojis.shield} Spam Engellendi`)
    .setDescription(`${message.author}, bu kanalda spam/flood davranışı sınırlandırılıyor.`)
    .addFields(
      {
        name: `${emojis.list} Mesaj Limiti`,
        value: `**${spamHit.messageCount}/${settings.spamMessageLimit} mesaj** • **${settings.spamWindowSeconds} sn**`,
        inline: true
      },
      {
        name: `${emojis.message} Tekrar Limiti`,
        value: `**${spamHit.duplicateCount}/${settings.spamDuplicateLimit} aynı mesaj**`,
        inline: true
      },
      {
        name: `${emojis.warning} İşlem`,
        value: `${deletionText(deleted)}\nSebep: **${spamHit.reason}**`,
        inline: false
      }
    )
    .setFooter({
      text: `${message.guild?.name ?? "Lexnay"} Koruma • Bu uyarı kısa süre içinde silinir`,
      iconURL: message.author.displayAvatarURL({ size: 128 })
    })
    .setTimestamp(new Date());

  await sendProtectionWarning(message.channel, warningEmbed, message.guildId + ":" + message.channelId + ":" + message.author.id);
}

async function sendCapsWarning(message: Message, settings: LinkProtectionSettings, capsHit: CapsHit, deleted: DeletionResult): Promise<void> {
  const warningEmbed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`${emojis.shield} Büyük Harf Engellendi`)
    .setDescription(`${message.author}, bu sunucuda aşırı büyük harf kullanımı sınırlandırılıyor.`)
    .addFields(
      {
        name: `${emojis.list} Oran`,
        value: `**%${capsHit.percent}/%${settings.capsPercent}**`,
        inline: true
      },
      {
        name: `${emojis.message} Harf`,
        value: `**${capsHit.uppercaseLetters}/${capsHit.totalLetters} büyük harf**`,
        inline: true
      },
      {
        name: `${emojis.warning} İşlem`,
        value: deletionText(deleted),
        inline: true
      }
    )
    .setFooter({
      text: `${message.guild?.name ?? "Lexnay"} Koruma • Bu uyarı kısa süre içinde silinir`,
      iconURL: message.author.displayAvatarURL({ size: 128 })
    })
    .setTimestamp(new Date());

  await sendProtectionWarning(message.channel, warningEmbed, message.guildId + ":" + message.channelId + ":" + message.author.id);
}

async function sendEmojiWarning(message: Message, settings: LinkProtectionSettings, hit: EmojiHit, deleted: DeletionResult): Promise<void> {
  const embed = new EmbedBuilder().setColor(0xf1c40f).setTitle(emojis.message + " Emoji Sınırı Aşıldı")
    .setDescription(`${message.author}, bu kanaldaki emoji sınırını aştın.`)
    .addFields({ name: "Bu Mesaj", value: `${hit.messageCount} / ${settings.emojiMessageLimit} emoji`, inline: true });
  if (settings.emojiWindowLimit) embed.addFields({
    name: `Son ${settings.emojiWindowSeconds} Saniye`, value: `${hit.windowCount} / ${settings.emojiWindowLimit} emoji`, inline: true
  });
  embed.addFields({ name: "Mesaj İşlemi", value: deletionText(deleted) })
    .setFooter({ text: `${message.guild?.name ?? "Lexnay"} Koruma`, iconURL: message.author.displayAvatarURL({ size: 128 }) }).setTimestamp();
  await sendProtectionWarning(message.channel, embed, message.guildId + ":" + message.channelId + ":" + message.author.id);
}

async function sendEveryoneWarning(message: Message, settings: LinkProtectionSettings, everyoneHit: EveryoneHit, deleted: DeletionResult): Promise<void> {
  const warningEmbed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`${emojis.warning} @everyone/@here Engellendi`)
    .setDescription(`${message.author}, bu sunucuda toplu bildirim etiketleri sınırlandırılıyor.`)
    .addFields(
      {
        name: `${emojis.warning} Etiket`,
        value: `**${everyoneHit.target}**`,
        inline: true
      },
      {
        name: `${emojis.list} Aksiyon`,
        value: formatEveryoneActions(settings.everyoneActions),
        inline: true
      },
      {
        name: `${emojis.message} İşlem`,
        value: deletionText(deleted),
        inline: true
      }
    )
    .setFooter({
      text: `${message.guild?.name ?? "Lexnay"} Koruma • Bu uyarı kısa süre içinde silinir`,
      iconURL: message.author.displayAvatarURL({ size: 128 })
    })
    .setTimestamp(new Date());

  await sendProtectionWarning(message.channel, warningEmbed, message.guildId + ":" + message.channelId + ":" + message.author.id);
}

function recordSpamMessage(message: Message, settings: LinkProtectionSettings): SpamHit {
  const guildId = message.guildId;
  const channelId = message.channelId;
  const content = normalizeSpamContent(message.content);

  if (!guildId || !channelId) {
    return { triggered: false, reason: "Bilinmiyor", messageCount: 0, duplicateCount: 0 };
  }

  const now = Date.now();
  const windowMs = clampSpamWindowSeconds(settings.spamWindowSeconds) * 1000;
  const key = `${guildId}:${channelId}:${message.author.id}`;
  const recentMessages = (spamBuckets.get(key) ?? [])
    .filter((entry) => now - entry.at <= windowMs);

  recentMessages.push({ at: now, content });
  if (recentMessages.length > maxSpamMessageLimit + 1) recentMessages.shift();
  spamBuckets.set(key, recentMessages);

  if (spamBuckets.size > 5_000) {
    cleanupSpamBuckets(now);
    if (spamBuckets.size > 5_000) spamBuckets.delete(spamBuckets.keys().next().value!);
  }

  const messageCount = recentMessages.length;
  const duplicateCount = content
    ? recentMessages.filter((entry) => entry.content === content).length
    : 0;

  if (messageCount > settings.spamMessageLimit) {
    return {
      triggered: true,
      reason: `${messageCount}/${settings.spamMessageLimit} mesaj • ${settings.spamWindowSeconds} sn`,
      messageCount,
      duplicateCount
    };
  }

  if (content && duplicateCount > settings.spamDuplicateLimit) {
    return {
      triggered: true,
      reason: `${duplicateCount}/${settings.spamDuplicateLimit} aynı mesaj`,
      messageCount,
      duplicateCount
    };
  }

  return {
    triggered: false,
    reason: "Limit aşılmadı",
    messageCount,
    duplicateCount
  };
}

function cleanupSpamBuckets(now: number): void {
  const maxAge = maxSpamWindowSeconds * 1000;
  for (const [key, entries] of spamBuckets) {
    const freshEntries = entries.filter((entry) => now - entry.at <= maxAge);
    if (freshEntries.length === 0) {
      spamBuckets.delete(key);
    } else {
      spamBuckets.set(key, freshEntries);
    }
  }
}

function normalizeSpamContent(content: string): string {
  const text = content.normalize("NFKC").toLocaleLowerCase("tr-TR")
    .replace(/[\u200B-\u200F\u2060\uFEFF]/g, "").replace(/\s+/g, " ").trim();
  return text ? createHash("sha256").update(text).digest("hex") : "";
}

function detectCapsMessage(content: string, settings: LinkProtectionSettings): CapsHit {
  let withoutLinks = content.normalize("NFKC").replace(/[\u200B-\u200F\u2060\uFEFF]/g, "");
  for (const token of linkTokens(withoutLinks)) withoutLinks = withoutLinks.replaceAll(token, "");
  const strippedContent = withoutLinks
    .replace(/<a?:\w+:\d{17,20}>/g, "")
    .replace(/<@!?\d{17,20}>|<@&\d{17,20}>|<#\d{17,20}>/g, "");

  let totalLetters = 0;
  let uppercaseLetters = 0;

  for (const char of strippedContent) {
    const lower = char.toLocaleLowerCase("tr-TR");
    const upper = char.toLocaleUpperCase("tr-TR");
    if (lower === upper) {
      continue;
    }

    totalLetters += 1;
    if (char === upper && char !== lower) {
      uppercaseLetters += 1;
    }
  }

  if (totalLetters < settings.capsMinLetters) {
    return { triggered: false, totalLetters, uppercaseLetters, percent: 0 };
  }

  const percent = Math.round((uppercaseLetters / totalLetters) * 100);
  return {
    triggered: uppercaseLetters * 100 >= settings.capsPercent * totalLetters,
    totalLetters,
    uppercaseLetters,
    percent
  };
}

function detectEveryoneMention(content: string): EveryoneHit | null {
  const hasEveryone = /(?<![\p{L}\p{N}_])@everyone(?![\p{L}\p{N}_])/iu.test(content);
  const hasHere = /(?<![\p{L}\p{N}_])@here(?![\p{L}\p{N}_])/iu.test(content);

  if (hasEveryone && hasHere) {
    return { target: "@everyone/@here" };
  }

  if (hasEveryone) {
    return { target: "@everyone" };
  }

  if (hasHere) {
    return { target: "@here" };
  }

  return null;
}

function countMentions(message: Message): number {
  const matches = message.content.match(/<@!?\d{17,20}>|<@&\d{17,20}>/g);
  return matches?.length ?? 0;
}

function parseMode(value: string): LinkProtectionMode | null {
  const normalized = value.trim().toLocaleLowerCase("tr-TR");
  if (normalized === "all" || normalized === "tum" || normalized === "tüm" || normalized === "hepsi") return "all";
  if (normalized === "discord" || normalized === "dc") return "discord";
  return null;
}

function parseWebhookMode(value: string): WebhookProtectionMode | null {
  const normalized = value.trim().toLocaleLowerCase("tr-TR");
  if (normalized === "strict" || normalized === "sıkı" || normalized === "siki") return "strict";
  if (normalized === "suspicious" || normalized === "şüpheli" || normalized === "supheli") return "suspicious";
  return null;
}

function parseActions(value: string): LinkProtectionAction[] {
  const allowed = new Set<LinkProtectionAction>(["delete", "warn", "timeout"]);
  return parseActionInput(value, allowed);
}

function parseMentionActions(value: string): MentionProtectionAction[] {
  const allowed = new Set<MentionProtectionAction>(["delete", "warn", "timeout"]);
  return parseActionInput(value, allowed);
}

function parseSpamActions(value: string): SpamProtectionAction[] {
  const allowed = new Set<SpamProtectionAction>(["delete", "warn", "timeout"]);
  return parseActionInput(value, allowed);
}

function parseCapsActions(value: string): CapsProtectionAction[] {
  const allowed = new Set<CapsProtectionAction>(["delete", "warn", "timeout"]);
  return parseActionInput(value, allowed);
}

function parseWebhookActions(value: string): WebhookProtectionAction[] {
  const allowed = new Set<WebhookProtectionAction>(["delete", "warn", "timeout"]);
  return parseActionInput(value, allowed);
}

function parseEveryoneActions(value: string): EveryoneProtectionAction[] {
  const allowed = new Set<EveryoneProtectionAction>(["delete", "warn", "timeout"]);
  return parseActionInput(value, allowed);
}

function parseActionInput<Action extends string>(value: string, allowed: Set<Action>): Action[] {
  const tokens = value
    .split(/[, ]+/)
    .map((action) => action.trim().toLocaleLowerCase("tr-TR"))
    .filter(Boolean);

  if (tokens.length === 0 || tokens.some((action) => !allowed.has(action as Action))) {
    return [];
  }

  return uniqueActions(tokens as Action[]);
}

function uniqueActions<Action extends string>(actions: Action[]): Action[] {
  return [...new Set(actions)].slice(0, 3);
}

function normalizeActions(actions: unknown): LinkProtectionAction[] {
  const values = Array.isArray(actions) ? actions : defaultLinkActions;
  const allowed = new Set<LinkProtectionAction>(["delete", "warn", "timeout"]);
  const normalized = values
    .map((action) => String(action).trim().toLocaleLowerCase("tr-TR"))
    .filter((action): action is LinkProtectionAction => allowed.has(action as LinkProtectionAction));

  return normalized.length > 0 ? [...new Set(normalized)].slice(0, 3) : defaultLinkActions;
}

function normalizeMentionActions(actions: unknown): MentionProtectionAction[] {
  const values = Array.isArray(actions) ? actions : defaultMentionActions;
  const allowed = new Set<MentionProtectionAction>(["delete", "warn", "timeout"]);
  const normalized = values
    .map((action) => String(action).trim().toLocaleLowerCase("tr-TR"))
    .filter((action): action is MentionProtectionAction => allowed.has(action as MentionProtectionAction));

  return normalized.length > 0 ? [...new Set(normalized)].slice(0, 3) : defaultMentionActions;
}

function normalizeSpamActions(actions: unknown): SpamProtectionAction[] {
  const values = Array.isArray(actions) ? actions : defaultSpamActions;
  const allowed = new Set<SpamProtectionAction>(["delete", "warn", "timeout"]);
  const normalized = values
    .map((action) => String(action).trim().toLocaleLowerCase("tr-TR"))
    .filter((action): action is SpamProtectionAction => allowed.has(action as SpamProtectionAction));

  return normalized.length > 0 ? [...new Set(normalized)].slice(0, 3) : defaultSpamActions;
}

function normalizeCapsActions(actions: unknown): CapsProtectionAction[] {
  const values = Array.isArray(actions) ? actions : defaultCapsActions;
  const allowed = new Set<CapsProtectionAction>(["delete", "warn", "timeout"]);
  const normalized = values
    .map((action) => String(action).trim().toLocaleLowerCase("tr-TR"))
    .filter((action): action is CapsProtectionAction => allowed.has(action as CapsProtectionAction));

  return normalized.length > 0 ? [...new Set(normalized)].slice(0, 3) : defaultCapsActions;
}

function normalizeWebhookActions(actions: unknown): WebhookProtectionAction[] {
  const values = Array.isArray(actions) ? actions : defaultWebhookActions;
  const allowed = new Set<WebhookProtectionAction>(["delete", "warn", "timeout"]);
  const normalized = values
    .map((action) => String(action).trim().toLocaleLowerCase("tr-TR"))
    .filter((action): action is WebhookProtectionAction => allowed.has(action as WebhookProtectionAction));

  return normalized.length > 0 ? [...new Set(normalized)].slice(0, 3) : defaultWebhookActions;
}

function normalizeEveryoneActions(actions: unknown): EveryoneProtectionAction[] {
  const values = Array.isArray(actions) ? actions : defaultEveryoneActions;
  const allowed = new Set<EveryoneProtectionAction>(["delete", "warn", "timeout"]);
  const normalized = values
    .map((action) => String(action).trim().toLocaleLowerCase("tr-TR"))
    .filter((action): action is EveryoneProtectionAction => allowed.has(action as EveryoneProtectionAction));

  return normalized.length > 0 ? [...new Set(normalized)].slice(0, 3) : defaultEveryoneActions;
}

function parseTimeoutSeconds(value: string): number | null {
  if (!value) {
    return 60;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxTimeoutSeconds) {
    return null;
  }

  return parsed;
}

function clampTimeoutSeconds(value: number): number {
  if (!Number.isFinite(value)) {
    return 60;
  }

  return Math.min(maxTimeoutSeconds, Math.max(1, Math.floor(value)));
}

function parseMentionLimit(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxMentionLimit) {
    return null;
  }

  return parsed;
}

function clampMentionLimit(value: number): number {
  if (!Number.isFinite(value)) {
    return 5;
  }

  return Math.min(maxMentionLimit, Math.max(1, Math.floor(value)));
}

function parseSpamMessageLimit(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 2 || parsed > maxSpamMessageLimit) {
    return null;
  }

  return parsed;
}

function clampSpamMessageLimit(value: number): number {
  if (!Number.isFinite(value)) {
    return 5;
  }

  return Math.min(maxSpamMessageLimit, Math.max(2, Math.floor(value)));
}

function parseSpamWindowSeconds(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 2 || parsed > maxSpamWindowSeconds) {
    return null;
  }

  return parsed;
}

function clampSpamWindowSeconds(value: number): number {
  if (!Number.isFinite(value)) {
    return 5;
  }

  return Math.min(maxSpamWindowSeconds, Math.max(2, Math.floor(value)));
}

function parseSpamDuplicateLimit(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 2 || parsed > maxSpamDuplicateLimit) {
    return null;
  }

  return parsed;
}

function clampSpamDuplicateLimit(value: number): number {
  if (!Number.isFinite(value)) {
    return 3;
  }

  return Math.min(maxSpamDuplicateLimit, Math.max(2, Math.floor(value)));
}

function parseCapsPercent(value: string): number | null {
  const parsed = Number(value.replace("%", ""));
  if (!Number.isInteger(parsed) || parsed < minCapsPercent || parsed > maxCapsPercent) {
    return null;
  }

  return parsed;
}

function clampCapsPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 70;
  }

  return Math.min(maxCapsPercent, Math.max(minCapsPercent, Math.floor(value)));
}

function parseCapsMinLetters(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minCapsLetters || parsed > maxCapsLetters) {
    return null;
  }

  return parsed;
}

function clampCapsMinLetters(value: number): number {
  if (!Number.isFinite(value)) {
    return 8;
  }

  return Math.min(maxCapsLetters, Math.max(minCapsLetters, Math.floor(value)));
}

function parseWebhookRecentSeconds(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minWebhookRecentSeconds || parsed > maxWebhookRecentSeconds) {
    return null;
  }

  return parsed;
}

function clampWebhookRecentSeconds(value: number): number {
  if (!Number.isFinite(value)) {
    return 20;
  }

  return Math.min(maxWebhookRecentSeconds, Math.max(minWebhookRecentSeconds, Math.floor(value)));
}


function statusEmoji(enabled: boolean): string {
  return enabled ? emojiMention(emojiler.common.active) : emojis.reject;
}

function formatLinkMode(mode: LinkProtectionMode): string {
  return mode === "discord" ? "Discord Linkleri" : "Tüm Linkler";
}

function formatWebhookMode(mode: WebhookProtectionMode): string {
  return mode === "suspicious" ? "Yeni / Değişen Webhooklar" : "Sıkı Koruma";
}

function formatActions(actions: LinkProtectionAction[]): string {
  return normalizeActions(actions).map((action) => `\`${action}\``).join(", ");
}

function formatMentionActions(actions: MentionProtectionAction[]): string {
  return normalizeMentionActions(actions).map((action) => `\`${action}\``).join(", ");
}

function formatSpamActions(actions: SpamProtectionAction[]): string {
  return normalizeSpamActions(actions).map((action) => `\`${action}\``).join(", ");
}

function formatCapsActions(actions: CapsProtectionAction[]): string {
  return normalizeCapsActions(actions).map((action) => `\`${action}\``).join(", ");
}

function formatWebhookActions(actions: WebhookProtectionAction[]): string {
  return normalizeWebhookActions(actions).map((action) => `\`${action}\``).join(", ");
}

function formatEveryoneActions(actions: EveryoneProtectionAction[]): string {
  return normalizeEveryoneActions(actions).map((action) => `\`${action}\``).join(", ");
}

function escapeInlineCode(value: string): string {
  return value.replace(/`/g, "'");
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function prefixCommand(command: string): string {
  return `${config.prefix}${command}`;
}

function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul"
  }).format(date);
}
