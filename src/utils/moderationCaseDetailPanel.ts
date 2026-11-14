import { clip } from "./text.js";
import { moderationDmEntryButton } from "./moderationDmEntry.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import {
  ButtonStyle,
  escapeMarkdown,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type Message,
  type User
} from "discord.js";
import { db } from "../database/index.js";
import { moderationCaseLogs, moderationCases } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention, type LexnayEmoji } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";
import { getModerationManagerRoleIds } from "./moderationActions.js";
import {
  caseStatusBadge,
  caseTypeBadge,
  formatDurationText,
  showModerationHistoryPanel
} from "./moderationHistoryPanel.js";

const customIdPrefix = "lexnay-ceza";
const sessionLifetimeMs = 10 * 60 * 1000;

export interface CaseLookupParams {
  number: number;
  isGlobal: boolean;
}

interface CaseDetailSession {
  id: string;
  guildId: string;
  ownerId: string;
  caseId: string;
  number: number;
  isGlobal: boolean;
  expires: number;
  busy: boolean;
}

const sessions = new Map<string, CaseDetailSession>();

type ModerationCommandSource = ChatInputCommandInteraction | Message | ButtonInteraction;

export function isModerationCaseDetailComponent(customId: string): boolean {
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

export function parseCaseLookupInput(args: string[], isGlobalOption?: boolean | null): CaseLookupParams | null {
  if (args.length === 0) return null;

  let isGlobal = Boolean(isGlobalOption);
  let rawToken = args[0]!.trim();

  if (rawToken.toLowerCase() === "global" || rawToken.toLowerCase() === "g") {
    isGlobal = true;
    if (args.length < 2) return null;
    rawToken = args[1]!.trim();
  }

  const globalPrefixMatch = rawToken.match(/^(?:g|global)[:#](\d+)$/i);
  if (globalPrefixMatch) {
    return {
      number: Number.parseInt(globalPrefixMatch[1]!, 10),
      isGlobal: true
    };
  }

  const cleanNumStr = rawToken.replace(/^#/, "");
  const num = Number.parseInt(cleanNumStr, 10);
  if (Number.isNaN(num) || num <= 0) return null;

  return {
    number: num,
    isGlobal
  };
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

function logActionLabel(action: string): string {
  switch (action) {
    case "warn": return "Uyarı Verildi";
    case "unwarn": return "Uyarı Kaldırıldı";
    case "mute": return "Susturuldu";
    case "unmute": return "Susturma Kaldırıldı";
    case "timeout": return "Zaman Aşımı Verildi";
    case "untimeout": return "Zaman Aşımı Kaldırıldı";
    case "ban": return "Sunucudan Yasaklandı";
    case "tempban": return "Süreli Yasaklandı";
    case "tempban-expire": return "Süreli Yasaklama Bitti";
    case "unban": return "Yasak Kaldırıldı";
    case "kick": return "Sunucudan Atıldı";
    case "jail": return "Jaile Gönderildi";
    case "unjail": return "Jailden Çıkarıldı";
    case "nick": return "Takma Ad Değiştirildi";
    case "clear": return "Mesajlar Temizlendi";
    case "lock": return "Kanal Kilitlendi";
    case "unlock": return "Kanal Kilidi Açıldı";
    case "slowmode": return "Yavaş Mod Ayarlandı";
    default: return action;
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

export async function buildModerationCaseDetailPayload(
  guild: Guild,
  actor: User,
  client: LexnayClient,
  caseRecord: typeof moderationCases.$inferSelect,
  session: CaseDetailSession
): Promise<{
  components: Record<string, unknown>[];
  flags: number;
  allowedMentions: { parse: string[]; repliedUser: boolean };
}> {
  const targetUser = await client.users.fetch(caseRecord.targetId).catch(() => null);
  const targetAvatar = targetUser?.displayAvatarURL({ size: 128 })
    ?? client.user?.displayAvatarURL({ size: 128 })
    ?? "https://cdn.discordapp.com/embed/avatars/0.png";

  const typeInfo = caseTypeBadge(caseRecord.type);
  const statusBadge = caseStatusBadge(caseRecord.status);
  const timestamp = Math.floor(caseRecord.createdAt.getTime() / 1000);
  const durationStr = formatDurationText(caseRecord.durationMs);

  const logs = await db
    .select()
    .from(moderationCaseLogs)
    .where(eq(moderationCaseLogs.caseId, caseRecord.id))
    .orderBy(asc(moderationCaseLogs.createdAt))
    .limit(8);

  const isCurrentGuild = caseRecord.guildId === guild.id;
  const otherGuild = !isCurrentGuild ? client.guilds.cache.get(caseRecord.guildId) : null;
  const guildDisplay = isCurrentGuild
    ? `${clean(guild.name)} (\`${guild.id}\`)`
    : otherGuild
      ? `${clean(otherGuild.name)} (\`${caseRecord.guildId}\`)`
      : `Bilinmeyen Sunucu (\`${caseRecord.guildId}\`)`;

  const meta = caseRecord.metadata as Record<string, unknown> | undefined;
  const metaCategory = typeof meta?.categoryName === "string" ? meta.categoryName : undefined;
  const metaInfraction = typeof meta?.infractionCount === "number" ? meta.infractionCount : undefined;

  const headerComponents: Record<string, unknown>[] = [
    section(
      thumbnail(targetAvatar, clean(targetUser?.username ?? caseRecord.targetId)),
      textDisplay([
        `## ${emojiMention(emojiler.common.search)} Ceza Detayı: #${caseRecord.caseNumber} • Global: #${caseRecord.globalCaseNumber}`,
        `**Hedef Kullanıcı:** <@${caseRecord.targetId}> • \`${targetUser?.tag ?? targetUser?.username ?? caseRecord.targetId}\``,
        `**İşlem Türü:** ${typeInfo.icon} **${typeInfo.label}** • **Durum:** ${statusBadge}`
      ].join("\n"))
    ),
    separator(),
    textDisplay([
      `● **Yetkili:** <@${caseRecord.moderatorId}> (\`${caseRecord.moderatorId}\`)`,
      `● **Sunucu:** ${guildDisplay}`,
      `● **İşlem Tarihi:** <t:${timestamp}:F> (<t:${timestamp}:R>)`,
      ...(metaCategory ? [`● **Kategori:** **${clean(metaCategory)}**${metaInfraction ? ` (${metaInfraction}. İhlal)` : ""}`] : []),
      ...(durationStr ? [`● **Ceza Süresi:** ${durationStr}`] : []),
      ...(caseRecord.expiresAt ? [`● **Bitiş Tarihi:** <t:${Math.floor(caseRecord.expiresAt.getTime() / 1000)}:F> (<t:${Math.floor(caseRecord.expiresAt.getTime() / 1000)}:R>)`] : []),
      ...(caseRecord.revokedAt ? [`● **Kaldırılma Tarihi:** <t:${Math.floor(caseRecord.revokedAt.getTime() / 1000)}:F> (<t:${Math.floor(caseRecord.revokedAt.getTime() / 1000)}:R>)`] : []),
      ...(caseRecord.revokedBy ? [`● **Kaldıran Yetkili:** <@${caseRecord.revokedBy}> (\`${caseRecord.revokedBy}\`)`] : []),
      `● **Sebep:**\`\`\`${caseRecord.reason}\`\`\``
    ].join("\n"))
  ];

  const logLines: string[] = [];
  if (logs.length > 0) {
    for (const l of logs) {
      const logTs = Math.floor(l.createdAt.getTime() / 1000);
      const actionName = logActionLabel(l.action);
      logLines.push(`• <t:${logTs}:d> <t:${logTs}:t> (<t:${logTs}:R>) - **${actionName}** • <@${l.actorId}>`);
    }
  }

  const logsComponent: Record<string, unknown>[] = logLines.length > 0
    ? [
        separator(),
        textDisplay([
          `### ${emojiMention(emojiler.common.time)} Ceza İşlem Geçmişi`,
          ...logLines
        ].join("\n"))
      ]
    : [];

  const copyableComponent: Record<string, unknown>[] = [
    separator(),
    textDisplay([
      `### ${emojiMention(emojiler.common.list)} Kopyalanabilir Bilgiler`,
      `- **Ceza ID:** \`#${caseRecord.caseNumber}\``,
      `- **Global ID:** \`#${caseRecord.globalCaseNumber}\``,
      `- **Hedef Kullanıcı ID:** \`${caseRecord.targetId}\``,
      `- **Yetkili ID:** \`${caseRecord.moderatorId}\``,
      `- **Kayıt UUID:** \`${caseRecord.id}\``
    ].join("\n")),
    separator(),
    textDisplay(`-# ${clean(guild.name)} • Sorgulayan: ${clean(actor.username)} • <t:${Math.floor(Date.now() / 1000)}:t>`)
  ];

  const idPrefix = `${customIdPrefix}:${session.id}`;

  const actionButtons = row(
    button(`${idPrefix}:sicil`, "Sicili Görüntüle", emojiler.common.list, ButtonStyle.Secondary),
    button(`${idPrefix}:refresh`, "Yenile", emojiler.common.refresh, ButtonStyle.Secondary),
    moderationDmEntryButton(actor.id)
  );

  const accentColor = caseRecord.status === "active"
    ? 0xf1c40f
    : caseRecord.status === "revoked"
      ? 0x57f287
      : 0x5865f2;

  return {
    components: [
      {
        type: 17,
        accent_color: accentColor,
        components: [
          ...headerComponents,
          ...logsComponent,
          ...copyableComponent
        ]
      },
      actionButtons
    ] as never,
    flags: componentsV2Flags as never,
    allowedMentions: { parse: [] as never[], repliedUser: false }
  };
}

export async function showModerationCaseDetail(
  source: ModerationCommandSource,
  client: LexnayClient,
  lookup: CaseLookupParams
): Promise<void> {
  const guild = source.guild;
  if (!guild) {
    await replyNotice(source, "İşlem Başarısız", "Bu komut sadece sunucularda kullanılabilir.", true);
    return;
  }

  const actor = "author" in source ? source.author : source.user;

  pruneExpiredSessions();

  let caseRecord: typeof moderationCases.$inferSelect | undefined;

  if (lookup.isGlobal) {
    const [found] = await db
      .select()
      .from(moderationCases)
      .where(eq(moderationCases.globalCaseNumber, lookup.number))
      .limit(1);
    caseRecord = found;
  } else {
    const [found] = await db
      .select()
      .from(moderationCases)
      .where(and(
        eq(moderationCases.guildId, guild.id),
        eq(moderationCases.caseNumber, lookup.number)
      ))
      .limit(1);
    caseRecord = found;
  }

  if (!caseRecord) {
    const hint = lookup.isGlobal
      ? `#${lookup.number} numaralı Global Ceza kaydı veritabanında bulunamadı.`
      : `#${lookup.number} numaralı ceza kaydı bu sunucuda bulunamadı. (Global ID olarak sorgulamak için \`/ceza-bilgi id:${lookup.number} global:true\` deneyebilirsin.)`;

    await replyNotice(source, "Ceza Bulunamadı", hint, true);
    return;
  }

  // Permission check: User can always view their own case; viewing others requires mod permissions
  const isSelf = actor.id === caseRecord.targetId;
  if (!isSelf && !isOwner(actor.id) && actor.id !== guild.ownerId) {
    const moderator = await guild.members.fetch(actor.id).catch(() => null);
    const hasNativePermission = moderator?.permissions.has(PermissionFlagsBits.ModerateMembers);
    const managerRoleIds = await getModerationManagerRoleIds(guild.id);
    const hasManagerRole = managerRoleIds.some((roleId) => moderator?.roles.cache.has(roleId));

    if (!hasNativePermission && !hasManagerRole) {
      await replyNotice(
        source,
        "Yetki Hatası",
        "Başka bir kullanıcının ceza detayını görüntülemek için `Üyelere Zaman Aşımı Ver` yetkisine veya moderatör rolüne sahip olmalısın.",
        true
      );
      return;
    }
  }

  const session: CaseDetailSession = {
    id: clip(randomUUID().replaceAll("-", ""), 16),
    guildId: guild.id,
    ownerId: actor.id,
    caseId: caseRecord.id,
    number: lookup.number,
    isGlobal: lookup.isGlobal,
    expires: Date.now() + sessionLifetimeMs,
    busy: false
  };

  const payload = await buildModerationCaseDetailPayload(guild, actor, client, caseRecord, session);
  const flags = isSelf ? (componentsV2Flags | MessageFlags.Ephemeral) : componentsV2Flags;

  if ("reply" in source && "user" in source) {
    if (source.deferred || source.replied) {
      await source.editReply({ ...payload, flags: flags as never } as never);
    } else {
      await source.reply({ ...payload, flags: flags as never } as never);
    }
  } else {
    await source.reply(payload as never);
  }

  sessions.set(session.id, session);
}

export async function handleModerationCaseDetailComponent(
  interaction: ButtonInteraction,
  client: LexnayClient
): Promise<void> {
  const [, sessionId, action] = interaction.customId.split(":");
  if (!sessionId || !action) {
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
            textDisplay("Bu ceza paneli oturumunun süresi dolmuş. `/ceza-bilgi` komutunu tekrar çalıştırabilirsin.")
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
            textDisplay("Bu işlem paneli sana ait değil.")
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

    const [caseRecord] = await db
      .select()
      .from(moderationCases)
      .where(eq(moderationCases.id, session.caseId))
      .limit(1);

    if (!caseRecord) {
      await interaction.reply({
        components: [
          {
            type: 17,
            accent_color: 0xed4245,
            components: [textDisplay(`## ${emojiMention(emojiler.common.reject)} Ceza Bulunamadı\nCeza kaydı veritabanında bulunamadı.`)]
          }
        ] as never,
        flags: (MessageFlags.Ephemeral | componentsV2Flags) as never
      });
      return;
    }

    if (action === "sicil") {
      // Open the target's sicil panel directly
      await showModerationHistoryPanel(interaction, client, caseRecord.targetId, "all");
      return;
    }

    if (action === "refresh") {
      session.expires = Date.now() + sessionLifetimeMs;
      const payload = await buildModerationCaseDetailPayload(guild, interaction.user, client, caseRecord, session);
      await interaction.update(payload as never);
    }
  } catch (error) {
    logger.error("Ceza detay paneli etkileşimi başarısız:", error);
  } finally {
    session.busy = false;
  }
}
