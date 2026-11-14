import { randomUUID } from "node:crypto";
import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  type Guild,
  type GuildMember,
  type TextChannel,
  type User
} from "discord.js";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import type { LexnayClient } from "../client/LexnayClient.js";
import { db } from "../database/index.js";
import {
  ticketBlacklists,
  ticketCategories,
  ticketFeedbacks,
  tickets,
  ticketSettings,
  type InsertTicketBlacklist,
  type InsertTicketCategory,
  type InsertTicketSettings,
  type Ticket,
  type TicketBlacklist,
  type TicketCategory,
  type TicketFeedback,
  type TicketPriority,
  type TicketSettings,
  type TicketStatus
} from "../database/schema/tickets.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { logger } from "./logger.js";
import {
  buildFeedbackSurveyCard,
  buildFeedbackSurveyDMPayload,
  buildTicketClosedControlCard,
  buildTicketWelcomeCard
} from "./ticketPanel.js";
import { buildTranscriptAttachments, fetchTicketMessages } from "./ticketTranscript.js";

// In-memory mutex locks to prevent race conditions and double clicks
const ticketCreationLocks = new Set<string>();
const closingTickets = new Set<string>();

// Caching
const settingsCache = new Map<string, TicketSettings>();
const categoriesCache = new Map<string, TicketCategory[]>();

export function clearTicketCache(guildId?: string): void {
  if (guildId) {
    settingsCache.delete(guildId);
    categoriesCache.delete(guildId);
  } else {
    settingsCache.clear();
    categoriesCache.clear();
  }
}

export function isTicketClosing(channelId: string): boolean {
  return closingTickets.has(channelId);
}

// ==========================================
// 1. Settings CRUD
// ==========================================

export async function getTicketSettings(guildId: string): Promise<TicketSettings> {
  const cached = settingsCache.get(guildId);
  if (cached) return cached;

  const row = await db.query.ticketSettings.findFirst({
    where: eq(ticketSettings.guildId, guildId)
  });

  if (row) {
    settingsCache.set(guildId, row);
    return row;
  }

  const defaults: InsertTicketSettings = {
    guildId,
    enabled: true,
    defaultParentCategoryId: null,
    logChannelId: null,
    defaultStaffRoleIds: [],
    maxTicketsPerUser: 1,
    dmTranscript: true,
    dmFeedbackSurvey: true,
    namingFormat: "talep-{number}",
    ticketCounter: 0,
    panelChannelId: null,
    panelMessageId: null,
    updatedAt: new Date()
  };

  await db.insert(ticketSettings).values(defaults).onConflictDoNothing();
  const created = (await db.query.ticketSettings.findFirst({
    where: eq(ticketSettings.guildId, guildId)
  }))!;

  settingsCache.set(guildId, created);
  return created;
}

export async function saveTicketSettings(
  guildId: string,
  partial: Partial<InsertTicketSettings>
): Promise<TicketSettings> {
  const existing = await getTicketSettings(guildId);
  const updatedData: InsertTicketSettings = {
    guildId,
    enabled: partial.enabled ?? existing.enabled,
    defaultParentCategoryId:
      partial.defaultParentCategoryId !== undefined
        ? partial.defaultParentCategoryId
        : existing.defaultParentCategoryId,
    logChannelId:
      partial.logChannelId !== undefined ? partial.logChannelId : existing.logChannelId,
    defaultStaffRoleIds: partial.defaultStaffRoleIds ?? existing.defaultStaffRoleIds,
    maxTicketsPerUser: partial.maxTicketsPerUser ?? existing.maxTicketsPerUser,
    dmTranscript: partial.dmTranscript ?? existing.dmTranscript,
    dmFeedbackSurvey: partial.dmFeedbackSurvey ?? existing.dmFeedbackSurvey,
    namingFormat: partial.namingFormat ?? existing.namingFormat,
    ticketCounter: partial.ticketCounter ?? existing.ticketCounter,
    panelChannelId:
      partial.panelChannelId !== undefined ? partial.panelChannelId : existing.panelChannelId,
    panelMessageId:
      partial.panelMessageId !== undefined ? partial.panelMessageId : existing.panelMessageId,
    updatedAt: new Date()
  };

  await db
    .insert(ticketSettings)
    .values(updatedData)
    .onConflictDoUpdate({
      target: ticketSettings.guildId,
      set: updatedData
    });

  const fresh = (await db.query.ticketSettings.findFirst({
    where: eq(ticketSettings.guildId, guildId)
  }))!;

  settingsCache.set(guildId, fresh);
  return fresh;
}

// ==========================================
// 2. Categories CRUD
// ==========================================

export async function getTicketCategories(guildId: string): Promise<TicketCategory[]> {
  const cached = categoriesCache.get(guildId);
  if (cached) return cached;

  const rows = await db.query.ticketCategories.findMany({
    where: eq(ticketCategories.guildId, guildId),
    orderBy: [ticketCategories.orderIndex]
  });

  categoriesCache.set(guildId, rows);
  return rows;
}

