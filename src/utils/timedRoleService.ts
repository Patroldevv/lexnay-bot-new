import { clip } from "./text.js";
import { randomUUID } from "node:crypto";
import { PermissionFlagsBits as P, type Client, type Guild, type GuildMember, type Role } from "discord.js";
import { sqlite } from "../database/index.js";
import { logger } from "./logger.js";
export const maxTimedRoleDuration = 365 * 86400_000;
export interface TimedRoleRecord { guild_id: string; user_id: string; role_id: string; actor_id: string; reason: string; expires_at: number; state: string; issue: string; created_at: number; version: string }
const locks = new Map<string, Promise<unknown>>();
export async function withTimedRoleLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(fn); locks.set(key, next);
  try { return await next; } finally { if (locks.get(key) === next) locks.delete(key); }
}
const key = (g: string, u: string, r: string) => `${g}:${u}:${r}`;
export function listTimedRoles(guildId: string): TimedRoleRecord[] { return sqlite.prepare("SELECT * FROM timed_roles WHERE guild_id=? ORDER BY expires_at,user_id,role_id").all(guildId) as unknown as TimedRoleRecord[]; }
export function getTimedRole(g: string, u: string, r: string): TimedRoleRecord | undefined { return sqlite.prepare("SELECT * FROM timed_roles WHERE guild_id=? AND user_id=? AND role_id=?").get(g,u,r) as unknown as TimedRoleRecord | undefined; }
function remove(record: TimedRoleRecord) { sqlite.prepare("DELETE FROM timed_roles WHERE guild_id=? AND user_id=? AND role_id=?").run(record.guild_id,record.user_id,record.role_id); }
function state(record: TimedRoleRecord, value: string, issue = "") { sqlite.prepare("UPDATE timed_roles SET state=?,issue=? WHERE guild_id=? AND user_id=? AND role_id=?").run(value,issue,record.guild_id,record.user_id,record.role_id); }
function validDuration(ms: number) { if (!Number.isSafeInteger(ms) || ms < 1000 || ms > maxTimedRoleDuration) throw Error("Süre 1 saniye ile 365 gün arasında olmalı."); }
export async function timedRoleManager(guild: Guild, actorId: string): Promise<GuildMember> {
  const actor = await guild.members.fetch({ user: actorId, force: true });
  if (!actor.permissions.has(P.ManageRoles)) throw Error("Rolleri Yönet yetkisi gerekir.");
  return actor;
}
export function manageableTimedRole(guild: Guild, actor: GuildMember, bot: GuildMember, role: Role): boolean {
  return role.id !== guild.id && !role.managed && actor.permissions.has(P.ManageRoles) && bot.permissions.has(P.ManageRoles)
    && bot.roles.highest.comparePositionTo(role) > 0 && (actor.id === guild.ownerId || actor.roles.highest.comparePositionTo(role) > 0)
    && (actor.permissions.has(P.Administrator) || (role.permissions.bitfield & ~actor.permissions.bitfield) === 0n);
}
async function resources(guild: Guild, userId: string, roleId: string) {
  const role = await guild.roles.fetch(roleId, { force: true }).catch(error => { if (Number(error?.code) === 10011) return null; throw error; });
  const member = await guild.members.fetch({ user: userId, force: true }).catch(error => { if (Number(error?.code) === 10007) return null; throw error; });
  return { role, member };
}
async function authorize(guild: Guild, actorId: string, userId: string, roleId: string) {
  await guild.roles.fetch();
  const actor = await timedRoleManager(guild, actorId), bot = await guild.members.fetchMe({ force: true });
  const { role, member } = await resources(guild,userId,roleId);
  if (!role || !member) throw Error("Üye veya rol sunucuda bulunamadı.");
  if (!manageableTimedRole(guild,actor,bot,role)) throw Error("Bu rol yönetilemiyor; yetki ve rol sırasını kontrol edin.");
  if (member.id === guild.ownerId || (actorId !== guild.ownerId && actor.roles.highest.comparePositionTo(member.roles.highest) <= 0) || bot.roles.highest.comparePositionTo(member.roles.highest) <= 0) throw Error("Hedef üyenin rol sırası bu işleme izin vermiyor.");
  return { role, member };
}
function rememberIssue(record: TimedRoleRecord, error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const message = (error instanceof Error ? error.message : "Discord/API işlemi tamamlanamadı") + (code ? ` (kod: ${code})` : "");
  sqlite.prepare("UPDATE timed_roles SET issue=? WHERE guild_id=? AND user_id=? AND role_id=?").run(clip(message, 500),record.guild_id,record.user_id,record.role_id);
  if (record.issue !== clip(message, 500)) logger.warn(`Süreli rol (${record.guild_id}/${record.user_id}/${record.role_id}): ${message}`);
}
export async function giveTimedRole(guild: Guild, actorId: string, userId: string, roleId: string, ms: number, reason = "Sebep belirtilmedi"): Promise<void> {
  validDuration(ms);
  await withTimedRoleLock(key(guild.id,userId,roleId), async () => {
    const { member } = await authorize(guild,actorId,userId,roleId);
    if (getTimedRole(guild.id,userId,roleId)) throw Error("Bu üye ve rol için kayıt zaten var. Süreyi güncelleyin veya erken sonlandırın.");
    if (member.roles.cache.has(roleId)) throw Error("Üyede bu rol zaten var; mevcut rol süreli olarak sahiplenilemez.");
    const now = Date.now();
    sqlite.prepare("INSERT INTO timed_roles(guild_id,user_id,role_id,actor_id,reason,expires_at,state,issue,created_at,version) VALUES(?,?,?,?,?,?,?,?,?,?)").run(guild.id,userId,roleId,actorId,clip(reason, 512),now+ms,"adding","",now,randomUUID());
    const record = getTimedRole(guild.id,userId,roleId)!;
    try { await member.roles.add(roleId,clip(`Süreli rol • ${actorId} • ${reason}`,512)); state(record,"active"); }
    catch (error) { rememberIssue(record,error); throw Error("Rol ekleme sonucu doğrulanamadı. Kayıt korundu; zamanlayıcı yeniden kontrol edecek."); }
  });
}
export async function updateTimedRole(guild: Guild, actorId: string, userId: string, roleId: string, ms: number, expectedVersion?: string): Promise<void> {
  validDuration(ms);
  await withTimedRoleLock(key(guild.id,userId,roleId),async () => {
    const { member } = await authorize(guild,actorId,userId,roleId), record = getTimedRole(guild.id,userId,roleId);
    if (expectedVersion && record?.version !== expectedVersion) throw Error("Kayıt başka panelden değişti. Listeyi yenileyin.");
    if (!record || record.state !== "active" || record.expires_at <= Date.now() || !member.roles.cache.has(roleId)) throw Error("Güncellenebilir aktif rol bulunamadı. Listeyi yenileyin.");
    sqlite.prepare("UPDATE timed_roles SET expires_at=?,actor_id=?,version=?,issue='' WHERE guild_id=? AND user_id=? AND role_id=?").run(Date.now()+ms,actorId,randomUUID(),guild.id,userId,roleId);
  });
}
export async function endTimedRole(guild: Guild, actorId: string, userId: string, roleId: string, expectedVersion?: string): Promise<void> {
  await withTimedRoleLock(key(guild.id,userId,roleId),async () => {
    await timedRoleManager(guild,actorId);
    const record = getTimedRole(guild.id,userId,roleId); if (!record) throw Error("Kayıt artık bulunmuyor.");
    if (expectedVersion && record.version !== expectedVersion) throw Error("Kayıt başka panelden değişti. Listeyi yenileyin.");
    const { role, member } = await resources(guild,userId,roleId);
    if (role && member && member.roles.cache.has(roleId)) await authorize(guild,actorId,userId,roleId);
    state(record,"removing");
    await reconcile(guild,{ ...record,state:"removing" });
  });
}
async function reconcile(guild: Guild, record: TimedRoleRecord): Promise<void> {
  try {
    const { role, member } = await resources(guild,record.user_id,record.role_id);
    if (!role || !member) { remove(record); return; }
    const has = member.roles.cache.has(role.id);
    if (record.state === "removing" || record.expires_at <= Date.now()) {
      state(record,"removing");
      if (has) {
        await guild.roles.fetch();
        const bot = await guild.members.fetchMe({ force: true });
        if (!bot.permissions.has(P.ManageRoles) || role.managed || role.id === guild.id || bot.roles.highest.comparePositionTo(role) <= 0 || member.id === guild.ownerId || bot.roles.highest.comparePositionTo(member.roles.highest) <= 0) throw Error("Rol geri alınamıyor; bot yetkisi veya rol sırası yetersiz.");
        await member.roles.remove(role.id,"Süreli rol süresi doldu / erken sonlandırıldı");
      }
      remove(record);
    } else if (record.state === "adding") {
      if (!has) {
        const { member: target } = await authorize(guild,record.actor_id,record.user_id,record.role_id);
        await target.roles.add(role.id,`Süreli rol toparlama • ${record.actor_id}`);
      }
      state(record,"active");
    } else if (!has) remove(record);
    else if (record.issue) state(record,"active");
  } catch (error) { rememberIssue(record,error); throw error; }
}
let sweeping = false;
export async function sweepTimedRoles(client: Client): Promise<void> {
  if (sweeping) return; sweeping = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      for (const entry of sqlite.prepare("SELECT * FROM timed_roles WHERE guild_id=? AND (expires_at<=? OR state<>'active') ORDER BY expires_at").all(guild.id,Date.now()) as unknown as TimedRoleRecord[]) await withTimedRoleLock(key(guild.id,entry.user_id,entry.role_id),async () => {
        const current = getTimedRole(guild.id,entry.user_id,entry.role_id);
        if (current) await reconcile(guild,current).catch(() => {});
      });
    }
  } finally { sweeping = false; }
}
