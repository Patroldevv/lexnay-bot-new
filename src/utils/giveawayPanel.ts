import { clip } from "./text.js";
import { randomUUID } from "node:crypto";
import { and, asc, inArray, eq, isNull, lte } from "drizzle-orm";
import {
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  TextInputStyle,
  type ButtonInteraction,
  type GuildMember,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction
} from "discord.js";
import { db, persistDatabase } from "../database/index.js";
import {
  giveawayEntries,
  giveawayConditionStats,
  giveawayLogs,
  giveawaySettings,
  giveaways,
  giveawayWinners
} from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, section, textDisplay, thumbnail } from "./componentsV2.js";
import {
  formatRequirements,
  primeGuildInviteSnapshot,
  parseRequirements,
  setRequirement,
  validateGiveawayRequirements,
  type GiveawayRequirements
} from "./giveawayConditions.js";
import { logger } from "./logger.js";
import { prefixUsage } from "./commandUsage.js";
import { sendOwnerGiveawayLog } from "./ownerPanel.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";

const customIdPrefix = "giveaway";
const discordWriteQueues = new Map<string, Promise<void>>();
const discordWriteDelayMs = 750;
const maxRequirementTemplatesPerGuild = 3;
const completedMessageSyncVersion = 2;
let giveawayLogClient: LexnayClient | null = null;

const emojis = emojiler.giveaway;

const giveawayImages = {
  closed: "https://www.svgrepo.com/show/503830/gift-box.svg",
  opened: "https://www.svgrepo.com/show/513904/gift-box-open.svg"
} as const;

type ActiveGiveaway = typeof giveaways.$inferSelect;

interface GiveawayBoostRules {
  server?: number;
  role?: {
    roleId: string;
    multiplier: number;
  };
  roles?: Array<{
    roleId: string;
    multiplier: number;
  }>;
  invites?: {
    required: number;
    multiplier: number;
  };
  messages?: {
    required: number;
    multiplier: number;
  };
  voiceSeconds?: {
    required: number;
    multiplier: number;
  };
}

type GiveawayBoostModalKey = "server" | "invites" | "messages" | "voiceSeconds";

interface GiveawayMetadata extends Record<string, unknown> {
  entryButtonLabel?: string | undefined;
  announceChannelId?: string | undefined;
  messageSyncedAt?: string | undefined;
  messageSyncedStatus?: string | undefined;
  messageSyncedVersion?: number | undefined;
}

interface GiveawayRequirementTemplate {
  name: string;
  requirements: Record<string, unknown>;
}

interface GiveawayGuildSettings {
  templates?: GiveawayRequirementTemplate[];
  templatesByUser?: Record<string, GiveawayRequirementTemplate[]>;
}

export function isGiveawayComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function canUseGiveawayPanel(member: GuildMember | null | undefined): Promise<boolean> {
  if (!member) {
    return false;
  }

  return canUseGiveawayPanelData(
    member.guild.id,
    member.permissions.has(PermissionFlagsBits.Administrator),
    member.permissions.has(PermissionFlagsBits.ManageGuild),
    [...member.roles.cache.keys()]
  );
}

export async function canUseGiveawayPanelData(
  guildId: string | null | undefined,
  hasAdministrator: boolean,
  hasManageGuild: boolean,
  roleIds: string[]
): Promise<boolean> {
  return (
    hasAdministrator ||
    hasManageGuild ||
    (await hasGiveawayManagerRole(guildId ?? null, roleIds))
  );
}

export async function giveawayPanelPermissionMessage(guildId: string): Promise<string> {
  const [settings] = await db
    .select()
    .from(giveawaySettings)
    .where(eq(giveawaySettings.guildId, guildId))
    .limit(1);
  const managerText = settings?.managerRoleIds.length
    ? `${settings.managerRoleIds.map((roleId) => `<@&${roleId}>`).join(" veya ")} rolüne sahip olman`
    : "**Çekiliş Yetkilisi** olman";

  return `Bu paneli açmak için **Yönetici** veya **Sunucuyu Yönet** izinlerine sahip olmana ya da ${managerText} gerekiyor.`;
}

