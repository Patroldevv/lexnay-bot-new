import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  ButtonStyle,
  escapeMarkdown,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message,
  type StringSelectMenuInteraction,
  type User
} from "discord.js";
import { db } from "../database/index.js";
import {
  moderationCaseLogs,
  moderationCases,
  moderationSettings,
  type PunishmentCategoryConfig,
  type PunishmentLadderStep
} from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention, type LexnayEmoji } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";
import {
  formatAuditReason,
  getModerationManagerRoleIds,
  parseModerationDuration
} from "./moderationActions.js";
import { formatDurationText } from "./moderationHistoryPanel.js";
import { sendOwnerModerationLog } from "./ownerPanel.js";

export type { PunishmentCategoryConfig, PunishmentLadderStep };

const customIdPrefix = "lexnay-cat";
const sessionLifetimeMs = 10 * 60 * 1000;

export const DEFAULT_PUNISHMENT_CATEGORIES: PunishmentCategoryConfig[] = [
  {
    id: "reklam",
    name: "Reklam ve Tanıtım",
    description: "Sunucu, web sitesi veya davet linki paylaşımı",
    emoji: emojiler.protection.link.name,
    enabled: true,
    ladder: [
      { step: 1, action: "warn" },
      { step: 2, action: "timeout", durationMs: 60 * 60 * 1000 },
      { step: 3, action: "mute", durationMs: 24 * 60 * 60 * 1000 },
      { step: 4, action: "ban" }
    ]
  },
  {
    id: "kufur",
    name: "Küfür ve Hakaret",
    description: "Ağır küfür, hakaret ve argo kullanımı",
    emoji: emojiler.protection.warning.name,
    enabled: true,
    ladder: [
      { step: 1, action: "warn" },
      { step: 2, action: "timeout", durationMs: 10 * 60 * 1000 },
      { step: 3, action: "timeout", durationMs: 60 * 60 * 1000 },
      { step: 4, action: "timeout", durationMs: 24 * 60 * 60 * 1000 }
    ]
  },
  {
    id: "spam",
    name: "Spam ve Flood",
    description: "Sohbette art arda mesaj, harf veya emoji spamı",
    emoji: emojiler.protection.message.name,
    enabled: true,
    ladder: [
      { step: 1, action: "warn" },
      { step: 2, action: "timeout", durationMs: 15 * 60 * 1000 },
      { step: 3, action: "timeout", durationMs: 2 * 60 * 60 * 1000 },
      { step: 4, action: "kick" }
    ]
  },
  {
    id: "troll",
    name: "Troll ve Kışkırtma",
    description: "Huzur bozucu davranış, kışkırtma ve toxiclik",
    emoji: emojiler.moderation.time.name,
    enabled: true,
    ladder: [
      { step: 1, action: "warn" },
      { step: 2, action: "timeout", durationMs: 60 * 60 * 1000 },
      { step: 3, action: "jail", durationMs: 24 * 60 * 60 * 1000 },
      { step: 4, action: "ban" }
    ]
  },
  {
    id: "dini-milli",
    name: "Dini ve Milli Değerlere Saygısızlık",
    description: "Dini, milli veya manevi değerlere hakaret",
    emoji: emojiler.protection.shield.name,
    enabled: true,
    ladder: [
      { step: 1, action: "ban" }
    ]
  }
];

export interface CategorySession {
  id: string;
  guildId: string;
  actorId: string;
  targetId?: string;
  customReason?: string;
  selectedCategoryId?: string;
  expires: number;
  busy: boolean;
  type: "manage" | "execute";
  page?: number;
}

const sessions = new Map<string, CategorySession>();

