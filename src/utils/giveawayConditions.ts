import { getLevelProfile } from "./levelService.js";
import { sql } from "drizzle-orm";
import { and, eq } from "drizzle-orm";
import type { Guild, GuildMember, Presence } from "discord.js";
import { db, persistDatabase } from "../database/index.js";
import {
  giveawayConditionStats,
  giveaways
} from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { logger } from "./logger.js";

type Giveaway = typeof giveaways.$inferSelect;

export interface GiveawayRequirements {
  tag?: string;
  invites?: number;
  messages?: number;
  messageChannelId?: string;
  roleIds?: string[];
  boost?: boolean;
  statusText?: string;
  level?: number;
  voiceSeconds?: number;
  voiceChannelId?: string;
  minEntries?: number;
}

export interface RequirementCheckResult {
  passed: boolean;
  missing: string[];
}

const voiceSessions = new Map<string, string>();
const inviteSnapshots = new Map<string, Map<string, number>>();

export function parseRequirements(value: unknown): GiveawayRequirements {
  if (!value || typeof value !== "object") {
    return {};
  }

  const source = value as Record<string, unknown>;
  const requirements: GiveawayRequirements = {};
  const tag = stringValue(source.tag);
  const invites = positiveNumber(source.invites);
  const messages = positiveNumber(source.messages);
  const messageChannelId = stringValue(source.messageChannelId);
  const roleIds = Array.isArray(source.roleIds)
    ? source.roleIds.filter((roleId): roleId is string => typeof roleId === "string")
    : [];
  const statusText = stringValue(source.statusText);
  const level = positiveNumber(source.level);
  const voiceSeconds = positiveNumber(source.voiceSeconds);
  const voiceChannelId = stringValue(source.voiceChannelId);
  const minEntries = positiveNumber(source.minEntries);

  if (tag) requirements.tag = tag;
  if (invites) requirements.invites = invites;
  if (messages) requirements.messages = messages;
  if (messageChannelId) requirements.messageChannelId = messageChannelId;
  if (roleIds.length > 0) requirements.roleIds = roleIds;
  if (source.boost === true) requirements.boost = true;
  if (statusText) requirements.statusText = statusText;
  if (level) requirements.level = level;
  if (voiceSeconds) requirements.voiceSeconds = voiceSeconds;
  if (voiceChannelId) requirements.voiceChannelId = voiceChannelId;
  if (minEntries) requirements.minEntries = minEntries;

  return requirements;
}

export function formatRequirements(value: unknown): string {
  const requirements = parseRequirements(value);
  const lines = [
    requirements.tag ? "Guild Tag: **Zorunlu**" : "",
    requirements.invites ? `Davet: **${requirements.invites}**` : "",
    requirements.messages
      ? `Mesaj: **${requirements.messages}**${requirements.messageChannelId ? ` | Kanal: <#${requirements.messageChannelId}>` : ""}`
      : "",
    requirements.roleIds?.length ? `Rol: ${requirements.roleIds.map((id) => `<@&${id}>`).join(", ")}` : "",
    requirements.boost ? "Boost: **Zorunlu**" : "",
    requirements.statusText ? `Durum: \`${requirements.statusText}\`` : "",
    requirements.level ? `Seviye: **${requirements.level}**` : "",
    requirements.voiceSeconds
      ? `Ses: **${formatDuration(requirements.voiceSeconds)}**${requirements.voiceChannelId ? ` | Kanal: <#${requirements.voiceChannelId}>` : ""}`
      : "",
    requirements.minEntries ? `Minimum Katılımcı: **${requirements.minEntries}**` : ""
  ].filter(Boolean);

  return lines.length > 0 ? lines.join("\n") : "Şartsız";
}