export async function buildGiveawayHomePanel(guildId: string, ownerId?: string): Promise<Record<string, unknown>[]> {
  const activeCount = await countActiveGiveaways(guildId);
  const draftCount = await countDraftGiveaways(guildId, ownerId);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("gift")} Çekiliş Yönetim Paneli`,
          "",
          `${emoji("list")} Aktif Çekiliş: **${activeCount}**`,
          `${emoji("edit")} Taslak: **${draftCount}/3**`,
          "Aşağıdan bir işlem seçin."
        ].join("\n")
      ),
      separator(),
      actionSelect("home", ownerId),
      buttonRow(
        button("Paneli Yenile", panelCustomId("refresh", ownerId), ButtonStyle.Secondary, emojis.refresh),
        button("Çekiliş Yetkilileri", panelCustomId("managers", ownerId), ButtonStyle.Primary, emojis.user)
      )
    )
  ];
}

export async function buildActiveGiveawaysPanel(guildId: string, ownerId?: string, requestedPage = 0): Promise<Record<string, unknown>[]> {
  const activeGiveaways = await db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.guildId, guildId), eq(giveaways.status, "active")))
    .catch((error) => {
      logger.warn(`Aktif çekilişler alınamadı: ${formatErrorCode(error)}`);
      return [];
    });
  const pageSize = 5;
  const totalPages = Math.max(1, Math.ceil(activeGiveaways.length / pageSize));
  const page = clampPage(requestedPage, totalPages);
  const pageGiveaways = activeGiveaways.slice(page * pageSize, page * pageSize + pageSize);
  const activeGiveawayBlocks = await Promise.all(
    pageGiveaways.map(async (giveaway) => ({
      giveaway,
      entryCount: await countEntries(giveaway.id)
    }))
  );

  return [
    container(
      textDisplay(`## ${emoji("gift")} Aktif Çekilişler (${activeGiveaways.length})\nSayfa: **${page + 1}/${totalPages}**`),
      separator(),
      ...formatActiveGiveawayBlocks(activeGiveawayBlocks).flatMap((giveawayBlock) =>
        giveawayBlock.id === "empty"
          ? [textDisplay(giveawayBlock.content), separator()]
          : [
              textDisplay(giveawayBlock.content),
              buttonRow(
                button("Çekiliş Düzenle", panelCustomId("edit", ownerId, giveawayBlock.id), ButtonStyle.Success, emojis.list),
                button("Bitir", panelCustomId("end", ownerId, giveawayBlock.id), ButtonStyle.Danger, emojis.gift),
                button("Katılımcılar", `${customIdPrefix}:participants:${giveawayBlock.id}`, ButtonStyle.Secondary, emojis.user),
                button("Yeniden Çek", panelCustomId("reroll", ownerId, giveawayBlock.id), ButtonStyle.Secondary, emojis.active, true)
              ),
              separator()
            ]
      ),
      buttonRow(
        button("Önceki", panelCustomId("active-page", ownerId, String(page - 1)), ButtonStyle.Secondary, emojis.list, page <= 0),
        button(`${page + 1}/${totalPages}`, panelCustomId("noop", ownerId), ButtonStyle.Secondary, emojis.active, true),
        button("Sonraki", panelCustomId("active-page", ownerId, String(page + 1)), ButtonStyle.Secondary, emojis.list, page >= totalPages - 1)
      ),
      buttonRow(
        button("Ana Panele Dön", panelCustomId("home", ownerId), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

export async function buildDraftGiveawaysPanel(guildId: string, ownerId?: string): Promise<Record<string, unknown>[]> {
  if (ownerId) {
    await enforceDraftLimit(guildId, ownerId);
  }
  const draftGiveaways = await getDraftGiveaways(guildId, ownerId);

  return [
    container(
      textDisplay(`## ${emoji("edit")} Taslak Çekilişler (${draftGiveaways.length}/3)`),
      separator(),
      ...(draftGiveaways.length === 0
        ? [textDisplay("Kayıtlı taslak çekiliş bulunmuyor."), separator()]
        : draftGiveaways.flatMap((giveaway) => [
            textDisplay(formatDraftGiveawayBlock(giveaway)),
            draftActionSelect(giveaway.id, ownerId),
            separator()
          ])),
      buttonRow(
        button("Yeni Taslak Oluştur", panelCustomId("new", ownerId), ButtonStyle.Success, emojis.gift),
        button("Menüyü Yenile", panelCustomId("drafts", ownerId), ButtonStyle.Secondary, emojis.refresh),
        button("Ana Panele Dön", panelCustomId("home", ownerId), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

export function buildGiveawayMessage(giveaway: ActiveGiveaway, entryCount: number): Record<string, unknown>[] {
  const isActive = giveaway.status === "active";
  const metadata = parseGiveawayMetadata(giveaway.metadata);
  const entryButtonLabel = metadata.entryButtonLabel ?? "Çekilişe Katıl";

  return [
    container(
      section(
        giveawayThumbnail(isActive),
        textDisplay(`## ${emoji("gift")} ${giveaway.prize}`),
        textDisplay(giveaway.description ? giveaway.description : "Çekilişe katılmak için aşağıdaki butonu kullan.")
      ),
      separator(),
      textDisplay(
        [
          `**Durum**: ${emoji(isActive ? "active" : "reject")} ${isActive ? "Aktif" : "Bitti"}`,
          `**Katılımcı**: ${entryCount}`,
          `**Kazanan**: ${giveaway.winnerCount}`,
          `**Bitiş**: <t:${Math.floor(giveaway.endsAt.getTime() / 1000)}:R>`
        ].join("\n")
      ),
      separator(),
      textDisplay(`**Şartlar**\n${formatRequirements(giveaway.requirements)}`),
      textDisplay(`**Çekiliş Boost**\n${formatBoostRules(giveaway.boostRules)}`),
      buttonRow(
        ...(isActive
          ? [
              button(
                `${entryButtonLabel} (${entryCount})`,
                `${customIdPrefix}:join:${giveaway.id}`,
                ButtonStyle.Success,
                emojis.gift
              ),
              button(`Katılımcılar (${entryCount})`, `${customIdPrefix}:participants:${giveaway.id}`, ButtonStyle.Secondary, emojis.user)
            ]
          : [
              button(`Katılımcılar (${entryCount})`, `${customIdPrefix}:participants:${giveaway.id}`, ButtonStyle.Secondary, emojis.user),
              button("Tekrar Çek", `${customIdPrefix}:reroll:${giveaway.id}`, ButtonStyle.Success, emojis.refresh)
            ])
      )
    )
  ];
}

function buildGiveawayCancelledMessage(
  giveaway: ActiveGiveaway,
  entryCount: number,
  minEntries: number
): Record<string, unknown>[] {
  return [
    container(
      section(
        giveawayThumbnail(false),
        textDisplay(`## ${emoji("reject")} ${giveaway.prize}`),
        textDisplay(giveaway.description ? giveaway.description : "Çekiliş minimum katılımcı şartını karşılamadığı için iptal edildi.")
      ),
      separator(),
      textDisplay(
        [
          `**Durum**: ${emoji("reject")} İptal Edildi`,
          `**Katılımcı**: ${entryCount}/${minEntries}`,
          "**Kazanan**: Seçilmedi",
          `**Bitiş**: <t:${Math.floor(giveaway.endsAt.getTime() / 1000)}:R>`
        ].join("\n")
      ),
      separator(),
      textDisplay(`**İptal Sebebi**\nMinimum **${minEntries}** katılımcı gerekiyordu, çekilişe **${entryCount}** kişi katıldı.`),
      textDisplay(`**Şartlar**\n${formatRequirements(giveaway.requirements)}`),
      buttonRow(
        button(`Katılımcılar (${entryCount})`, `${customIdPrefix}:participants:${giveaway.id}`, ButtonStyle.Secondary, emojis.user)
      )
    )
  ];
}

function buildGiveawayPreviewMessage(giveaway: ActiveGiveaway): Record<string, unknown>[] {
  const metadata = parseGiveawayMetadata(giveaway.metadata);
  const entryButtonLabel = metadata.entryButtonLabel ?? "Çekilişe Katıl";
  const previewGiveaway = {
    ...giveaway,
    status: "active"
  };

  return [
    container(
      section(
        giveawayThumbnail(true),
        textDisplay(`## ${emoji("gift")} ${previewGiveaway.prize}`),
        textDisplay(previewGiveaway.description ? previewGiveaway.description : "Çekilişe katılmak için aşağıdaki butonu kullan.")
      ),
      separator(),
      textDisplay(
        [
          `**Durum**: ${emoji("active")} Aktif`,
          "**Katılımcı**: 0",
          `**Kazanan**: ${previewGiveaway.winnerCount}`,
          `**Bitiş**: <t:${Math.floor(previewGiveaway.endsAt.getTime() / 1000)}:R>`
        ].join("\n")
      ),
      separator(),
      textDisplay(`**Şartlar**\n${formatRequirements(previewGiveaway.requirements)}`),
      textDisplay(`**Çekiliş Boost**\n${formatBoostRules(previewGiveaway.boostRules)}`),
      buttonRow(
        button(`${entryButtonLabel} (0)`, `${customIdPrefix}:preview-join:${previewGiveaway.id}`, ButtonStyle.Success, emojis.gift, true)
      )
    )
  ];
}

async function buildGiveawayEditPanel(giveawayId: string | undefined, ownerId?: string): Promise<Record<string, unknown>[]> {
  if (!giveawayId) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const entryCount = await countEntries(giveaway.id);
  const metadata = parseGiveawayMetadata(giveaway.metadata);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Çekiliş Düzenleme Paneli`,
          "",
          `${emoji("gift")} Ödül: **${giveaway.prize}**`,
          `${emoji("user")} Katılımcı: **${entryCount}** | Kazanan: **${giveaway.winnerCount}**`,
          `${emoji("list")} Kanal: <#${giveaway.channelId}>`,
          `${emoji("list")} Duyuru Kanalı: ${metadata.announceChannelId ? `<#${metadata.announceChannelId}>` : "Çekiliş kanalı"}`,
          `${emoji("gift")} Katılım Butonu: **${metadata.entryButtonLabel ?? "Çekilişe Katıl"}**`,
          `${emoji("list")} Bitiş: <t:${Math.floor(giveaway.endsAt.getTime() / 1000)}:R>`,
          `${emoji(giveaway.status === "draft" ? "edit" : giveaway.status === "cancelled" ? "reject" : "active")} Durum: **${formatGiveawayStatus(giveaway.status)}**`,
          `${emoji("edit")} Şartlar:\n${formatRequirements(giveaway.requirements)}`,
          `${emoji("active")} Çekiliş Boost:\n${formatBoostRules(giveaway.boostRules)}`,
          "",
          "Aşağıdan düzenlemek istediğin kısmı seç."
        ].join("\n")
      ),
      separator(),
      editActionSelect(giveaway, ownerId),
      buttonRow(
        button(
          giveaway.status === "draft" ? "Taslaklara Dön" : "Aktif Listeye Dön",
          panelCustomId(giveaway.status === "draft" ? "drafts" : "active", ownerId),
          ButtonStyle.Secondary,
          emojis.list
        )
      )
    )
  ];
}

async function buildGiveawayPreviewPanel(giveawayId: string | undefined, ownerId?: string): Promise<Record<string, unknown>[]> {
  if (!giveawayId) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const metadata = parseGiveawayMetadata(giveaway.metadata);
  return [
    container(
      textDisplay(
        [
          `## ${emoji("gift")} Çekiliş Önizleme`,
          "",
          `**Ödül**: ${giveaway.prize}`,
          giveaway.description ? `**Açıklama**: ${giveaway.description}` : "**Açıklama**: Yok",
          `**Katılım Butonu**: ${metadata.entryButtonLabel ?? "Çekilişe Katıl"}`,
          `**Çekiliş Kanalı**: <#${giveaway.channelId}>`,
          `**Duyuru Kanalı**: ${metadata.announceChannelId ? `<#${metadata.announceChannelId}>` : "Çekiliş kanalı"}`,
          `**Kazanan**: ${giveaway.winnerCount}`,
          `**Bitiş**: <t:${Math.floor(giveaway.endsAt.getTime() / 1000)}:R>`,
          "",
          `**Şartlar**\n${formatRequirements(giveaway.requirements)}`,
          "",
          `**Çekiliş Boost**\n${formatBoostRules(giveaway.boostRules)}`
        ].join("\n")
      ),
      buttonRow(
        button("Çekilişi Başlat", panelCustomId("start", ownerId, giveaway.id), ButtonStyle.Success, emojis.gift, giveaway.status !== "draft"),
        button("Düzenle", panelCustomId("edit", ownerId, giveaway.id), ButtonStyle.Secondary, emojis.edit)
      ),
      buttonRow(
        button("Şablonu Kaydet", panelCustomId("template-save", ownerId, giveaway.id), ButtonStyle.Secondary, emojis.list),
        button("Taslağı Kaldır", panelCustomId("cancel", ownerId, giveaway.id), ButtonStyle.Danger, emojis.reject, giveaway.status !== "draft")
      )
    )
  ];
}

async function buildGiveawayRequirementsPanel(
  giveawayId: string | undefined,
  ownerId?: string
): Promise<Record<string, unknown>[]> {
  if (!giveawayId) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const requirements = parseRequirements(giveaway.requirements);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Şart Ayarları`,
          "",
          `${emoji("gift")} Çekiliş: **${giveaway.prize}**`,
          "",
          `**Mevcut Şartlar**\n${formatRequirements(giveaway.requirements)}`,
          "",
          "Tag, davet, mesaj, rol, boost, durum, seviye, ses aktifliği ve katılımcı şartları buradan yönetilecek."
        ].join("\n")
      ),
      separator(),
      requirementSelect(giveaway.id, ownerId, requirements),
      buttonRow(
        button("Şablon Uygula", panelCustomId("template-apply-open", ownerId, giveaway.id), ButtonStyle.Secondary, emojis.edit),
        button("Şablon Kaydet", panelCustomId("template-save", ownerId, giveaway.id), ButtonStyle.Secondary, emojis.list),
        button("Düzenleme Paneline Dön", panelCustomId("edit", ownerId, giveaway.id), ButtonStyle.Success, emojis.list)
      )
    )
  ];
}

async function buildRequirementRoleSelectPanel(
  giveawayId: string | undefined,
  ownerId?: string
): Promise<Record<string, unknown>[]> {
  if (!giveawayId) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const requirements = parseRequirements(giveaway.requirements);
  const selectedRoleId = requirements.roleIds?.[0];

  return [
    container(
      textDisplay(
        [
          `## ${emoji("active")} Rol Şartı`,
          "",
          `${emoji("gift")} Çekiliş: **${giveaway.prize}**`,
          "",
          selectedRoleId ? `Seçili rol: <@&${selectedRoleId}>` : "Aşağıdaki menüden gerekli rolü ara ve seç."
        ].join("\n")
      ),
      roleSelect(panelCustomId("req-role-select", ownerId, giveaway.id), "Gerekli rolü seç", selectedRoleId),
      buttonRow(
        button("Şart Ayarlarına Dön", panelCustomId("edit-requirements", ownerId, giveaway.id), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function buildGiveawayBoostPanel(giveawayId: string | undefined, ownerId?: string): Promise<Record<string, unknown>[]> {
  if (!giveawayId) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const boostRules = parseBoostRules(giveaway.boostRules);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("active")} Çekiliş Boost Ayarları`,
          "",
          `${emoji("gift")} Çekiliş: **${giveaway.prize}**`,
          "",
          "Kazanma şansı katsayıları bu panelden yönetilir.",
          "",
          `**Mevcut Boostlar**\n${formatBoostRules(giveaway.boostRules)}`,
          "",
          "Bir boost kuralını kapatmak için değer olarak `kapalı` yaz."
        ].join("\n")
      ),
      separator(),
      buttonRow(
        button("Sunucu Boost", panelCustomId("boost-server", ownerId, giveaway.id), activeStyle(Boolean(boostRules.server)), emojis.gift),
        button("Rol Boost", panelCustomId("boost-role", ownerId, giveaway.id), activeStyle(Boolean(boostRules.roles?.length)), emojis.active),
        button("Davet Boost", panelCustomId("boost-invite", ownerId, giveaway.id), activeStyle(Boolean(boostRules.invites)), emojis.list)
      ),
      buttonRow(
        button("Mesaj Boost", panelCustomId("boost-message", ownerId, giveaway.id), activeStyle(Boolean(boostRules.messages)), emojis.user),
        button("Ses Boost", panelCustomId("boost-voice", ownerId, giveaway.id), activeStyle(Boolean(boostRules.voiceSeconds)), emojis.edit),
        button("Düzenleme Paneline Dön", panelCustomId("edit", ownerId, giveaway.id), ButtonStyle.Success, emojis.list)
      )
    )
  ];
}

async function buildBoostRoleSelectPanel(
  giveawayId: string | undefined,
  ownerId?: string
): Promise<Record<string, unknown>[]> {
  if (!giveawayId) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }
  const boostRules = parseBoostRules(giveaway.boostRules);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("active")} Rol Boost`,
          "",
          `${emoji("gift")} Çekiliş: **${giveaway.prize}**`,
          "",
          "Boost verilecek rolleri seç, sonra her rolün katsayısını ayrı ayrı ayarla.",
          "",
          `**Seçili Roller**\n${formatRoleBoostLines(boostRules.roles)}`
        ].join("\n")
      ),
      roleSelect(
        panelCustomId("boost-role-select", ownerId, giveaway.id),
        "Boost rolleri seç",
        boostRules.roles?.map((role) => role.roleId) ?? [],
        25
      ),
      ...(boostRules.roles?.length
        ? [roleBoostMultiplierSelect(boostRules.roles, panelCustomId("boost-role-edit-select", ownerId, giveaway.id), "Katsayısı düzenlenecek rolü seç")]
        : []),
      buttonRow(
        button("Rol Boostu Kapat", panelCustomId("boost-role-clear", ownerId, giveaway.id), ButtonStyle.Danger, emojis.reject, !boostRules.roles?.length),
        button("Boost Ayarlarına Dön", panelCustomId("edit-boost", ownerId, giveaway.id), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function buildGiveawayManagersPanel(guildId: string, ownerId?: string): Promise<Record<string, unknown>[]> {
  const settings = await getGiveawaySettings(guildId);
  const roleLines = settings.managerRoleIds.length > 0
    ? settings.managerRoleIds.map((roleId, index) => `${index + 1}. <@&${roleId}>`).join("\n")
    : "Henüz çekiliş yetkilisi rolü eklenmemiş.";

  return [
    container(
      textDisplay(
        [
          `## ${emoji("user")} Çekiliş Yetkilileri`,
          "",
          roleLines,
          "",
          "Bu rollere sahip kullanıcılar çekiliş panelini yönetebilir."
        ].join("\n")
      ),
      buttonRow(
        button("Yetkili Rol Ekle", panelCustomId("manager-add", ownerId), ButtonStyle.Success, emojis.active),
        button("Yetkili Rol Kaldır", panelCustomId("manager-remove", ownerId), ButtonStyle.Danger, emojis.reject),
        button("Listeyi Yenile", panelCustomId("managers", ownerId), ButtonStyle.Secondary, emojis.refresh),
        button("Ana Panele Dön", panelCustomId("home", ownerId), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function buildManagerRoleSelectPanel(
  action: "manager-add" | "manager-remove",
  guild: ButtonInteraction["guild"],
  ownerId?: string,
  selectedRoleId?: string
): Promise<Record<string, unknown>[]> {
  const isAdd = action === "manager-add";
  const managerRoleIds = guild ? (await getGiveawaySettings(guild.id)).managerRoleIds : [];
  const hasRemovableRoles = isAdd || managerRoleIds.length > 0;

  return [
    container(
      textDisplay(
        [
          `## ${emoji(isAdd ? "active" : "reject")} ${isAdd ? "Yetkili Rol Ekle" : "Yetkili Rol Kaldır"}`,
          "",
          hasRemovableRoles
            ? isAdd
              ? "Aşağıdaki menüden rol ara ve seç."
              : "Aşağıdaki menüde sadece eklenmiş çekiliş yetkilisi rolleri görünür."
            : "Kaldırılacak çekiliş yetkilisi rolü yok."
        ].join("\n")
      ),
      ...(hasRemovableRoles
        ? [
            isAdd
              ? roleSelect(panelCustomId("manager-add-select", ownerId), "Eklenecek rolü seç", selectedRoleId)
              : managerRoleSelect(managerRoleIds, guild, panelCustomId("manager-remove-select", ownerId), "Kaldırılacak rolü seç", selectedRoleId)
          ]
        : []),
      buttonRow(
        button("Yetkili Listesine Dön", panelCustomId("managers", ownerId), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function buildRequirementTemplatesPanel(guildId: string, ownerId?: string, requestedPage = 0): Promise<Record<string, unknown>[]> {
  const settings = await getGiveawaySettings(guildId);
  const templates = getRequirementTemplates(settings.settings, ownerId);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Şart Şablonları`,
          "",
          `Toplam şablon: **${templates.length}/${maxRequirementTemplatesPerGuild}**`,
          "",
          "Şablonları çekilişin şart panelinden uygulayabilir veya mevcut çekiliş şartlarını yeni şablon olarak kaydedebilirsin."
        ].join("\n")
      ),
      separator(),
      ...(templates.length === 0
        ? [textDisplay("Kayıtlı şablon bulunmuyor."), separator()]
        : templates.flatMap((template, index) => [
            textDisplay(formatTemplateBlock(template, index)),
            buttonRow(
              button("Şablonu Yönet", panelCustomId("template-manage", ownerId, String(index)), ButtonStyle.Secondary, emojis.edit)
            ),
            separator()
          ])),
      buttonRow(
        button("Şablonları Yenile", panelCustomId("templates", ownerId), ButtonStyle.Secondary, emojis.refresh),
        button("Şablon Sil", panelCustomId("template-delete-open", ownerId), ButtonStyle.Danger, emojis.reject, templates.length === 0),
        button("Ana Panele Dön", panelCustomId("home", ownerId), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function buildTemplateManagePanel(
  guildId: string,
  templateIndexInput: string | undefined,
  ownerId?: string
): Promise<Record<string, unknown>[]> {
  const index = Number(templateIndexInput);
  const settings = await getGiveawaySettings(guildId);
  const templates = getRequirementTemplates(settings.settings, ownerId);
  const template = Number.isInteger(index) ? templates[index] : undefined;

  if (!template) {
    return [
      container(
        textDisplay(`## ${emoji("reject")} Şablon bulunamadı`),
        buttonRow(
          button("Şablonlara Dön", panelCustomId("templates", ownerId), ButtonStyle.Secondary, emojis.list)
        )
      )
    ];
  }

  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Şablon Yönet`,
          "",
          `${emoji("list")} Şablon Adı: **${template.name}**`,
          "",
          `**Şablon Ayarları**`,
          formatRequirements(template.requirements)
        ].join("\n")
      ),
      buttonRow(
        button("Şablonu Sil", panelCustomId("template-delete", ownerId, String(index)), ButtonStyle.Danger, emojis.reject),
        button("Şablonlara Dön", panelCustomId("templates", ownerId), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function buildTemplateDeletePanel(guildId: string, ownerId?: string): Promise<Record<string, unknown>[]> {
  const settings = await getGiveawaySettings(guildId);
  const templates = getRequirementTemplates(settings.settings, ownerId);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("reject")} Şablon Sil`,
          "",
          templates.length > 0
            ? "Silmek istediğin şart şablonunu aşağıdaki menüden seç."
            : "Silinecek şart şablonu bulunmuyor."
        ].join("\n")
      ),
      ...(templates.length > 0
        ? [templateSelect(templates, panelCustomId("template-delete-select", ownerId), "Silinecek şablonu seç")]
        : []),
      buttonRow(
        button("Şablonlara Dön", panelCustomId("templates", ownerId), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

async function buildTemplateApplyPanel(
  guildId: string,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<Record<string, unknown>[]> {
  if (!giveawayId) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    return [container(textDisplay(`## ${emoji("reject")} Çekiliş bulunamadı`))];
  }

  const settings = await getGiveawaySettings(guildId);
  const templates = getRequirementTemplates(settings.settings, ownerId);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("edit")} Şablon Uygula`,
          "",
          `${emoji("gift")} Çekiliş: **${giveaway.prize}**`,
          "",
          templates.length > 0
            ? "Uygulamak istediğin şart şablonunu aşağıdaki menüden seç."
            : "Kayıtlı şart şablonu bulunmuyor."
        ].join("\n")
      ),
      ...(templates.length > 0
        ? [templateSelect(templates, panelCustomId("template-apply-select", ownerId, giveaway.id), "Uygulanacak şablonu seç")]
        : []),
      buttonRow(
        button("Şart Ayarlarına Dön", panelCustomId("edit-requirements", ownerId, giveaway.id), ButtonStyle.Secondary, emojis.list)
      )
    )
  ];
}

export async function handleGiveawayComponent(
  interaction: ButtonInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  giveawayLogClient = client;

  if (!interaction.guildId || !interaction.guild) {
    await replyError(interaction, "Bu panel sadece sunucularda kullanılabilir.");
    return;
  }

  const parts = interaction.customId.split(":");
  const action = parts[1];
  const ownerId = getPanelOwnerId(parts);
  if (ownerId && ownerId !== interaction.user.id) {
    await silentlyAcknowledge(interaction);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "menu") {
    const selected = interaction.values[0];
    if (selected === "new") {
      await showCreateModal(interaction);
      return;
    }

    if (selected === "active") {
      await sweepExpiredGiveawaysForPanel(client, interaction.guildId);
      await interaction.update({
        components: (await buildActiveGiveawaysPanel(interaction.guildId, ownerId)) as never,
        flags: componentsV2Flags
      });
      return;
    }

    if (selected === "drafts") {
      await interaction.update({
        components: (await buildDraftGiveawaysPanel(interaction.guildId, ownerId)) as never,
        flags: componentsV2Flags
      });
      return;
    }

    if (selected === "managers") {
      await interaction.update({
        components: (await buildGiveawayManagersPanel(interaction.guildId, ownerId)) as never,
        flags: componentsV2Flags
      });
      return;
    }

    if (selected === "templates") {
      await interaction.update({
        components: (await buildRequirementTemplatesPanel(interaction.guildId, ownerId)) as never,
        flags: componentsV2Flags
      });
      return;
    }

    if (selected === "refresh") {
      await sweepExpiredGiveawaysForPanel(client, interaction.guildId);
      await interaction.update({
        components: (await buildGiveawayHomePanel(interaction.guildId, ownerId)) as never,
        flags: componentsV2Flags
      });
      return;
    }
  }

  if (interaction.isRoleSelectMenu() && action === "manager-add-select") {
    if (!(await canConfigureGiveawayManagers(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await updateManagerRoleFromSelect(interaction, action);
    return;
  }

  if (interaction.isRoleSelectMenu() && action === "req-role-select") {
    if (!(await canManageGiveaways(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await updateRequirementRoleFromSelect(interaction, client, parts[2], ownerId);
    return;
  }

  if (interaction.isRoleSelectMenu() && action === "boost-role-select") {
    if (!(await canManageGiveaways(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await updateBoostRolesFromSelect(interaction, client, parts[2], ownerId);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "manager-remove-select") {
    if (!(await canConfigureGiveawayManagers(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await updateManagerRoleFromSelect(interaction, action);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "template-delete-select") {
    await deleteRequirementTemplate(interaction, ownerId);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "template-apply-select") {
    await applyRequirementTemplate(interaction, client, parts[2], ownerId);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "requirements-menu") {
    if (!(await canManageGiveaways(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await handleRequirementSelect(interaction, client, parts[2], ownerId);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "boost-role-edit-select") {
    if (!(await canManageGiveaways(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await showBoostRoleMultiplierModal(interaction, parts[2], interaction.values[0]);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "draft-action") {
    if (!(await canManageGiveaways(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await handleDraftActionSelect(interaction, client, parts[2], ownerId);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "edit-action") {
    if (!(await canManageGiveaways(interaction))) {
      await silentlyAcknowledge(interaction);
      return;
    }

    await handleEditActionSelect(interaction, client, parts[2], ownerId);
    return;
  }

  if (!interaction.isButton()) {
    return;
  }

  if (action !== "join" && action !== "participants" && action !== "participants-page" && !(await canManageGiveaways(interaction))) {
    await silentlyAcknowledge(interaction);
    return;
  }

  if (action === "home") {
    await sweepExpiredGiveawaysForPanel(client, interaction.guildId);
    await interaction.update({
      components: (await buildGiveawayHomePanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "refresh") {
    await sweepExpiredGiveawaysForPanel(client, interaction.guildId);
    await interaction.update({
      components: (await buildGiveawayHomePanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "new") {
    await showCreateModal(interaction);
    return;
  }

  if (action === "active") {
    await sweepExpiredGiveawaysForPanel(client, interaction.guildId);
    await interaction.update({
      components: (await buildActiveGiveawaysPanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "drafts") {
    await interaction.update({
      components: (await buildDraftGiveawaysPanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "active-page") {
    await sweepExpiredGiveawaysForPanel(client, interaction.guildId);
    await interaction.update({
      components: (await buildActiveGiveawaysPanel(interaction.guildId, ownerId, Number(parts[2] ?? 0))) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "managers") {
    await interaction.update({
      components: (await buildGiveawayManagersPanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "manager-add" || action === "manager-remove") {
    if (!(await canConfigureGiveawayManagers(interaction))) {
      await replyError(interaction, "Yetkili rol ayarları için Yönetici veya Sunucuyu Yönet yetkisi gerekiyor.");
      return;
    }

    await interaction.update({
      components: (await buildManagerRoleSelectPanel(action, interaction.guild, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "templates") {
    await interaction.update({
      components: (await buildRequirementTemplatesPanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "templates-page") {
    await interaction.update({
      components: (await buildRequirementTemplatesPanel(interaction.guildId, ownerId, Number(parts[2] ?? 0))) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "template-delete-open") {
    await interaction.update({
      components: (await buildTemplateDeletePanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "template-manage") {
    await interaction.update({
      components: (await buildTemplateManagePanel(interaction.guildId, parts[2], ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "template-delete") {
    await deleteRequirementTemplateByIndex(interaction, parts[2], ownerId);
    return;
  }

  if (action === "template-apply-open") {
    await interaction.update({
      components: (await buildTemplateApplyPanel(interaction.guildId, parts[2], ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "template-save") {
    await showTemplateSaveModal(interaction, parts[2]);
    return;
  }

  if (action === "join") {
    await joinGiveaway(interaction, client, parts[2]);
    return;
  }

  if (action === "preview-join") {
    await silentlyAcknowledge(interaction);
    return;
  }

  if (action === "participants") {
    await showParticipants(interaction, parts[2], 0, false);
    return;
  }

  if (action === "participants-page") {
    await showParticipants(interaction, parts[2], Number(parts[3] ?? 0), true);
    return;
  }

  if (action === "edit") {
    await interaction.update({
      components: (await buildGiveawayEditPanel(parts[2], ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "edit-general") {
    await showEditModal(interaction, parts[2]);
    return;
  }

  if (action === "edit-message") {
    await showMessageSettingsModal(interaction, parts[2]);
    return;
  }

  if (action === "edit-requirements") {
    await interaction.update({
      components: (await buildGiveawayRequirementsPanel(parts[2], ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "edit-boost") {
    await interaction.update({
      components: (await buildGiveawayBoostPanel(parts[2], ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "preview") {
    await showGiveawayPreviewMessage(interaction, parts[2]);
    return;
  }

  if (action === "cancel") {
    await cancelDraftGiveaway(interaction, parts[2], ownerId);
    return;
  }

  if (action?.startsWith("req-")) {
    if (action === "req-tag") {
      const giveaway = parts[2] ? await getGiveaway(parts[2]) : undefined;
      if (!giveaway) {
        await replyError(interaction, "Çekiliş bulunamadı.");
        return;
      }

      if (giveaway.status === "ended" || giveaway.status === "cancelled") {
        await replyError(interaction, "Biten çekilişin şartları düzenlenemez.");
        return;
      }

      await updateGuildTagRequirement(interaction, client, giveaway, ownerId);
      return;
    }

    await showRequirementModal(interaction, action, parts[2]);
    return;
  }

  if (action?.startsWith("boost-")) {
    if (action === "boost-role") {
      await interaction.update({
        components: (await buildBoostRoleSelectPanel(parts[2], ownerId)) as never,
        flags: componentsV2Flags
      });
      return;
    }

    if (action === "boost-role-clear") {
      await clearBoostRoles(interaction, client, parts[2], ownerId);
      return;
    }

    await showBoostModal(interaction, action, parts[2]);
    return;
  }

  if (action === "start") {
    await startGiveaway(interaction, client, parts[2], ownerId);
    return;
  }

  if (action === "end") {
    await endGiveaway(interaction, client, parts[2], false, ownerId);
    return;
  }

  if (action === "reroll") {
    await endGiveaway(interaction, client, parts[2], true, ownerId);
  }
}

export async function handleGiveawayModal(
  interaction: ModalSubmitInteraction,
  client: LexnayClient
): Promise<void> {
  giveawayLogClient = client;

  if (!interaction.guildId || !interaction.guild) {
    await replyError(interaction, "Bu panel sadece sunucularda kullanılabilir.");
    return;
  }

  if (!(await canManageGiveaways(interaction))) {
    await replyError(interaction, "Bu işlem için çekiliş yetkilisi olman gerekiyor.");
    return;
  }

  const parts = interaction.customId.split(":");
  const action = parts[1];
  const ownerId = getPanelOwnerId(parts);
  if (ownerId && ownerId !== interaction.user.id) {
    await replyError(interaction, `Bu yönetim paneli sana ait değil. Kendi panelini açmak için \`${prefixUsage("çekiliş")}\` yaz.`);
    return;
  }

  if (action === "edit") {
    await updateGiveawayFromModal(interaction, client, parts[2]);
    return;
  }

  if (action?.startsWith("req-")) {
    await updateRequirementFromModal(interaction, client, parts[2], action);
    return;
  }

  if (action === "boost-role-multiplier") {
    await updateBoostRoleFromModal(interaction, client, parts[2], parts[3]);
    return;
  }

  if (action?.startsWith("boost-")) {
    await updateBoostFromModal(interaction, client, parts[2], action);
    return;
  }

  if (action === "message-settings") {
    await updateMessageSettingsFromModal(interaction, client, parts[2]);
    return;
  }

  if (action === "manager-add" || action === "manager-remove") {
    if (!(await canConfigureGiveawayManagers(interaction))) {
      await replyError(interaction, "Yetkili rol ayarları için Yönetici veya Sunucuyu Yönet yetkisi gerekiyor.");
      return;
    }

    await updateManagerRoleFromModal(interaction, action);
    return;
  }

  if (action === "template-save") {
    await saveRequirementTemplateFromModal(interaction, parts[2]);
    return;
  }

  const channelId = parts[3] ?? interaction.channelId;
  if (!channelId) {
    await replyError(interaction, "Çekilişin başlatılacağı kanal bilgisi eksik.");
    return;
  }

  const prize = interaction.fields.getTextInputValue("prize").trim();
  const durationInput = interaction.fields.getTextInputValue("duration").trim();
  const winnerCountInput = interaction.fields.getTextInputValue("winner_count").trim();
  const description = interaction.fields.getTextInputValue("description").trim();
  const entryButtonLabel = safeTextInput(interaction, "entry_button_label").trim();
  const durationMs = parseDuration(durationInput);
  const winnerCount = Math.max(1, Math.min(Number(winnerCountInput), 25));

  if (!prize || !durationMs || !Number.isInteger(winnerCount)) {
    await replyError(interaction, `Ödül, süre veya kazanan sayısı hatalı. Örnek süre: ${durationExamplesText()}`);
    return;
  }

  const now = new Date();
  const giveaway = {
    id: randomUUID(),
    guildId: interaction.guildId,
    channelId,
    messageId: null,
    createdBy: interaction.user.id,
    prize,
    description,
    winnerCount,
    status: "draft",
    requirements: {},
    boostRules: {},
    metadata: cleanObject({
      levelSource: "profile",
      entryButtonLabel: entryButtonLabel ? clip(entryButtonLabel, 80) : undefined
    }),
    startsAt: now,
    endsAt: new Date(now.getTime() + durationMs),
    updatedAt: now
  } satisfies typeof giveaways.$inferInsert;

  try {
    await db.insert(giveaways).values(giveaway);
    await logGiveawayAction(interaction.guildId, giveaway.id, interaction.user.id, "create", {
      channelId,
      prize,
      durationInput,
      winnerCount,
      entryButtonLabel
    });
    await enforceDraftLimit(interaction.guildId, interaction.user.id);
    persistDatabase();
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      await replyDatabaseUnavailable(interaction);
      return;
    }

    throw error;
  }

  await interaction.reply({
    components: (await buildGiveawayPreviewPanel(giveaway.id, interaction.user.id)) as never,
    flags: componentsV2Flags
  });
}

async function showManagerRoleModal(interaction: ButtonInteraction, action: string): Promise<void> {
  await interaction.showModal({
    custom_id: panelCustomId(action, getPanelOwnerId(interaction.customId.split(":"))),
    title: action === "manager-add" ? "Yetkili Rol Ekle" : "Yetkili Rol Kaldır",
    components: [
      modalRow("role", "Rol ID veya mention", "@Çekiliş Yetkilisi veya 123456789", TextInputStyle.Short, true)
    ] as never
  });
}

async function showBoostModal(
  interaction: ButtonInteraction,
  action: string,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const boost = boostModalConfig(action);
  if (!boost) {
    await replyError(interaction, "Bu boost türü bulunamadı.");
    return;
  }

  await interaction.showModal({
    custom_id: panelCustomId(action, getPanelOwnerId(interaction.customId.split(":")), giveawayId),
    title: boost.title,
    components: [
      modalRow("value", boost.label, boost.placeholder, TextInputStyle.Short, false)
    ] as never
  });
}

async function showBoostRoleMultiplierModal(
  interaction: StringSelectMenuInteraction,
  giveawayId: string | undefined,
  roleId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await silentlyAcknowledge(interaction);
    return;
  }

  if (!roleId) {
    await silentlyAcknowledge(interaction);
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  const currentMultiplier = parseBoostRules(giveaway?.boostRules).roles?.find((role) => role.roleId === roleId)?.multiplier ?? 1.25;

  await interaction.showModal({
    custom_id: panelCustomId("boost-role-multiplier", getPanelOwnerId(interaction.customId.split(":")), giveawayId, roleId),
    title: "Rol Boost Katsayısı",
    components: [
      modalRow("value", "Bu rolün kazanma şansı katsayısı", "1.25, 1.5, 2 veya kapalı", TextInputStyle.Short, true, formatMultiplier(currentMultiplier))
    ] as never
  });
}

async function showTemplateSaveModal(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  await interaction.showModal({
    custom_id: panelCustomId("template-save", getPanelOwnerId(interaction.customId.split(":")), giveaway.id),
    title: "Şart Şablonu Kaydet",
    components: [
      modalRow("name", "Şablon Adı", "Örn: Tag + Davet", TextInputStyle.Short, true, giveaway.prize)
    ] as never
  });
}

async function showCreateModal(interaction: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
  await interaction.showModal({
    custom_id: panelCustomId("create", interaction.user.id, interaction.guildId ?? "0", interaction.channelId ?? "0"),
    title: "Yeni Çekiliş Başlat",
    components: [
      modalRow("prize", "Ödül", "Discord Nitro", TextInputStyle.Short, true),
      modalRow("duration", "Süre", "10 saat 5 dakika 10 saniye", TextInputStyle.Short, true),
      modalRow("winner_count", "Kazanan Sayısı", "1", TextInputStyle.Short, true),
      modalRow("entry_button_label", "Katılım Butonu Etiketi", "Çekilişe Katıl", TextInputStyle.Short, false),
      modalRow("description", "Açıklama", "Katılım şartları panelden düzenlenecek.", TextInputStyle.Paragraph, false)
    ] as never
  });
}

async function showEditModal(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekiliş düzenlenemez.");
    return;
  }

  if (giveaway.status !== "draft" && giveaway.status !== "active") {
    await replyError(interaction, "Bu çekiliş şu an başka bir işlem tarafından güncelleniyor.");
    return;
  }

  await interaction.showModal({
    custom_id: panelCustomId("edit", getPanelOwnerId(interaction.customId.split(":")), giveaway.id),
    title: "Çekiliş Düzenle",
    components: [
      modalRow("prize", "Ödül", giveaway.prize, TextInputStyle.Short, true, giveaway.prize),
      modalRow("duration", "Yeni Süre", "10st 5dk 10sn", TextInputStyle.Short, true, "10dk"),
      modalRow(
        "winner_count",
        "Kazanan Sayısı",
        "1",
        TextInputStyle.Short,
        true,
        String(giveaway.winnerCount)
      ),
      modalRow(
        "description",
        "Açıklama",
        "Katılım şartları panelden düzenlenecek.",
        TextInputStyle.Paragraph,
        false,
        giveaway.description
      )
    ] as never
  });
}

async function showMessageSettingsModal(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekilişin mesaj ayarları düzenlenemez.");
    return;
  }

  const metadata = parseGiveawayMetadata(giveaway.metadata);
  await interaction.showModal({
    custom_id: panelCustomId("message-settings", getPanelOwnerId(interaction.customId.split(":")), giveaway.id),
    title: "Çekiliş Mesaj Ayarları",
    components: [
      modalRow("entry_button_label", "Katılım Butonu Etiketi", "Çekilişe Katıl", TextInputStyle.Short, false, metadata.entryButtonLabel ?? ""),
      modalRow("announce_channel", "Duyuru Kanalı ID veya mention", "#duyuru veya 123456789", TextInputStyle.Short, false, metadata.announceChannelId ?? "")
    ] as never
  });
}

async function showGiveawayPreviewMessage(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  await interaction.reply({
    components: buildGiveawayPreviewMessage(giveaway) as never,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function showRequirementModal(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  action: string,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const requirement = requirementModalConfig(action);
  if (!requirement) {
    await replyError(interaction, "Bu şart türü bulunamadı.");
    return;
  }

  await interaction.showModal({
    custom_id: panelCustomId(action, getPanelOwnerId(interaction.customId.split(":")), giveawayId),
    title: requirement.title,
    components: [
      modalRow(
        "value",
        requirement.label,
        requirement.placeholder,
        TextInputStyle.Short,
        false
      )
    ] as never
  });
}

async function handleRequirementSelect(
  interaction: StringSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  const giveaway = giveawayId ? await getGiveaway(giveawayId) : undefined;
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended" || giveaway.status === "cancelled") {
    await replyError(interaction, "Biten çekilişin şartları düzenlenemez.");
    return;
  }

  const activeSelections = new Set(activeRequirementValues(parseRequirements(giveaway.requirements)));
  const selected = interaction.values.find((value) => value !== "requirements" && !activeSelections.has(value))
    ?? interaction.values.find((value) => value !== "requirements")
    ?? interaction.values[0];
  if (!selected) {
    await silentlyAcknowledge(interaction);
    return;
  }

  const selectedValues = new Set(interaction.values);
  const removedSelections = [...activeSelections].filter((value) => !selectedValues.has(value));
  const updatedGiveaway = removedSelections.length > 0
    ? await removeRequirementSelections(interaction, client, giveaway, removedSelections)
    : giveaway;

  if (selected === "requirements") {
    await interaction.update({
      components: (await buildGiveawayRequirementsPanel(updatedGiveaway.id, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (selected === "req-role") {
    await interaction.update({
      components: (await buildRequirementRoleSelectPanel(updatedGiveaway.id, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (selected === "req-tag") {
    await updateGuildTagRequirement(interaction, client, updatedGiveaway, ownerId);
    return;
  }

  await showRequirementModal(interaction, selected, updatedGiveaway.id);
}

async function updateGuildTagRequirement(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient,
  giveaway: ActiveGiveaway,
  ownerId?: string
): Promise<void> {
  const requirements = setRequirement(giveaway.requirements, "tag", "guild");
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    requirements: requirements as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ requirements: updatedGiveaway.requirements, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(interaction.guildId ?? giveaway.guildId, giveaway.id, interaction.user.id, "requirement", {
    key: "tag",
    value: "guild"
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  await interaction.update({
    components: (await buildGiveawayRequirementsPanel(updatedGiveaway.id, ownerId)) as never,
    flags: componentsV2Flags
  });
}

async function removeRequirementSelections(
  interaction: StringSelectMenuInteraction,
  client: LexnayClient,
  giveaway: ActiveGiveaway,
  removedSelections: string[]
): Promise<ActiveGiveaway> {
  let requirements = giveaway.requirements;
  const removedKeys: string[] = [];

  for (const selection of removedSelections) {
    const requirement = requirementModalConfig(selection);
    if (!requirement) {
      continue;
    }

    requirements = setRequirement(requirements, requirement.key, "kapalı") as Record<string, unknown>;
    removedKeys.push(String(requirement.key));
  }

  if (removedKeys.length === 0) {
    return giveaway;
  }

  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    requirements: requirements as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ requirements: updatedGiveaway.requirements, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(giveaway.guildId, giveaway.id, interaction.user.id, "requirement", {
    removed: removedKeys
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  return updatedGiveaway;
}

async function handleDraftActionSelect(
  interaction: StringSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  const selected = interaction.values[0];
  if (!selected) {
    await silentlyAcknowledge(interaction);
    return;
  }

  if (selected === "edit") {
    await interaction.update({
      components: (await buildGiveawayEditPanel(giveawayId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (selected === "preview") {
    await showGiveawayPreviewMessage(interaction, giveawayId);
    return;
  }

  if (selected === "start") {
    await startGiveaway(interaction, client, giveawayId, ownerId);
    return;
  }

  if (selected === "template-save") {
    await showTemplateSaveModal(interaction, giveawayId);
    return;
  }

  if (selected === "cancel") {
    await cancelDraftGiveaway(interaction, giveawayId, ownerId);
  }
}

async function handleEditActionSelect(
  interaction: StringSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  const selected = interaction.values[0];
  if (!selected) {
    await silentlyAcknowledge(interaction);
    return;
  }

  if (selected === "start") {
    await startGiveaway(interaction, client, giveawayId, ownerId);
    return;
  }

  if (selected === "edit-general") {
    await showEditModal(interaction, giveawayId);
    return;
  }

  if (selected === "edit-requirements") {
    await interaction.update({
      components: (await buildGiveawayRequirementsPanel(giveawayId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (selected === "edit-boost") {
    await interaction.update({
      components: (await buildGiveawayBoostPanel(giveawayId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (selected === "edit-message") {
    await showMessageSettingsModal(interaction, giveawayId);
    return;
  }

  if (selected === "end") {
    await endGiveaway(interaction, client, giveawayId, false, ownerId);
    return;
  }

  if (selected === "reroll") {
    await endGiveaway(interaction, client, giveawayId, true, ownerId);
    return;
  }

  if (selected === "preview") {
    await showGiveawayPreviewMessage(interaction, giveawayId);
    return;
  }

  if (selected === "cancel") {
    await cancelDraftGiveaway(interaction, giveawayId, ownerId);
    return;
  }

  if (selected === "drafts") {
    if (!interaction.guildId) {
      await replyError(interaction, "Sunucu bilgisi alınamadı.");
      return;
    }

    await interaction.update({
      components: (await buildDraftGiveawaysPanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (selected === "active") {
    if (!interaction.guildId) {
      await replyError(interaction, "Sunucu bilgisi alınamadı.");
      return;
    }

    await interaction.update({
      components: (await buildActiveGiveawaysPanel(interaction.guildId, ownerId)) as never,
      flags: componentsV2Flags
    });
  }
}

async function updateRequirementRoleFromSelect(
  interaction: RoleSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended" || giveaway.status === "cancelled") {
    await replyError(interaction, "Biten çekilişin şartları düzenlenemez.");
    return;
  }

  const roleId = interaction.values[0];
  if (!roleId) {
    await silentlyAcknowledge(interaction);
    return;
  }

  const requirements = {
    ...parseRequirements(giveaway.requirements),
    roleIds: [roleId]
  };
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    requirements: requirements as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ requirements: updatedGiveaway.requirements, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  persistDatabase();

  await logGiveawayAction(giveaway.guildId, giveaway.id, interaction.user.id, "requirement", {
    key: "roleIds",
    roleId
  });
  persistDatabase();

  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  await interaction.update({
    components: (await buildGiveawayRequirementsPanel(giveaway.id, ownerId)) as never,
    flags: componentsV2Flags
  });
}

async function updateRequirementFromModal(
  interaction: ModalSubmitInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  action: string
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const requirement = requirementModalConfig(action);
  if (!requirement) {
    await replyError(interaction, "Bu şart türü bulunamadı.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekilişin şartları düzenlenemez.");
    return;
  }

  const value = interaction.fields.getTextInputValue("value");
  const requirements = setRequirement(giveaway.requirements, requirement.key, value);
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    requirements: requirements as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ requirements: updatedGiveaway.requirements, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(interaction.guildId ?? giveaway.guildId, giveaway.id, interaction.user.id, "requirement", {
    key: requirement.key,
    value
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  const ownerId = getPanelOwnerId(interaction.customId.split(":"));
  const components = (await buildGiveawayRequirementsPanel(giveaway.id, ownerId)) as never;
  if (interaction.isFromMessage()) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function updateBoostFromModal(
  interaction: ModalSubmitInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  action: string
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const boost = boostModalConfig(action);
  if (!boost) {
    await replyError(interaction, "Bu boost türü bulunamadı.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekilişin boost ayarları düzenlenemez.");
    return;
  }

  const value = interaction.fields.getTextInputValue("value");
  const nextBoostRules = setBoostRule(giveaway.boostRules, boost.key, value);
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    boostRules: nextBoostRules as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ boostRules: updatedGiveaway.boostRules, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));

  await logGiveawayAction(interaction.guildId ?? giveaway.guildId, giveaway.id, interaction.user.id, "boost", {
    key: boost.key,
    value
  });
  persistDatabase();

  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  const components = (await buildGiveawayBoostPanel(giveaway.id, getPanelOwnerId(interaction.customId.split(":")))) as never;
  if (interaction.isFromMessage()) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function updateBoostRolesFromSelect(
  interaction: RoleSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended" || giveaway.status === "cancelled") {
    await replyError(interaction, "Biten çekilişin boost ayarları düzenlenemez.");
    return;
  }

  const selectedRoleIds = [...new Set(interaction.values.filter(Boolean))].slice(0, 25);
  const nextBoostRules = setBoostRoleSelection(giveaway.boostRules, selectedRoleIds);
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    boostRules: nextBoostRules as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ boostRules: updatedGiveaway.boostRules, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(giveaway.guildId, giveaway.id, interaction.user.id, "boost", {
    key: "roles",
    roleIds: selectedRoleIds
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  await interaction.update({
    components: (await buildBoostRoleSelectPanel(giveaway.id, ownerId)) as never,
    flags: componentsV2Flags
  });
}

async function clearBoostRoles(
  interaction: ButtonInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended" || giveaway.status === "cancelled") {
    await replyError(interaction, "Biten çekilişin boost ayarları düzenlenemez.");
    return;
  }

  const nextBoostRules = setBoostRoleSelection(giveaway.boostRules, []);
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    boostRules: nextBoostRules as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ boostRules: updatedGiveaway.boostRules, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(giveaway.guildId, giveaway.id, interaction.user.id, "boost", {
    key: "roles",
    value: "kapalı"
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  await interaction.update({
    components: (await buildBoostRoleSelectPanel(giveaway.id, ownerId)) as never,
    flags: componentsV2Flags
  });
}

async function updateBoostRoleFromModal(
  interaction: ModalSubmitInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  roleId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  if (!roleId) {
    await replyError(interaction, "Rol bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekilişin boost ayarları düzenlenemez.");
    return;
  }

  const multiplierInput = interaction.fields.getTextInputValue("value").trim();
  const nextBoostRules = setBoostSingleRoleMultiplier(giveaway.boostRules, roleId, multiplierInput);
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    boostRules: nextBoostRules as Record<string, unknown>,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ boostRules: updatedGiveaway.boostRules, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(interaction.guildId ?? giveaway.guildId, giveaway.id, interaction.user.id, "boost", {
    key: "roles",
    roleId,
    value: multiplierInput
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  const ownerId = getPanelOwnerId(interaction.customId.split(":"));
  const components = (await buildBoostRoleSelectPanel(giveaway.id, ownerId)) as never;
  if (interaction.isFromMessage()) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function updateMessageSettingsFromModal(
  interaction: ModalSubmitInteraction,
  client: LexnayClient,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekilişin mesaj ayarları düzenlenemez.");
    return;
  }

  const entryButtonLabel = interaction.fields.getTextInputValue("entry_button_label").trim();
  const announceChannelInput = interaction.fields.getTextInputValue("announce_channel").trim();
  const metadata = parseGiveawayMetadata(giveaway.metadata);
  const nextMetadata: GiveawayMetadata = {
    entryButtonLabel: entryButtonLabel ? clip(entryButtonLabel, 80) : undefined,
    announceChannelId: parseSnowflake(announceChannelInput) ?? metadata.announceChannelId
  };

  if (!announceChannelInput) {
    delete nextMetadata.announceChannelId;
  }

  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    metadata: cleanObject(nextMetadata),
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({ metadata: updatedGiveaway.metadata, updatedAt: updatedGiveaway.updatedAt })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(interaction.guildId ?? giveaway.guildId, giveaway.id, interaction.user.id, "message-settings", {
    metadata: updatedGiveaway.metadata
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  const ownerId = getPanelOwnerId(interaction.customId.split(":"));
  const components = (await buildGiveawayEditPanel(giveaway.id, ownerId)) as never;
  if (interaction.isFromMessage()) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function updateManagerRoleFromModal(
  interaction: ModalSubmitInteraction,
  action: string
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await replyError(interaction, "Sunucu bilgisi alınamadı.");
    return;
  }

  const roleId = parseSnowflake(interaction.fields.getTextInputValue("role"));
  if (!roleId) {
    await replyError(interaction, "Geçerli bir rol ID veya rol mention gir.");
    return;
  }

  const settings = await getGiveawaySettings(guildId);
  const roleSet = new Set(settings.managerRoleIds);
  if (action === "manager-add") {
    roleSet.add(roleId);
  } else {
    roleSet.delete(roleId);
  }

  await saveGiveawaySettings(guildId, [...roleSet], settings.settings);
  await logGiveawayAction(guildId, null, interaction.user.id, action, { roleId });
  persistDatabase();

  const components = (await buildGiveawayManagersPanel(guildId, getPanelOwnerId(interaction.customId.split(":")))) as never;
  if (interaction.isFromMessage()) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function updateManagerRoleFromSelect(
  interaction: RoleSelectMenuInteraction | StringSelectMenuInteraction,
  action: string
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await silentlyAcknowledge(interaction);
    return;
  }

  const roleId = interaction.values[0];
  if (!roleId) {
    await silentlyAcknowledge(interaction);
    return;
  }

  const settings = await getGiveawaySettings(guildId);
  const roleSet = new Set(settings.managerRoleIds);
  if (action === "manager-add-select") {
    roleSet.add(roleId);
  } else {
    roleSet.delete(roleId);
  }

  await saveGiveawaySettings(guildId, [...roleSet], settings.settings);
  await logGiveawayAction(guildId, null, interaction.user.id, action, { roleId });
  persistDatabase();

  const ownerId = getPanelOwnerId(interaction.customId.split(":"));
  const nextAction = action === "manager-add-select" ? "manager-add" : "manager-remove";
  const selectedRoleId = action === "manager-add-select" ? roleId : undefined;
  await interaction.update({
    components: (await buildManagerRoleSelectPanel(nextAction, interaction.guild, ownerId, selectedRoleId)) as never,
    flags: componentsV2Flags
  });
}

async function saveRequirementTemplateFromModal(
  interaction: ModalSubmitInteraction,
  giveawayId: string | undefined
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await replyError(interaction, "Sunucu bilgisi alınamadı.");
    return;
  }

  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  const name = clip(interaction.fields.getTextInputValue("name").trim(), 80);
  if (!name) {
    await replyError(interaction, "Şablon adı boş olamaz.");
    return;
  }

  const settings = await getGiveawaySettings(guildId);
  const templateOwnerId = getPanelOwnerId(interaction.customId.split(":")) ?? interaction.user.id;
  const templates = [...getRequirementTemplates(settings.settings, templateOwnerId)];
  const nextTemplate: GiveawayRequirementTemplate = {
    name,
    requirements: cleanObject(giveaway.requirements)
  };
  const existingIndex = templates.findIndex((template) => template.name.toLocaleLowerCase("tr-TR") === name.toLocaleLowerCase("tr-TR"));

  if (existingIndex >= 0) {
    templates.splice(existingIndex, 1);
  }

  templates.unshift(nextTemplate);

  const limitedTemplates = limitRequirementTemplates(templates);

  await saveGiveawaySettings(guildId, settings.managerRoleIds, {
    ...setUserRequirementTemplates(settings.settings, templateOwnerId, limitedTemplates)
  });
  await logGiveawayAction(guildId, giveaway.id, interaction.user.id, "template-save", {
    name,
    replaced: existingIndex >= 0
  });
  persistDatabase();

  const components = (await buildRequirementTemplatesPanel(guildId, templateOwnerId)) as never;
  if (interaction.isFromMessage()) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function deleteRequirementTemplate(
  interaction: StringSelectMenuInteraction,
  ownerId?: string
): Promise<void> {
  await deleteRequirementTemplateByIndex(interaction, interaction.values[0], ownerId);
}

async function deleteRequirementTemplateByIndex(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  templateIndexInput: string | undefined,
  ownerId?: string
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await silentlyAcknowledge(interaction);
    return;
  }

  const index = Number(templateIndexInput);
  const settings = await getGiveawaySettings(guildId);
  const templateOwnerId = ownerId ?? interaction.user.id;
  const templates = [...getRequirementTemplates(settings.settings, templateOwnerId)];

  if (!Number.isInteger(index) || index < 0 || index >= templates.length) {
    await replyError(interaction, "Silinecek şablon bulunamadı.");
    return;
  }

  const [removed] = templates.splice(index, 1);
  await saveGiveawaySettings(guildId, settings.managerRoleIds, {
    ...setUserRequirementTemplates(settings.settings, templateOwnerId, templates)
  });
  await logGiveawayAction(guildId, null, interaction.user.id, "template-delete", {
    name: removed?.name
  });
  persistDatabase();

  await interaction.update({
    components: (await buildRequirementTemplatesPanel(guildId, templateOwnerId)) as never,
    flags: componentsV2Flags
  });
}

async function applyRequirementTemplate(
  interaction: StringSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await silentlyAcknowledge(interaction);
    return;
  }

  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekilişin şartları düzenlenemez.");
    return;
  }

  const index = Number(interaction.values[0]);
  const settings = await getGiveawaySettings(guildId);
  const templates = getRequirementTemplates(settings.settings, ownerId ?? interaction.user.id);
  const template = Number.isInteger(index) ? templates[index] : undefined;

  if (!template) {
    await replyError(interaction, "Uygulanacak şablon bulunamadı.");
    return;
  }

  const requirements = cleanObject(template.requirements);
  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    requirements,
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({
      requirements,
      updatedAt: updatedGiveaway.updatedAt
    })
    .where(eq(giveaways.id, giveaway.id));
  await logGiveawayAction(guildId, giveaway.id, interaction.user.id, "template-apply", {
    name: template.name
  });
  persistDatabase();
  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  await interaction.update({
    components: (await buildGiveawayRequirementsPanel(giveaway.id, ownerId)) as never,
    flags: componentsV2Flags
  });
}

async function updateGiveawayFromModal(
  interaction: ModalSubmitInteraction,
  client: LexnayClient,
  giveawayId: string | undefined
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await replyError(interaction, "Sunucu bilgisi alınamadı.");
    return;
  }

  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status === "ended") {
    await replyError(interaction, "Biten çekiliş düzenlenemez.");
    return;
  }

  const prize = interaction.fields.getTextInputValue("prize").trim();
  const durationInput = interaction.fields.getTextInputValue("duration").trim();
  const winnerCountInput = interaction.fields.getTextInputValue("winner_count").trim();
  const description = interaction.fields.getTextInputValue("description").trim();
  const durationMs = parseDuration(durationInput);
  const winnerCount = Math.max(1, Math.min(Number(winnerCountInput), 25));

  if (!prize || !durationMs || !Number.isInteger(winnerCount)) {
    await replyError(interaction, `Ödül, süre veya kazanan sayısı hatalı. Örnek süre: ${durationExamplesText()}`);
    return;
  }

  const updatedGiveaway: ActiveGiveaway = {
    ...giveaway,
    prize,
    description,
    winnerCount,
    startsAt: giveaway.status === "draft" ? new Date() : giveaway.startsAt,
    endsAt: new Date(Date.now() + durationMs),
    updatedAt: new Date()
  };

  await db
    .update(giveaways)
    .set({
      prize,
      description,
      winnerCount,
      startsAt: updatedGiveaway.startsAt,
      endsAt: updatedGiveaway.endsAt,
      updatedAt: updatedGiveaway.updatedAt
    })
    .where(eq(giveaways.id, giveaway.id));

  await logGiveawayAction(guildId, giveaway.id, interaction.user.id, "edit", {
    prize,
    durationInput,
    winnerCount
  });
  persistDatabase();

  await refreshGiveawayMessage(client, updatedGiveaway, await countEntries(giveaway.id));

  const ownerId = getPanelOwnerId(interaction.customId.split(":"));
  const components = (await buildGiveawayEditPanel(giveaway.id, ownerId)) as never;
  if (interaction.isFromMessage()) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function joinGiveaway(
  interaction: ButtonInteraction,
  client: LexnayClient,
  giveawayId: string | undefined
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const [giveaway] = await db
    .select()
    .from(giveaways)
    .where(eq(giveaways.id, giveawayId))
    .limit(1)
    .catch(async (error) => {
      if (isDatabaseUnavailable(error)) {
        await replyDatabaseUnavailable(interaction);
        return [];
      }

      throw error;
    });
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status !== "active") {
    if (giveaway.status === "ended" || giveaway.status === "cancelled") {
      const entryCount = await countEntries(giveaway.id);
      const requirements = parseRequirements(giveaway.requirements);
      await refreshGiveawayMessage(
        client,
        giveaway,
        entryCount,
        giveaway.status === "cancelled" ? { minEntries: requirements.minEntries ?? entryCount } : undefined
      );
    }

    await replyError(interaction, "Bu çekiliş aktif değil.");
    return;
  }

  if (giveaway.endsAt.getTime() <= Date.now()) {
    await finalizeGiveaway(client, giveaway, client.user?.id ?? "system", false);
    await replyError(interaction, "Bu çekilişin süresi dolmuş ve sonuçlandırıldı.");
    return;
  }

  const existing = await db
    .select()
    .from(giveawayEntries)
    .where(
      and(
        eq(giveawayEntries.giveawayId, giveawayId),
        eq(giveawayEntries.userId, interaction.user.id)
      )
    )
    .limit(1)
    .catch(async (error) => {
      if (isDatabaseUnavailable(error)) {
        await replyDatabaseUnavailable(interaction);
        return [];
      }

      throw error;
    });

  if (existing[0] && !existing[0].leftAt) {
    await db
      .update(giveawayEntries)
      .set({ leftAt: new Date() })
      .where(and(eq(giveawayEntries.giveawayId, giveawayId), eq(giveawayEntries.userId, interaction.user.id)));
    persistDatabase();

    const entryCount = await countEntries(giveawayId);
    await refreshGiveawayMessage(client, giveaway, entryCount);

    await interaction.reply({
      components: [
        container(textDisplay(`## ${emoji("reject")} Katılım İptal Edildi\n${giveaway.prize} çekilişinden çıktın.`))
      ] as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  const member = await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
  if (!member) {
    await replyError(interaction, "Üye bilgisi alınamadı.");
    return;
  }

  const requirementCheck = await validateGiveawayRequirements(client, giveaway, member);
  if (!requirementCheck.passed) {
    await replyError(
      interaction,
      ["Çekilişe katılmak için eksik şartların var:", ...requirementCheck.missing.map((line) => `- ${line}`)].join("\n")
    );
    return;
  }

  const freshGiveaway = await getGiveaway(giveawayId);
  if (!freshGiveaway || freshGiveaway.status !== "active" || freshGiveaway.endsAt.getTime() <= Date.now()) {
    if (freshGiveaway?.status === "active") {
      await finalizeGiveaway(client, freshGiveaway, client.user?.id ?? "system", false);
    }
    await replyError(interaction, "Bu çekiliş artık katılıma açık değil.");
    return;
  }

  try {
    const weight = await calculateEntryWeight(giveaway, member);
    if (existing[0]?.leftAt) {
      await db
        .update(giveawayEntries)
        .set({
          weight,
          joinedAt: new Date(),
          leftAt: null
        })
        .where(and(eq(giveawayEntries.giveawayId, giveawayId), eq(giveawayEntries.userId, interaction.user.id)));
    } else {
      await db.insert(giveawayEntries).values({
        giveawayId,
        userId: interaction.user.id,
        weight,
        joinedAt: new Date(),
        leftAt: null
      });
    }
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      await replyError(interaction, "Bu çekilişe zaten katıldın.");
      return;
    }

    if (isDatabaseUnavailable(error)) {
      await replyDatabaseUnavailable(interaction);
      return;
    }

    throw error;
  }

  const entryCount = await countEntries(giveawayId);
  persistDatabase();
  await refreshGiveawayMessage(client, giveaway, entryCount);

  await interaction.reply({
    components: [
      container(textDisplay(`## ${emoji("active")} Katılım Alındı\n${giveaway.prize} çekilişine katıldın.`))
    ] as never,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function showParticipants(
  interaction: ButtonInteraction,
  giveawayId: string | undefined,
  requestedPage: number,
  updateMessage: boolean
): Promise<void> {
  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  const entries = await db
    .select()
    .from(giveawayEntries)
    .where(and(eq(giveawayEntries.giveawayId, giveawayId), isNull(giveawayEntries.leftAt)))
    .orderBy(asc(giveawayEntries.joinedAt));

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const page = clampPage(requestedPage, totalPages);
  const pageEntries = entries.slice(page * pageSize, page * pageSize + pageSize);
  const participantTable = await formatParticipantColumns(interaction, pageEntries, page * pageSize);
  const components = [
    container(
      textDisplay(`## ${emoji("user")} Katılımcılar (${entries.length})`),
      textDisplay(
        [
          `Çekiliş: **${giveaway.prize}**`,
          `Sayfa: **${page + 1}/${totalPages}**`,
          "",
          participantTable
        ].join("\n")
      ),
      buttonRow(
        button("Önceki", `${customIdPrefix}:participants-page:${giveaway.id}:${page - 1}`, ButtonStyle.Secondary, emojis.list, page <= 0),
        button(`${page + 1}/${totalPages}`, `${customIdPrefix}:noop:${giveaway.id}`, ButtonStyle.Secondary, emojis.active, true),
        button("Sonraki", `${customIdPrefix}:participants-page:${giveaway.id}:${page + 1}`, ButtonStyle.Secondary, emojis.list, page >= totalPages - 1)
      )
    )
  ] as never;

  if (updateMessage) {
    await interaction.update({
      components,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

async function refreshGiveawayMessage(
  client: LexnayClient,
  giveaway: ActiveGiveaway,
  entryCount: number,
  cancellation?: { minEntries: number }
): Promise<boolean> {
  if (!giveaway.messageId) {
    return false;
  }

  const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel || !("messages" in channel)) {
    logger.warn(`Çekiliş mesajı güncellenemedi: kanal bulunamadı (${giveaway.channelId}).`);
    return false;
  }

  let updated = false;
  await queueDiscordWrite(`giveaway-message:${giveaway.id}`, async () => {
    const message = await channel.messages.fetch(giveaway.messageId ?? "").catch((error) => {
      logger.warn(`Çekiliş mesajı alınamadı: ${giveaway.id} ${formatErrorCode(error)}`);
      return null;
    });

    if (!message) {
      return;
    }

    const edited = await message.edit({
      components: (cancellation
        ? buildGiveawayCancelledMessage(giveaway, entryCount, cancellation.minEntries)
        : buildGiveawayMessage(giveaway, entryCount)) as never,
      flags: componentsV2Flags
    }).catch((error) => {
      logger.warn(`Çekiliş mesajı düzenlenemedi: ${giveaway.id} ${formatErrorCode(error)}`);
      return null;
    });

    updated = Boolean(edited);
  });

  if (updated && (giveaway.status === "ended" || giveaway.status === "cancelled")) {
    await markGiveawayMessageSynced(giveaway);
  }

  return updated;
}

async function markGiveawayMessageSynced(giveaway: ActiveGiveaway): Promise<void> {
  const metadata = {
    ...parseGiveawayMetadata(giveaway.metadata),
    messageSyncedAt: new Date().toISOString(),
    messageSyncedStatus: giveaway.status,
    messageSyncedVersion: completedMessageSyncVersion
  };

  await db
    .update(giveaways)
    .set({ metadata, updatedAt: new Date() })
    .where(eq(giveaways.id, giveaway.id))
    .catch((error) => {
      logger.warn(`Çekiliş mesaj senkron bilgisi yazılamadı: ${giveaway.id} ${formatErrorCode(error)}`);
    });
  persistDatabase();
}

async function startGiveaway(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await replyError(interaction, "Sunucu bilgisi alınamadı.");
    return;
  }

  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status !== "draft") {
    await replyError(interaction, giveaway.status === "active" ? "Bu çekiliş zaten başlatılmış." : "Bu çekiliş başlatılamaz.");
    return;
  }

  const claimedGiveaways = await db
    .update(giveaways)
    .set({ status: "starting", updatedAt: new Date() })
    .where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "draft")))
    .returning();
  persistDatabase();

  if (claimedGiveaways.length === 0) {
    await replyError(interaction, "Bu çekiliş zaten başka bir işlem tarafından başlatılıyor.");
    return;
  }

  const targetChannel = await client.channels.fetch(giveaway.channelId).catch(() => null);
  if (!targetChannel || !("send" in targetChannel) || targetChannel.type === ChannelType.DM) {
    await db
      .update(giveaways)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "starting")));
    persistDatabase();
    await replyError(interaction, "Çekilişin başlatılacağı kanal bulunamadı.");
    return;
  }

  const now = new Date();
  const durationMs = Math.max(giveaway.endsAt.getTime() - giveaway.startsAt.getTime(), 1_000);
  const activeGiveaway: ActiveGiveaway = {
    ...giveaway,
    status: "active",
    startsAt: now,
    endsAt: new Date(now.getTime() + durationMs),
    updatedAt: now
  };
  const message = await targetChannel
    .send({
      components: buildGiveawayMessage(activeGiveaway, 0) as never,
      flags: componentsV2Flags
    })
    .catch(async (error) => {
      await db
        .update(giveaways)
        .set({ status: "draft", updatedAt: new Date() })
        .where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "starting")));
      persistDatabase();
      logger.error(`Çekiliş mesajı gönderilemedi: ${giveaway.id} ${formatErrorCode(error)}`);
      return null;
    });

  if (!message) {
    await replyError(interaction, "Çekiliş mesajı gönderilemedi. Kanal izinlerini kontrol et.");
    return;
  }

  const activatedGiveaways = await db
    .update(giveaways)
    .set({
      status: "active",
      messageId: message.id,
      startsAt: activeGiveaway.startsAt,
      endsAt: activeGiveaway.endsAt,
      updatedAt: activeGiveaway.updatedAt
    })
    .where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "starting")))
    .returning();
  persistDatabase();

  if (activatedGiveaways.length === 0) {
    await message.delete().catch(() => null);
    await replyError(interaction, "Bu çekiliş başka bir işlem tarafından güncellendiği için başlatılamadı.");
    return;
  }

  // Counting invites starts from this moment, so the first snapshot is taken now.
  if (interaction.guild && (parseRequirements(giveaway.requirements).invites ?? 0) > 0) void primeGuildInviteSnapshot(interaction.guild);

  await logGiveawayAction(guildId, giveaway.id, interaction.user.id, "start", {
    channelId: giveaway.channelId,
    messageId: message.id
  });
  persistDatabase();

  await interaction.update({
    components: (await buildGiveawayEditPanel(giveaway.id, ownerId)) as never,
    flags: componentsV2Flags
  });
}

async function endGiveaway(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient,
  giveawayId: string | undefined,
  reroll: boolean,
  ownerId?: string
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await replyError(interaction, "Sunucu bilgisi alınamadı.");
    return;
  }

  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (!reroll && giveaway.status !== "active") {
    await replyError(interaction, "Bu çekiliş zaten bitmiş.");
    return;
  }

  if (reroll && giveaway.status !== "ended") {
    await replyError(interaction, "Yeniden çekim için çekilişin bitmiş olması gerekiyor.");
    return;
  }

  const result = await finalizeGiveaway(client, giveaway, interaction.user.id, reroll);
  if (!result.completed) {
    await replyError(interaction, result.reason);
    return;
  }

  if (reroll && result.winners.length === 0) {
    await replyError(interaction, "Kazanan seçmek için uygun katılımcı bulunamadı.");
    return;
  }

  if (reroll) {
    await interaction.reply({
      components: [
        container(
          textDisplay(
            [
              `## ${emoji("active")} Tekrar Çekildi`,
              `Ödül: **${giveaway.prize}**`,
              `Kazanan: ${result.winners.map((id) => `<@${id}>`).join(", ")}`
            ].join("\n")
          )
        )
      ] as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  await interaction.update({
    components: (await buildActiveGiveawaysPanel(guildId, ownerId)) as never,
    flags: componentsV2Flags
  });
}

async function cancelDraftGiveaway(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  giveawayId: string | undefined,
  ownerId?: string
): Promise<void> {
  if (!interaction.guildId) {
    await replyError(interaction, "Sunucu bilgisi alınamadı.");
    return;
  }

  if (!giveawayId) {
    await replyError(interaction, "Çekiliş bilgisi eksik.");
    return;
  }

  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) {
    await replyError(interaction, "Çekiliş bulunamadı.");
    return;
  }

  if (giveaway.status !== "draft") {
    await replyError(interaction, "Sadece taslak çekiliş iptal edilebilir.");
    return;
  }

  await db.delete(giveaways).where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "draft")));
  await logGiveawayAction(interaction.guildId, giveaway.id, interaction.user.id, "cancel", {
    prize: giveaway.prize
  });
  persistDatabase();

  await interaction.update({
    components: [
      container(
        textDisplay(
          [
            `## ${emoji("reject")} Çekiliş İptal Edildi`,
            `Ödül: **${giveaway.prize}**`,
            "",
            "Taslak silindi."
          ].join("\n")
        ),
        buttonRow(
          button("Taslaklara Dön", panelCustomId("drafts", ownerId), ButtonStyle.Secondary, emojis.list),
          button("Ana Panele Dön", panelCustomId("home", ownerId), ButtonStyle.Secondary, emojis.list)
        )
      )
    ] as never,
    flags: componentsV2Flags
  });
}

async function finalizeGiveaway(
  client: LexnayClient,
  giveaway: ActiveGiveaway,
  actorId: string,
  reroll: boolean
): Promise<{ completed: true; winners: string[] } | { completed: false; reason: string }> {
  if (!reroll && giveaway.status !== "active") {
    return { completed: false, reason: "Bu çekiliş zaten bitmiş." };
  }

  const nextGiveaway: ActiveGiveaway = reroll
    ? giveaway
    : { ...giveaway, status: "ended", endsAt: new Date(), updatedAt: new Date() };

  if (!reroll) {
    const updated = await db
      .update(giveaways)
      .set({ status: "ended", endsAt: nextGiveaway.endsAt, updatedAt: nextGiveaway.updatedAt })
      .where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "active")))
      .returning();
    persistDatabase();

    if (updated.length === 0) {
      return { completed: false, reason: "Bu çekiliş zaten başka bir işlem tarafından bitirilmiş." };
    }
  }

  const entryCount = await countEntries(giveaway.id);
  const requirements = parseRequirements(giveaway.requirements);
  if (!reroll && requirements.minEntries && entryCount < requirements.minEntries) {
    const cancelledGiveaway: ActiveGiveaway = {
      ...nextGiveaway,
      status: "cancelled",
      updatedAt: new Date()
    };

    await db
      .update(giveaways)
      .set({ status: "cancelled", updatedAt: cancelledGiveaway.updatedAt })
      .where(eq(giveaways.id, giveaway.id));
    persistDatabase();

    await logGiveawayAction(giveaway.guildId, giveaway.id, actorId, "min-entries-cancel", {
      entryCount,
      minEntries: requirements.minEntries,
      reason: "Minimum katılımcı şartı karşılanmadı"
    });
    persistDatabase();

    await refreshGiveawayMessage(client, cancelledGiveaway, entryCount, { minEntries: requirements.minEntries });
    await announceGiveawayCancelled(client, cancelledGiveaway, entryCount, requirements.minEntries);

    return { completed: true, winners: [] };
  }

  const winners = await drawWinners(client, giveaway, reroll);
  if (reroll && winners.length === 0) {
    return { completed: true, winners };
  }

  const rerollIndex = reroll ? await getNextRerollIndex(giveaway.id) : 0;
  if (winners.length > 0) {
    await db.insert(giveawayWinners).values(
      winners.map((userId) => ({
        giveawayId: giveaway.id,
        userId,
        rerollIndex,
        drawnAt: new Date()
      }))
    );
    persistDatabase();
  }

  await logGiveawayAction(giveaway.guildId, giveaway.id, actorId, reroll ? "reroll" : "end", {
    winners,
    rerollIndex
  });
  persistDatabase();

  await refreshGiveawayMessage(client, nextGiveaway, entryCount);
  await announceWinners(client, nextGiveaway, winners, reroll);

  return { completed: true, winners };
}

export async function sweepExpiredGiveaways(client: LexnayClient, guildId?: string): Promise<number> {
  giveawayLogClient = client;

  const ownedGuildIds = client.shard ? [...client.guilds.cache.keys()] : null;
  if (ownedGuildIds?.length === 0 || (ownedGuildIds && guildId && !ownedGuildIds.includes(guildId))) return 0;
  const scope = ownedGuildIds ? inArray(giveaways.guildId, ownedGuildIds) : undefined;
  await recoverStaleStartingGiveaways(scope);
  await recoverActiveGiveawaysWithoutMessages(scope);

  let completedCount = 0;
  let batchCount = 0;

  while (batchCount < 20) {
    batchCount += 1;
    const expiredGiveaways = await db
      .select()
      .from(giveaways)
      .where(
        and(scope, guildId ? eq(giveaways.guildId, guildId) : undefined,
          eq(giveaways.status, "active"), lte(giveaways.endsAt, new Date()))
      )
      .limit(25)
      .catch((error) => {
        logger.warn(`Süresi dolan çekilişler alınamadı: ${formatErrorCode(error)}`);
        return [];
      });

    if (expiredGiveaways.length === 0) {
      break;
    }

    for (const giveaway of expiredGiveaways) {
      const result = await finalizeGiveaway(client, giveaway, client.user?.id ?? "system", false).catch((error) => {
        logger.error(`Çekiliş otomatik bitirilemedi: ${giveaway.id} ${formatErrorCode(error)}`);
        return null;
      });

      if (result?.completed) {
        completedCount += 1;
      }
    }
  }

  await repairCompletedGiveawayMessages(client, guildId, scope);

  return completedCount;
}

async function repairCompletedGiveawayMessages(client: LexnayClient, guildId?: string, scope?: ReturnType<typeof inArray>): Promise<void> {
  const [endedGiveaways, cancelledGiveaways] = await Promise.all([
    db
      .select()
      .from(giveaways)
      .where(and(scope, guildId ? eq(giveaways.guildId, guildId) : undefined, eq(giveaways.status, "ended")))
      .catch((error) => {
        logger.warn(`Bitmiş çekiliş mesajları onarım için alınamadı: ${formatErrorCode(error)}`);
        return [];
      }),
    db
      .select()
      .from(giveaways)
      .where(and(scope, guildId ? eq(giveaways.guildId, guildId) : undefined, eq(giveaways.status, "cancelled")))
      .catch((error) => {
        logger.warn(`İptal çekiliş mesajları onarım için alınamadı: ${formatErrorCode(error)}`);
        return [];
      })
  ]);
  const candidates = [...endedGiveaways, ...cancelledGiveaways]
    .filter((giveaway) => {
      const metadata = parseGiveawayMetadata(giveaway.metadata);
      return Boolean(giveaway.messageId) && (
        metadata.messageSyncedStatus !== giveaway.status ||
        metadata.messageSyncedVersion !== completedMessageSyncVersion
      );
    })
    .slice(0, 15);

  let repairedCount = 0;
  for (const giveaway of candidates) {
    const repaired = await (async () => {
      const entryCount = await countEntries(giveaway.id);
      const requirements = parseRequirements(giveaway.requirements);
      return refreshGiveawayMessage(
        client,
        giveaway,
        entryCount,
        giveaway.status === "cancelled" ? { minEntries: requirements.minEntries ?? entryCount } : undefined
      );
    })().catch((error) => {
      logger.warn(`Bitmiş çekiliş mesajı onarılamadı: ${giveaway.id} ${formatErrorCode(error)}`);
      return false;
    });

    if (repaired) {
      repairedCount += 1;
    }
  }

  if (repairedCount > 0) {
    logger.info(`${repairedCount} bitmiş/iptal çekiliş mesajı yeniden senkronlandı.`);
  }
}

async function sweepExpiredGiveawaysForPanel(client: LexnayClient, guildId: string): Promise<void> {
  const completedCount = await sweepExpiredGiveaways(client, guildId).catch((error) => {
    logger.warn(`Panel yenilenirken süresi dolan çekilişler toparlanamadı: ${formatErrorCode(error)}`);
    return 0;
  });

  if (completedCount > 0) {
    logger.info(`${completedCount} süresi dolan çekiliş panel yenilemesinde sonlandırıldı.`);
  }
}

async function recoverStaleStartingGiveaways(scope?: ReturnType<typeof inArray>): Promise<void> {
  const staleDate = new Date(Date.now() - 5 * 60_000);
  const recovered = await db
    .update(giveaways)
    .set({ status: "draft", updatedAt: new Date() })
    .where(and(scope, eq(giveaways.status, "starting"), lte(giveaways.updatedAt, staleDate)))
    .returning()
    .catch((error) => {
      logger.warn(`Başlatılırken yarım kalan çekilişler toparlanamadı: ${formatErrorCode(error)}`);
      return [];
    });

  if (recovered.length > 0) {
    logger.warn(`${recovered.length} yarım kalan çekiliş taslağa geri alındı.`);
  }
}

async function recoverActiveGiveawaysWithoutMessages(scope?: ReturnType<typeof inArray>): Promise<void> {
  const staleDate = new Date(Date.now() - 2 * 60_000);
  const staleGiveaways = await db
    .select()
    .from(giveaways)
    .where(and(scope, eq(giveaways.status, "active"), isNull(giveaways.messageId), lte(giveaways.updatedAt, staleDate)))
    .catch((error) => {
      logger.warn(`Mesajsız aktif çekilişler toparlanamadı: ${formatErrorCode(error)}`);
      return [];
    });

  for (const giveaway of staleGiveaways) {
    const metadata = {
      ...parseGiveawayMetadata(giveaway.metadata),
      orphanedReason: "Aktif çekiliş kaydında Discord messageId bulunamadı.",
      messageSyncedAt: new Date().toISOString(),
      messageSyncedStatus: "cancelled",
      messageSyncedVersion: completedMessageSyncVersion
    };

    await db
      .update(giveaways)
      .set({ status: "cancelled", metadata, updatedAt: new Date() })
      .where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "active"), isNull(giveaways.messageId)))
      .catch((error) => {
        logger.warn(`Mesajsız aktif çekiliş iptal edilemedi: ${giveaway.id} ${formatErrorCode(error)}`);
      });
  }

  if (staleGiveaways.length > 0) {
    persistDatabase();
    logger.warn(`${staleGiveaways.length} messageId olmayan aktif çekiliş iptal edildi.`);
  }
}

async function announceWinners(
  client: LexnayClient,
  giveaway: ActiveGiveaway,
  winnerIds: string[],
  reroll: boolean
): Promise<void> {
  const metadata = parseGiveawayMetadata(giveaway.metadata);
  const channel = await client.channels.fetch(metadata.announceChannelId ?? giveaway.channelId).catch(() => null);
  if (!channel || !("send" in channel)) {
    return;
  }

  await queueDiscordWrite(`giveaway-announce:${giveaway.guildId}`, async () => {
    await channel.send({
      components: [
        container(
          textDisplay(
            [
              `## ${emoji("gift")} ${reroll ? "Yeniden Çekildi" : "Çekiliş Bitti"}`,
              `Ödül: **${giveaway.prize}**`,
              winnerIds.length > 0
                ? `${emoji("active")} Kazanan${winnerIds.length > 1 ? "lar" : ""}: ${winnerIds.map((id) => `<@${id}>`).join(", ")}`
                : `${emoji("reject")} Uygun katılımcı olmadığı için kazanan seçilemedi.`
            ].join("\n")
          )
        )
      ] as never,
      flags: componentsV2Flags
    });
  });
}

async function announceGiveawayCancelled(
  client: LexnayClient,
  giveaway: ActiveGiveaway,
  entryCount: number,
  minEntries: number
): Promise<void> {
  const metadata = parseGiveawayMetadata(giveaway.metadata);
  const channel = await client.channels.fetch(metadata.announceChannelId ?? giveaway.channelId).catch(() => null);
  if (!channel || !("send" in channel)) {
    return;
  }

  await queueDiscordWrite(`giveaway-announce:${giveaway.guildId}`, async () => {
    await channel.send({
      components: [
        container(
          textDisplay(
            [
              `## ${emoji("reject")} Çekiliş İptal Edildi`,
              `Ödül: **${giveaway.prize}**`,
              `Minimum **${minEntries}** katılımcı gerekiyordu, çekilişe **${entryCount}** kişi katıldığı için kazanan seçilmedi.`
            ].join("\n")
          )
        )
      ] as never,
      flags: componentsV2Flags
    });
  });
}

async function getGiveaway(giveawayId: string): Promise<ActiveGiveaway | undefined> {
  const [giveaway] = await db.select().from(giveaways).where(eq(giveaways.id, giveawayId)).limit(1);
  return giveaway;
}

async function drawWinners(
  client: LexnayClient,
  giveaway: ActiveGiveaway,
  excludePreviousWinners: boolean
): Promise<string[]> {
  const entries = await db
    .select()
    .from(giveawayEntries)
    .where(and(eq(giveawayEntries.giveawayId, giveaway.id), isNull(giveawayEntries.leftAt)));
  const previousWinners = excludePreviousWinners
    ? new Set(
        (await db
          .select()
          .from(giveawayWinners)
          .where(eq(giveawayWinners.giveawayId, giveaway.id))).map((winner) => winner.userId)
      )
    : new Set<string>();
  const guild = await client.guilds.fetch(giveaway.guildId).catch(() => null);
  const eligibleEntries: Array<typeof entries[number]> = [];
  let weightChanged = false;

  for (const entry of entries) {
    if (previousWinners.has(entry.userId) || !guild) {
      continue;
    }

    const member = await guild.members.fetch(entry.userId).catch(() => null);
    if (!member) {
      continue;
    }

    const requirementCheck = await validateGiveawayRequirements(client, giveaway, member);
    if (!requirementCheck.passed) {
      continue;
    }

    const weight = await calculateEntryWeight(giveaway, member);
    if (weight !== entry.weight) {
      await db
        .update(giveawayEntries)
        .set({ weight })
        .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.userId, entry.userId)));
      entry.weight = weight;
      weightChanged = true;
    }

    eligibleEntries.push(entry);
  }

  if (weightChanged) {
    persistDatabase();
  }

  const pool = eligibleEntries;
  const winners: string[] = [];

  while (pool.length > 0 && winners.length < giveaway.winnerCount) {
    const totalWeight = pool.reduce((total, entry) => total + Math.max(entry.weight, 1), 0);
    let roll = Math.random() * totalWeight;
    const winnerIndex = pool.findIndex((entry) => {
      roll -= Math.max(entry.weight, 1);
      return roll <= 0;
    });
    const [winner] = pool.splice(Math.max(winnerIndex, 0), 1);
    if (winner) {
      winners.push(winner.userId);
    }
  }

  return winners;
}

async function getNextRerollIndex(giveawayId: string): Promise<number> {
  const winners = await db
    .select()
    .from(giveawayWinners)
    .where(eq(giveawayWinners.giveawayId, giveawayId));
  return winners.reduce((highest, winner) => Math.max(highest, winner.rerollIndex), 0) + 1;
}

async function logGiveawayAction(
  guildId: string,
  giveawayId: string | null,
  actorId: string,
  action: string,
  data: Record<string, unknown>
): Promise<void> {
  const logEntry = {
    id: randomUUID(),
    giveawayId,
    guildId,
    actorId,
    action,
    data,
    createdAt: new Date()
  } satisfies typeof giveawayLogs.$inferInsert;

  await db.insert(giveawayLogs).values(logEntry);

  if (giveawayLogClient) {
    void sendOwnerGiveawayLog(giveawayLogClient, logEntry).catch((error) => {
      logger.warn(`Owner çekiliş logu gönderilemedi: ${formatErrorCode(error)}`);
    });
  }
}

async function countActiveGiveaways(guildId: string): Promise<number> {
  try {
    const rows = await db.select().from(giveaways).where(and(eq(giveaways.guildId, guildId), eq(giveaways.status, "active")));
    return rows.length;
  } catch (error) {
    logger.warn(`Aktif çekiliş sayısı alınamadı: ${formatErrorCode(error)}`);
    return 0;
  }
}

async function countDraftGiveaways(guildId: string, ownerId?: string): Promise<number> {
  try {
    return Math.min((await getDraftGiveaways(guildId, ownerId)).length, 3);
  } catch (error) {
    logger.warn(`Taslak çekiliş sayısı alınamadı: ${formatErrorCode(error)}`);
    return 0;
  }
}

async function getDraftGiveaways(guildId: string, ownerId?: string): Promise<ActiveGiveaway[]> {
  const draftGiveaways = await db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.guildId, guildId), eq(giveaways.status, "draft")));

  return sortDraftGiveaways(draftGiveaways);
}

async function enforceDraftLimit(guildId: string, ownerId: string): Promise<void> {
  const draftGiveaways = await db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.guildId, guildId), eq(giveaways.status, "draft"), eq(giveaways.createdBy, ownerId)));
  const overflow = sortDraftGiveaways(draftGiveaways).slice(3);

  for (const giveaway of overflow) {
    await db.delete(giveaways).where(and(eq(giveaways.id, giveaway.id), eq(giveaways.status, "draft")));
    await logGiveawayAction(guildId, giveaway.id, "system", "draft-prune", {
      prize: giveaway.prize,
      reason: "Kullanıcı başına maksimum 3 taslak"
    });
  }
}

async function countEntries(giveawayId: string): Promise<number> {
  const rows = await db
    .select()
    .from(giveawayEntries)
    .where(and(eq(giveawayEntries.giveawayId, giveawayId), isNull(giveawayEntries.leftAt)));
  return rows.length;
}

async function canManageGiveaways(
  interaction: ButtonInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): Promise<boolean> {
  return (
    Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) ||
    Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) ||
    (await hasGiveawayManagerRole(interaction.guildId, interactionRoleIds(interaction)))
  );
}

async function hasGiveawayManagerRole(guildId: string | null, roleIds: string[]): Promise<boolean> {
  if (!guildId || roleIds.length === 0) {
    return false;
  }

  const [settings] = await db
    .select()
    .from(giveawaySettings)
    .where(eq(giveawaySettings.guildId, guildId))
    .limit(1);

  return settings?.managerRoleIds.some((roleId) => roleIds.includes(roleId)) ?? false;
}

async function canConfigureGiveawayManagers(
  interaction: ButtonInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): Promise<boolean> {
  return (
    Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) ||
    Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))
  );
}

async function getGiveawaySettings(guildId: string): Promise<typeof giveawaySettings.$inferSelect> {
  const [settings] = await db
    .select()
    .from(giveawaySettings)
    .where(eq(giveawaySettings.guildId, guildId))
    .limit(1);

  if (settings) {
    const guildSettings = parseGuildSettings(settings.settings);
    const normalizedTemplatesByUser = normalizeTemplatesByUser(guildSettings.templatesByUser);
    const hasOverflowTemplates =
      (guildSettings.templates?.length ?? 0) > maxRequirementTemplatesPerGuild ||
      Object.values(guildSettings.templatesByUser ?? {}).some((templates) => templates.length > maxRequirementTemplatesPerGuild);

    if (hasOverflowTemplates) {
      const normalizedSettings = {
        ...settings,
        settings: {
          ...settings.settings,
          templates: limitRequirementTemplates(guildSettings.templates ?? []),
          templatesByUser: normalizedTemplatesByUser
        },
        updatedAt: new Date()
      };
      await db
        .update(giveawaySettings)
        .set({
          settings: normalizedSettings.settings,
          updatedAt: normalizedSettings.updatedAt
        })
        .where(eq(giveawaySettings.guildId, guildId));
      persistDatabase();
      return normalizedSettings;
    }

    return settings;
  }

  const created = {
    guildId,
    managerRoleIds: [],
    settings: {
      templatesByUser: {}
    },
    updatedAt: new Date()
  } satisfies typeof giveawaySettings.$inferInsert;

  await db.insert(giveawaySettings).values(created);
  persistDatabase();

  return created;
}

async function saveGiveawaySettings(
  guildId: string,
  managerRoleIds: string[],
  settings: Record<string, unknown>
): Promise<void> {
  const existing = await getGiveawaySettings(guildId);
  await db
    .update(giveawaySettings)
    .set({
      managerRoleIds,
      settings: Object.keys(settings).length > 0 ? settings : existing.settings,
      updatedAt: new Date()
    })
    .where(eq(giveawaySettings.guildId, guildId));
}

function parseGuildSettings(value: unknown): GiveawayGuildSettings {
  if (!value || typeof value !== "object") {
    return {};
  }

  const source = value as Record<string, unknown>;
  const templates = parseTemplateArray(source.templates);
  const templatesByUser = parseTemplatesByUser(source.templatesByUser);
  const result: GiveawayGuildSettings = {};

  if (templates.length > 0) {
    result.templates = templates;
  }

  if (Object.keys(templatesByUser).length > 0) {
    result.templatesByUser = templatesByUser;
  }

  return result;
}

function getRequirementTemplates(settings: Record<string, unknown>, ownerId?: string): GiveawayRequirementTemplate[] {
  const guildSettings = parseGuildSettings(settings);
  const templates = ownerId ? guildSettings.templatesByUser?.[ownerId] : undefined;
  if (templates) {
    return limitRequirementTemplates(templates);
  }

  if (guildSettings.templates?.length) {
    return limitRequirementTemplates(guildSettings.templates);
  }

  return defaultRequirementTemplates();
}

function setUserRequirementTemplates(
  settings: Record<string, unknown>,
  ownerId: string,
  templates: GiveawayRequirementTemplate[]
): Record<string, unknown> {
  const guildSettings = parseGuildSettings(settings);
  return {
    ...settings,
    templatesByUser: {
      ...(guildSettings.templatesByUser ?? {}),
      [ownerId]: limitRequirementTemplates(templates)
    }
  };
}

function parseTemplatesByUser(value: unknown): Record<string, GiveawayRequirementTemplate[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([userId, templates]) => [userId, limitRequirementTemplates(parseTemplateArray(templates))] as const)
      .filter(([userId, templates]) => /^\d{17,20}$/.test(userId) && templates.length > 0)
  );
}

function normalizeTemplatesByUser(
  templatesByUser: Record<string, GiveawayRequirementTemplate[]> | undefined
): Record<string, GiveawayRequirementTemplate[]> {
  return Object.fromEntries(
    Object.entries(templatesByUser ?? {})
      .map(([userId, templates]) => [userId, limitRequirementTemplates(templates)] as const)
      .filter(([, templates]) => templates.length > 0)
  );
}

function parseTemplateArray(value: unknown): GiveawayRequirementTemplate[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((template) => {
      if (!template || typeof template !== "object") {
        return null;
      }

      const templateSource = template as Record<string, unknown>;
      const name = typeof templateSource.name === "string" ? templateSource.name.trim() : "";
      const requirements = templateSource.requirements && typeof templateSource.requirements === "object"
        ? templateSource.requirements as Record<string, unknown>
        : {};

      return name ? { name, requirements } : null;
    })
    .filter((template): template is GiveawayRequirementTemplate => Boolean(template));
}

function limitRequirementTemplates(templates: GiveawayRequirementTemplate[]): GiveawayRequirementTemplate[] {
  return templates.slice(0, maxRequirementTemplatesPerGuild);
}

function defaultRequirementTemplates(): GiveawayRequirementTemplate[] {
  return [
    { name: "Şartsız", requirements: {} },
    { name: "Boost Zorunlu", requirements: { boost: true } },
    { name: "Davet + Mesaj", requirements: { invites: 3, messages: 50 } }
  ];
}

function formatActiveGiveawayBlocks(activeGiveaways: Array<{
  giveaway: ActiveGiveaway;
  entryCount: number;
}>): Array<{
  id: string;
  content: string;
}> {
  if (activeGiveaways.length === 0) {
    return [{ id: "empty", content: "Aktif çekiliş bulunmuyor." }];
  }

  return activeGiveaways.map(({ giveaway, entryCount }) => ({
    id: giveaway.id,
    content: [
      `${emoji("gift")} **${giveaway.prize}**`,
      `${emoji("user")} Katılımcı: **${entryCount}** | Kazanan: **${giveaway.winnerCount}**`,
      `${emoji("list")} Kanal: <#${giveaway.channelId}>`,
      `${emoji("list")} Bitiş: <t:${Math.floor(giveaway.endsAt.getTime() / 1000)}:R>`
    ].join("\n")
  }));
}

function formatDraftGiveawayBlock(giveaway: ActiveGiveaway): string {
  const metadata = parseGiveawayMetadata(giveaway.metadata);
  return [
    `${emoji("gift")} **${giveaway.prize}**`,
    `${emoji("user")} Oluşturan: <@${giveaway.createdBy}>`,
    `${emoji("user")} Kazanan: **${giveaway.winnerCount}**`,
    `${emoji("list")} Kanal: <#${giveaway.channelId}>`,
    `${emoji("list")} Duyuru Kanalı: ${metadata.announceChannelId ? `<#${metadata.announceChannelId}>` : "Çekiliş kanalı"}`,
    `${emoji("gift")} Katılım Butonu: **${metadata.entryButtonLabel ?? "Çekilişe Katıl"}**`,
    `${emoji("list")} Süre/Bitiş: <t:${Math.floor(giveaway.endsAt.getTime() / 1000)}:R>`
  ].join("\n");
}

function formatGiveawayStatus(status: string): string {
  if (status === "draft") return "Taslak";
  if (status === "active") return "Aktif";
  if (status === "cancelled") return "İptal Edildi";
  if (status === "ended") return "Bitti";
  return status;
}

function giveawayThumbnail(isClosed: boolean): Record<string, unknown> {
  return thumbnail(
    isClosed ? giveawayImages.closed : giveawayImages.opened,
    isClosed ? "Kapalı hediye kutusu" : "Açılmış hediye kutusu"
  );
}

function formatTemplateBlock(template: GiveawayRequirementTemplate, index: number): string {
  return [
    `${emoji("gift")} **${template.name}**`,
    `${emoji("list")} Şablon No: **${index + 1}**`,
    `${emoji("edit")} Ayarlar:\n${formatRequirements(template.requirements)}`
  ].join("\n");
}

function sortDraftGiveaways(draftGiveaways: ActiveGiveaway[]): ActiveGiveaway[] {
  return [...draftGiveaways].sort((left, right) => {
    const rightTime = right.updatedAt?.getTime?.() ?? 0;
    const leftTime = left.updatedAt?.getTime?.() ?? 0;
    return rightTime - leftTime;
  });
}

function actionSelect(defaultValue: "home" | "new" | "active" | "drafts" | "templates", ownerId?: string): Record<string, unknown> {
  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: panelCustomId("menu", ownerId),
        placeholder: "Yeni Çekiliş Başlat",
        min_values: 1,
        max_values: 1,
        options: [
          {
            label: "Yeni Çekiliş Başlat",
            value: "new",
            description: "Formu doldurarak çekiliş oluştur",
            default: defaultValue === "new",
            emoji: emojiObject(emojis.gift)
          },
          {
            label: "Aktif Çekilişleri Yönet",
            value: "active",
            description: "Düzenle, bitir veya yeniden çek",
            default: defaultValue === "active",
            emoji: emojiObject(emojis.list)
          },
          {
            label: "Taslakları Yönet",
            value: "drafts",
            description: "Kaydedilmiş taslakları düzenle veya başlat",
            default: defaultValue === "drafts",
            emoji: emojiObject(emojis.edit)
          },
          {
            label: "Şart Şablonları",
            value: "templates",
            description: "Hazır şart şablonlarını görüntüle",
            default: defaultValue === "templates",
            emoji: emojiObject(emojis.edit)
          }
        ]
      }
    ]
  };
}

function draftActionSelect(giveawayId: string, ownerId?: string): Record<string, unknown> {
  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: panelCustomId("draft-action", ownerId, giveawayId),
        placeholder: "Taslak işlemi seç",
        min_values: 1,
        max_values: 1,
        options: [
          {
            label: "Düzenle",
            value: "edit",
            description: "Taslağın düzenleme panelini aç",
            emoji: emojiObject(emojis.edit)
          },
          {
            label: "Önizleme",
            value: "preview",
            description: "Taslağı çekiliş mesajı gibi önizle",
            emoji: emojiObject(emojis.refresh)
          },
          {
            label: "Başlat",
            value: "start",
            description: "Taslağı çekiliş olarak başlat",
            emoji: emojiObject(emojis.gift)
          },
          {
            label: "Şablon Kaydet",
            value: "template-save",
            description: "Taslağın şartlarını kişisel şablonlara kaydet",
            emoji: emojiObject(emojis.list)
          },
          {
            label: "Taslağı Kaldır",
            value: "cancel",
            description: "Bu taslağı sil",
            emoji: emojiObject(emojis.reject)
          }
        ]
      }
    ]
  };
}

function editActionSelect(giveaway: ActiveGiveaway, ownerId?: string): Record<string, unknown> {
  const isDraft = giveaway.status === "draft";
  const isActive = giveaway.status === "active";
  const isEnded = giveaway.status === "ended";

  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: panelCustomId("edit-action", ownerId, giveaway.id),
        placeholder: "Çekiliş işlemi seç",
        min_values: 1,
        max_values: 1,
        options: [
          {
            label: "Çekilişi Başlat",
            value: "start",
            description: "Taslağı çekiliş olarak başlat",
            emoji: emojiObject(emojis.gift),
            disabled: !isDraft
          },
          {
            label: "Genel Ayarlar",
            value: "edit-general",
            description: "Ödül, süre, kazanan ve açıklamayı düzenle",
            emoji: emojiObject(emojis.list),
            disabled: isEnded
          },
          {
            label: "Şart Ayarları",
            value: "edit-requirements",
            description: "Katılım şartlarını düzenle",
            emoji: emojiObject(emojis.edit),
            disabled: isEnded
          },
          {
            label: "Boost Ayarları",
            value: "edit-boost",
            description: "Kazanma şansı katsayılarını düzenle",
            emoji: emojiObject(emojis.active),
            disabled: isEnded
          },
          {
            label: "Mesaj Ayarları",
            value: "edit-message",
            description: "Buton etiketi ve duyuru kanalını düzenle",
            emoji: emojiObject(emojis.gift),
            disabled: isEnded
          },
          {
            label: "Bitir",
            value: "end",
            description: "Aktif çekilişi bitir",
            emoji: emojiObject(emojis.gift),
            disabled: !isActive
          },
          {
            label: "Yeniden Çek",
            value: "reroll",
            description: "Biten çekilişte yeniden kazanan seç",
            emoji: emojiObject(emojis.active),
            disabled: !isEnded
          },
          {
            label: "Önizleme",
            value: "preview",
            description: "Çekiliş mesajını önizle",
            emoji: emojiObject(emojis.refresh)
          },
          {
            label: "Taslağı Kaldır",
            value: "cancel",
            description: "Bu taslağı sil",
            emoji: emojiObject(emojis.reject),
            disabled: !isDraft
          }
        ]
      }
    ]
  };
}

function panelCustomId(action: string, ownerId?: string, ...values: Array<string | undefined>): string {
  const id = [customIdPrefix, action, ...values.filter((value): value is string => Boolean(value))].join(":");
  return ownerId ? `${id}:owner:${ownerId}` : id;
}

function getPanelOwnerId(parts: string[]): string | undefined {
  const ownerIndex = parts.lastIndexOf("owner");
  return ownerIndex >= 0 ? parts[ownerIndex + 1] : undefined;
}

function requirementModalConfig(action: string): {
  key: Parameters<typeof setRequirement>[1];
  title: string;
  label: string;
  placeholder: string;
} | null {
  const configs: Record<string, {
    key: Parameters<typeof setRequirement>[1];
    title: string;
    label: string;
    placeholder: string;
  }> = {
    "req-tag": {
      key: "tag",
      title: "Tag Şartı",
      label: "Gerekli tag",
      placeholder: "SOME"
    },
    "req-invite": {
      key: "invites",
      title: "Davet Şartı",
      label: "Gerekli davet sayısı",
      placeholder: "5"
    },
    "req-message": {
      key: "messages",
      title: "Mesaj Şartı",
      label: "Gerekli mesaj sayısı",
      placeholder: "50 veya 50 #kanal"
    },
    "req-role": {
      key: "roleIds",
      title: "Rol Şartı",
      label: "Rol ID veya mention",
      placeholder: "@Rol veya 123456789"
    },
    "req-boost": {
      key: "boost",
      title: "Boost Şartı",
      label: "Boost zorunlu mu?",
      placeholder: "evet / kapalı"
    },
    "req-status": {
      key: "statusText",
      title: "Durum Şartı",
      label: "Durumda aranacak metin",
      placeholder: "discord.gg/sunucu"
    },
    "req-level": {
      key: "level",
      title: "Seviye Şartı",
      label: "Gerekli seviye",
      placeholder: "10"
    },
    "req-voice": {
      key: "voiceSeconds",
      title: "Ses Aktifliği Şartı",
      label: "Gerekli ses süresi",
      placeholder: "10 dakika veya 10 dakika #ses"
    },
    "req-min-entries": {
      key: "minEntries",
      title: "Katılımcı Şartı",
      label: "Minimum katılımcı sayısı",
      placeholder: "10 veya kapalı"
    }
  };

  return configs[action] ?? null;
}

function boostModalConfig(action: string): {
  key: GiveawayBoostModalKey;
  title: string;
  label: string;
  placeholder: string;
} | null {
  const configs: Record<string, {
    key: GiveawayBoostModalKey;
    title: string;
    label: string;
    placeholder: string;
  }> = {
    "boost-server": {
      key: "server",
      title: "Sunucu Boost",
      label: "Boost basanlara şans katsayısı",
      placeholder: "1.25, 1.5, 2 veya kapalı"
    },
    "boost-invite": {
      key: "invites",
      title: "Davet Boost",
      label: "Davet sayısı ve şans katsayısı",
      placeholder: "5 1.25 veya kapalı"
    },
    "boost-message": {
      key: "messages",
      title: "Mesaj Boost",
      label: "Mesaj sayısı ve şans katsayısı",
      placeholder: "100 1.5 veya kapalı"
    },
    "boost-voice": {
      key: "voiceSeconds",
      title: "Ses Boost",
      label: "Ses süresi ve şans katsayısı",
      placeholder: "30 dakika 1.25 veya kapalı"
    }
  };

  return configs[action] ?? null;
}

function parseBoostRules(value: unknown): GiveawayBoostRules {
  if (!value || typeof value !== "object") {
    return {};
  }

  const source = value as Record<string, unknown>;
  const rules: GiveawayBoostRules = {};

  const server = positiveMultiplier(source.server);
  if (server) {
    rules.server = server;
  }

  if (source.role && typeof source.role === "object") {
    const roleSource = source.role as Record<string, unknown>;
    const roleId = typeof roleSource.roleId === "string" ? roleSource.roleId : "";
    const multiplier = positiveMultiplier(roleSource.multiplier);
    if (roleId && multiplier) {
      rules.role = { roleId, multiplier };
      rules.roles = [{ roleId, multiplier }];
    }
  }

  if (Array.isArray(source.roles)) {
    const roles = source.roles
      .map((role) => {
        if (!role || typeof role !== "object") {
          return null;
        }

        const roleSource = role as Record<string, unknown>;
        const roleId = typeof roleSource.roleId === "string" ? roleSource.roleId : "";
        const multiplier = positiveMultiplier(roleSource.multiplier);
        return roleId && multiplier ? { roleId, multiplier } : null;
      })
      .filter((role): role is { roleId: string; multiplier: number } => Boolean(role))
      .slice(0, 25);

    if (roles.length > 0) {
      rules.roles = roles;
      const firstRole = roles[0];
      if (firstRole) {
        rules.role = firstRole;
      }
    }
  }

  for (const key of ["invites", "messages", "voiceSeconds"] as const) {
    const rule = source[key];
    if (!rule || typeof rule !== "object") {
      continue;
    }

    const ruleSource = rule as Record<string, unknown>;
    const required = positiveInteger(ruleSource.required);
    const multiplier = positiveMultiplier(ruleSource.multiplier);
    if (required && multiplier) {
      rules[key] = { required, multiplier };
    }
  }

  return rules;
}

function formatBoostRules(value: unknown): string {
  const rules = parseBoostRules(value);
  const lines = [
    rules.server ? `Sunucu boostu olanların kazanma şansı: **${formatMultiplier(rules.server)}x**` : "",
    ...(rules.roles?.map((role) => `<@&${role.roleId}> rolündekilerin kazanma şansı: **${formatMultiplier(role.multiplier)}x**`) ?? []),
    rules.invites ? `**${rules.invites.required}+** davet yapanların kazanma şansı: **${formatMultiplier(rules.invites.multiplier)}x**` : "",
    rules.messages ? `**${rules.messages.required}+** mesaj atanların kazanma şansı: **${formatMultiplier(rules.messages.multiplier)}x**` : "",
    rules.voiceSeconds ? `**${formatSeconds(rules.voiceSeconds.required)}+** seste kalanların kazanma şansı: **${formatMultiplier(rules.voiceSeconds.multiplier)}x**` : ""
  ].filter(Boolean);

  return lines.length > 0 ? lines.join("\n") : "Kapalı";
}

function formatMultiplier(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function parseGiveawayMetadata(value: unknown): GiveawayMetadata {
  if (!value || typeof value !== "object") {
    return {};
  }

  const source = value as Record<string, unknown>;
  return cleanObject({
    entryButtonLabel: typeof source.entryButtonLabel === "string" && source.entryButtonLabel.trim()
      ? source.entryButtonLabel.trim()
      : undefined,
    announceChannelId: typeof source.announceChannelId === "string" && source.announceChannelId.trim()
      ? source.announceChannelId.trim()
      : undefined,
    messageSyncedAt: typeof source.messageSyncedAt === "string" && source.messageSyncedAt.trim()
      ? source.messageSyncedAt.trim()
      : undefined,
    messageSyncedStatus: typeof source.messageSyncedStatus === "string" && source.messageSyncedStatus.trim()
      ? source.messageSyncedStatus.trim()
      : undefined,
    messageSyncedVersion: typeof source.messageSyncedVersion === "number"
      ? source.messageSyncedVersion
      : undefined
  });
}

function cleanObject<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && item !== "")) as T;
}

function setBoostRule(
  currentValue: unknown,
  key: GiveawayBoostModalKey,
  value: string
): GiveawayBoostRules {
  const next = parseBoostRules(currentValue);
  const trimmed = value.trim();

  if (!trimmed || trimmed === "0" || trimmed.toLocaleLowerCase("tr-TR") === "kapalı") {
    delete next[key];
    return next;
  }

  if (key === "server") {
    const multiplier = Number(trimmed.replace(",", "."));
    if (Number.isFinite(multiplier) && multiplier > 0) {
      next.server = multiplier;
    }
    return next;
  }

  if (key === "voiceSeconds") {
    const multiplierMatch = trimmed.match(/\s+(\d+(?:[.,]\d+)?)x?$/i);
    const multiplier = Number((multiplierMatch?.[1] ?? "2").replace(",", "."));
    const durationInput = multiplierMatch ? trimmed.slice(0, multiplierMatch.index).trim() : trimmed;
    const required = parseDuration(durationInput);
    if (required && Number.isFinite(multiplier) && multiplier > 0) {
      next.voiceSeconds = {
        required: Math.ceil(required / 1000),
        multiplier
      };
    }
    return next;
  }

  const [requiredInput, multiplierInput = "2"] = trimmed.split(/\s+/);
  const required = Number(requiredInput);
  const multiplier = Number(multiplierInput.replace(",", "."));
  if (Number.isSafeInteger(required) && required > 0 && Number.isFinite(multiplier) && multiplier > 0) {
    if (key === "invites") {
      next.invites = { required, multiplier };
    }
    if (key === "messages") {
      next.messages = { required, multiplier };
    }
  }

  return next;
}

function setBoostRoleSelection(
  currentValue: unknown,
  roleIds: string[]
): GiveawayBoostRules {
  const next = parseBoostRules(currentValue);
  const currentByRoleId = new Map((next.roles ?? []).map((role) => [role.roleId, role.multiplier]));
  const uniqueRoleIds = [...new Set(roleIds)].slice(0, 25);
  next.roles = uniqueRoleIds.map((roleId) => ({
    roleId,
    multiplier: currentByRoleId.get(roleId) ?? 1.25
  }));
  const firstRole = next.roles[0];
  if (firstRole) {
    next.role = firstRole;
  } else {
    delete next.role;
    delete next.roles;
  }

  return next;
}

function setBoostSingleRoleMultiplier(
  currentValue: unknown,
  roleId: string,
  value: string
): GiveawayBoostRules {
  const next = parseBoostRules(currentValue);
  const trimmed = value.trim();

  if (!trimmed || trimmed === "0" || trimmed.toLocaleLowerCase("tr-TR") === "kapalı") {
    next.roles = (next.roles ?? []).filter((role) => role.roleId !== roleId);
    const firstRole = next.roles[0];
    if (firstRole) {
      next.role = firstRole;
    } else {
      delete next.role;
      delete next.roles;
    }
    return next;
  }

  const multiplier = Number(trimmed.replace(",", ".").replace(/x$/i, ""));
  if (Number.isFinite(multiplier) && multiplier > 0) {
    const existingRoles = next.roles?.length ? next.roles : [roleId].map((id) => ({ roleId: id, multiplier: 1.25 }));
    next.roles = existingRoles.map((role) => role.roleId === roleId ? { roleId: role.roleId, multiplier } : role);
    const firstRole = next.roles[0];
    if (firstRole) {
      next.role = firstRole;
    }
  }

  return next;
}

async function calculateEntryWeight(
  giveaway: ActiveGiveaway,
  member: GuildMember
): Promise<number> {
  const rules = parseBoostRules(giveaway.boostRules);
  const [stats] = await db
    .select()
    .from(giveawayConditionStats)
    .where(and(eq(giveawayConditionStats.giveawayId, giveaway.id), eq(giveawayConditionStats.userId, member.id)))
    .limit(1);
  const weights = [1];

  if (rules.server && member.premiumSince) {
    weights.push(rules.server);
  }

  for (const role of rules.roles ?? []) {
    if (member.roles.cache.has(role.roleId)) {
      weights.push(role.multiplier);
    }
  }

  if (rules.invites && (stats?.invites ?? 0) >= rules.invites.required) {
    weights.push(rules.invites.multiplier);
  }

  if (rules.messages && (stats?.messages ?? 0) >= rules.messages.required) {
    weights.push(rules.messages.multiplier);
  }

  if (rules.voiceSeconds && (stats?.voiceSeconds ?? 0) >= rules.voiceSeconds.required) {
    weights.push(rules.voiceSeconds.multiplier);
  }

  return Math.max(1, Math.max(...weights));
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function positiveMultiplier(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function modalRow(
  customId: string,
  label: string,
  placeholder: string,
  style: TextInputStyle,
  required: boolean,
  value?: string
): Record<string, unknown> {
  const maxLength = style === TextInputStyle.Short ? 100 : 500;

  return {
    type: 1,
    components: [
      {
        type: 4,
        custom_id: customId,
        label,
        placeholder,
        style,
        required,
        value: value ? value.slice(0, maxLength) : undefined,
        max_length: maxLength
      }
    ]
  };
}

function buttonRow(...buttons: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 1,
    components: buttons
  };
}

function roleSelect(
  customId: string,
  placeholder: string,
  selectedRoleIds: string | string[] = [],
  maxValues = 1
): Record<string, unknown> {
  const selectedIds = Array.isArray(selectedRoleIds)
    ? selectedRoleIds.filter(Boolean).slice(0, maxValues)
    : selectedRoleIds
      ? [selectedRoleIds]
      : [];

  return {
    type: 1,
    components: [
      {
        type: 6,
        custom_id: customId,
        placeholder,
        min_values: 1,
        max_values: maxValues,
        default_values: selectedIds.length > 0
          ? selectedIds.map((roleId) => ({ id: roleId, type: "role" }))
          : undefined
      }
    ]
  };
}

function requirementSelect(
  giveawayId: string,
  ownerId: string | undefined,
  requirements: GiveawayRequirements
): Record<string, unknown> {
  const activeRequirements = new Set(activeRequirementValues(requirements));
  const options = [
    {
      label: "Katılım Şartları:",
      value: "requirements",
      description: "Ayarlamak için aşağıdan şart seç",
      emoji: emojiObject(emojis.gift),
      default: activeRequirements.size === 0
    },
    {
      label: "Tag Şartı",
      value: "req-tag",
      description: requirements.tag ? `Ayarlı: ${requirements.tag}` : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.edit),
      default: activeRequirements.has("req-tag")
    },
    {
      label: "Davet Şartı",
      value: "req-invite",
      description: requirements.invites ? `Ayarlı: ${requirements.invites}` : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.list),
      default: activeRequirements.has("req-invite")
    },
    {
      label: "Seviye Şartı",
      value: "req-level",
      description: requirements.level ? `Ayarlı: ${requirements.level}` : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.active),
      default: activeRequirements.has("req-level")
    },
    {
      label: "Mesaj Şartı",
      value: "req-message",
      description: requirements.messages ? `Ayarlı: ${requirements.messages}` : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.user),
      default: activeRequirements.has("req-message")
    },
    {
      label: "Rol Şartı",
      value: "req-role",
      description: requirements.roleIds?.length ? "Ayarlı rol var" : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.active),
      default: activeRequirements.has("req-role")
    },
    {
      label: "Ses Şartı",
      value: "req-voice",
      description: requirements.voiceSeconds ? "Ayarlı ses şartı var" : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.user),
      default: activeRequirements.has("req-voice")
    },
    {
      label: "Durum Şartı",
      value: "req-status",
      description: requirements.statusText ? `Ayarlı: ${requirements.statusText}` : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.list),
      default: activeRequirements.has("req-status")
    },
    {
      label: "Boost Şartı",
      value: "req-boost",
      description: requirements.boost ? "Ayarlı: zorunlu" : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.gift),
      default: activeRequirements.has("req-boost")
    },
    {
      label: "Katılımcı Şartı",
      value: "req-min-entries",
      description: requirements.minEntries ? `Ayarlı: ${requirements.minEntries}` : "Ayarlamak için tıkla",
      emoji: emojiObject(emojis.user),
      default: activeRequirements.has("req-min-entries")
    }
  ];

  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: panelCustomId("requirements-menu", ownerId, giveawayId),
        placeholder: "Katılım Şartları:",
        min_values: 1,
        max_values: options.length,
        options
      }
    ]
  };
}