export async function getTicketCategory(
  guildId: string,
  categoryId: string
): Promise<TicketCategory | null> {
  const list = await getTicketCategories(guildId);
  return list.find((c) => c.id === categoryId) ?? null;
}

export async function saveTicketCategory(
  guildId: string,
  category: InsertTicketCategory
): Promise<TicketCategory> {
  await db
    .insert(ticketCategories)
    .values(category)
    .onConflictDoUpdate({
      target: ticketCategories.id,
      set: category
    });

  categoriesCache.delete(guildId);
  const rows = await getTicketCategories(guildId);
  return rows.find((c) => c.id === category.id)!;
}

export async function deleteTicketCategory(
  guildId: string,
  categoryId: string
): Promise<boolean> {
  const existing = await getTicketCategory(guildId, categoryId);
  if (!existing) return false;

  await db
    .delete(ticketCategories)
    .where(and(eq(ticketCategories.guildId, guildId), eq(ticketCategories.id, categoryId)));

  categoriesCache.delete(guildId);
  return true;
}

export async function ensureDefaultTicketCategories(guildId: string): Promise<TicketCategory[]> {
  const existing = await getTicketCategories(guildId);
  if (existing.length > 0) return existing;

  const defaults: InsertTicketCategory[] = [
    {
      id: `${guildId}-genel`,
      guildId,
      name: "Genel Destek",
      description: "Sorularınız ve genel yardım talepleriniz için",
      emojiJson: null,
      staffRoleIds: [],
      parentCategoryId: null,
      modalPrompt: null,
      namingFormat: "genel-{number}",
      orderIndex: 0
    },
    {
      id: `${guildId}-sikayet`,
      guildId,
      name: "Şikayet & Bildirim",
      description: "Kural ihlalleri veya üye şikayetleri",
      emojiJson: null,
      staffRoleIds: [],
      parentCategoryId: null,
      modalPrompt: null,
      namingFormat: "sikayet-{number}",
      orderIndex: 1
    },
    {
      id: `${guildId}-yetkili`,
      guildId,
      name: "Yetkili Başvurusu",
      description: "Yetkili ekibimize katılmak için başvuru",
      emojiJson: null,
      staffRoleIds: [],
      parentCategoryId: null,
      modalPrompt: null,
      namingFormat: "yetkili-{number}",
      orderIndex: 2
    },
    {
      id: `${guildId}-vip`,
      guildId,
      name: "Satın Alım / VIP",
      description: "Özel üyelik ve destek işlemleri",
      emojiJson: null,
      staffRoleIds: [],
      parentCategoryId: null,
      modalPrompt: null,
      namingFormat: "vip-{number}",
      orderIndex: 3
    }
  ];

  for (const cat of defaults) {
    await db.insert(ticketCategories).values(cat).onConflictDoNothing();
  }

  categoriesCache.delete(guildId);
  return getTicketCategories(guildId);
}

// ==========================================
// 3. Blacklist CRUD
// ==========================================

export async function isUserBlacklisted(guildId: string, userId: string): Promise<boolean> {
  const row = await db.query.ticketBlacklists.findFirst({
    where: and(eq(ticketBlacklists.guildId, guildId), eq(ticketBlacklists.userId, userId))
  });
  return Boolean(row);
}

export async function getBlacklistedUsers(guildId: string): Promise<TicketBlacklist[]> {
  return db.query.ticketBlacklists.findMany({
    where: eq(ticketBlacklists.guildId, guildId),
    orderBy: [desc(ticketBlacklists.createdAt)]
  });
}

export async function addTicketBlacklist(
  guildId: string,
  userId: string,
  addedByUserId: string,
  reason?: string
): Promise<TicketBlacklist> {
  const row: InsertTicketBlacklist = {
    id: randomUUID(),
    guildId,
    userId,
    reason: reason || "Belirtilmedi",
    addedByUserId,
    createdAt: new Date()
  };

  await db.insert(ticketBlacklists).values(row).onConflictDoNothing();
  return (await db.query.ticketBlacklists.findFirst({
    where: and(eq(ticketBlacklists.guildId, guildId), eq(ticketBlacklists.userId, userId))
  }))!;
}

export async function removeTicketBlacklist(guildId: string, userId: string): Promise<boolean> {
  const isBlacklisted = await isUserBlacklisted(guildId, userId);
  if (!isBlacklisted) return false;

  await db
    .delete(ticketBlacklists)
    .where(and(eq(ticketBlacklists.guildId, guildId), eq(ticketBlacklists.userId, userId)));
  return true;
}

// ==========================================
// 4. Ticket Lifecycle & In-Ticket Operations
// ==========================================