export function isCategoryComponent(customId: string): boolean {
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

export function clean(text: string): string {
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

export function actionDisplayName(action: string): string {
  switch (action) {
    case "warn": return "Uyarı";
    case "timeout": return "Zamanaşımı";
    case "mute": return "Susturma (Mute)";
    case "jail": return "Karantina (Jail)";
    case "kick": return "Sunucudan Atma";
    case "tempban": return "Süreli Yasaklama";
    case "ban": return "Kalıcı Yasaklama";
    default: return action;
  }
}

export function actionEmoji(action: string): LexnayEmoji {
  switch (action) {
    case "warn": return emojiler.protection.warning;
    case "timeout": return emojiler.moderation.time;
    case "mute": return emojiler.common.deny;
    case "jail": return emojiler.protection.shield;
    case "kick": return emojiler.moderation.reject;
    case "tempban": return emojiler.common.time;
    case "ban": return emojiler.moderation.reject;
    default: return emojiler.common.list;
  }
}

export function parseLadderStepToken(rawToken: string, stepNumber: number): PunishmentLadderStep {
  const token = rawToken.trim().toLocaleLowerCase("tr-TR");

  let action: PunishmentLadderStep["action"] = "warn";
  let durationMs: number | undefined;

  if (token.includes("warn") || token.includes("uyar") || token.includes("uyarı")) {
    action = "warn";
  } else if (token.includes("jail")) {
    action = "jail";
    durationMs = parseModerationDuration(token, 365 * 24 * 60 * 60 * 1000) ?? 24 * 60 * 60 * 1000;
  } else if (token.includes("tempban") || token.includes("süreliban") || token.includes("geciciban")) {
    action = "tempban";
    durationMs = parseModerationDuration(token, 365 * 24 * 60 * 60 * 1000) ?? 7 * 24 * 60 * 60 * 1000;
  } else if (token.includes("ban") || token.includes("yasak")) {
    action = "ban";
  } else if (token.includes("kick") || token.includes("at")) {
    action = "kick";
  } else if (token.includes("mute") || token.includes("sustur")) {
    action = "mute";
    durationMs = parseModerationDuration(token, 365 * 24 * 60 * 60 * 1000) ?? 60 * 60 * 1000;
  } else if (token.includes("timeout") || token.includes("zamanaşımı") || token.includes("zamanasimi")) {
    action = "timeout";
    durationMs = parseModerationDuration(token, 28 * 24 * 60 * 60 * 1000) ?? 10 * 60 * 1000;
  } else {
    const parsedDuration = parseModerationDuration(token, 28 * 24 * 60 * 60 * 1000);
    if (parsedDuration) {
      action = "timeout";
      durationMs = parsedDuration;
    } else {
      action = "warn";
    }
  }

  return {
    step: stepNumber,
    action,
    ...(durationMs ? { durationMs } : {})
  };
}

export function parseLadderString(ladderStr: string): PunishmentLadderStep[] {
  const parts = ladderStr.split(/[,;➔>|]+|\s*->\s*/).map((p) => p.trim()).filter(Boolean);

  if (parts.length === 0) {
    return [{ step: 1, action: "warn" }];
  }

  return parts.map((part, index) => parseLadderStepToken(part, index + 1));
}

export function formatLadderStep(step: PunishmentLadderStep): string {
  const dur = step.durationMs ? ` (${formatDurationText(step.durationMs)})` : "";
  return `${step.step}. İhlal: ${actionDisplayName(step.action)}${dur}`;
}

export function formatLadderSummary(ladder: PunishmentLadderStep[]): string {
  const sorted = [...ladder].sort((a, b) => a.step - b.step);
  return sorted.map((s) => {
    const dur = s.durationMs ? ` (${formatDurationText(s.durationMs)})` : "";
    return `${s.step}. ${actionDisplayName(s.action)}${dur}`;
  }).join(" ➔ ");
}

export async function getPunishmentCategories(guildId: string): Promise<PunishmentCategoryConfig[]> {
  const [settings] = await db
    .select({ categories: moderationSettings.punishmentCategories })
    .from(moderationSettings)
    .where(eq(moderationSettings.guildId, guildId))
    .limit(1);

  return settings?.categories ?? [];
}

export async function savePunishmentCategories(guildId: string, categories: PunishmentCategoryConfig[]): Promise<void> {
  const now = new Date();
  const [existing] = await db
    .select({ guildId: moderationSettings.guildId })
    .from(moderationSettings)
    .where(eq(moderationSettings.guildId, guildId))
    .limit(1);

  if (existing) {
    await db
      .update(moderationSettings)
      .set({ punishmentCategories: categories, updatedAt: now })
      .where(eq(moderationSettings.guildId, guildId));
    return;
  }

  await db.insert(moderationSettings).values({
    guildId,
    managerRoleIds: [],
    punishmentCategories: categories,
    updatedAt: now
  });
}

export async function isCategoryRequired(guildId: string): Promise<boolean> {
  const [settings] = await db
    .select({ requireCategory: moderationSettings.requireCategory })
    .from(moderationSettings)
    .where(eq(moderationSettings.guildId, guildId))
    .limit(1);

  return Boolean(settings?.requireCategory);
}

export async function setCategoryRequired(guildId: string, required: boolean): Promise<void> {
  const now = new Date();
  const [existing] = await db
    .select({ guildId: moderationSettings.guildId })
    .from(moderationSettings)
    .where(eq(moderationSettings.guildId, guildId))
    .limit(1);

  if (existing) {
    await db
      .update(moderationSettings)
      .set({ requireCategory: required ? 1 : 0, updatedAt: now })
      .where(eq(moderationSettings.guildId, guildId));
    return;
  }

  await db.insert(moderationSettings).values({
    guildId,
    managerRoleIds: [],
    requireCategory: required ? 1 : 0,
    punishmentCategories: [],
    updatedAt: now
  });
}

export async function loadDefaultCategories(guildId: string): Promise<PunishmentCategoryConfig[]> {
  await savePunishmentCategories(guildId, DEFAULT_PUNISHMENT_CATEGORIES);
  return DEFAULT_PUNISHMENT_CATEGORIES;
}

export async function getCategoryInfractionCount(
  guildId: string,
  targetId: string,
  categoryId: string
): Promise<number> {
  const cases = await db
    .select({ metadata: moderationCases.metadata, status: moderationCases.status })
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guildId),
      eq(moderationCases.targetId, targetId),
      sql`${moderationCases.status} != 'revoked'`
    ));

  return cases.filter((c) => {
    if (!c.metadata || typeof c.metadata !== "object") return false;
    const meta = c.metadata as Record<string, unknown>;
    return meta.categoryId === categoryId;
  }).length;
}

