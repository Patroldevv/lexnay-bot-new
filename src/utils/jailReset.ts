import { AuditLogEvent, ChannelType, PermissionFlagsBits as P, type Guild } from "discord.js";
import { defaultJailNotice, defaultJailReason, type JailResource } from "../database/schema/jail.js";
import { checkJailRole, jailBot, type JailSettings } from "./jailPermissions.js";
import { apiCode, clearJailQuarantines, getJailSettings, jailEntriesForGuild, jailError, jailManager, saveJailSettings, withJailLock } from "./jailService.js";

export type JailResetPlan = { remove: JailResource[]; keep: JailResource[]; activeCount: number; legacyUnverified: boolean };

async function ownedResources(guild: Guild, settings: JailSettings, candidates: JailResource[]): Promise<JailResource[]> {
  const owned = new Map(settings.managedResources.map((resource) => [resource.id, resource]));
  const unknown = candidates.filter((resource) => !owned.has(resource.id));
  if (!unknown.length || !(await guild.members.fetchMe({ force: true })).permissions.has(P.ViewAuditLog)) return [...owned.values()];
  // Old setups have no ownership journal. Only an exact creation event from this bot can prove ownership.
  for (const type of [AuditLogEvent.RoleCreate, AuditLogEvent.ChannelCreate] as const) {
    const wanted = new Map(unknown.filter((resource) => (resource.kind === "role") === (type === AuditLogEvent.RoleCreate)).map((resource) => [resource.id, resource]));
    let before: string | undefined;
    for (let page = 0; wanted.size && page < 10; page++) {
      let logs;
      try { logs = await guild.fetchAuditLogs({ type, user: guild.client.user!.id, limit: 100, ...(before ? { before } : {}) }); }
      catch { break; }
      for (const entry of logs.entries.values()) {
        const resource = entry.targetId ? wanted.get(entry.targetId) : undefined;
        if (resource && entry.action === type && entry.executorId === guild.client.user!.id
          && /^Jail kurulumu(?: \| Yetkili: \d{17,20})?$/.test(entry.reason ?? "")) {
          owned.set(resource.id, resource); wanted.delete(resource.id);
        }
      }
      const next = logs.entries.lastKey();
      if (logs.entries.size < 100 || !next || next === before) break;
      before = next;
    }
  }
  return [...owned.values()];
}

export async function getJailResetPlan(guild: Guild, settings: JailSettings): Promise<JailResetPlan> {
  const roles = await guild.roles.fetch();
  const channels = await guild.channels.fetch();
  const candidates: JailResource[] = [
    ...(settings.roleId && roles.has(settings.roleId) ? [{ id: settings.roleId, kind: "role" as const }] : []),
    ...[settings.channelId, settings.logChannelId].filter((id): id is string => !!id && channels.has(id)).map((id) => ({ id, kind: "channel" as const })),
    ...(settings.categoryId && channels.has(settings.categoryId) ? [{ id: settings.categoryId, kind: "category" as const }] : [])
  ];
  const owned = await ownedResources(guild, settings, candidates);
  const remove: JailResource[] = [], keep: JailResource[] = [];
  for (const resource of new Map([...candidates, ...owned].map((item) => [item.id, item])).values()) {
    const object = resource.kind === "role" ? roles.get(resource.id) : channels.get(resource.id);
    if (!object) continue;
    const protectedRole = resource.kind === "role" && (resource.id === guild.id || resource.id === settings.baseRoleId || settings.managerRoleIds.includes(resource.id));
    const typeChanged = resource.kind !== "role" && "type" in object
      && object.type !== (resource.kind === "category" ? ChannelType.GuildCategory : ChannelType.GuildText);
    (protectedRole || typeChanged || !owned.some((item) => item.id === resource.id) ? keep : remove).push(resource);
  }
  // A category with unrelated children belongs to the server's current organization.
  for (const resource of [...remove]) if (resource.kind === "category"
    && channels.some((channel) => channel?.parentId === resource.id && !remove.some((item) => item.id === channel.id))) {
    remove.splice(remove.indexOf(resource), 1); keep.push(resource);
  }
  return { remove, keep, activeCount: (await jailEntriesForGuild(guild.id)).length,
    legacyUnverified: candidates.some((item) => !owned.some((resource) => resource.id === item.id)) };
}