export function setRequirement(
  currentValue: unknown,
  key: keyof GiveawayRequirements,
  value: string
): GiveawayRequirements {
  const next = parseRequirements(currentValue);
  const trimmed = value.trim();

  if (!trimmed || trimmed === "0" || trimmed.toLocaleLowerCase("tr-TR") === "kapalı") {
    delete next[key];
    return next;
  }

  if (key === "tag" || key === "statusText") {
    next[key] = trimmed;
    return next;
  }

  if (key === "roleIds") {
    next.roleIds = trimmed
      .split(/[,\s]+/)
      .map((part) => part.replace(/[<@&>]/g, ""))
      .filter(Boolean);
    return next;
  }

  if (key === "messages") {
    const parsed = parseNumberWithOptionalChannel(trimmed);
    if (parsed.amount) {
      next.messages = parsed.amount;
    }
    if (parsed.channelId) {
      next.messageChannelId = parsed.channelId;
    } else {
      delete next.messageChannelId;
    }
    return next;
  }

  if (key === "voiceSeconds") {
    const parsed = parseDurationWithOptionalChannel(trimmed);
    if (parsed.seconds) {
      next.voiceSeconds = parsed.seconds;
    }
    if (parsed.channelId) {
      next.voiceChannelId = parsed.channelId;
    } else {
      delete next.voiceChannelId;
    }
    return next;
  }

  if (key === "boost") {
    next.boost = ["evet", "true", "1", "açık", "acik"].includes(
      trimmed.toLocaleLowerCase("tr-TR")
    );
    if (!next.boost) {
      delete next.boost;
    }
    return next;
  }

  const number = Number(trimmed);
  if (Number.isSafeInteger(number) && number > 0) {
    (next as Record<string, number>)[key] = number;
  }

  return next;
}

export async function validateGiveawayRequirements(
  client: LexnayClient,
  giveaway: Giveaway,
  member: GuildMember
): Promise<RequirementCheckResult> {
  const requirements = parseRequirements(giveaway.requirements);
  const [stats] = await db
    .select()
    .from(giveawayConditionStats)
    .where(
      and(
        eq(giveawayConditionStats.giveawayId, giveaway.id),
        eq(giveawayConditionStats.userId, member.id)
      )
    )
    .limit(1);
  const missing: string[] = [];

  if (requirements.tag && !(await memberMatchesGuildTag(member))) {
    missing.push("Guild tag şartı");
  }

  if (requirements.invites && (stats?.invites ?? 0) < requirements.invites) {
    missing.push(`Davet şartı: ${stats?.invites ?? 0}/${requirements.invites}`);
  }

  if (requirements.messages && (stats?.messages ?? 0) < requirements.messages) {
    missing.push(`Mesaj şartı: ${stats?.messages ?? 0}/${requirements.messages}`);
  }

  if (
    requirements.roleIds?.length &&
    !requirements.roleIds.some((roleId) => member.roles.cache.has(roleId))
  ) {
    missing.push(`Rol şartı: ${requirements.roleIds.map((id) => `<@&${id}>`).join(" veya ")}`);
  }

  if (requirements.boost && !member.premiumSince) {
    missing.push("Boost şartı");
  }

  if (requirements.statusText && !presenceMatches(client, member.guild.id, member.id, requirements.statusText)) {
    missing.push(`Durum şartı: \`${requirements.statusText}\``);
  }

  if (requirements.level) {
    const level = giveaway.metadata?.levelSource === "profile"
      ? (await getLevelProfile(giveaway.guildId, member.id)).level : (stats?.level ?? 0);
    if (level < requirements.level) missing.push(`Seviye şartı: ${level}/${requirements.level}`);
  }

  if (requirements.voiceSeconds && (stats?.voiceSeconds ?? 0) < requirements.voiceSeconds) {
    missing.push(
      `Ses aktifliği: ${formatDuration(stats?.voiceSeconds ?? 0)}/${formatDuration(requirements.voiceSeconds)}`
    );
  }

  return {
    passed: missing.length === 0,
    missing
  };
}

export async function incrementMessageConditionStats(
  guildId: string,
  userId: string,
  channelId: string
): Promise<void> {
  const activeGiveaways = await getActiveGiveawaysForGuild(guildId);
  await Promise.all(
    activeGiveaways
      .filter((giveaway) => {
        const requirements = parseRequirements(giveaway.requirements);
        return !requirements.messageChannelId || requirements.messageChannelId === channelId;
      })
      .map((giveaway) =>
        upsertConditionStats(giveaway.id, userId, {
          messages: 1
        })
      )
  );
}

export function startVoiceConditionSession(guildId: string, userId: string, channelId: string): void {
  voiceSessions.set(voiceKey(guildId, userId), JSON.stringify({ channelId, startedAt: Date.now() }));
}

