import { clip } from "./text.js";
import { randomBytes } from "node:crypto";
import { MessageFlags, type Guild, type Interaction, type Role } from "discord.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { applySelfRoles, requireLiveRolePanel, rolePanelModeNames, type RolePanelRecord } from "./rolePanelService.js";

export const roleRow = (...components: Record<string, unknown>[]) => ({ type: 1, components });
export function roleButton(id: string, label: string, icon: keyof typeof emojiler.common = "user", style = 2, disabled = false) { return { type: 2, custom_id: id, label: clip(label, 80), style, disabled, emoji: emojiObject(emojiler.common[icon]) }; }
export function rolePayload(title: string, content: string, controls: Record<string, unknown>[] = []) { return { flags: componentsV2Flags, allowedMentions: { parse: [] }, components: [container(textDisplay(`## ${emojiMention(emojiler.common.user)} ${title}`), textDisplay(content), ...controls)] }; }
const prefix = "lexnay-roles:";
export const isPublicRoleComponent = (id: string) => id.startsWith(`${prefix}p:`) || id.startsWith(`${prefix}u:`);
interface Session { owner: string; guild: string; panel: string; publishedRevision: number; message: string; page: number; revision: number; busy: boolean; expires: number }
const sessions = new Map<string, Session>();
function rememberSession(token: string, session: Session): void {
  for (const [id, old] of sessions) if (old.expires < Date.now()) sessions.delete(id);
  if (!sessions.has(token) && sessions.size >= 1000) sessions.delete(sessions.keys().next().value!);
  sessions.set(token, session);
}
function roleControls(r: RolePanelRecord, roles: Map<string, Role>, page: number, cid: (action: string) => string, held?: Set<string>, preview = false) {
  const c = r.published!, size = c.kind === "menu" ? 60 : 20, entries = c.roleIds.slice(page * size, (page + 1) * size);
  const firstHeld = c.mode === "single" ? c.roleIds.find(id => held?.has(id)) : undefined;
  const controls: Record<string, unknown>[] = [];
  if (c.kind === "menu") {
    for (let group = 0; group < 4; group++) {
      const ids = entries.slice(group * 15, group * 15 + 15);
      if (!ids.length) break;
      controls.push(roleRow({ type: 3, custom_id: cid(`m-${page}-${group}`), disabled: preview, min_values: c.mode === "toggle" || c.mode === "single" ? 0 : 1, max_values: c.mode === "single" ? 1 : ids.length, placeholder: `${page * 60 + group * 15 + 1}–${page * 60 + group * 15 + ids.length}: ${c.mode === "remove" ? "Kaldırılacak rolleri seç" : c.mode === "add" ? "Alınacak rolleri seç" : "Bu menüde taşıyacağın rolleri seç"}`, options: ids.map(id => ({ label: (roles.get(id)?.name ?? "Silinmiş rol").slice(0, 100), value: id, emoji: emojiObject(emojiler.common.user), default: Boolean(c.mode === "single" ? id === firstHeld : c.mode === "toggle" && held?.has(id)) })) }));
    }
  } else {
    for (let start = 0; start < entries.length; start += 5) controls.push(roleRow(...entries.slice(start, start + 5).map((id, index) => roleButton(cid(`b-${page * 20 + start + index}`), roles.get(id)?.name ?? "Silinmiş rol", held?.has(id) ? "approve" : "user", held?.has(id) ? 3 : 2, preview))));
  }
  return controls;
}
export function renderPublishedRolePanel(r: RolePanelRecord, roles: Map<string, Role>, preview = false) {
  const c = r.published!;
  const cid = (action: string) => `${prefix}p:${r.id}:${r.publishedRevision}:${action}`;
  return rolePayload(c.title, `${c.description}\n\nMod: **${rolePanelModeNames[c.mode]}** | Seçim: **${c.minRoles}–${c.maxRoles}**\n${c.kind === "menu" && c.mode === "toggle" ? "Her menüde taşımak istediğin tüm rolleri seç; aynı menüde seçmediklerin kaldırılır. Diğer menüler korunur.\n" : ""}Kendi rollerini ve diğer sayfaları görmek için **Rollerimi Yönet** düğmesini kullan.`, [...roleControls(r, roles, 0, cid, undefined, preview), roleRow(roleButton(cid("open"), "Rollerimi Yönet", "list", 1, preview))]);
}
async function renderPersonal(guild: Guild, token: string, s: Session, notice = "") {
  const r = requireLiveRolePanel(guild.id, s.panel, s.publishedRevision), c = r.published!;
  const member = await guild.members.fetch({ user: s.owner, force: true }), roles = await guild.roles.fetch();
  const pages = Math.max(1, Math.ceil(c.roleIds.length / (c.kind === "menu" ? 60 : 20)));
  s.page = Math.max(0, Math.min(s.page, pages - 1));
  const cid = (action: string) => `${prefix}u:${token}:${s.revision}:${action}`;
  const held = new Set(c.roleIds.filter(id => member.roles.cache.has(id)));
  const controls = roleControls(r, roles, s.page, cid, held);
  controls.push(roleRow(roleButton(cid("prev"), "Önceki", "list", 2, s.page === 0), roleButton(cid("refresh"), "Yenile", "refresh"), roleButton(cid("next"), "Sonraki", "list", 2, s.page === pages - 1)));
  if (c.minRoles === 0 && c.mode !== "add") controls.push(roleRow(roleButton(cid("clear"), "Bu Paneldeki Rollerimi Kaldır", "reject", 4)));
  return rolePayload(c.title, `${notice ? `${notice}\n\n` : ""}Sayfa **${s.page + 1}/${pages}** | Taşıdığın panel rolü: **${held.size}** | Seçim sınırı: **${c.minRoles}–${c.maxRoles}**\nMod: **${rolePanelModeNames[c.mode]}**\n${c.kind === "menu" && c.mode === "toggle" ? "Bir menüde taşımak istediğin tüm rolleri işaretle. Diğer menü ve sayfalardaki rollerin korunur." : "İşlemler yalnız bu paneldeki rollerini değiştirir."}`, controls);
}
export async function handlePublicRoleComponent(interaction: Interaction): Promise<void> {
  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;
  const parts = interaction.customId.split(":"), type = parts[1], token = parts[2]!, revision = Number(parts[3]), action = parts[4]!;
  const deny = (message: string) => interaction.reply({ ...rolePayload("Rol İşlemi", message), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
  if (!interaction.guild || !Number.isSafeInteger(revision)) { await deny("Bu etkileşim geçerli bir sunucu paneline ait değil."); return; }
  let s: Session, sessionToken: string;
  if (type === "p") {
    let r: RolePanelRecord;
    try { r = requireLiveRolePanel(interaction.guild.id, token, revision); }
    catch (error) { await deny((error as Error).message); return; }
    if (r.messageId !== interaction.message.id || r.channelId !== interaction.channelId) { await deny("Bu düğme panelin yayınlandığı mesaja ait değil."); return; }
    sessionToken = randomBytes(8).toString("hex");
    s = { owner: interaction.user.id, guild: interaction.guild.id, panel: token, publishedRevision: revision, message: "", page: 0, revision: 0, busy: true, expires: Date.now() + 600_000 };
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } else {
    const found = sessions.get(token);
    if (!found || found.owner !== interaction.user.id || found.guild !== interaction.guild.id || found.message !== interaction.message.id || found.expires < Date.now() || found.revision !== revision || found.busy) { await deny("Bu kişisel panel sana ait değil, eski veya işlemi devam ediyor. Rollerimi Yönet düğmesini yeniden kullan."); return; }
    s = found; sessionToken = token; s.busy = true;
    try { await interaction.deferUpdate(); }
    catch (error) { s.busy = false; throw error; }
  }
  let outcome = "";
  const respond = async (payload: ReturnType<typeof rolePayload>) => {
    const sent = await interaction.editReply(payload as never);
    s.message = sent.id;
    rememberSession(sessionToken, s);
  };
  try {
    const r = requireLiveRolePanel(interaction.guild.id, s.panel, s.publishedRevision), c = r.published!;
    let notice = "";
    if (["prev", "next", "refresh", "open"].includes(action)) {
      if (type === "p" && action !== "open") throw new Error("Geçersiz public işlem.");
      if (action === "prev") s.page--; if (action === "next") s.page++;
    } else {
      let shown: string[] = [], selected: string[] = [], operation: "button" | "menu" | "clear";
      if (action === "clear" && type === "u" && interaction.isButton()) operation = "clear";
      else if (action.startsWith("b-") && interaction.isButton() && c.kind === "buttons") {
        const index = Number(action.slice(2));
        const first = type === "p" ? 0 : s.page * 20;
        if (!Number.isInteger(index) || index < first || index >= first + 20 || !c.roleIds[index]) throw new Error("Rol bu sayfada bulunmuyor.");
        operation = "button"; shown = [c.roleIds[index]!]; selected = shown;
      } else if (action.startsWith("m-") && interaction.isStringSelectMenu() && c.kind === "menu") {
        const [, p, g] = action.split("-"), page = Number(p), group = Number(g);
        if (page !== (type === "p" ? 0 : s.page) || !Number.isInteger(group) || group < 0 || group > 3) throw new Error("Bu menü güncel sayfaya ait değil.");
        shown = c.roleIds.slice(page * 60 + group * 15, page * 60 + group * 15 + 15);
        if (!shown.length || interaction.values.some(id => !shown.includes(id))) throw new Error("Seçim bu menüde bulunmuyor.");
        selected = interaction.values; operation = "menu";
      } else throw new Error("Geçersiz rol işlemi.");
      const result = await applySelfRoles(interaction.guild, { id: r.id, revision: r.publishedRevision, userId: interaction.user.id, interactionId: interaction.id, action: operation, shown, selected });
      notice = result.message;
      outcome = result.message;
    }
    s.revision++;
    await respond(await renderPersonal(interaction.guild, sessionToken, s, notice));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Rol işlemi tamamlanamadı.";
    s.revision++;
    let payload: ReturnType<typeof rolePayload>;
    try {
      if (outcome) throw error;
      payload = await renderPersonal(interaction.guild, sessionToken, s, message);
    } catch {
      payload = rolePayload("Rol İşlemi", outcome ? `${outcome}\n\nGörünüm yenilenemedi. Rol düğmesine tekrar basmadan önce Yenile ile güncel durumu kontrol et.` : message, [roleRow(roleButton(`${prefix}u:${sessionToken}:${s.revision}:refresh`, "Yenile", "refresh"))]);
    }
    await respond(payload);
  } finally { s.busy = false; }
}