export async function getUserActiveTickets(guildId: string, userId: string): Promise<Ticket[]> {
  return db.query.tickets.findMany({
    where: and(
      eq(tickets.guildId, guildId),
      eq(tickets.userId, userId),
      sql`${tickets.status} IN ('open', 'locked')`
    )
  });
}

export async function getTicketByChannel(channelId: string): Promise<Ticket | null> {
  const row = await db.query.tickets.findFirst({
    where: eq(tickets.channelId, channelId)
  });
  return row ?? null;
}

export async function getTicketById(ticketId: string): Promise<Ticket | null> {
  const row = await db.query.tickets.findFirst({
    where: eq(tickets.id, ticketId)
  });
  return row ?? null;
}

export async function createTicketChannel(
  guild: Guild,
  client: LexnayClient,
  user: User,
  categoryId: string,
  modalAnswers?: Record<string, string>
): Promise<{ ticket: Ticket; channel: TextChannel }> {
  const lockKey = `${guild.id}:${user.id}`;
  if (ticketCreationLocks.has(lockKey)) {
    throw new Error("Şu anda bir bilet açma işleminiz devam ediyor. Lütfen bekleyin.");
  }

  ticketCreationLocks.add(lockKey);
  try {
    const settings = await getTicketSettings(guild.id);
    if (!settings.enabled) {
      throw new Error("Destek sistemi şu anda devre dışıdır.");
    }

    const blacklisted = await isUserBlacklisted(guild.id, user.id);
    if (blacklisted) {
      throw new Error("Destek sistemine erişiminiz yöneticiler tarafından engellenmiştir.");
    }

    const activeTickets = await getUserActiveTickets(guild.id, user.id);
    if (activeTickets.length >= settings.maxTicketsPerUser) {
      throw new Error(
        `Aynı anda en fazla ${settings.maxTicketsPerUser} adet açık biletiniz olabilir. Lütfen mevcut biletinizi kapatınız.`
      );
    }

    if (guild.channels.cache.size >= 500) {
      throw new Error("Sunucunun maksimum kanal limitine (500) ulaşıldığı için yeni bilet açılamadı.");
    }

    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
      throw new Error("Botun kanalları yönetme izni (Manage Channels) bulunmuyor.");
    }

    const category = await getTicketCategory(guild.id, categoryId);
    const targetParentId = category?.parentCategoryId || settings.defaultParentCategoryId || undefined;

    // Auto-failover check: Discord category 50 channels limit
    let safeParentId: string | undefined = undefined;
    if (targetParentId) {
      let parentChannel = guild.channels.cache.get(targetParentId);
      if (!parentChannel) {
        parentChannel = (await guild.channels.fetch(targetParentId).catch(() => null)) as any;
      }
      if (parentChannel && parentChannel.type === ChannelType.GuildCategory) {
        const childCount = guild.channels.cache.filter((c) => c.parentId === targetParentId).size;
        if (childCount < 50) {
          safeParentId = targetParentId;
        } else {
          logger.warn(`[Ticket] Kategori ${targetParentId} 50 kanal limitine ulaştı. Bilet kategorisiz açılıyor.`);
        }
      }
    }

    // Naming & numbering
    const newTicketNumber = settings.ticketCounter + 1;
    await saveTicketSettings(guild.id, { ticketCounter: newTicketNumber });

    const namingFormat = category?.namingFormat || settings.namingFormat || "talep-{number}";
    const channelName = namingFormat
      .replace("{number}", newTicketNumber.toString().padStart(4, "0"))
      .replace("{username}", user.username.toLowerCase().replace(/[^a-z0-9_-]/g, ""))
      .replace("{category}", (category?.name || "destek").toLowerCase().replace(/[^a-z0-9_-]/g, ""))
      .slice(0, 32);

    // Permission Overwrites
    const staffRoleIds = new Set<string>([
      ...settings.defaultStaffRoleIds,
      ...(category?.staffRoleIds ?? [])
    ]);

    const permissionOverwrites = [
      {
        id: guild.roles.everyone.id,
        deny: [PermissionFlagsBits.ViewChannel]
      },
      {
        id: user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks
        ]
      },
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks
        ]
      },
      ...Array.from(staffRoleIds).map((roleId) => ({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages
        ]
      }))
    ];

    const channel = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildText,
      parent: safeParentId ?? null,
      permissionOverwrites,
      reason: `Destek Talebi #${newTicketNumber} (${user.tag})`
    });

    const ticketId = randomUUID();
    const newTicketData = {
      id: ticketId,
      guildId: guild.id,
      channelId: channel.id,
      userId: user.id,
      categoryId,
      ticketNumber: newTicketNumber,
      status: "open" as TicketStatus,
      priority: "normal" as TicketPriority,
      claimedByUserId: null,
      closedByUserId: null,
      closedReason: null,
      modalAnswersJson: modalAnswers ? JSON.stringify(modalAnswers) : null,
      transcriptFileName: null,
      claimedAt: null,
      firstResponseAt: null,
      createdAt: new Date(),
      closedAt: null
    };

    await db.insert(tickets).values(newTicketData);

    // Welcome Card
    const welcomePayload = buildTicketWelcomeCard(
      newTicketData,
      category,
      user,
      client,
      null,
      modalAnswers
    );

    await channel.send(welcomePayload as any);

    // Staff Ping Notification
    const staffPings = Array.from(staffRoleIds)
      .map((rId) => `<@&${rId}>`)
      .join(" ");

    const pingContent = staffPings
      ? `📢 ${staffPings} — Yeni destek talebi oluşturuldu!`
      : `📢 Yeni destek talebi oluşturuldu!`;

    const alertMsg = await channel.send({ content: pingContent });
    // Delete notification ping after 6 seconds to keep channel clean
    if (typeof alertMsg?.delete === "function") {
      setTimeout(() => alertMsg.delete().catch(() => null), 6000);
    }

    return { ticket: newTicketData, channel };
  } finally {
    ticketCreationLocks.delete(lockKey);
  }
}

