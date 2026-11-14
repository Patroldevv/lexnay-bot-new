import { clip } from "./text.js";
import { randomBytes } from "node:crypto";
import { MessageFlags, PermissionFlagsBits as P, type Guild, type Interaction, type Message, type ChatInputCommandInteraction } from "discord.js";
import { emojiObject, emojiler } from "../emojiler.js";
import { createRolePanel, deleteRolePanel, getRolePanel, listRolePanels, publishRolePanel, requireRolePanelManager, safeSelfRole, saveRolePanel, setRolePanelActive, rolePanelModeNames, type RolePanelConfig, type RolePanelRecord, type RolePanelMode } from "./rolePanelService.js";
import { renderPublishedRolePanel, roleButton, rolePayload, roleRow } from "./rolePanelPublic.js";
import { componentsV2Flags } from "./componentsV2.js";

type Picker = "roleIds" | "requiredRoleIds" | "blockedRoleIds" | "channelId" | "logChannelId";
type View = "list" | "home" | "delete" | Picker;
interface Session { owner: string; guild: string; message: string; revision: number; configRevision: number; expires: number; busy: boolean; panelId: string; view: View; page: number; choices?: { id: string; name: string }[]; shown?: string[][] }
const sessions = new Map<string, Session>();
const isPicker = (view: View): view is Picker => ["roleIds", "requiredRoleIds", "blockedRoleIds", "channelId", "logChannelId"].includes(view);
const titles: Record<Picker, string> = { roleIds: "Sunulan Roller", requiredRoleIds: "Gerekli Roller", blockedRoleIds: "Yasaklı Roller", channelId: "Yayın Kanalı", logChannelId: "Log Kanalı" };
const prefix = "lexnay-role-admin:";
export const isRolePanelAdminComponent = (id: string) => id.startsWith(prefix);
const cid = (t: string, s: Session, action: string) => `${prefix}${t}:${s.revision}:${action}`;
const input = (id: string, label: string, value: string, max = 100, paragraph = false) => ({ type: 1, components: [{ type: 4, custom_id: id, label, value, required: true, style: paragraph ? 2 : 1, max_length: max }] });
async function choicesFor(guild: Guild, actorId: string, view: Picker) {
  const actor = await requireRolePanelManager(guild, actorId), bot = await guild.members.fetchMe();
  if (view === "channelId" || view === "logChannelId") {
    const channels = await guild.channels.fetch();
    return [...channels.values()].filter(c => c && [0, 5].includes(c.type) && c.permissionsFor(bot)?.has(P.ViewChannel | P.SendMessages) && c.permissionsFor(actor)?.has(P.ViewChannel | P.SendMessages))
      .sort((a, b) => a!.position - b!.position || a!.id.localeCompare(b!.id)).map(c => ({ id: c!.id, name: c!.name }));
  }
  const roles = await guild.roles.fetch();
  return [...roles.values()].filter(r => r.id !== guild.id && (view !== "roleIds" || safeSelfRole(r, guild, bot, actor)))
    .sort((a, b) => b.position - a.position || a.id.localeCompare(b.id)).map(r => ({ id: r.id, name: r.name }));
}
async function render(guild: Guild, token: string, s: Session) {
  const b = (action: string, label: string, icon: keyof typeof emojiler.common = "list", style = 2, disabled = false) => roleButton(cid(token, s, action), label, icon, style, disabled);
  if (s.view === "list") {
    const panels = listRolePanels(guild.id), pages = Math.max(1, Math.ceil(panels.length / 5));
    s.page = Math.max(0, Math.min(s.page, pages - 1));
    const page = panels.slice(s.page * 5, s.page * 5 + 5), controls: Record<string, unknown>[] = [];
    if (page.length) controls.push(roleRow({ type: 3, custom_id: cid(token, s, "select-panel"), placeholder: "Düzenlenecek paneli seçin", options: page.map(p => ({ label: clip(p.draft.name, 100), value: p.id, description: `${p.draft.kind === "menu" ? "Menü" : "Buton"} | ${p.active ? "Yayında" : "Kapalı/taslak"} | ${p.draft.roleIds.length} rol`, emoji: emojiObject(emojiler.common.user) })) }));
    s.shown = [page.map(p => p.id)];
    controls.push(roleRow(b("new-menu", "Menü Paneli Oluştur", "approve", 1), b("new-buttons", "Buton Paneli Oluştur", "approve", 1)));
    controls.push(roleRow(b("prev", "Önceki", "list", 2, s.page === 0), b("refresh", "Yenile", "refresh"), b("next", "Sonraki", "list", 2, s.page === pages - 1)));
    return rolePayload("Menü ve Buton Rol Panelleri", `Sunucuda **${panels.length}/25** panel | Sayfa **${s.page + 1}/${pages}**\n${page.map(p => `**${p.draft.name}** — ${p.active ? "Yayında" : "Kapalı / taslak"}`).join("\n") || "Henüz panel yok. Aşağıdan bir panel oluşturun."}\n\nTaslakta değişiklik yapın, önizleyin ve Yayınla/Güncelle ile uygulayın.`, controls);
  }
  const r = getRolePanel(guild.id, s.panelId), c = r.draft;
  s.configRevision = r.revision;
  if (s.view === "delete") return rolePayload("Paneli Sil", `**${c.name}** panelinin ayarları silinecek, yayındaki etkileşimleri duracak. Üyelerin mevcut rolleri korunacak.\nOnaylıyor musunuz?`, [roleRow(b("delete-yes", "Paneli Sil", "reject", 4), b("home", "Vazgeç", "deny"))]);
  if (isPicker(s.view)) {
    const view = s.view, multi = !["channelId", "logChannelId"].includes(view);
    if (!s.choices) s.choices = await choicesFor(guild, s.owner, view);
    const pages = Math.max(1, Math.ceil(s.choices.length / 60)); s.page = Math.max(0, Math.min(s.page, pages - 1));
    const page = s.choices.slice(s.page * 60, s.page * 60 + 60), raw = c[view], selected = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const controls: Record<string, unknown>[] = []; s.shown = [];
    for (let group = 0; group < 4; group++) {
      const entries = page.slice(group * 15, group * 15 + 15); if (!entries.length) break;
      s.shown.push(entries.map(e => e.id));
      controls.push(roleRow({ type: 3, custom_id: cid(token, s, `choose-${group}`), placeholder: `${s.page * 60 + group * 15 + 1}–${s.page * 60 + group * 15 + entries.length}: ${titles[view]}`, min_values: multi ? 0 : 1, max_values: multi ? entries.length : 1, options: entries.map(e => ({ label: clip(e.name, 100), value: e.id, default: selected.includes(e.id), emoji: emojiObject(multi ? emojiler.common.user : emojiler.common.channel) })) }));
    }
    controls.push(roleRow(b("prev", "Önceki", "list", 2, s.page === 0), b("refresh", "Listeyi Yenile", "refresh"), b("next", "Sonraki", "list", 2, s.page === pages - 1)));
    controls.push(roleRow(b("clear-selection", "Seçimleri Temizle", "reject", 4), b("home", "Panele Dön", "list")));
    return rolePayload(titles[view], `Sayfa **${s.page + 1}/${pages}** | Toplam **${s.choices.length}** seçenek | Seçili: **${selected.length}${multi ? "/100" : ""}**\n${multi ? "Bir menüde yaptığınız seçim diğer menü ve sayfalardaki seçimleri korur." : "Kanalı seçtiğinizde taslağa kaydedilir."}\n${view === "requiredRoleIds" ? "Bu rollerden en az biri gerekir; boş liste herkese izin verir." : view === "blockedRoleIds" ? "Bu rollerden herhangi biri üyede varsa paneli kullanamaz." : ""}${page.length ? "" : "\nUygun seçenek bulunamadı."}`, controls);
  }
  return rolePayload(`Rol Paneli: ${c.name}`, `${c.description}\n\nGörünüm: **${c.kind === "menu" ? "Menü" : "Buton"}** | Mod: **${rolePanelModeNames[c.mode]}**\nSeçim sınırı: **${c.minRoles}–${c.maxRoles}** | Sunulan rol: **${c.roleIds.length}**\nGerekli rol: **${c.requiredRoleIds.length}** | Yasaklı rol: **${c.blockedRoleIds.length}**\nYayın kanalı: ${c.channelId ? `<#${c.channelId}>` : "Seçilmedi"}\nLog kanalı: ${c.logChannelId ? `<#${c.logChannelId}>` : "Kapalı"}\nYayın: **${r.active ? "Açık" : "Kapalı / taslak"}**${r.issue ? `\n${r.issue}` : ""}\n\nDüzenlemeler taslağa kaydedilir. Üyelere uygulamak için **Yayınla/Güncelle** kullanın.`, [
    roleRow(b("info", "Başlık ve Açıklama", "edit"), b("kind", "Görünümü Değiştir", "list"), b("limits", "Seçim Sınırı", "edit")),
    roleRow({ type: 3, custom_id: cid(token, s, "mode"), placeholder: "Rol alma/kaldırma davranışı", options: Object.entries(rolePanelModeNames).map(([value, label]) => ({ value, label, default: c.mode === value, emoji: emojiObject(emojiler.common.user) })) }),
    roleRow(b("roleIds", "Sunulan Roller", "user"), b("requiredRoleIds", "Gerekli Roller", "approve"), b("blockedRoleIds", "Yasaklı Roller", "reject")),
    roleRow(b("channelId", "Yayın Kanalı", "channel"), b("logChannelId", "Log Kanalı", "channel"), b("preview", "Önizle", "search")),
    roleRow(b("publish", "Yayınla/Güncelle", "approve", 1), b("active", r.active ? "Paneli Durdur" : "Yayını Aç", r.active ? "reject" : "active"), b("delete", "Sil", "reject", 4), b("refresh", "Yenile", "refresh"), b("list", "Listeye Dön", "list"))
  ]);
}
export async function showRolePanelAdmin(source: Message | ChatInputCommandInteraction): Promise<void> {
  if ("user" in source && !source.deferred && !source.replied) await source.deferReply({ flags: MessageFlags.Ephemeral });
  const reply = (p: unknown) => "user" in source ? source.editReply(p as never) : source.reply(p as never);
  if (!source.guild) { await reply(rolePayload("Rol Panelleri", "Bu komut yalnız sunucuda kullanılabilir.")); return; }
  const owner = "user" in source ? source.user.id : source.author.id;
  try { await requireRolePanelManager(source.guild, owner); }
  catch (error) { await reply(rolePayload("Yetki Gerekli", (error as Error).message)); return; }
  for (const [id, old] of sessions) if (old.expires < Date.now()) sessions.delete(id);
  if (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
  const token = randomBytes(8).toString("hex"), s: Session = { owner, guild: source.guild.id, message: "", revision: 0, configRevision: 0, expires: Date.now() + 600_000, busy: false, panelId: "", view: "list", page: 0 };
  const result = await reply(await render(source.guild, token, s));
  s.message = "user" in source ? (await source.fetchReply()).id : (result as Message).id;
  sessions.set(token, s);
}
export async function handleRolePanelAdmin(interaction: Interaction): Promise<void> {
  if (!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) return;
  const [, token, revision, action] = interaction.customId.split(":"), s = sessions.get(token ?? "");
  const deny = (message: string) => interaction.reply({ ...rolePayload("Rol Yönetimi", message), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
  if (!s || s.owner !== interaction.user.id || s.guild !== interaction.guildId || s.message !== interaction.message?.id || s.revision !== Number(revision) || s.busy || s.expires < Date.now()) { await deny("Bu panel size ait değil, eski veya işlemi devam ediyor. Komutu yeniden açın."); return; }
  const guild = interaction.guild!; s.busy = true;
  const opensModal = interaction.isButton() && ["info", "limits"].includes(action!);
  try {
    if (!opensModal) await interaction.deferUpdate();
    await requireRolePanelManager(guild, s.owner);
    if (action === "list") s.panelId = "";
    let r: RolePanelRecord | null = s.panelId ? getRolePanel(guild.id, s.panelId) : null;
    if (r && r.revision !== s.configRevision && !["refresh", "list", "home"].includes(action!)) throw new Error("Taslak başka panelden değişti. Önce Yenile kullanın.");
    if (interaction.isButton() && ["info", "limits"].includes(action!) && r) {
      await interaction.showModal({ custom_id: cid(token!, s, `save-${action}`), title: action === "info" ? "Panel Bilgileri" : "Seçim Sınırları", components: action === "info" ? [input("name", "Yönetim listesindeki adı", r.draft.name, 60), input("title", "Üyelere görünen başlık", r.draft.title, 100), input("description", "Açıklama", r.draft.description, 1500, true)] : [input("min", "En az (buton 0–1, menü 0–15)", String(r.draft.minRoles), 3), input("max", "En fazla (1–100; tek rol modunda 1)", String(r.draft.maxRoles), 3)] } as never);
      return;
    }
    if (opensModal) await interaction.deferUpdate();
    const save = async (patch: Partial<RolePanelConfig>) => { if (!r) throw new Error("Önce panel seçin."); r = await saveRolePanel(guild, s.owner, r.id, patch, s.configRevision); s.configRevision = r.revision; };
    if (interaction.isButton()) {
      if (action === "new-menu" || action === "new-buttons") { r = await createRolePanel(guild, s.owner, action === "new-menu" ? "menu" : "buttons"); s.panelId = r.id; s.configRevision = r.revision; s.view = "home"; s.page = 0; }
      else if (action === "list") { s.panelId = ""; s.view = "list"; s.page = 0; }
      else if (action === "home") { s.view = "home"; s.page = 0; }
      else if (action === "prev") s.page = Math.max(0, s.page - 1);
      else if (action === "next") s.page++;
      else if (action === "refresh") delete s.choices;
      else if (action && ["roleIds", "requiredRoleIds", "blockedRoleIds", "channelId", "logChannelId"].includes(action)) { s.view = action as Picker; s.page = 0; delete s.choices; }
      else if (action === "kind" && r) await save({ kind: r.draft.kind === "menu" ? "buttons" : "menu", minRoles: 0 });
      else if (action === "clear-selection" && isPicker(s.view)) await save({ [s.view]: ["channelId", "logChannelId"].includes(s.view) ? null : [] });
      else if (action === "delete") s.view = "delete";
      else if (action === "delete-yes" && s.view === "delete" && r) { await deleteRolePanel(guild, s.owner, r.id, s.configRevision); s.panelId = ""; s.view = "list"; s.page = 0; }
      else if (action === "active" && r) { await setRolePanelActive(guild, s.owner, r.id, !r.active, s.configRevision); }
      else if (action === "publish" && r) { await publishRolePanel(guild, s.owner, r.id, s.configRevision, renderPublishedRolePanel); }
      else if (action === "preview" && r) {
        const roles = await guild.roles.fetch();
        await interaction.followUp({ ...renderPublishedRolePanel({ ...r, published: r.draft }, roles, true), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
      } else throw new Error("Geçersiz panel işlemi.");
    } else if (interaction.isStringSelectMenu()) {
      if (action === "select-panel" && s.view === "list") {
        if (interaction.values.length !== 1 || !s.shown?.[0]?.includes(interaction.values[0]!)) throw new Error("Panel bu sayfada bulunmuyor.");
        s.panelId = interaction.values[0]!; s.view = "home"; s.page = 0; delete s.choices;
      } else if (action === "mode" && r) {
        const mode = interaction.values[0] as RolePanelMode;
        if (interaction.values.length !== 1 || !Object.hasOwn(rolePanelModeNames, mode)) throw new Error("Geçersiz mod.");
        await save({ mode, maxRoles: mode === "single" ? 1 : 100, minRoles: Math.min(r.draft.minRoles, 1) });
      } else if (action?.startsWith("choose-") && isPicker(s.view) && r) {
        const group = Number(action.slice(7)), shown = Number.isInteger(group) && group >= 0 && group < 4 ? s.shown?.[group] : undefined;
        const values = [...new Set(interaction.values)], view = s.view;
        if (!shown || values.some(id => !shown.includes(id))) throw new Error("Seçim bu menüde bulunmuyor.");
        const valid = new Set((await choicesFor(guild, s.owner, view)).map(c => c.id));
        if (values.some(id => !valid.has(id))) throw new Error("Bir rol veya kanal artık kullanılamıyor. Listeyi yenileyin.");
        if (view === "channelId" || view === "logChannelId") { if (values.length !== 1) throw new Error("Tek kanal seçin."); await save({ [view]: values[0]! }); }
        else { const next = [...r.draft[view].filter(id => !shown.includes(id)), ...values]; if (next.length > 100) throw new Error("En fazla 100 rol seçebilirsiniz."); await save({ [view]: next }); }
      } else throw new Error("Geçersiz menü.");
    } else if (interaction.isModalSubmit() && r) {
      if (action === "save-info") await save({ name: interaction.fields.getTextInputValue("name").trim(), title: interaction.fields.getTextInputValue("title").trim(), description: interaction.fields.getTextInputValue("description").trim() });
      else if (action === "save-limits") {
        const min = interaction.fields.getTextInputValue("min").trim(), max = interaction.fields.getTextInputValue("max").trim();
        if (!/^\d+$/.test(min) || !/^\d+$/.test(max)) throw new Error("Her kutuya tek bir tam sayı girin.");
        await save({ minRoles: Number(min), maxRoles: Number(max) });
      } else throw new Error("Geçersiz form.");
    }
    s.revision++;
    await interaction.editReply(await render(guild, token!, s) as never);
  } catch (error) {
    const payload = { ...rolePayload("Rol Yönetimi", error instanceof Error ? error.message : "İşlem tamamlanamadı.", [roleRow(roleButton(cid(token!, s, "refresh"), "Yenile", "refresh"), roleButton(cid(token!, s, "list"), "Listeye Dön", "list"))]), flags: componentsV2Flags | MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) await interaction.editReply({ ...payload, flags: componentsV2Flags } as never);
    else await interaction.reply(payload as never);
  } finally { s.busy = false; }
}