export async function finishVoiceConditionSession(guildId: string, userId: string): Promise<void> {
  const key = voiceKey(guildId, userId);
  const session = voiceSessions.get(key);
  if (!session) {
    return;
  }

  voiceSessions.delete(key);
  const parsedSession = JSON.parse(session) as { channelId: string; startedAt: number };
  const seconds = Math.max(Math.floor((Date.now() - parsedSession.startedAt) / 1000), 1);
  const activeGiveaways = await getActiveGiveawaysForGuild(guildId);
  await Promise.all(
    activeGiveaways
      .filter((giveaway) => {
        const requirements = parseRequirements(giveaway.requirements);
        return !requirements.voiceChannelId || requirements.voiceChannelId === parsedSession.channelId;
      })
      .map((giveaway) =>
        upsertConditionStats(giveaway.id, userId, {
          voiceSeconds: seconds
        })
      )
  );
}

/** Invites are only worth fetching for servers that run an active giveaway with an invite requirement. */
async function needsInviteTracking(guildId: string): Promise<boolean> {
  const active = await getActiveGiveawaysForGuild(guildId);
  return active.some((giveaway) => (parseRequirements(giveaway.requirements).invites ?? 0) > 0);
}

function canReadInvites(guild: Guild): boolean {
  return Boolean(guild.members.me?.permissions.has("ManageGuild"));
}

/** Takes the first snapshot of a server's invites; failures only mean that invites are not counted. */
export async function primeGuildInviteSnapshot(guild: Guild): Promise<void> {
  if (!canReadInvites(guild)) return;
  await refreshInviteSnapshot(guild).catch((error) =>
    logger.warn(`Davet snapshot alınamadı (${guild.id}): ${String(error)}`)
  );
}

export async function primeInviteSnapshots(client: LexnayClient): Promise<void> {
  // One server at a time: a startup burst of invite requests would hit Discord's rate limits.
  for (const guild of client.guilds.cache.values()) {
    try { if (await needsInviteTracking(guild.id)) await primeGuildInviteSnapshot(guild); }
    catch (error) { logger.warn(`Davet snapshot kontrolü başarısız (${guild.id}): ${String(error)}`); }
  }
}

export async function trackInviteConditionStats(guild: Guild): Promise<void> {
  if (!(await needsInviteTracking(guild.id))) {
    inviteSnapshots.delete(guild.id);
    return;
  }
  if (!canReadInvites(guild)) return;
  const before = inviteSnapshots.get(guild.id);
  let after: Awaited<ReturnType<typeof fetchInviteSnapshot>>;
  try { after = await fetchInviteSnapshot(guild); }
  catch (error) { logger.warn(`Davet takibi okunamadı (${guild.id}): ${String(error)}`); return; }
  inviteSnapshots.set(guild.id, after.snapshot);

  if (!before) {
    return;
  }

  const usedInvite = after.invites.find((invite) => {
    const previousUses = before.get(invite.code) ?? 0;
    return (invite.uses ?? 0) > previousUses;
  });

  const inviterId = usedInvite?.inviter?.id;
  if (!inviterId) {
    return;
  }

  const activeGiveaways = await getActiveGiveawaysForGuild(guild.id);
  await Promise.all(
    activeGiveaways.map((giveaway) =>
      upsertConditionStats(giveaway.id, inviterId, {
        invites: 1
      })
    )
  );
}

async function refreshInviteSnapshot(guild: Guild): Promise<void> {
  inviteSnapshots.set(guild.id, (await fetchInviteSnapshot(guild)).snapshot);
}

async function fetchInviteSnapshot(guild: Guild): Promise<{
  snapshot: Map<string, number>;
  invites: Awaited<ReturnType<Guild["invites"]["fetch"]>>;
}> {
  const invites = await guild.invites.fetch();
  return {
    invites,
    snapshot: new Map(invites.map((invite) => [invite.code, invite.uses ?? 0]))
  };
}

async function getActiveGiveawaysForGuild(guildId: string): Promise<Giveaway[]> {
  return db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.guildId, guildId), eq(giveaways.status, "active")));
}

