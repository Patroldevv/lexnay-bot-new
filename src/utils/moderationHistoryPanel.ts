import { clip } from "./text.js";
import { moderationDmEntryButton } from "./moderationDmEntry.js";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  ButtonStyle,
  escapeMarkdown,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type Message,
  type StringSelectMenuInteraction,
  type User
} from "discord.js";
import { db } from "../database/index.js";
import { moderationCases, moderationSettings } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention, emojiObject, type LexnayEmoji } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";
import { getModerationManagerRoleIds } from "./moderationActions.js";

const customIdPrefix = "lexnay-sicil";
const sessionLifetimeMs = 10 * 60 * 1000;
const pageSize = 4;

type SicilFilter = "all" | "active" | "warn" | "mute" | "timeout" | "jail" | "ban";

interface SicilSession {
  id: string;
  guildId: string;
  ownerId: string;
  targetId: string;
  page: number;
  filter: SicilFilter;
  revision: number;
  expires: number;
  busy: boolean;
}

const sessions = new Map<string, SicilSession>();

export type ModerationCommandSource = ChatInputCommandInteraction | Message | ButtonInteraction;

export function isModerationHistoryComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expires < now && !session.busy) {
      sessions.delete(id);
    }
  }
}

export interface MemberModerationStats {
  total: number;
  active: number;
  warnTotal: number;
  warnActive: number;
  muteTotal: number;
  muteActive: number;
  timeoutTotal: number;
  timeoutActive: number;
  jailTotal: number;
  jailActive: number;
  banTotal: number;
}

export async function getMemberModerationStats(guildId: string, targetId: string): Promise<MemberModerationStats> {
  const rows = await db
    .select({
      type: moderationCases.type,
      status: moderationCases.status,
      count: sql<number>`count(*)`
    })
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guildId),
      eq(moderationCases.targetId, targetId)
    ))
    .groupBy(moderationCases.type, moderationCases.status);

  let total = 0;
  let active = 0;
  let warnTotal = 0;
  let warnActive = 0;
  let muteTotal = 0;
  let muteActive = 0;
  let timeoutTotal = 0;
  let timeoutActive = 0;
  let jailTotal = 0;
  let jailActive = 0;
  let banTotal = 0;

  for (const row of rows) {
    const count = Number(row.count ?? 0);
    total += count;

    if (row.status === "active") {
      active += count;
    }

    if (row.type === "warn") {
      warnTotal += count;
      if (row.status === "active") warnActive += count;
    } else if (row.type === "mute") {
      muteTotal += count;
      if (row.status === "active") muteActive += count;
    } else if (row.type === "timeout") {
      timeoutTotal += count;
      if (row.status === "active") timeoutActive += count;
    } else if (row.type === "jail") {
      jailTotal += count;
      if (row.status === "active") jailActive += count;
    } else if (row.type === "ban" || row.type === "tempban") {
      banTotal += count;
    }
  }

  return {
    total,
    active,
    warnTotal,
    warnActive,
    muteTotal,
    muteActive,
    timeoutTotal,
    timeoutActive,
    jailTotal,
    jailActive,
    banTotal
  };
}

function getFilterCondition(guildId: string, targetId: string, filter: SicilFilter) {
  const base = and(eq(moderationCases.guildId, guildId), eq(moderationCases.targetId, targetId));

  if (filter === "active") {
    return and(base, eq(moderationCases.status, "active"));
  }
  if (filter === "warn") {
    return and(base, inArray(moderationCases.type, ["warn", "unwarn"]));
  }
  if (filter === "mute") {
    return and(base, inArray(moderationCases.type, ["mute", "unmute"]));
  }
  if (filter === "timeout") {
    return and(base, inArray(moderationCases.type, ["timeout", "untimeout"]));
  }
  if (filter === "jail") {
    return and(base, inArray(moderationCases.type, ["jail", "unjail"]));
  }
  if (filter === "ban") {
    return and(base, inArray(moderationCases.type, ["ban", "tempban", "unban"]));
  }

  return base;
}