export async function claimTicket(
  ticketId: string,
  staffUser: User,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  const ticket = await getTicketById(ticketId);
  if (!ticket) return { success: false, message: "Bilet veritabanında bulunamadı." };
  if (ticket.status === "closed") return { success: false, message: "Bu bilet zaten kapatılmış." };
  if (ticket.claimedByUserId) {
    return {
      success: false,
      message: `Bu bilet zaten <@${ticket.claimedByUserId}> tarafından üstlenilmiş.`
    };
  }

  const [claimed] = await db
    .update(tickets)
    .set({ claimedByUserId: staffUser.id, claimedAt: new Date() })
    .where(and(eq(tickets.id, ticketId), isNull(tickets.claimedByUserId), ne(tickets.status, "closed")))
    .returning({ id: tickets.id });
  if (!claimed) return { success: false, message: "Bilet başka bir yetkili tarafından üstlenildi veya kapatıldı." };

  await channel.send({
    content: `${emojiMention(emojiler.common.approve)} Bu talep <@${staffUser.id}> tarafından incelenmek üzere üstlenildi.`
  });

  return { success: true, message: `Bilet başarıyla üstlenildi.` };
}

export async function unclaimTicket(
  ticketId: string,
  staffUser: User,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  const ticket = await getTicketById(ticketId);
  if (!ticket) return { success: false, message: "Bilet veritabanında bulunamadı." };
  if (ticket.claimedByUserId !== staffUser.id) {
    return { success: false, message: "Bu bilet sizin üzerinize zimmetli değil." };
  }

  await db
    .update(tickets)
    .set({ claimedByUserId: null, claimedAt: null })
    .where(eq(tickets.id, ticketId));

  await channel.send({
    content: `${emojiMention(emojiler.common.warning)} Bu biletin üstlenilmesi <@${staffUser.id}> tarafından bırakıldı. Yeniden boşta.`
  });

  return { success: true, message: "Üstlenme başarıyla kaldırıldı." };
}

export async function lockTicket(
  ticketId: string,
  actorUser: User,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  const ticket = await getTicketById(ticketId);
  if (!ticket) return { success: false, message: "Bilet veritabanında bulunamadı." };

  await channel.permissionOverwrites.edit(ticket.userId, {
    SendMessages: false
  });

  await db.update(tickets).set({ status: "locked" }).where(eq(tickets.id, ticketId));

  await channel.send({
    content: `${emojiMention(emojiler.common.warning)} **Bilet Kilitlendi:** Yetkili ekibi inceleme yaparken kullanıcının mesaj gönderme izni geçici olarak donduruldu.`
  });

  return { success: true, message: "Bilet kilitlendi." };
}

export async function unlockTicket(
  ticketId: string,
  actorUser: User,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  const ticket = await getTicketById(ticketId);
  if (!ticket) return { success: false, message: "Bilet veritabanında bulunamadı." };

  await channel.permissionOverwrites.edit(ticket.userId, {
    SendMessages: true
  });

  await db.update(tickets).set({ status: "open" }).where(eq(tickets.id, ticketId));

  await channel.send({
    content: `${emojiMention(emojiler.common.active)} **Bilet Kilidi Açıldı:** Kullanıcı yeniden mesaj gönderebilir.`
  });

  return { success: true, message: "Bilet kilidi açıldı." };
}