function activeRequirementValues(requirements: GiveawayRequirements): string[] {
  return [
    requirements.tag ? "req-tag" : "",
    requirements.invites ? "req-invite" : "",
    requirements.level ? "req-level" : "",
    requirements.messages ? "req-message" : "",
    requirements.roleIds?.length ? "req-role" : "",
    requirements.voiceSeconds ? "req-voice" : "",
    requirements.statusText ? "req-status" : "",
    requirements.boost ? "req-boost" : "",
    requirements.minEntries ? "req-min-entries" : ""
  ].filter(Boolean);
}

function managerRoleSelect(
  roleIds: string[],
  guild: ButtonInteraction["guild"],
  customId: string,
  placeholder: string,
  selectedRoleId?: string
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
        options: roleIds.slice(0, 25).map((roleId, index) => {
          const roleName = guild?.roles.cache.get(roleId)?.name ?? `Rol ${index + 1}`;
          return {
            label: clip(roleName, 100),
            value: roleId,
            description: roleId,
            emoji: emojiObject(emojis.user),
            default: roleId === selectedRoleId
          };
        })
      }
    ]
  };
}

function roleBoostMultiplierSelect(
  roles: Array<{ roleId: string; multiplier: number }>,
  customId: string,
  placeholder: string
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
        options: roles.slice(0, 25).map((role) => ({
          label: `@${role.roleId}`,
          value: role.roleId,
          description: `Kazanma şansı: ${formatMultiplier(role.multiplier)}x`,
          emoji: emojiObject(emojis.active)
        }))
      }
    ]
  };
}

