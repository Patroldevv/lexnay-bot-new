import { clip } from "./text.js";
import { PermissionFlagsBits as P, type Guild, type GuildMember } from "discord.js";
import { sqlite } from "../database/index.js";
import { componentsV2Flags, infoPanel } from "./componentsV2.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { logger } from "./logger.js";

export interface AutoRoleSettings {
  enabled: boolean;
  roleIds: string[];
  humanOnly: boolean;
  delaySeconds: number;
  logChannelId: string | null;
  revision: number;
}

const defaults: AutoRoleSettings = {
  enabled: false,
  roleIds: [],
  humanOnly: true,
  delaySeconds: 0,
  logChannelId: null,
  revision: 0,
};

function read(guildId: string): AutoRoleSettings {
  const row = sqlite.prepare("SELECT * FROM autorole_settings WHERE guild_id=?").get(guildId);
  return { ...defaults, ...(row ? JSON.parse(String(row.settings_json)) : {}), revision: Number(row?.revision ?? 0) };
}

function transact<T>(fn: () => T): T {
  sqlite.exec("BEGIN IMMEDIATE");
  try { const result = fn(); sqlite.exec("COMMIT"); return result; }
  catch (error) { sqlite.exec("ROLLBACK"); throw error; }
}

export async function getAutoRoleSettings(guildId: string): Promise<AutoRoleSettings> {
  return read(guildId);
}

export async function saveAutoRoleSettings(
  guildId: string,
  patch: Partial<AutoRoleSettings>,
  expectedRevision?: number,
): Promise<AutoRoleSettings> {
  return transact(() => {
    const current = read(guildId);
    if (expectedRevision !== undefined && current.revision !== expectedRevision) throw new Error("Ayarlar başka bir panelden değişti. Paneli yenileyin.");
    const next = { ...current, ...patch };
    if (typeof next.enabled !== "boolean") throw new Error("Geçersiz açık/kapalı ayarı.");
    if (typeof next.humanOnly !== "boolean") throw new Error("Geçersiz insan/bot filtresi.");
    if (!Array.isArray(next.roleIds) || next.roleIds.length > 10) throw new Error("En fazla 10 otorol seçebilirsin.");
    for (const id of next.roleIds) if (!/^\d{17,20}$/.test(id)) throw new Error("Geçersiz rol ID.");
    if (new Set(next.roleIds).size !== next.roleIds.length) throw new Error("Aynı rol birden fazla eklenemez.");
    if (typeof next.delaySeconds !== "number" || !Number.isInteger(next.delaySeconds) || next.delaySeconds < 0 || next.delaySeconds > 300) throw new Error("Gecikme 0–300 saniye arası tam sayı olmalı.");
    if (next.logChannelId !== null && !/^\d{17,20}$/.test(next.logChannelId)) throw new Error("Geçersiz log kanal ID.");
    next.revision = current.revision + 1;
    sqlite.prepare("INSERT INTO autorole_settings VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET settings_json=excluded.settings_json,revision=excluded.revision").run(guildId, JSON.stringify(next), next.revision);
    return next;
  });
}

async function logAutoRole(member: GuildMember, added: string[], failed: { id: string; reason: string }[], settings: AutoRoleSettings): Promise<void> {
  if (!settings.logChannelId) return;
  const channel = await member.guild.channels.fetch(settings.logChannelId).catch(() => null);
  if (!channel?.isSendable()) return;
  const me = member.guild.members.me ?? await member.guild.members.fetchMe();
  if ("permissionsFor" in channel && !channel.permissionsFor(me)?.has(P.ViewChannel | P.SendMessages)) return;
  const lines: string[] = [`<@${member.id}> sunucuya katıldı.`];
  if (added.length) lines.push(`Verilen roller: ${added.map(id => `<@&${id}>`).join(" ")}`);
  if (failed.length) lines.push(`Verilemeyenler: ${failed.map(f => `<@&${f.id}> (${clip(f.reason, 80)})`).join(", ")}`);
  await channel.send({ components: infoPanel(`${emojiMention(emojiler.common.user)} Otorol`, [lines.join("\n")]) as never, flags: componentsV2Flags, allowedMentions: { parse: [] } }).catch(() => null);
}

export async function applyAutoRoles(member: GuildMember): Promise<void> {
  const settings = read(member.guild.id);
  if (!settings.enabled || !settings.roleIds.length) return;
  if (settings.humanOnly && member.user.bot) return;

  const jailed = sqlite.prepare("SELECT 1 FROM jail_entries WHERE guild_id=? AND user_id=?").get(member.guild.id, member.id);
  if (jailed) return;

  const work = async () => {
    const me = member.guild.members.me ?? await member.guild.members.fetchMe();
    if (!me.permissions.has(P.ManageRoles)) { logger.error("Otorol: ManageRoles yetkisi yok."); return; }
    const currentRoles = await member.guild.roles.fetch();
    const added: string[] = [];
    const failed: { id: string; reason: string }[] = [];

    for (const roleId of settings.roleIds) {
      if (member.roles.cache.has(roleId)) continue;
      const role = currentRoles.get(roleId);
      if (!role || role.managed || role.id === member.guild.id) { failed.push({ id: roleId, reason: "Rol bulunamadı veya yönetilen rol" }); continue; }
      if (role.position >= me.roles.highest.position) { failed.push({ id: roleId, reason: "Bot rol hiyerarşisi yetersiz" }); continue; }
      try {
        await member.roles.add(role, "Otorol: otomatik katılım rolü");
        added.push(roleId);
      } catch (error) {
        failed.push({ id: roleId, reason: error instanceof Error ? error.message : "Bilinmeyen hata" });
      }
    }

    await logAutoRole(member, added, failed, settings).catch(error => logger.error("Otorol log gönderilemedi.", error));
  };

  if (settings.delaySeconds > 0) {
    const guildId = member.guild.id;
    const userId = member.id;
    setTimeout(async () => {
      try {
        const fresh = await member.guild.members.fetch({ user: userId, force: true });
        if (fresh) await work();
      } catch { /* member left */ }
    }, settings.delaySeconds * 1000);
  } else {
    await work();
  }
}