async function upsertConditionStats(
  giveawayId: string,
  userId: string,
  increments: Partial<Pick<typeof giveawayConditionStats.$inferSelect, "messages" | "invites" | "voiceSeconds" | "level">>
): Promise<void> {
  await db
    .insert(giveawayConditionStats)
    .values({
      giveawayId,
      userId,
      messages: increments.messages ?? 0,
      invites: increments.invites ?? 0,
      voiceSeconds: increments.voiceSeconds ?? 0,
      level: increments.level ?? 0,
      updatedAt: new Date()
    })
    .onConflictDoUpdate({
      target: [giveawayConditionStats.giveawayId, giveawayConditionStats.userId],
      set: {
        messages: increments.messages
          ? sql`${giveawayConditionStats.messages} + ${increments.messages}`
          : sql`${giveawayConditionStats.messages}`,
        invites: increments.invites
          ? sql`${giveawayConditionStats.invites} + ${increments.invites}`
          : sql`${giveawayConditionStats.invites}`,
        voiceSeconds: increments.voiceSeconds
          ? sql`${giveawayConditionStats.voiceSeconds} + ${increments.voiceSeconds}`
          : sql`${giveawayConditionStats.voiceSeconds}`,
        level: increments.level
          ? sql`${giveawayConditionStats.level} + ${increments.level}`
          : sql`${giveawayConditionStats.level}`,
        updatedAt: new Date()
      }
    });
  persistDatabase();
}

async function memberMatchesGuildTag(member: GuildMember): Promise<boolean> {
  const user = await member.user.fetch().catch(() => member.user);
  const primaryGuild = user.primaryGuild;
  return Boolean(
    primaryGuild?.identityEnabled &&
    primaryGuild.identityGuildId === member.guild.id &&
    primaryGuild.tag
  );
}

function presenceMatches(
  client: LexnayClient,
  guildId: string,
  userId: string,
  expectedText: string
): boolean {
  const presence = client.guilds.cache.get(guildId)?.presences.cache.get(userId) as Presence | undefined;
  const normalized = expectedText.toLocaleLowerCase("tr-TR");
  return (
    presence?.activities.some((activity) =>
      [activity.name, activity.state ?? "", activity.details ?? ""].some((value) =>
        value.toLocaleLowerCase("tr-TR").includes(normalized)
      )
    ) ?? false
  );
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function voiceKey(guildId: string, userId: string): string {
  return `${guildId}:${userId}`;
}

function formatDuration(totalSeconds: number): string {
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

function parseConditionDuration(input: string): number {
  const rawNumber = Number(input);
  if (Number.isSafeInteger(rawNumber) && rawNumber > 0) {
    return rawNumber;
  }

  const normalizedInput = input
    .toLocaleLowerCase("tr-TR")
    .replaceAll(",", " ")
    .replace(/\s+/g, " ")
    .trim();
  const multipliers = new Map<string, number>([
    ["sn", 1],
    ["saniye", 1],
    ["dk", 60],
    ["dakika", 60],
    ["m", 60],
    ["st", 3600],
    ["sa", 3600],
    ["saat", 3600],
    ["h", 3600]
  ]);
  const matches = [...normalizedInput.matchAll(/(\d+)\s*([a-zçğıöşü]+)/giu)];
  if (matches.length === 0) {
    return Number.NaN;
  }

  const consumed = matches.map((match) => match[0]).join(" ");
  if (consumed.replace(/\s+/g, "") !== normalizedInput.replace(/\s+/g, "")) {
    return Number.NaN;
  }

  return matches.reduce((total, match) => {
    const amount = Number(match[1]);
    const unit = match[2] ? multipliers.get(match[2]) : undefined;
    return Number.isSafeInteger(amount) && unit ? total + amount * unit : Number.NaN;
  }, 0);
}

function parseNumberWithOptionalChannel(input: string): {
  amount: number | null;
  channelId: string | null;
} {
  const channelId = extractChannelId(input);
  const amount = Number(input.replace(/<#\d+>|\d{15,25}/g, " ").trim().split(/\s+/)[0]);

  return {
    amount: Number.isSafeInteger(amount) && amount > 0 ? amount : null,
    channelId
  };
}

function parseDurationWithOptionalChannel(input: string): {
  seconds: number | null;
  channelId: string | null;
} {
  const channelId = extractChannelId(input);
  const durationInput = input.replace(/<#\d+>|\d{15,25}/g, " ").trim();
  const seconds = parseConditionDuration(durationInput);

  return {
    seconds: Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null,
    channelId
  };
}

function extractChannelId(input: string): string | null {
  const mentionMatch = input.match(/<#(\d{15,25})>/);
  if (mentionMatch?.[1]) {
    return mentionMatch[1];
  }

  const idMatch = input.match(/\b\d{15,25}\b/);
  return idMatch?.[0] ?? null;
}