export async function transferTicket(
  ticketId: string,
  newCategoryId: string,
  actorUser: User,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  const ticket = await getTicketById(ticketId);
  if (!ticket) return { success: false, message: "Bilet veritabanında bulunamadı." };

  const newCat = await getTicketCategory(channel.guild.id, newCategoryId);
  if (!newCat) return { success: false, message: "Hedef departman bulunamadı." };

  await db
    .update(tickets)
    .set({ categoryId: newCategoryId })
    .where(eq(tickets.id, ticketId));

  // If new category has a custom parent category, try moving channel
  if (newCat.parentCategoryId && channel.parentId !== newCat.parentCategoryId) {
    await channel.setParent(newCat.parentCategoryId, { lockPermissions: false }).catch(() => null);
  }

  // Adjust staff role permissions
  if (newCat.staffRoleIds && newCat.staffRoleIds.length > 0) {
    for (const roleId of newCat.staffRoleIds) {
      await channel.permissionOverwrites.edit(roleId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        AttachFiles: true,
        EmbedLinks: true
      }).catch(() => null);
    }
  }

  await channel.send({
    content: `${emojiMention(emojiler.common.refresh)} **Departman Değiştirildi:** Bu talep <@${actorUser.id}> tarafından **${newCat.name}** departmanına transfer edildi.`
  });

  return { success: true, message: `Bilet ${newCat.name} kategorisine transfer edildi.` };
}

export async function setTicketPriority(
  ticketId: string,
  priority: TicketPriority,
  actorUser: User,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  const ticket = await getTicketById(ticketId);
  if (!ticket) return { success: false, message: "Bilet bulunamadı." };

  await db.update(tickets).set({ priority }).where(eq(tickets.id, ticketId));

  const priorityLabels: Record<TicketPriority, string> = {
    urgent: "🚨 ACİL",
    high: "🔴 Yüksek",
    normal: "🟡 Normal",
    low: "🟢 Düşük"
  };

  await channel.send({
    content: `${emojiMention(emojiler.protection.system)} Öncelik seviyesi <@${actorUser.id}> tarafından **${priorityLabels[priority]}** olarak güncellendi.`
  });

  return { success: true, message: `Öncelik ${priority} olarak güncellendi.` };
}

export async function addMemberToTicket(
  ticketId: string,
  targetMember: GuildMember,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  await channel.permissionOverwrites.edit(targetMember.id, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    AttachFiles: true,
    EmbedLinks: true
  });

  await channel.send({
    content: `${emojiMention(emojiler.common.approve)} <@${targetMember.id}> bilet kanalına dahil edildi.`
  });

  return { success: true, message: `${targetMember.user.tag} başarıyla eklendi.` };
}

export async function removeMemberFromTicket(
  ticketId: string,
  targetMember: GuildMember,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  await channel.permissionOverwrites.delete(targetMember.id).catch(() => null);

  await channel.send({
    content: `${emojiMention(emojiler.common.warning)} <@${targetMember.id}> bilet kanalından çıkarıldı.`
  });

  return { success: true, message: `${targetMember.user.tag} kanaldan çıkarıldı.` };
}