function filterName(filter: SicilFilter): string {
  switch (filter) {
    case "active": return "Aktif Cezalar";
    case "warn": return "Uyarılar (Warn)";
    case "mute": return "Susturmalar (Mute)";
    case "timeout": return "Zaman Aşımları (Timeout)";
    case "jail": return "Jail Cezaları";
    case "ban": return "Yasaklamalar (Ban)";
    default: return "Tüm Cezalar";
  }
}

export function caseTypeBadge(type: string): { label: string; icon: string } {
  switch (type) {
    case "warn": return { label: "Uyarı", icon: emojiMention(emojiler.protection.warning) };
    case "unwarn": return { label: "Uyarı Kaldırma", icon: emojiMention(emojiler.common.approve) };
    case "mute": return { label: "Susturma", icon: emojiMention(emojiler.common.message) };
    case "unmute": return { label: "Susturma Kaldırma", icon: emojiMention(emojiler.common.approve) };
    case "timeout": return { label: "Zaman Aşımı", icon: emojiMention(emojiler.common.time) };
    case "untimeout": return { label: "Zaman Aşımı Kaldırma", icon: emojiMention(emojiler.common.approve) };
    case "jail": return { label: "Jail", icon: emojiMention(emojiler.protection.shield) };
    case "unjail": return { label: "Jail Kaldırma", icon: emojiMention(emojiler.common.approve) };
    case "kick": return { label: "Sunucudan Atma", icon: emojiMention(emojiler.common.warning) };
    case "ban": return { label: "Yasaklama", icon: emojiMention(emojiler.moderation.reject) };
    case "tempban": return { label: "Süreli Yasaklama", icon: emojiMention(emojiler.common.time) };
    case "unban": return { label: "Yasak Kaldırma", icon: emojiMention(emojiler.common.approve) };
    case "nick": return { label: "Takma Ad", icon: emojiMention(emojiler.common.edit) };
    case "clear": return { label: "Mesaj Temizleme", icon: emojiMention(emojiler.common.channel) };
    case "lock": return { label: "Kanal Kilidi", icon: emojiMention(emojiler.protection.system) };
    case "unlock": return { label: "Kanal Kilidi Açma", icon: emojiMention(emojiler.common.approve) };
    case "slowmode": return { label: "Yavaş Mod", icon: emojiMention(emojiler.common.timeZone) };
    default: return { label: type, icon: emojiMention(emojiler.common.list) };
  }
}

export function caseStatusBadge(status: string): string {
  switch (status) {
    case "active": return `${emojiMention(emojiler.common.active)} **Aktif**`;
    case "revoked": return `${emojiMention(emojiler.common.deny)} **Kaldırıldı / Affedildi**`;
    case "expired": return `${emojiMention(emojiler.common.time)} **Süresi Doldu**`;
    case "completed": return `${emojiMention(emojiler.common.approve)} **Tamamlandı**`;
    default: return `${emojiMention(emojiler.common.medium)} **${status}**`;
  }
}

export function formatDurationText(milliseconds: number | null | undefined): string | null {
  if (!milliseconds || milliseconds <= 0) return null;
  const totalSeconds = Math.max(Math.floor(milliseconds / 1_000), 1);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return [
    days ? `${days}g` : "",
    hours ? `${hours}s` : "",
    minutes ? `${minutes}dk` : "",
    seconds && !days && !hours ? `${seconds}sn` : ""
  ].filter(Boolean).join(" ");
}

function separator(): Record<string, unknown> {
  return {
    type: 14,
    divider: true,
    spacing: 1
  };
}

