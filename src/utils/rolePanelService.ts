import { randomBytes } from "node:crypto";
import { PermissionFlagsBits as P, type Guild, type GuildMember, type Role } from "discord.js";
import { sqlite } from "../database/index.js";
import { logger } from "./logger.js";
import { componentsV2Flags, infoPanel } from "./componentsV2.js";
import { emojiler, emojiMention } from "../emojiler.js";

export type RolePanelKind = "menu" | "buttons";
export type RolePanelMode = "toggle" | "single" | "add" | "remove";
export interface RolePanelConfig {
  name: string; title: string; description: string; kind: RolePanelKind; mode: RolePanelMode;
  roleIds: string[]; requiredRoleIds: string[]; blockedRoleIds: string[]; minRoles: number; maxRoles: number;
  channelId: string | null; logChannelId: string | null;
}
export interface RolePanelRecord {
  id: string; guildId: string; draft: RolePanelConfig; published: RolePanelConfig | null;
  revision: number; publishedRevision: number; active: boolean; channelId: string | null; messageId: string | null; issue: string;
}
export const rolePanelModeNames: Record<RolePanelMode, string> = { toggle: "Çoklu / al-kaldır", single: "Tek rol", add: "Yalnız rol ver", remove: "Yalnız rol kaldır" };
export const dangerousSelfRolePermissions = P.Administrator | P.ManageGuild | P.ManageRoles | P.BanMembers | P.KickMembers | P.ManageChannels | P.ManageWebhooks | P.ModerateMembers | P.ManageMessages | P.ManageThreads | P.ManageEvents | P.ManageGuildExpressions | P.ViewAuditLog | P.MentionEveryone;
const locks = new Set<string>();
let lastAuditPrune = 0;
export async function rolePanelLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  if (locks.has(key)) throw new Error("Bu işlem devam ediyor. Biraz bekleyin.");
  locks.add(key); try { return await work(); } finally { locks.delete(key); }
}
function decode(row: Record<string, unknown>): RolePanelRecord {
  return { id: String(row.id), guildId: String(row.guild_id), draft: JSON.parse(String(row.draft_json)), published: row.published_json ? JSON.parse(String(row.published_json)) : null,
    revision: Number(row.revision), publishedRevision: Number(row.published_revision), active: Boolean(row.active), channelId: row.channel_id ? String(row.channel_id) : null, messageId: row.message_id ? String(row.message_id) : null, issue: String(row.issue) };
}
export function getRolePanel(guildId: string, id: string): RolePanelRecord {
  const row = sqlite.prepare("SELECT * FROM role_panels WHERE guild_id=? AND id=?").get(guildId, id);
  if (!row) throw new Error("Rol paneli bulunamadı.");
  return decode(row);
}
export function listRolePanels(guildId: string): RolePanelRecord[] { return sqlite.prepare("SELECT * FROM role_panels WHERE guild_id=? ORDER BY rowid").all(guildId).map(decode); }
export async function requireRolePanelManager(guild: Guild, userId: string): Promise<GuildMember> {
  const actor = await guild.members.fetch({ user: userId, force: true });
  if (userId !== guild.ownerId && !actor.permissions.has(P.ManageGuild | P.ManageRoles)) throw new Error("Sunucuyu Yönet ve Rolleri Yönet yetkileri gerekir.");
  return actor;
}
export function safeSelfRole(role: Role, guild: Guild, bot: GuildMember, actor?: GuildMember): boolean {
  return role.id !== guild.id && !role.managed && !role.permissions.any(dangerousSelfRolePermissions) && role.comparePositionTo(bot.roles.highest) < 0 && (!actor || actor.id === guild.ownerId || role.comparePositionTo(actor.roles.highest) < 0);
}
export async function createRolePanel(guild: Guild, actorId: string, kind: RolePanelKind): Promise<RolePanelRecord> {
  await requireRolePanelManager(guild, actorId);
  if (!["menu", "buttons"].includes(kind)) throw new Error("Geçersiz görünüm.");
  const id = randomBytes(8).toString("hex");
  const draft: RolePanelConfig = { name: kind === "menu" ? "Menü Rol" : "Buton Rol", title: "Rollerini Seç", description: "Aşağıdan almak veya kaldırmak istediğin rolleri seç.", kind, mode: "toggle", roleIds: [], requiredRoleIds: [], blockedRoleIds: [], minRoles: 0, maxRoles: 100, channelId: null, logChannelId: null };
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    if (listRolePanels(guild.id).length >= 25) throw new Error("Bir sunucuda en fazla 25 rol paneli oluşturulabilir.");
    sqlite.prepare("INSERT INTO role_panels(id,guild_id,draft_json) VALUES(?,?,?)").run(id, guild.id, JSON.stringify(draft));
    sqlite.exec("COMMIT");
  } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  return getRolePanel(guild.id, id);
}
function validate(c: RolePanelConfig): void {
  if (!c.name?.trim() || c.name.length > 60 || !c.title?.trim() || c.title.length > 100 || !c.description?.trim() || c.description.length > 1500) throw new Error("Ad 1–60, başlık 1–100, açıklama 1–1500 karakter olmalı.");
  if (!["menu", "buttons"].includes(c.kind) || !["toggle", "single", "add", "remove"].includes(c.mode)) throw new Error("Geçersiz panel modu.");
  for (const key of ["roleIds", "requiredRoleIds", "blockedRoleIds"] as const) {
    if (!Array.isArray(c[key]) || c[key].length > 100 || c[key].some(id => typeof id !== "string" || !/^\d{17,20}$/.test(id))) throw new Error("En fazla 100 geçerli rol seçilebilir.");
    c[key] = [...new Set(c[key])];
  }
  if (!Number.isSafeInteger(c.minRoles) || !Number.isSafeInteger(c.maxRoles) || c.minRoles < 0 || c.maxRoles < 1 || c.maxRoles > 100 || c.minRoles > c.maxRoles || c.mode === "single" && c.maxRoles !== 1) throw new Error("Seçim sınırı geçersiz. Tek rol modunda en fazla seçim 1 olmalı.");
  if (c.minRoles > (c.kind === "buttons" ? 1 : 15)) throw new Error("En az seçim sınırı butonlarda 0–1, menülerde 0–15 olmalı.");
  for (const id of [c.channelId, c.logChannelId]) if (id !== null && (typeof id !== "string" || !/^\d{17,20}$/.test(id))) throw new Error("Geçersiz kanal.");
  if (c.roleIds.some(id => c.blockedRoleIds.includes(id))) throw new Error("Sunulan bir rol aynı zamanda yasaklı rol olamaz.");
}
export async function saveRolePanel(guild: Guild, actorId: string, id: string, patch: Partial<RolePanelConfig>, expected: number): Promise<RolePanelRecord> {
  await requireRolePanelManager(guild, actorId);
  const old = getRolePanel(guild.id, id), next = { ...old.draft, ...patch };
  validate(next);
  const result = sqlite.prepare("UPDATE role_panels SET draft_json=?,revision=revision+1 WHERE guild_id=? AND id=? AND revision=?").run(JSON.stringify(next), guild.id, id, expected);
  if (!Number(result.changes)) throw new Error("Taslak başka bir panelden değişti. Yenileyin.");
  return getRolePanel(guild.id, id);
}
export async function setRolePanelActive(guild: Guild, actorId: string, id: string, active: boolean, expected?: number): Promise<void> {
  await rolePanelLock(`panel:${guild.id}:${id}`, async () => {
    await requireRolePanelManager(guild, actorId);
    const r = getRolePanel(guild.id, id);
    if (expected !== undefined && r.revision !== expected) throw new Error("Panel başka işlemden değişti. Yenileyin.");
    if (active && (!r.published || !r.messageId || r.issue)) throw new Error("Paneli önce başarıyla yayınlayın.");
    const updated = sqlite.prepare("UPDATE role_panels SET active=?,revision=revision+1 WHERE guild_id=? AND id=? AND revision=?").run(Number(active), guild.id, id, r.revision);
    if (!Number(updated.changes)) throw new Error("Panel başka işlemden değişti. Yenileyin.");
  });
}
export async function deleteRolePanel(guild: Guild, actorId: string, id: string, expected: number): Promise<void> {
  await rolePanelLock(`panel:${guild.id}:${id}`, async () => {
    await requireRolePanelManager(guild, actorId);
    const result = sqlite.prepare("DELETE FROM role_panels WHERE guild_id=? AND id=? AND revision=?").run(guild.id, id, expected);
    if (!Number(result.changes)) throw new Error("Panel değişti veya silindi. Listeyi yenileyin.");
  });
}
export async function publishRolePanel(guild: Guild, actorId: string, id: string, expected: number, render: (record: RolePanelRecord, roles: Map<string, Role>) => unknown): Promise<RolePanelRecord> {
  return rolePanelLock(`panel:${guild.id}:${id}`, async () => {
    const actor = await requireRolePanelManager(guild, actorId), r = getRolePanel(guild.id, id);
    if (r.revision !== expected) throw new Error("Taslak değişti. Yenileyin.");
    validate(r.draft);
    if (!r.draft.roleIds.length || !r.draft.channelId || r.draft.minRoles > r.draft.roleIds.length) throw new Error("Önce en az bir rol, yayın kanalı ve uygun seçim sınırı ayarlayın.");
    const roles = await guild.roles.fetch(), bot = await guild.members.fetchMe();
    if (!bot.permissions.has(P.ManageRoles) || r.draft.roleIds.some(id => !roles.get(id) || !safeSelfRole(roles.get(id)!, guild, bot, actor))) throw new Error("Bazı roller artık güvenli veya yönetilebilir değil. Rol listesini yenileyin.");
    if ([...r.draft.requiredRoleIds, ...r.draft.blockedRoleIds].some(id => !roles.has(id) || id === guild.id)) throw new Error("Gerekli/yasaklı rollerden biri silinmiş.");
    const channel = await guild.channels.fetch(r.draft.channelId);
    if (!channel || ![0, 5].includes(channel.type) || !channel.isSendable() || !channel.permissionsFor(bot)?.has(P.ViewChannel | P.SendMessages) || !channel.permissionsFor(actor)?.has(P.ViewChannel | P.SendMessages)) throw new Error("Yayın kanalına erişim veya mesaj gönderme izni yok.");
    const freshActor = await requireRolePanelManager(guild, actorId);
    if (r.draft.roleIds.some(id => !safeSelfRole(roles.get(id)!, guild, bot, freshActor))) throw new Error("Yayın sırasında rol hiyerarşiniz değişti.");
    if (r.draft.logChannelId) {
      const log = await guild.channels.fetch(r.draft.logChannelId);
      if (!log || ![0, 5].includes(log.type) || !log.permissionsFor(bot)?.has(P.ViewChannel | P.SendMessages) || !log.permissionsFor(freshActor)?.has(P.ViewChannel | P.SendMessages)) throw new Error("Log kanalı artık kullanılamıyor.");
    }
    // The log/channel lookups above can yield while the publisher loses permissions.
    const finalActor = await requireRolePanelManager(guild, actorId);
    if (r.draft.roleIds.some(id => !safeSelfRole(roles.get(id)!, guild, bot, finalActor))) throw new Error("Yayın sırasında rol hiyerarşiniz değişti.");
    const reserved = sqlite.prepare("UPDATE role_panels SET active=0,published_json=?,published_revision=published_revision+1,issue='Yayın hazırlanıyor' WHERE guild_id=? AND id=? AND revision=? AND published_revision=?").run(JSON.stringify(r.draft), guild.id, id, expected, r.publishedRevision);
    if (!Number(reserved.changes)) throw new Error("Panel değişti. Yeniden deneyin.");
    const candidate = getRolePanel(guild.id, id);
    try {
      let message = null;
      if (r.channelId === channel.id && r.messageId) message = await channel.messages.fetch(r.messageId).catch(error => { if ((error as { code?: number }).code === 10008) return null; throw error; });
      const sender = await requireRolePanelManager(guild, actorId);
      if (!channel.permissionsFor(sender)?.has(P.ViewChannel | P.SendMessages) || r.draft.roleIds.some(id => !safeSelfRole(roles.get(id)!, guild, bot, sender))) throw new Error("Yayın sırasında erişim veya rol hiyerarşisi değişti.");
      const sent = message ? await message.edit(render(candidate, roles) as never) : await channel.send(render(candidate, roles) as never);
      const result = sqlite.prepare("UPDATE role_panels SET channel_id=?,message_id=?,active=1,issue='' WHERE guild_id=? AND id=? AND published_revision=? AND revision=?").run(channel.id, sent.id, guild.id, id, candidate.publishedRevision, expected);
      if (!Number(result.changes)) throw new Error("Yayın başka işlemden değişti; tekrar yayınlayın.");
      return getRolePanel(guild.id, id);
    } catch (error) {
      sqlite.prepare("UPDATE role_panels SET issue=? WHERE guild_id=? AND id=? AND published_revision=?").run("Yayın tamamlanamadı. İzinleri kontrol edip tekrar yayınlayın.", guild.id, id, candidate.publishedRevision);
      throw error;
    }
  });
}
export function requireLiveRolePanel(guildId: string, id: string, revision: number): RolePanelRecord {
  const r = getRolePanel(guildId, id);
  if (!r.active || !r.published || r.publishedRevision !== revision || !r.messageId) throw new Error("Bu rol paneli kapalı veya güncelliğini yitirdi. Güncel mesajı kullanın.");
  return r;
}
export interface RoleChangeRequest { id: string; revision: number; userId: string; interactionId: string; action: "button" | "menu" | "clear"; shown: string[]; selected: string[] }
export interface RoleChangeResult { added: string[]; removed: string[]; failed: boolean; message: string }
async function assertMemberEligible(guild: Guild, record: RolePanelRecord, member: GuildMember, removedByOperation: string[] = []): Promise<void> {
  const c = record.published!;
  // An authorized switch may itself remove the role granting channel access.
  // Always check entry access; do not strand a partially completed switch afterward.
  if (!removedByOperation.length) {
    const channel = record.channelId ? await guild.channels.fetch(record.channelId) : null;
    if (!channel || !channel.permissionsFor(member)?.has(P.ViewChannel)) throw new Error("Rol panelinin yayınlandığı kanala artık erişiminiz yok.");
  }
  if (member.user.bot) throw new Error("Bot hesapları bu paneli kullanamaz.");
  if (sqlite.prepare("SELECT 1 FROM jail_entries WHERE guild_id=? AND user_id=?").get(guild.id, member.id)) throw new Error("Jail işleminiz tamamlanana kadar rol panelini kullanamazsınız.");
  if (c.requiredRoleIds.length && !c.requiredRoleIds.some(id => member.roles.cache.has(id) || removedByOperation.includes(id))) throw new Error("Bu panel için gerekli rollerden en az birine sahip olmalısınız.");
  if (c.blockedRoleIds.some(id => member.roles.cache.has(id))) throw new Error("Sahip olduğunuz bir rol bu paneli kullanmanızı engelliyor.");
}
export async function applySelfRoles(guild: Guild, req: RoleChangeRequest): Promise<RoleChangeResult> {
  return rolePanelLock(`member:${guild.id}:${req.userId}`, async () => {
    const r = requireLiveRolePanel(guild.id, req.id, req.revision), c = r.published!;
    const offered = new Set(c.roleIds);
    if (req.shown.some(id => !offered.has(id)) || req.selected.some(id => !req.shown.includes(id)) || new Set(req.selected).size !== req.selected.length || req.action === "button" && (req.shown.length !== 1 || req.selected.length !== 1)) throw new Error("Seçim bu panelde bulunmuyor.");
    const member = await guild.members.fetch({ user: req.userId, force: true });
    await assertMemberEligible(guild, r, member);
    const current = new Set(c.roleIds.filter(id => member.roles.cache.has(id))), wanted = new Set(current);
    if (req.action === "clear") { if (c.mode === "add") throw new Error("Bu panel yalnız rol verir."); wanted.clear(); }
    else if (c.mode === "single") {
      if (req.selected.length > 1) throw new Error("Yalnız bir rol seçilebilir.");
      wanted.clear();
      for (const id of req.selected) if (!(req.action === "button" && current.has(id))) wanted.add(id);
    } else if (req.action === "button") {
      const id = req.selected[0]!;
      if (c.mode === "remove" || c.mode === "toggle" && current.has(id)) wanted.delete(id); else wanted.add(id);
    } else if (c.mode === "toggle") {
      for (const id of req.shown) wanted.delete(id);
      for (const id of req.selected) wanted.add(id);
    } else for (const id of req.selected) { if (c.mode === "remove") wanted.delete(id); else wanted.add(id); }
    const reducingExcess = current.size > c.maxRoles && wanted.size < current.size && [...wanted].every(id => current.has(id));
    if (wanted.size < c.minRoles || wanted.size > c.maxRoles && !reducingExcess) throw new Error(`Bu panelde ${c.minRoles}–${c.maxRoles} rol seçebilirsiniz.`);
    const add = [...wanted].filter(id => !current.has(id)), remove = [...current].filter(id => !wanted.has(id));
    const roles = await guild.roles.fetch(), bot = await guild.members.fetchMe();
    if (!bot.permissions.has(P.ManageRoles) || [...add, ...remove].some(id => !roles.get(id) || !safeSelfRole(roles.get(id)!, guild, bot))) throw new Error("Rol silinmiş, yetkileri değişmiş veya botun rolünün üstüne taşınmış. Yöneticilere bildirin.");
    requireLiveRolePanel(guild.id, req.id, req.revision);
    const claim = sqlite.prepare("INSERT OR IGNORE INTO role_panel_operations VALUES(?,?,?,?,?,?,?)").run(req.interactionId, guild.id, r.id, member.id, "pending", JSON.stringify({ add, remove }), Date.now());
    if (!Number(claim.changes)) throw new Error("Bu etkileşim daha önce işlendi. Rollerinizden güncel durumu kontrol edin.");
    const result: RoleChangeResult = { added: [], removed: [], failed: false, message: "" };
    const checkStep = async (id: string) => {
      requireLiveRolePanel(guild.id, req.id, req.revision);
      if (sqlite.prepare("SELECT 1 FROM jail_entries WHERE guild_id=? AND user_id=?").get(guild.id, member.id)) throw new Error("Jail işlemi başladı.");
      const role = await guild.roles.fetch(id, { force: true });
      if (!role || !bot.permissions.has(P.ManageRoles) || !safeSelfRole(role, guild, bot)) throw new Error("Rol yetkileri veya hiyerarşisi işlem sırasında değişti.");
      const currentMember = await guild.members.fetch({ user: member.id, force: true });
      await assertMemberEligible(guild, r, currentMember, result.removed);
      requireLiveRolePanel(guild.id, req.id, req.revision);
    };
    try {
      for (const id of remove) { await checkStep(id); await member.roles.remove(id, `Rol paneli: ${c.name}`); result.removed.push(id); }
      for (const id of add) { await checkStep(id); await member.roles.add(id, `Rol paneli: ${c.name}`); result.added.push(id); }
    } catch (error) { result.failed = true; logger.warn(`Rol paneli kısmi işlem: ${error instanceof Error ? error.message : String(error)}`); }
    result.message = `${result.added.length} rol eklendi, ${result.removed.length} rol kaldırıldı.${result.failed ? " İşlem tamamen tamamlanamadı. Yenileyerek güncel rollerinizi kontrol edin; istek Discord'a ulaşmış olabilir." : add.length + remove.length === 0 ? " Rolleriniz zaten bu durumda." : ""}`;
    sqlite.prepare("UPDATE role_panel_operations SET status=?,details=? WHERE id=?").run(result.failed ? "partial" : "complete", JSON.stringify(result), req.interactionId);
    if (Date.now() - lastAuditPrune > 3600_000) { lastAuditPrune = Date.now(); sqlite.prepare("DELETE FROM role_panel_operations WHERE rowid IN (SELECT rowid FROM role_panel_operations WHERE created_at<? LIMIT 1000)").run(Date.now() - 90 * 86400_000); }
    if (c.logChannelId && (result.added.length || result.removed.length || result.failed)) {
      try {
        const channel = await guild.channels.fetch(c.logChannelId);
        if (channel?.isSendable()) await channel.send({ flags: componentsV2Flags, allowedMentions: { parse: [] }, components: infoPanel(`${emojiMention(emojiler.common.user)} Rol Paneli İşlemi`, [`Panel: ${c.name}`, `Üye: <@${member.id}>`, `Eklenen: ${result.added.map(id => `<@&${id}>`).join(", ") || "Yok"}`, `Kaldırılan: ${result.removed.map(id => `<@&${id}>`).join(", ") || "Yok"}`, result.message]) as never });
      } catch (error) { logger.warn(`Rol paneli logu gönderilemedi: ${String(error)}`); }
    }
    return result;
  });
}