export async function closeTicket(
  ticketId: string,
  closedByUser: User,
  channel: TextChannel,
  client: LexnayClient,
  reason?: string
): Promise<{ success: boolean; message: string }> {
  if (closingTickets.has(channel.id)) {
    return { success: false, message: "Bu bilet zaten şu anda kapatılıyor." };
  }

  closingTickets.add(channel.id);

  try {
    const ticket = await getTicketById(ticketId);
    if (!ticket) return { success: false, message: "Bilet veritabanında bulunamadı." };
    if (ticket.status === "closed") return { success: false, message: "Bu bilet zaten kapatılmış." };

    const settings = await getTicketSettings(channel.guild.id);
    const category = await getTicketCategory(channel.guild.id, ticket.categoryId);

    // 1. Revoke channel access for the ticket owner
    await channel.permissionOverwrites.edit(ticket.userId, {
      ViewChannel: false,
      SendMessages: false
    }).catch(() => null);

    // Revoke view access for any other individual members added to the ticket
    if (channel.permissionOverwrites?.cache) {
      const botId = client.user?.id;
      for (const [overwriteId, overwrite] of channel.permissionOverwrites.cache) {
        if (overwrite.type === 1 /* Member */ && overwriteId !== botId && overwriteId !== ticket.userId) {
          await channel.permissionOverwrites.edit(overwriteId, {
            ViewChannel: false,
            SendMessages: false
          }).catch(() => null);
        }
      }
    }

    // 2. Rename channel to closed indicator (e.g. kapalı-0001)
    const closedChannelName = `kapalı-${ticket.ticketNumber.toString().padStart(4, "0")}`;
    if (typeof channel.setName === "function") {
      await channel.setName(closedChannelName).catch(() => null);
    }

    // 3. Fetch messages up to 1000
    const messages = await fetchTicketMessages(channel, 1000);

    // 4. Build Transcript Attachments
    const { htmlFile, txtFile } = buildTranscriptAttachments({
      guild: channel.guild,
      channel,
      ticket,
      category,
      messages,
      closedBy: closedByUser,
      closedReason: reason ?? null
    });

    const ticketNumStr = `#${ticket.ticketNumber.toString().padStart(4, "0")}`;

    // 5. Send log to logChannelId
    if (settings.logChannelId) {
      const logChannel = channel.guild.channels.cache.get(settings.logChannelId) as TextChannel | undefined;
      if (logChannel && logChannel.isTextBased()) {
        const logEmbed = new EmbedBuilder()
          .setTitle(`${emojiMention(emojiler.common.list)} Bilet Kapatıldı: ${ticketNumStr}`)
          .setColor(0x00a8fc)
          .addFields(
            { name: "Talep Sahibi", value: `<@${ticket.userId}> (${ticket.userId})`, inline: true },
            { name: "Kapatan", value: `<@${closedByUser.id}>`, inline: true },
            { name: "Kategori", value: category?.name ?? ticket.categoryId, inline: true },
            { name: "Kapatma Sebebi", value: reason || "Belirtilmedi", inline: false },
            { name: "Toplam Mesaj", value: `${messages.length} mesaj`, inline: true }
          )
          .setTimestamp();

        await logChannel.send({
          embeds: [logEmbed],
          files: [htmlFile, txtFile]
        }).catch((err) => logger.warn(`[Ticket] Log kanalına transcript gönderilemedi: ${err}`));
      }
    }

    // 6. Send DM to ticket creator (safely formatted for DMs - NO TYPE 17 CONTAINERS)
    if (settings.dmTranscript && client.users?.fetch) {
      const creator = await client.users.fetch(ticket.userId).catch(() => null);
      if (creator) {
        const dmFiles = [htmlFile, txtFile];
        const dmPayload = buildFeedbackSurveyDMPayload(
          ticket,
          channel.guild.name,
          closedByUser,
          reason,
          settings.dmFeedbackSurvey,
          dmFiles
        );

        await creator.send(dmPayload as any).catch(async (err: any) => {
          if (err?.code === 50007) {
            logger.info(
              `[Ticket] Kullanıcı DM'si kapalı olduğu için transcript DM ile iletilemedi (Discord 50007): ${ticket.userId}`
            );
          } else {
            logger.warn(
              `[Ticket] Kullanıcıya DM iletilemedi (${err?.code ?? err?.message ?? err}): ${ticket.userId}`
            );
            // Fallback: try sending simple text notice if files or payload was rejected
            const fallbackEmbed = new EmbedBuilder()
              .setTitle(`${emojiMention(emojiler.protection.system)} Destek Talebiniz Kapatıldı (${ticketNumStr})`)
              .setDescription(
                `**${channel.guild.name}** sunucusundaki destek talebiniz sonlandırıldı.\nKapatan: <@${closedByUser.id}>\nSebep: ${reason || "Belirtilmedi"}`
              )
              .setColor(0x00a8fc);
            await creator.send({ embeds: [fallbackEmbed] }).catch(() => null);
          }
        });
      }
    }

    // 7. Update database
    const fileName = `transcript-talep-${ticket.ticketNumber.toString().padStart(4, "0")}.html`;
    await db
      .update(tickets)
      .set({
        status: "closed",
        closedByUserId: closedByUser.id,
        closedReason: reason || "Belirtilmedi",
        transcriptFileName: fileName,
        closedAt: new Date()
      })
      .where(eq(tickets.id, ticketId));

    // 8. Post Closed Ticket Control Card for staff in channel
    const closedCard = buildTicketClosedControlCard(
      ticket,
      closedByUser,
      reason,
      messages.length
    );
    await channel.send(closedCard as any);

    return {
      success: true,
      message: "Bilet başarıyla kapatıldı, kullanıcının erişimi kaldırıldı ve yetkili kontrol paneli açıldı."
    };
  } finally {
    closingTickets.delete(channel.id);
  }
}

export async function reopenTicket(
  ticketId: string,
  actorUser: User,
  channel: TextChannel
): Promise<{ success: boolean; message: string }> {
  const ticket = await getTicketById(ticketId);
  if (!ticket) {
    return { success: false, message: "Bilet veritabanında bulunamadı." };
  }
  if (ticket.status === "open") {
    return { success: false, message: "Bu bilet zaten açık durumda." };
  }

  // Restore user permissions
  await channel.permissionOverwrites.edit(ticket.userId, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    AttachFiles: true,
    EmbedLinks: true
  }).catch(() => null);

  // Restore channel name
  const category = await getTicketCategory(channel.guild.id, ticket.categoryId);
  const settings = await getTicketSettings(channel.guild.id);
  const namingFormat = category?.namingFormat || settings.namingFormat || "talep-{number}";
  const activeName = namingFormat
    .replace("{number}", ticket.ticketNumber.toString().padStart(4, "0"))
    .replace("{category}", (category?.name || "destek").toLowerCase().replace(/[^a-z0-9_-]/g, ""))
    .slice(0, 32);

  if (typeof channel.setName === "function") {
    await channel.setName(activeName).catch(() => null);
  }

  // Update DB
  await db
    .update(tickets)
    .set({
      status: "open",
      closedByUserId: null,
      closedReason: null,
      closedAt: null
    })
    .where(eq(tickets.id, ticketId));

  await channel.send({
    content: `${emojiMention(emojiler.common.approve)} Bu destek talebi <@${actorUser.id}> tarafından **yeniden açıldı**. Talep sahibinin (<@${ticket.userId}>) kanal erişimi geri yüklendi.`
  });

  return { success: true, message: "Bilet başarıyla yeniden açıldı." };
}