export async function resetJail(guild: Guild, actorId: string, approved: JailResource[], expectedRevision: number,
  sourceChannelId: string, progress: (text: string) => Promise<void> = async () => {}): Promise<JailResetPlan> {
  return withJailLock(guild.id, async () => {
    let settings = await getJailSettings(guild.id);
    await jailManager(guild, actorId, settings, true);
    if (settings.revision !== expectedRevision) throw new Error("Jail ayarları değişti. Sıfırlama özetini yeniden aç.");
    if ((await jailEntriesForGuild(guild.id)).length) throw new Error("Aktif veya rol iadesi bekleyen jail kayıtları var. Önce unjail ile bu kayıtları tamamla.");
    const plan = await getJailResetPlan(guild, settings);
    if (plan.remove.some((resource) => !approved.some((item) => item.id === resource.id && item.kind === resource.kind))) {
      throw new Error("Silinecek kaynaklar değişti. Güncel sıfırlama özetini yeniden onayla.");
    }
    const origin = guild.channels.cache.get(sourceChannelId);
    if (plan.remove.some((resource) => resource.id === sourceChannelId || (origin?.isThread() && resource.id === origin.parentId))) {
      throw new Error("Bu panelin kanalı silinecek. Sıfırlama panelini jail kanalları dışında bir kanalda aç.");
    }
    const bot = await jailBot(guild);
    const roles = await guild.roles.fetch();
    const channels = await guild.channels.fetch();
    const roleIds = new Set(plan.remove.filter((resource) => resource.kind === "role").map((resource) => resource.id));
    for (const id of roleIds) {
      const role = roles.get(id);
      if (!role) continue;
      checkJailRole(role, bot);
      if (role.permissions.bitfield !== 0n) throw new Error("Silinecek jail rolüne izin eklenmiş. Rolü kontrol edip izinlerini kapatmadan sıfırlama yapılamaz.");
    }
    if (roleIds.size) {
      let after: string | undefined;
      while (true) {
        const members = await guild.members.list({ limit: 1000, ...(after ? { after } : {}) });
        if (members.some((member) => member.roles.cache.some((role) => roleIds.has(role.id)))) {
          throw new Error("Silinecek jail rolü hâlâ üyelerde bulunuyor. Önce bu üyelerin rollerini kontrol et.");
        }
        if (members.size < 1000) break;
        const next = members.map((member) => member.id).sort().at(-1);
        if (!next || next === after) throw new Error("Rol üyeleri doğrulanamadı. Tekrar dene.");
        after = next;
        await progress("Jail rolünü taşıyan üyeler kontrol ediliyor...");
      }
    }
    for (const resource of plan.remove.filter((item) => item.kind !== "role")) {
      const channel = channels.get(resource.id);
      if (channel && !channel.permissionsFor(bot)?.has([P.ViewChannel, P.ManageChannels])) {
        throw new Error(`<#${channel.id}> silinemiyor. Botun kanal erişimini ve Kanalları Yönet iznini kontrol et.`);
      }
    }
    await jailManager(guild, actorId, settings, true);
    settings = await saveJailSettings(guild.id, { enabled: false, ready: false, resetPending: true,
      managedResources: [...new Map([...settings.managedResources, ...plan.remove].map((item) => [item.id, item])).values()],
      issue: "Sıfırlama sürüyor. Yarıda kalırsa Sıfırla ile devam et." });
    try {
      const ordered = [...plan.remove].sort((a, b) => Number(a.kind === "category") - Number(b.kind === "category"));
      for (const resource of ordered) {
        await jailManager(guild, actorId, settings, true);
        await progress(`${resource.kind === "role" ? "Jail rolü" : resource.kind === "category" ? "Jail kategorisi" : "Jail kanalı"} temizleniyor...`);
        try {
          if (resource.kind === "role") {
            const role = await guild.roles.fetch(resource.id, { force: true });
            if (role) {
              checkJailRole(role, await jailBot(guild));
              if (role.permissions.bitfield !== 0n) throw new Error("Jail rolünün izinleri değişti. Rolü kontrol et.");
              await role.delete(`Jail sıfırlama | Yetkili: ${actorId}`);
            }
          } else {
            const channel = await guild.channels.fetch(resource.id, { force: true });
            if (channel) {
              if (channel.type !== (resource.kind === "category" ? ChannelType.GuildCategory : ChannelType.GuildText)) {
                throw new Error("Jail kanalının türü değişti. Sıfırlama özetini yeniden aç.");
              }
              if (resource.kind === "category" && (await guild.channels.fetch()).some((child) => child?.parentId === resource.id)) {
                plan.keep.push(resource); plan.remove.splice(plan.remove.indexOf(resource), 1); continue;
              }
              await channel.delete(`Jail sıfırlama | Yetkili: ${actorId}`);
            }
          }
        } catch (error) {
          if (apiCode(error) !== (resource.kind === "role" ? 10011 : 10003)) throw error;
        }
      }
      await clearJailQuarantines(guild.id);
      await saveJailSettings(guild.id, { enabled: false, ready: false, resetPending: false, managedResources: [], managerRoleIds: [],
        quarantineEnabled: false, quarantineDays: 30, quarantineSince: null,
        baseRoleId: null, roleId: null, categoryId: null, channelId: null, logChannelId: null,
        reason: defaultJailReason, notice: defaultJailNotice, imageUrl: null, issue: "" });
      return plan;
    } catch (error) {
      await saveJailSettings(guild.id, { enabled: false, ready: false, resetPending: true,
        issue: `Sıfırlama tamamlanamadı: ${jailError(error)} Sıfırla ile devam et.` });
      throw error;
    }
  });
}