function clean(text: string): string {
  return escapeMarkdown(text).replace(/@/g, "@\u200b");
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

export async function buildModerationHistoryPayload(
  guild: Guild,
  actor: User,
  targetUser: User,
  session: SicilSession
): Promise<{
  components: Record<string, unknown>[];
  flags: number;
  allowedMentions: { parse: string[]; repliedUser: boolean };
}> {
  const stats = await getMemberModerationStats(guild.id, targetUser.id);
  const condition = getFilterCondition(guild.id, targetUser.id, session.filter);

  const [totalCountResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(moderationCases)
    .where(condition);

  const totalCases = Number(totalCountResult?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalCases / pageSize));
  session.page = Math.min(Math.max(1, session.page), totalPages);

  const cases = totalCases > 0
    ? await db
        .select()
        .from(moderationCases)
        .where(condition)
        .orderBy(desc(moderationCases.caseNumber))
        .limit(pageSize)
        .offset((session.page - 1) * pageSize)
    : [];

  const targetAvatar = targetUser.displayAvatarURL({ size: 128 });
  const idPrefix = `${customIdPrefix}:${session.id}:${session.revision}`;

  const headerComponents: Record<string, unknown>[] = [
    section(
      thumbnail(targetAvatar, clean(targetUser.username)),
      textDisplay([
        `## ${emojiMention(emojiler.common.list)} Ceza Sicili: <@${targetUser.id}>`,
        `**Kullanıcı Adı:** \`${targetUser.tag ?? targetUser.username}\` • **ID:** \`${targetUser.id}\``,
        `**Toplam Ceza:** **${stats.total}** • **Aktif Ceza:** **${stats.active}**`
      ].join("\n"))
    ),
    textDisplay([
      `● ${emojiMention(emojiler.protection.warning)} **Uyarı:** **${stats.warnTotal}** (${stats.warnActive} aktif) • ${emojiMention(emojiler.common.message)} **Susturma:** **${stats.muteTotal}** (${stats.muteActive} aktif)`,
      `● ${emojiMention(emojiler.common.time)} **Timeout:** **${stats.timeoutTotal}** (${stats.timeoutActive} aktif) • ${emojiMention(emojiler.protection.shield)} **Jail:** **${stats.jailTotal}** (${stats.jailActive} aktif) • ${emojiMention(emojiler.common.warning)} **Yasak:** **${stats.banTotal}**`
    ].join("\n")),
    separator(),
    textDisplay(`### ${emojiMention(emojiler.common.list)} ${filterName(session.filter)} • (Sayfa ${session.page} / ${totalPages} • ${totalCases} Kayıt)`)
  ];

  const caseLines: string[] = [];
  if (cases.length === 0) {
    caseLines.push("Bu filtrede kayıtlı herhangi bir ceza bulunamadı.");
  } else {
    for (const c of cases) {
      const typeInfo = caseTypeBadge(c.type);
      const statusText = caseStatusBadge(c.status);
      const timestamp = Math.floor(c.createdAt.getTime() / 1000);
      const durationStr = formatDurationText(c.durationMs);
      const meta = c.metadata as Record<string, unknown> | undefined;
      const metaCategory = typeof meta?.categoryName === "string" ? meta.categoryName : undefined;
      const metaInfraction = typeof meta?.infractionCount === "number" ? meta.infractionCount : undefined;

      const lines = [
        `● **[#${c.caseNumber}]** ${typeInfo.icon} **${typeInfo.label}** • ${statusText}`,
        `  - **Yetkili:** <@${c.moderatorId}> • **Tarih:** <t:${timestamp}:D> (<t:${timestamp}:R>)`,
        ...(metaCategory ? [`  - **Kategori:** **${clean(metaCategory)}**${metaInfraction ? ` (${metaInfraction}. İhlal)` : ""}`] : []),
        `  - **Sebep:** ${clean(c.reason)}`
      ];

      if (durationStr) {
        lines.push(`  - **Süre:** ${durationStr}`);
      }

      if (c.revokedAt && c.revokedBy) {
        const revokeTs = Math.floor(c.revokedAt.getTime() / 1000);
        lines.push(`  - **İşlem Kaldırıldı:** <t:${revokeTs}:R> (<@${c.revokedBy}>)`);
      }

      lines.push(`  - **Global ID:** \`#${c.globalCaseNumber}\``);
      caseLines.push(lines.join("\n"));
    }
  }

  const listComponents: Record<string, unknown>[] = [
    textDisplay(caseLines.join("\n\n")),
    separator(),
    textDisplay(`-# ${clean(guild.name)} • Sorgulayan: ${clean(actor.username)} • <t:${Math.floor(Date.now() / 1000)}:t>`)
  ];

  // Component Row 1: Filter Select Menu
  const filterOptions = [
    { label: `Tüm Cezalar (${stats.total})`, value: "all", description: "Kullanıcının aldığı tüm cezaları listeler", default: session.filter === "all", emoji: emojiObject(emojiler.common.list) },
    { label: `Aktif Cezalar (${stats.active})`, value: "active", description: "Halen geçerli olan cezaları listeler", default: session.filter === "active", emoji: emojiObject(emojiler.common.active) },
    { label: `Uyarılar (${stats.warnTotal})`, value: "warn", description: "Uyarı ve uyarı kaldırma kayıtları", default: session.filter === "warn", emoji: emojiObject(emojiler.common.warning) },
    { label: `Susturma / Mute (${stats.muteTotal})`, value: "mute", description: "Rol tabanlı susturma kayıtları", default: session.filter === "mute", emoji: emojiObject(emojiler.common.message) },
    { label: `Timeout (${stats.timeoutTotal})`, value: "timeout", description: "Discord native zaman aşımı kayıtları", default: session.filter === "timeout", emoji: emojiObject(emojiler.common.time) },
    { label: `Jail (${stats.jailTotal})`, value: "jail", description: "Karantina ve jail kayıtları", default: session.filter === "jail", emoji: emojiObject(emojiler.protection.shield) },
    { label: `Yasaklama / Ban (${stats.banTotal})`, value: "ban", description: "Sunucu yasaklama ve süreli ban kayıtları", default: session.filter === "ban", emoji: emojiObject(emojiler.moderation.reject) }
  ];

  const filterRow = row({
    type: 3,
    custom_id: `${idPrefix}:filter`,
    placeholder: "Ceza Türüne Göre Filtrele...",
    options: filterOptions
  });

  // Component Row 2: Pagination Buttons & Refresh
  const paginationRow = row(
    button(`${idPrefix}:first`, "İlk", null, ButtonStyle.Secondary, session.page <= 1),
    button(`${idPrefix}:prev`, "Önceki", null, ButtonStyle.Primary, session.page <= 1),
    button(`${idPrefix}:indicator`, `${session.page} / ${totalPages}`, null, ButtonStyle.Secondary, true),
    button(`${idPrefix}:next`, "Sonraki", null, ButtonStyle.Primary, session.page >= totalPages),
    button(`${idPrefix}:last`, "Son", null, ButtonStyle.Secondary, session.page >= totalPages)
  );

  // Component Row 3: Detail / Copy Ceza ID Select Menu and Refresh button
  const actionControls: Record<string, unknown>[] = [];
  if (cases.length > 0) {
    const caseSelectOptions = cases.map((c) => {
      const typeInfo = caseTypeBadge(c.type);
      return {
        label: `Ceza #${c.caseNumber}: ${typeInfo.label}`,
        description: `Sebep: ${clip(c.reason, 50)} • Global: #${c.globalCaseNumber}`,
        value: String(c.caseNumber)
      };
    });

    actionControls.push(
      row({
        type: 3,
        custom_id: `${idPrefix}:detail`,
        placeholder: "Ceza ID Kopyala / Detay Görüntüle...",
        options: caseSelectOptions
      })
    );
  }

  actionControls.push(
    row(
      button(`${idPrefix}:refresh`, "Yenile", emojiler.common.refresh, ButtonStyle.Secondary),
      moderationDmEntryButton(actor.id)
    )
  );

  return {
    components: [
      {
        type: 17,
        accent_color: stats.active > 0 ? 0xf1c40f : 0x5865f2,
        components: [
          ...headerComponents,
          ...listComponents
        ]
      },
      filterRow,
      paginationRow,
      ...actionControls
    ] as never,
    flags: componentsV2Flags as never,
    allowedMentions: { parse: [] as never[], repliedUser: false }
  };
}

export async function showModerationHistoryPanel(
  source: ModerationCommandSource,
  client: LexnayClient,
  targetId: string,
  filter: SicilFilter = "all"
): Promise<void> {
  const guild = source.guild;
  if (!guild) {
    await replyNotice(source, "İşlem Başarısız", "Bu komut sadece sunucularda kullanılabilir.", true);
    return;
  }

  const actor = "author" in source ? source.author : source.user;
  const isSelf = actor.id === targetId;

  if (!isSelf && !isOwner(actor.id) && actor.id !== guild.ownerId) {
    const moderator = await guild.members.fetch(actor.id).catch(() => null);
    const hasNativePermission = moderator?.permissions.has(PermissionFlagsBits.ModerateMembers);
    const managerRoleIds = await getModerationManagerRoleIds(guild.id);
    const hasManagerRole = managerRoleIds.some((roleId) => moderator?.roles.cache.has(roleId));

    if (!hasNativePermission && !hasManagerRole) {
      await replyNotice(
        source,
        "Yetki Hatası",
        "Başka bir kullanıcının ceza sicilini görüntülemek için `Üyelere Zaman Aşımı Ver` yetkisine veya moderatör rolüne sahip olmalısın.",
        true
      );
      return;
    }
  }

  pruneExpiredSessions();

  const targetUser = await client.users.fetch(targetId).catch(() => null);
  if (!targetUser) {
    await replyNotice(source, "Kullanıcı Bulunamadı", "Belirtilen kullanıcı Discord üzerinde bulunamadı.", true);
    return;
  }

  const session: SicilSession = {
    id: clip(randomUUID().replaceAll("-", ""), 16),
    guildId: guild.id,
    ownerId: actor.id,
    targetId: targetUser.id,
    page: 1,
    filter,
    revision: 0,
    expires: Date.now() + sessionLifetimeMs,
    busy: false
  };

  const payload = await buildModerationHistoryPayload(guild, actor, targetUser, session);
  const flags = isSelf ? (componentsV2Flags | MessageFlags.Ephemeral) : componentsV2Flags;

  if ("reply" in source && "user" in source) {
    // ChatInputCommandInteraction
    if (source.deferred || source.replied) {
      await source.editReply({ ...payload, flags: flags as never } as never);
    } else {
      await source.reply({ ...payload, flags: flags as never } as never);
    }
  } else {
    // Prefix Message
    await source.reply(payload as never);
  }

  sessions.set(session.id, session);
}

export async function handleModerationHistoryComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  const [, sessionId, revisionStr, action] = interaction.customId.split(":");
  if (!sessionId || !revisionStr || !action) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  const session = sessions.get(sessionId);
  if (!session || session.expires < Date.now()) {
    sessions.delete(sessionId);
    await interaction.reply({
      components: [
        {
          type: 17,
          accent_color: 0xed4245,
          components: [
            textDisplay(`## ${emojiMention(emojiler.common.time)} Oturum Süresi Doldu`),
            textDisplay("Bu sicil panelinin süresi dolmuş. `/mod-sicil` komutunu tekrar çalıştırmalısın.")
          ]
        }
      ] as never,
      flags: (MessageFlags.Ephemeral | componentsV2Flags) as never
    });
    return;
  }

  if (interaction.user.id !== session.ownerId && !isOwner(interaction.user.id)) {
    await interaction.reply({
      components: [
        {
          type: 17,
          accent_color: 0xed4245,
          components: [
            textDisplay(`## ${emojiMention(emojiler.common.reject)} Yetki Hatası`),
            textDisplay("Bu sicil paneli sana ait değil. Kendi sorgun için `/mod-sicil` komutunu kullanabilirsin.")
          ]
        }
      ] as never,
      flags: (MessageFlags.Ephemeral | componentsV2Flags) as never
    });
    return;
  }

  if (session.busy) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  session.busy = true;

  try {
    const guild = interaction.guild;
    if (!guild || guild.id !== session.guildId) {
      await interaction.reply({
        components: [
          {
            type: 17,
            accent_color: 0xed4245,
            components: [textDisplay("Bu işlem sadece ilgili sunucuda yapılabilir.")]
          }
        ] as never,
        flags: (MessageFlags.Ephemeral | componentsV2Flags) as never
      });
      return;
    }

    // Handle Detail / Copy dropdown action
    if (action === "detail" && interaction.isStringSelectMenu()) {
      const selectedCaseNumber = Number(interaction.values[0]);
      const [caseRecord] = await db
        .select()
        .from(moderationCases)
        .where(and(
          eq(moderationCases.guildId, guild.id),
          eq(moderationCases.caseNumber, selectedCaseNumber)
        ))
        .limit(1);

      if (!caseRecord) {
        await interaction.reply({
          components: [
            {
              type: 17,
              accent_color: 0xed4245,
              components: [textDisplay(`## ${emojiMention(emojiler.common.reject)} Ceza Bulunamadı\n#${selectedCaseNumber} numaralı ceza kaydı veritabanında bulunamadı.`)]
            }
          ] as never,
          flags: (MessageFlags.Ephemeral | componentsV2Flags) as never
        });
        return;
      }

      const typeInfo = caseTypeBadge(caseRecord.type);
      const statusBadge = caseStatusBadge(caseRecord.status);
      const timestamp = Math.floor(caseRecord.createdAt.getTime() / 1000);
      const durationStr = formatDurationText(caseRecord.durationMs);

      const detailLines = [
        `## ${emojiMention(emojiler.common.search)} Ceza Detayı: #${caseRecord.caseNumber}`,
        `● **İşlem Türü:** ${typeInfo.icon} **${typeInfo.label}**`,
        `● **Durum:** ${statusBadge}`,
        `● **Hedef:** <@${caseRecord.targetId}> (\`${caseRecord.targetId}\`)`,
        `● **Yetkili:** <@${caseRecord.moderatorId}> (\`${caseRecord.moderatorId}\`)`,
        `● **Tarih:** <t:${timestamp}:F> (<t:${timestamp}:R>)`,
        ...(durationStr ? [`● **Süre:** ${durationStr}`] : []),
        ...(caseRecord.revokedAt ? [`● **Kaldırılma Tarihi:** <t:${Math.floor(caseRecord.revokedAt.getTime() / 1000)}:F>`] : []),
        ...(caseRecord.revokedBy ? [`● **Kaldıran Yetkili:** <@${caseRecord.revokedBy}>`] : []),
        `● **Sebep:**\`\`\`${caseRecord.reason}\`\`\``,
        `### ${emojiMention(emojiler.common.list)} Kopyalanabilir Bilgiler`,
        `- **Ceza ID:** \`#${caseRecord.caseNumber}\``,
        `- **Global ID:** \`#${caseRecord.globalCaseNumber}\``,
        `- **Hedef Kullanıcı ID:** \`${caseRecord.targetId}\``
      ];

      await interaction.reply({
        components: [
          {
            type: 17,
            accent_color: 0x5865f2,
            components: [textDisplay(detailLines.join("\n"))]
          }
        ] as never,
        flags: (MessageFlags.Ephemeral | componentsV2Flags) as never
      });
      return;
    }

    // Handle Filter Change
    if (action === "filter" && interaction.isStringSelectMenu()) {
      session.filter = (interaction.values[0] as SicilFilter) || "all";
      session.page = 1;
    } else if (action === "first") {
      session.page = 1;
    } else if (action === "prev") {
      session.page = Math.max(1, session.page - 1);
    } else if (action === "next") {
      session.page += 1;
    } else if (action === "last") {
      session.page = 999_999;
    } else if (action === "refresh") {
      // Re-fetch current page
    }

    session.revision += 1;
    session.expires = Date.now() + sessionLifetimeMs;

    const targetUser = await client.users.fetch(session.targetId).catch(() => null);
    if (!targetUser) {
      await interaction.reply({
        components: [
          {
            type: 17,
            accent_color: 0xed4245,
            components: [textDisplay("Kullanıcı bilgisi alınamadı.")]
          }
        ] as never,
        flags: (MessageFlags.Ephemeral | componentsV2Flags) as never
      });
      return;
    }

    const payload = await buildModerationHistoryPayload(guild, interaction.user, targetUser, session);
    await interaction.update(payload as never);
  } catch (error) {
    logger.error("Sicil paneli etkileşimi başarısız:", error);
  } finally {
    session.busy = false;
  }
}

async function replyNotice(
  source: ModerationCommandSource,
  title: string,
  description: string,
  error = false
): Promise<void> {
  const payload = {
    components: [
      {
        type: 17,
        accent_color: error ? 0xed4245 : 0x5865f2,
        components: [
          textDisplay(`## ${emojiMention(error ? emojiler.common.reject : emojiler.common.approve)} ${title}`),
          textDisplay(description)
        ]
      }
    ] as never,
    flags: (componentsV2Flags | MessageFlags.Ephemeral) as never,
    allowedMentions: { parse: [] as never[], repliedUser: false }
  };

  if ("reply" in source && "user" in source) {
    if (source.deferred || source.replied) {
      await source.editReply(payload as never);
    } else {
      await source.reply(payload as never);
    }
  } else {
    await source.reply(payload as never);
  }
}