export async function deleteTicketChannel(
  ticketId: string,
  actorUser: User,
  channel: TextChannel,
  client?: LexnayClient
): Promise<{ success: boolean; message: string }> {
  if (closingTickets.has(channel.id)) {
    return { success: false, message: "Bu kanal şu anda zaten siliniyor." };
  }

  closingTickets.add(channel.id);

  try {
    const ticket = await getTicketById(ticketId);
    const settings = await getTicketSettings(channel.guild.id);
    const category = ticket ? await getTicketCategory(channel.guild.id, ticket.categoryId) : null;

    // Fetch messages to produce final archive
    const messages = await fetchTicketMessages(channel, 1000);

    // If log channel is configured, ensure final transcript is saved
    if (settings.logChannelId && ticket) {
      const logChannel = channel.guild.channels.cache.get(settings.logChannelId) as TextChannel | undefined;
      if (logChannel && logChannel.isTextBased()) {
        const { htmlFile, txtFile } = buildTranscriptAttachments({
          guild: channel.guild,
          channel,
          ticket,
          category,
          messages,
          closedBy: actorUser,
          closedReason: "Kanal Kalıcı Olarak Silindi"
        });

        const logEmbed = new EmbedBuilder()
          .setTitle(`${emojiMention(emojiler.common.reject)} Bilet Silindi: #${ticket.ticketNumber.toString().padStart(4, "0")}`)
          .setColor(0xed4245)
          .addFields(
            { name: "Talep Sahibi", value: `<@${ticket.userId}> (${ticket.userId})`, inline: true },
            { name: "Silen Yetkili", value: `<@${actorUser.id}>`, inline: true },
            { name: "Kategori", value: category?.name ?? ticket.categoryId, inline: true },
            { name: "Toplam Mesaj", value: `${messages.length} mesaj`, inline: true }
          )
          .setTimestamp();

        await logChannel.send({
          embeds: [logEmbed],
          files: [htmlFile, txtFile]
        }).catch(() => null);
      }
    }

    await channel.send({
      content: `${emojiMention(emojiler.common.warning)} **Bilet kanalı kalıcı olarak siliniyor.**\nSon konuşma dökümü loglandı. Kanal 5 saniye içerisinde silinecektir...`
    });

    setTimeout(async () => {
      try {
        if (typeof channel.delete === "function") {
          await channel.delete(`Destek Talebi #${ticket?.ticketNumber ?? ""} yetkili tarafından silindi.`);
        }
      } catch {
        // Channel may have been deleted manually
      } finally {
        closingTickets.delete(channel.id);
      }
    }, 5000);

    return { success: true, message: "Bilet kanalı 5 saniye içinde silinecektir." };
  } catch (err: any) {
    closingTickets.delete(channel.id);
    throw err;
  }
}

// ==========================================
// 5. Feedbacks & Statistics
// ==========================================

export async function recordTicketFeedback(
  guildId: string,
  ticketId: string,
  userId: string,
  rating: number,
  clientOrComment?: LexnayClient | string,
  maybeComment?: string
): Promise<TicketFeedback> {
  const ticket = await getTicketById(ticketId);
  const client = typeof clientOrComment === "object" && clientOrComment !== null ? clientOrComment : undefined;
  const comment = typeof clientOrComment === "string" ? clientOrComment : maybeComment;

  const staffId = ticket?.claimedByUserId || ticket?.closedByUserId || null;
  const row: TicketFeedback = {
    id: randomUUID(),
    guildId,
    ticketId,
    userId,
    staffId,
    rating: Math.max(1, Math.min(5, rating)),
    comment: comment || null,
    createdAt: new Date()
  };

  await db.insert(ticketFeedbacks).values(row);

  // Dispatch live rating notification to logChannelId
  if (client) {
    try {
      const settings = await getTicketSettings(guildId);
      if (settings.logChannelId) {
        const guild =
          client.guilds.cache.get(guildId) ??
          (await client.guilds.fetch(guildId).catch(() => null));

        if (guild) {
          const logChannel =
            guild.channels.cache.get(settings.logChannelId) ??
            (await guild.channels.fetch(settings.logChannelId).catch(() => null));

          if (logChannel && logChannel.isTextBased()) {
            const category = ticket ? await getTicketCategory(guildId, ticket.categoryId) : null;
            const starsText = "⭐".repeat(row.rating) + "☆".repeat(5 - row.rating);
            const ticketNumStr = ticket ? `#${ticket.ticketNumber.toString().padStart(4, "0")}` : "";

            const embedColor =
              row.rating >= 4 ? 0x57f287 : row.rating === 3 ? 0xfee75c : 0xed4245;

            const embed = new EmbedBuilder()
              .setTitle(`${emojiMention(emojiler.protection.system)} Yeni Destek Değerlendirmesi: ${ticketNumStr}`)
              .setDescription(`Bir kullanıcı kapatılan destek talebi için yetkili ekibini puanladı.`)
              .setColor(embedColor)
              .addFields(
                { name: "Verilen Puan", value: `${starsText} (${row.rating}/5)`, inline: true },
                { name: "Değerlendiren Üye", value: `<@${userId}> (\`${userId}\`)`, inline: true },
                {
                  name: "İlgilenen Yetkili",
                  value: staffId ? `<@${staffId}> (\`${staffId}\`)` : "Belirtilmedi",
                  inline: true
                },
                { name: "Departman", value: category?.name ?? (ticket?.categoryId || "Genel"), inline: true },
                { name: "Zaman", value: `<t:${Math.floor(Date.now() / 1000)}:R>`, inline: true }
              )
              .setFooter({ text: "Lexnay Destek Sistemi • Canlı Memnuniyet Logu" })
              .setTimestamp();

            await (logChannel as TextChannel).send({ embeds: [embed] }).catch(() => null);
          }
        }
      }
    } catch {
      // Non-blocking log delivery
    }
  }

  return row;
}