export function calculateEscalation(
  category: PunishmentCategoryConfig,
  previousInfractionCount: number
): {
  nextInfractionCount: number;
  step: PunishmentLadderStep;
  isMax: boolean;
} {
  const nextInfractionCount = previousInfractionCount + 1;
  const sortedLadder = [...category.ladder].sort((a, b) => a.step - b.step);
  const matchedStep = sortedLadder.find((s) => s.step === nextInfractionCount);

  if (matchedStep) {
    return {
      nextInfractionCount,
      step: matchedStep,
      isMax: nextInfractionCount >= sortedLadder[sortedLadder.length - 1]!.step
    };
  }

  const lastStep = sortedLadder[sortedLadder.length - 1] ?? { step: nextInfractionCount, action: "warn" as const };
  return {
    nextInfractionCount,
    step: { ...lastStep, step: nextInfractionCount },
    isMax: true
  };
}

export async function buildCategoryManagementPayload(
  guild: Guild,
  actor: User,
  categories: PunishmentCategoryConfig[],
  requireCategory: boolean,
  sessionId: string,
  page = 0
): Promise<{
  components: Record<string, unknown>[];
  flags: number;
  allowedMentions: { parse: string[]; repliedUser: boolean };
}> {
  pruneSessions();
  const perPage = 5;
  const totalPages = Math.max(1, Math.ceil(categories.length / perPage));
  const currentPage = Math.min(Math.max(0, page), totalPages - 1);
  const start = currentPage * perPage;
  const pageCategories = categories.slice(start, start + perPage);

  const lines: string[] = [
    `## ${emojiMention(emojiler.common.list)} Ceza Kategorileri & Otomatik Katlanan Ceza Zinciri`,
    `Sunucuda tanımlı **${categories.length}** adet ceza kategorisi bulunuyor.`,
    `● **Kategori Seçimi Zorunluluğu:** ${requireCategory ? `${emojiMention(emojiler.common.active)} **Açık (Zorunlu)**` : `${emojiMention(emojiler.common.deny)} **Kapalı (İsteğe Bağlı)**`}`,
    ""
  ];

  if (categories.length === 0) {
    lines.push("⚠️ *Bu sunucuda henüz tanımlanmış bir ceza kategorisi yok.*");
    lines.push("Aşağıdaki **Varsayılanları Yükle** butonuna basarak hazır kategorileri hemen kurabilirsin.");
  } else {
    for (const cat of pageCategories) {
      const statusIcon = cat.enabled ? emojiMention(emojiler.common.active) : emojiMention(emojiler.common.reject);
      lines.push(`### ${statusIcon} ${cat.name} (\`${cat.id}\`)`);
      if (cat.description) {
        lines.push(`> *${cat.description}*`);
      }
      lines.push(`- **Ceza Zinciri:** ${formatLadderSummary(cat.ladder)}`);
      lines.push("");
    }
  }

  const idPrefix = `${customIdPrefix}:${sessionId}`;

  const navButtons = row(
    button(`${idPrefix}:prev`, "Önceki", emojiler.common.list, ButtonStyle.Secondary, currentPage === 0),
    button(`${idPrefix}:page`, `Sayfa ${currentPage + 1} / ${totalPages}`, null, ButtonStyle.Secondary, true),
    button(`${idPrefix}:next`, "Sonraki", emojiler.common.list, ButtonStyle.Secondary, currentPage >= totalPages - 1),
    button(`${idPrefix}:refresh`, "Yenile", emojiler.common.refresh, ButtonStyle.Secondary)
  );

  const actionButtons = row(
    button(`${idPrefix}:load-defaults`, "Varsayılanları Yükle", emojiler.common.approve, ButtonStyle.Primary),
    button(
      `${idPrefix}:toggle-req`,
      requireCategory ? "Zorunluluğu Kapat" : "Zorunluluğu Aç",
      requireCategory ? emojiler.common.deny : emojiler.common.active,
      requireCategory ? ButtonStyle.Danger : ButtonStyle.Success
    )
  );

  return {
    components: [
      {
        type: 17,
        accent_color: 0x5865f2,
        components: [
          textDisplay(lines.join("\n")),
          separator(),
          textDisplay(`-# ${clean(guild.name)} • Yönetici: ${clean(actor.username)} • <t:${Math.floor(Date.now() / 1000)}:t>`)
        ]
      },
      navButtons,
      actionButtons
    ],
    flags: componentsV2Flags,
    allowedMentions: { parse: [], repliedUser: false }
  };
}