function formatRoleBoostLines(roles: Array<{ roleId: string; multiplier: number }> | undefined): string {
  if (!roles?.length) {
    return "Henüz rol seçilmedi.";
  }

  return roles
    .map((role, index) => `${index + 1}. <@&${role.roleId}>: **${formatMultiplier(role.multiplier)}x**`)
    .join("\n");
}

function templateSelect(
  templates: GiveawayRequirementTemplate[],
  customId: string,
  placeholder: string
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
        options: templates.slice(0, 25).map((template, index) => ({
          label: clip(template.name, 100),
          value: String(index),
          description: shortSelectDescription(formatRequirements(template.requirements)),
          emoji: emojiObject(emojis.edit)
        }))
      }
    ]
  };
}

function shortSelectDescription(value: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  return clip(compact || "Şartsız", 100);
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

function activeStyle(isActive: boolean): ButtonStyle {
  return isActive ? ButtonStyle.Success : ButtonStyle.Secondary;
}

function clampPage(page: number, totalPages: number): number {
  if (!Number.isInteger(page) || page < 0) {
    return 0;
  }

  return Math.min(page, totalPages - 1);
}

async function formatParticipantColumns(
  interaction: ButtonInteraction,
  entries: Array<typeof giveawayEntries.$inferSelect>,
  offset: number
): Promise<string> {
  if (entries.length === 0) {
    return "Katılımcı bulunmuyor.";
  }

  const names = await Promise.all(
    entries.map(async (entry) => {
      const member = await interaction.guild?.members.fetch(entry.userId).catch(() => null);
      return normalizeParticipantName(member?.displayName ?? entry.userId);
    })
  );
  const splitIndex = Math.ceil(entries.length / 2);
  const leftNames = names.slice(0, splitIndex);
  const rightNames = names.slice(splitIndex);
  const lines = leftNames.map((leftName, index) => {
    const leftCell = participantCell(offset + index + 1, leftName).padEnd(31, " ");
    const rightName = rightNames[index];

    if (!rightName) {
      return leftCell.trimEnd();
    }

    return `${leftCell}${participantCell(offset + splitIndex + index + 1, rightName)}`;
  });

  return `\`\`\`text\n${lines.join("\n")}\n\`\`\``;
}

function participantCell(index: number, name: string): string {
  return `${String(index).padStart(2, " ")}. ${name}`;
}

function normalizeParticipantName(name: string): string {
  const cleanName = name.replace(/[`*_~|]/g, "").replace(/\s+/g, " ").trim();
  if (cleanName.length <= 22) {
    return cleanName;
  }

  return `${clip(cleanName, 21)}…`;
}

function separator(): Record<string, unknown> {
  return {
    type: 14
  };
}

function emoji(key: keyof typeof emojis): string {
  return emojiMention(emojis[key]);
}

function parseDuration(input: string): number | null {
  const normalizedInput = input
    .toLocaleLowerCase("tr-TR")
    .replaceAll(",", " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalizedInput) {
    return null;
  }

  const multipliers = new Map<string, number>([
    ["sn", 1_000],
    ["saniye", 1_000],
    ["saniyesi", 1_000],
    ["sec", 1_000],
    ["second", 1_000],
    ["seconds", 1_000],
    ["dk", 60_000],
    ["dakika", 60_000],
    ["dakikasi", 60_000],
    ["dakikası", 60_000],
    ["min", 60_000],
    ["minute", 60_000],
    ["minutes", 60_000],
    ["m", 60_000],
    ["st", 3_600_000],
    ["sa", 3_600_000],
    ["saat", 3_600_000],
    ["saati", 3_600_000],
    ["hour", 3_600_000],
    ["hours", 3_600_000],
    ["h", 3_600_000],
    ["g", 86_400_000],
    ["gun", 86_400_000],
    ["gün", 86_400_000],
    ["day", 86_400_000],
    ["days", 86_400_000],
    ["d", 86_400_000],
    ["hf", 604_800_000],
    ["hafta", 604_800_000],
    ["week", 604_800_000],
    ["weeks", 604_800_000],
    ["w", 604_800_000]
  ]);
  const tokenPattern = /(\d+)\s*([a-zçğıöşü]+)/giu;
  const matches = [...normalizedInput.matchAll(tokenPattern)];

  if (matches.length === 0) {
    return null;
  }

  const consumed = matches.map((match) => match[0]).join(" ");
  if (consumed.replace(/\s+/g, "") !== normalizedInput.replace(/\s+/g, "")) {
    return null;
  }

  let total = 0;
  for (const match of matches) {
    const amount = Number(match[1]);
    const unit = match[2];
    const multiplier = unit ? multipliers.get(unit) : undefined;

    if (!Number.isSafeInteger(amount) || amount <= 0 || !multiplier) {
      return null;
    }

    total += amount * multiplier;
  }

  return total > 0 ? total : null;
}

function durationExamplesText(): string {
  return "`10 saat 5 dakika 10 saniye`, `5 saniye 10 saat 25 dakika`, `10st 5dk 10sn`, `5dk 10st 24sn`.";
}

function formatSeconds(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [
    hours ? `${hours} saat` : "",
    minutes ? `${minutes} dakika` : "",
    seconds || (!hours && !minutes) ? `${seconds} saniye` : ""
  ]
    .filter(Boolean)
    .join(" ");
}

function parseSnowflake(input: string): string | undefined {
  const match = input.match(/\d{17,20}/);
  return match?.[0];
}

function safeTextInput(interaction: ModalSubmitInteraction, customId: string): string {
  try {
    return interaction.fields.getTextInputValue(customId);
  } catch {
    return "";
  }
}

function interactionRoleIds(
  interaction: ButtonInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): string[] {
  const roles = interaction.member?.roles;
  if (!roles) {
    return [];
  }

  if (Array.isArray(roles)) {
    return roles;
  }

  if (typeof roles === "object" && "cache" in roles) {
    return [...roles.cache.keys()];
  }

  return [];
}

async function queueDiscordWrite(key: string, task: () => Promise<void>): Promise<void> {
  const previous = discordWriteQueues.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await task();
      await sleep(discordWriteDelayMs);
    })
    .finally(() => {
      if (discordWriteQueues.get(key) === next) {
        discordWriteQueues.delete(key);
      }
    });

  discordWriteQueues.set(key, next);
  await next;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function replyError(
  interaction: ButtonInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction,
  message: string
): Promise<void> {
  const response = {
    components: [
      container(textDisplay(`## ${emoji("reject")} İşlem Başarısız\n${message}`))
    ] as never,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  };

  if (interaction.replied || interaction.deferred) {
    await interaction.followUp(response).catch(() => null);
    return;
  }

  await interaction.reply(response).catch(() => null);
}

async function silentlyAcknowledge(interaction: ButtonInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction): Promise<void> {
  if (interaction.replied || interaction.deferred) {
    return;
  }

  await interaction.deferUpdate().catch(() => null);
}

async function replyDatabaseUnavailable(
  interaction: ButtonInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): Promise<void> {
  await replyError(
    interaction,
    [
      "Veritabanı bağlantısı kurulamadı.",
      "`SQLITE_PATH` doluysa dosya yolunu ve yazma izinlerini kontrol et.",
      "SQLite tablolarını hazırlamak için botu yeniden başlat veya `npm run db:migrate` komutunu çalıştır."
    ].join("\n")
  );
}

function isDatabaseUnavailable(error: unknown): boolean {
  return formatErrorCode(error).includes("ECONNREFUSED");
}

function isUniqueConstraintError(error: unknown): boolean {
  const formattedError = formatErrorCode(error).toLocaleUpperCase("tr-TR");
  return formattedError.includes("SQLITE_CONSTRAINT") || formattedError.includes("UNIQUE");
}

function formatErrorCode(error: unknown): string {
  if (error instanceof Error) {
    const cause = "cause" in error ? error.cause : undefined;
    return `${error.name}:${error.message}:${formatErrorCode(cause)}`;
  }

  if (typeof error === "object" && error !== null && "code" in error) {
    return String((error as { code?: unknown }).code);
  }

  return String(error);
}