export async function getStaffFeedbackStats(
  guildId: string,
  staffId: string
): Promise<{
  staffId: string;
  totalTickets: number;
  feedbacksCount: number;
  avgRating: number;
  starBreakdown: Record<1 | 2 | 3 | 4 | 5, number>;
  feedbacks: TicketFeedback[];
}> {
  const staffTickets = await db.query.tickets.findMany({
    where: and(
      eq(tickets.guildId, guildId),
      sql`(${tickets.claimedByUserId} = ${staffId} OR ${tickets.closedByUserId} = ${staffId})`
    )
  });

  const feedbacks = await db.query.ticketFeedbacks.findMany({
    where: and(eq(ticketFeedbacks.guildId, guildId), eq(ticketFeedbacks.staffId, staffId)),
    orderBy: [desc(ticketFeedbacks.createdAt)]
  });

  const starBreakdown: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalStars = 0;
  for (const f of feedbacks) {
    if (f.rating >= 1 && f.rating <= 5) {
      starBreakdown[f.rating as 1 | 2 | 3 | 4 | 5] += 1;
      totalStars += f.rating;
    }
  }

  const avgRating =
    feedbacks.length > 0 ? Number((totalStars / feedbacks.length).toFixed(1)) : 5.0;

  return {
    staffId,
    totalTickets: staffTickets.length,
    feedbacksCount: feedbacks.length,
    avgRating,
    starBreakdown,
    feedbacks
  };
}

export async function getTicketStats(guildId: string): Promise<{
  totalCount: number;
  openCount: number;
  closedCount: number;
  avgRating: number;
  feedbacksCount: number;
  staffLeaderboard: Array<{ staffId: string; avgRating: number; count: number }>;
  recentFeedbacks: TicketFeedback[];
}> {
  const allTickets = await db.query.tickets.findMany({
    where: eq(tickets.guildId, guildId)
  });

  const totalCount = allTickets.length;
  const openCount = allTickets.filter((t) => t.status === "open" || t.status === "locked").length;
  const closedCount = allTickets.filter((t) => t.status === "closed").length;

  const feedbacks = await db.query.ticketFeedbacks.findMany({
    where: eq(ticketFeedbacks.guildId, guildId),
    orderBy: [desc(ticketFeedbacks.createdAt)]
  });

  const avgRating =
    feedbacks.length > 0
      ? Number((feedbacks.reduce((acc, f) => acc + f.rating, 0) / feedbacks.length).toFixed(1))
      : 5.0;

  const staffMap = new Map<string, { totalStars: number; count: number }>();
  for (const f of feedbacks) {
    if (!f.staffId) continue;
    const existing = staffMap.get(f.staffId) ?? { totalStars: 0, count: 0 };
    existing.totalStars += f.rating;
    existing.count += 1;
    staffMap.set(f.staffId, existing);
  }

  const staffLeaderboard = Array.from(staffMap.entries())
    .map(([staffId, data]) => ({
      staffId,
      avgRating: Number((data.totalStars / data.count).toFixed(1)),
      count: data.count
    }))
    .sort((a, b) => b.avgRating - a.avgRating || b.count - a.count);

  const recentFeedbacks = feedbacks.slice(0, 5);

  return {
    totalCount,
    openCount,
    closedCount,
    avgRating,
    feedbacksCount: feedbacks.length,
    staffLeaderboard,
    recentFeedbacks
  };
}