async function sendSourceReply(source: ChatInputCommandInteraction | Message, text: string): Promise<void> {
  if ("reply" in source && "user" in source) {
    if (source.deferred || source.replied) {
      await source.followUp({ content: text, flags: MessageFlags.Ephemeral });
    } else {
      await source.reply({ content: text, flags: MessageFlags.Ephemeral });
    }
  } else {
    await source.reply({ content: text });
  }
}

export async function showCategoryManagementPanel(
  source: ChatInputCommandInteraction | Message,
  client: LexnayClient
): Promise<void> {
  const guild = source.guild;
  const actor = "author" in source ? source.author : source.user;

  if (!guild) {
    await sendSourceReply(source, "Bu komut yalnızca sunucularda kullanılabilir.");
    return;
  }

  const isStaff = await checkCategoryPermission(guild, actor.id);
  if (!isStaff) {
    await sendSourceReply(source, "Bu paneli görüntülemek için `Yönetici` veya ayarlı moderatör rolüne sahip olmalısın.");
    return;
  }

  const categories = await getPunishmentCategories(guild.id);
  const requireCat = await isCategoryRequired(guild.id);
  const sessionId = randomUUID().slice(0, 12);

  const session: CategorySession = {
    id: sessionId,
    guildId: guild.id,
    actorId: actor.id,
    expires: Date.now() + sessionLifetimeMs,
    busy: false,
    type: "manage",
    page: 0
  };
  sessions.set(sessionId, session);

  const payload = await buildCategoryManagementPayload(guild, actor, categories, requireCat, sessionId, 0);

  if ("reply" in source && "user" in source) {
    await source.reply(payload as never);
  } else {
    await source.reply(payload as never);
  }
}

export async function checkCategoryPermission(guild: Guild, userId: string): Promise<boolean> {
  if (isOwner(userId)) return true;
  if (guild.ownerId === userId) return true;

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return false;

  if (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild)) {
    return true;
  }

  const managerRoleIds = await getModerationManagerRoleIds(guild.id);
  return member.roles.cache.some((role) => managerRoleIds.includes(role.id));
}

export async function buildCategorySelectPayload(
  guild: Guild,
  actor: User,
  targetUser: User,
  targetMember: GuildMember | null,
  categories: PunishmentCategoryConfig[],
  sessionId: string,
  customReason?: string
): Promise<{
  components: Record<string, unknown>[];
  flags: number;
  allowedMentions: { parse: string[]; repliedUser: boolean };
}> {
  const activeCategories = categories.filter((c) => c.enabled);
  const targetAvatar = targetUser.displayAvatarURL({ size: 128 });

  const categoryOptions = await Promise.all(
    activeCategories.slice(0, 25).map(async (cat) => {
      const prevCount = await getCategoryInfractionCount(guild.id, targetUser.id, cat.id);
      const escalation = calculateEscalation(cat, prevCount);
      const dur = escalation.step.durationMs ? ` (${formatDurationText(escalation.step.durationMs)})` : "";
      const label = cat.name.length > 25 ? cat.name.slice(0, 25) : cat.name;
      const desc = `Sıradaki: ${escalation.nextInfractionCount}. İhlal ➔ ${actionDisplayName(escalation.step.action)}${dur}`;

      return {
        label,
        value: cat.id,
        description: desc.length > 50 ? desc.slice(0, 50) : desc
      };
    })
  );

  const headerComponents: Record<string, unknown>[] = [
    section(
      thumbnail(targetAvatar, clean(targetUser.username)),
      textDisplay([
        `## ${emojiMention(emojiler.common.warning)} Ceza Uygula • Kategori Seçimi`,
        `**Hedef Kullanıcı:** <@${targetUser.id}> (\`${targetUser.tag ?? targetUser.username}\`)`,
        `Aşağıdaki menüden bu kullanıcının ihlal ettiği ceza kategorisini seç.`,
        customReason ? `● **Ek Sebep Notu:**\`\`\`${customReason}\`\`\`` : ""
      ].filter(Boolean).join("\n"))
    ),
    separator(),
    textDisplay([
      `### ${emojiMention(emojiler.common.list)} Otomatik Ceza Zinciri Kuralı`,
      `Seçilen kategoride kullanıcının geçmiş ihlalleri otomatik taranır ve **ceza zincirindeki sıradaki yaptırım** belirlenir.`
    ].join("\n")),
    separator(),
    textDisplay(`-# ${clean(guild.name)} • Yetkili: ${clean(actor.username)} • 10 dakika geçerlidir`)
  ];

  const idPrefix = `${customIdPrefix}:${sessionId}`;

  const selectMenuRow: Record<string, unknown> = {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: `${idPrefix}:select-cat`,
        placeholder: "İhlal edilen ceza kategorisini seç...",
        options: categoryOptions.length > 0 ? categoryOptions : [{ label: "Kategori bulunamadı", value: "none" }],
        disabled: categoryOptions.length === 0
      }
    ]
  };

  const cancelRow = row(
    button(`${idPrefix}:cancel`, "İptal Et", emojiler.common.reject, ButtonStyle.Danger)
  );

  return {
    components: [
      {
        type: 17,
        accent_color: 0xf1c40f,
        components: headerComponents
      },
      selectMenuRow,
      cancelRow
    ],
    flags: componentsV2Flags,
    allowedMentions: { parse: [], repliedUser: false }
  };
}

export async function buildCategoryExecuteConfirmationPayload(
  guild: Guild,
  actor: User,
  targetUser: User,
  category: PunishmentCategoryConfig,
  infractionCount: number,
  escalationStep: PunishmentLadderStep,
  sessionId: string,
  customReason?: string
): Promise<{
  components: Record<string, unknown>[];
  flags: number;
  allowedMentions: { parse: string[]; repliedUser: boolean };
}> {
  const targetAvatar = targetUser.displayAvatarURL({ size: 128 });
  const actionName = actionDisplayName(escalationStep.action);
  const dur = escalationStep.durationMs ? ` (${formatDurationText(escalationStep.durationMs)})` : "";
  const idPrefix = `${customIdPrefix}:${sessionId}`;

  const contentLines: string[] = [
    `## ${emojiMention(emojiler.common.warning)} Ceza İnfaz Onayı: ${category.name}`,
    `Hedef kullanıcıya kategori zinciri kapsamında otomatik yaptırım uygulanacaktır.`,
    "",
    `● **Hedef Kullanıcı:** <@${targetUser.id}> (\`${targetUser.tag ?? targetUser.username}\`)`,
    `● **İhlal Edilen Kategori:** **${category.name}** (\`${category.id}\`)`,
    `● **İhlal Sayısı:** **${infractionCount}. İhlal**`,
    `● **Uygulanacak Ceza:** ${emojiMention(actionEmoji(escalationStep.action))} **${actionName}${dur}**`,
    `● **Yetkili:** <@${actor.id}>`,
    customReason ? `● **Ek Sebep:**\`\`\`${customReason}\`\`\`` : ""
  ];

  const headerComponents: Record<string, unknown>[] = [
    section(
      thumbnail(targetAvatar, clean(targetUser.username)),
      textDisplay(contentLines.filter(Boolean).join("\n"))
    ),
    separator(),
    textDisplay(`-# ${clean(guild.name)} • Onay bekleniyor • <t:${Math.floor(Date.now() / 1000)}:t>`)
  ];

  const actionButtons = row(
    button(`${idPrefix}:confirm-execute`, "Cezayı Uygula", emojiler.common.approve, ButtonStyle.Danger),
    button(`${idPrefix}:cancel`, "Vazgeç", emojiler.common.reject, ButtonStyle.Secondary)
  );

  return {
    components: [
      {
        type: 17,
        accent_color: 0xed4245,
        components: headerComponents
      },
      actionButtons
    ],
    flags: componentsV2Flags,
    allowedMentions: { parse: [], repliedUser: false }
  };
}

export async function handleCategoryComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  const parts = interaction.customId.split(":");
  const [, sessionId, action] = parts;

  if (!sessionId || !action) {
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
    if (action === "cancel") {
      sessions.delete(sessionId);
      await interaction.update({
        components: [
          {
            type: 17,
            accent_color: 0x747f8d,
            components: [
              textDisplay(`## ${emojiMention(emojiler.common.reject)} İşlem İptal Edildi`),
              textDisplay("Ceza işlemi yetkili tarafından iptal edildi.")
            ]
          }
        ] as never
      });
      return;
    }

    if (session.type === "manage") {
      let categories = await getPunishmentCategories(guild.id);
      let requireCat = await isCategoryRequired(guild.id);
      let page = session.page ?? 0;

      if (action === "load-defaults") {
        categories = await loadDefaultCategories(guild.id);
      } else if (action === "toggle-req") {
        requireCat = !requireCat;
        await setCategoryRequired(guild.id, requireCat);
      } else if (action === "next") {
        page += 1;
        session.page = page;
      } else if (action === "prev") {
        page = Math.max(0, page - 1);
        session.page = page;
      }

      const payload = await buildCategoryManagementPayload(guild, interaction.user, categories, requireCat, sessionId, page);
      await interaction.update(payload as never);
      return;
    }

    if (session.type === "execute") {
      if (action === "select-cat" && interaction.isStringSelectMenu()) {
        const selectedId = interaction.values[0];
        const categories = await getPunishmentCategories(guild.id);
        const category = categories.find((c) => c.id === selectedId);

        if (!category) {
          await interaction.reply({
            content: "Seçilen kategori bulunamadı.",
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        session.selectedCategoryId = category.id;
        const targetUser = await client.users.fetch(session.targetId!).catch(() => null);
        if (!targetUser) {
          await interaction.reply({ content: "Hedef kullanıcı bulunamadı.", flags: MessageFlags.Ephemeral });
          return;
        }

        const prevCount = await getCategoryInfractionCount(guild.id, targetUser.id, category.id);
        const escalation = calculateEscalation(category, prevCount);

        const payload = await buildCategoryExecuteConfirmationPayload(
          guild,
          interaction.user,
          targetUser,
          category,
          escalation.nextInfractionCount,
          escalation.step,
          sessionId,
          session.customReason
        );

        await interaction.update(payload as never);
        return;
      }

      if (action === "confirm-execute") {
        const targetId = session.targetId!;
        const categoryId = session.selectedCategoryId!;
        const categories = await getPunishmentCategories(guild.id);
        const category = categories.find((c) => c.id === categoryId);

        if (!category) {
          await interaction.reply({ content: "Kategori bulunamadı.", flags: MessageFlags.Ephemeral });
          return;
        }

        const targetUser = await client.users.fetch(targetId).catch(() => null);
        const targetMember = await guild.members.fetch(targetId).catch(() => null);

        if (!targetUser) {
          await interaction.reply({ content: "Hedef kullanıcı bulunamadı.", flags: MessageFlags.Ephemeral });
          return;
        }

        const prevCount = await getCategoryInfractionCount(guild.id, targetId, category.id);
        const escalation = calculateEscalation(category, prevCount);
        const step = escalation.step;

        const effectiveReason = session.customReason
          ? `${category.name} (${escalation.nextInfractionCount}. İhlal) - ${session.customReason}`
          : `${category.name} (${escalation.nextInfractionCount}. İhlal)`;

        const auditReason = formatAuditReason(effectiveReason, interaction.user.id);

        if (step.action === "timeout") {
          if (!targetMember) {
            await interaction.reply({ content: "Zamanaşımı uygulamak için kullanıcı sunucuda olmalıdır.", flags: MessageFlags.Ephemeral });
            return;
          }
          await targetMember.timeout(step.durationMs ?? 10 * 60 * 1000, auditReason);
        } else if (step.action === "kick") {
          if (!targetMember) {
            await interaction.reply({ content: "Atmak için kullanıcı sunucuda olmalıdır.", flags: MessageFlags.Ephemeral });
            return;
          }
          await targetMember.kick(auditReason);
        } else if (step.action === "ban" || step.action === "tempban") {
          await guild.bans.create(targetId, { reason: auditReason });
        }

        const [lastCase] = await db
          .select({ value: sql<number>`coalesce(max(${moderationCases.caseNumber}), 0)` })
          .from(moderationCases)
          .where(eq(moderationCases.guildId, guild.id));
        const [lastGlobalCase] = await db
          .select({ value: sql<number>`coalesce(max(${moderationCases.globalCaseNumber}), 0)` })
          .from(moderationCases);
        const caseNumber = Number(lastCase?.value ?? 0) + 1;
        const globalCaseNumber = Number(lastGlobalCase?.value ?? 0) + 1;
        const caseId = randomUUID();
        const now = new Date();
        const expiresAt = step.durationMs ? new Date(Date.now() + step.durationMs) : null;

        const metadata = {
          targetTag: targetUser.tag ?? targetUser.username,
          categoryId: category.id,
          categoryName: category.name,
          infractionCount: escalation.nextInfractionCount,
          ladderStep: step.step,
          ladderAction: step.action,
          ladderDurationMs: step.durationMs ?? null,
          customReason: session.customReason ?? null,
          ...(expiresAt ? { expiresAt: expiresAt.toISOString() } : {})
        };

        await db.insert(moderationCases).values({
          id: caseId,
          guildId: guild.id,
          caseNumber,
          globalCaseNumber,
          type: step.action,
          targetId,
          moderatorId: interaction.user.id,
          reason: effectiveReason,
          durationMs: step.durationMs ?? null,
          status: step.action === "kick" ? "completed" : "active",
          createdAt: now,
          expiresAt,
          metadata
        });

        await db.insert(moderationCaseLogs).values({
          id: randomUUID(),
          caseId,
          guildId: guild.id,
          action: step.action,
          actorId: interaction.user.id,
          data: {
            caseNumber,
            globalCaseNumber,
            targetId,
            reason: effectiveReason,
            categoryId: category.id,
            infractionCount: escalation.nextInfractionCount
          },
          createdAt: now
        });

        if (targetMember) {
          try {
            await targetMember.send({
              content: [
                `**${clean(guild.name)}** sunucusunda ceza işlemi uygulandı:`,
                `● **Kategori:** ${category.name} (${escalation.nextInfractionCount}. İhlal)`,
                `● **Ceza:** ${actionDisplayName(step.action)}${step.durationMs ? ` (${formatDurationText(step.durationMs)})` : ""}`,
                `● **Sebep:** ${session.customReason ?? "Kategori kural ihlali"}`,
                `● **Yetkili:** <@${interaction.user.id}>`
              ].join("\n")
            }).catch(() => null);
          } catch {
            // DM kapalıysa devam et
          }
        }

        await sendOwnerModerationLog(client, {
          caseId,
          caseNumber,
          globalCaseNumber,
          guildId: guild.id,
          actorId: interaction.user.id,
          targetId,
          action: step.action,
          reason: effectiveReason,
          durationMs: step.durationMs ?? null,
          status: step.action === "kick" ? "completed" : "active",
          createdAt: now,
          metadata
        }).catch(() => null);

        sessions.delete(sessionId);

        const donePayload = {
          components: [
            {
              type: 17,
              accent_color: 0x57f287,
              components: [
                textDisplay(`## ${emojiMention(emojiler.common.approve)} Ceza Başarıyla Uygulandı!`),
                textDisplay([
                  `● **Hedef:** <@${targetId}> (\`${targetUser.tag ?? targetUser.username}\`)`,
                  `● **Kategori:** **${category.name}** (${escalation.nextInfractionCount}. İhlal)`,
                  `● **Yaptırım:** ${emojiMention(actionEmoji(step.action))} **${actionDisplayName(step.action)}**${step.durationMs ? ` (${formatDurationText(step.durationMs)})` : ""}`,
                  `● **Ceza ID:** \`#${caseNumber}\` • **Global ID:** \`#${globalCaseNumber}\``,
                  `● **Yetkili:** <@${interaction.user.id}>`
                ].join("\n")),
                separator(),
                textDisplay(`-# ${clean(guild.name)} • Moderasyon Sistemi`)
              ]
            }
          ]
        };

        await interaction.update(donePayload as never);
      }
    }
  } catch (error) {
    logger.error("Kategori bileşen işlemi başarısız:", error);
    await interaction.followUp({
      content: `${emojiMention(emojiler.common.reject)} İşlem sırasında bir hata oluştu.`,
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
  } finally {
    session.busy = false;
  }
}

export function registerCategorySession(session: CategorySession): void {
  sessions.set(session.id, session);
}
