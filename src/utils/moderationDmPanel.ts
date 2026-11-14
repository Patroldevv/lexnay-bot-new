import { randomBytes } from "node:crypto";
import { MessageFlags, type Guild, type Interaction, type Message, type ChatInputCommandInteraction, type ButtonInteraction } from "discord.js";
import { isModerationDmEntry, moderationDmEntryButton } from "./moderationDmEntry.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { getGuildLogSettings, logDestination } from "./guildLogSettings.js";
import { defaultModerationDmTemplate, getModerationDmSettings, moderationDmStats, moderationDmVariables, renderModerationDm, requireModerationDmManager, saveModerationDmSettings, sendModerationDm } from "./moderationDmService.js";

interface Session { owner: string; guild: string; message: string; revision: number; configRevision: number; expires: number; busy: boolean }
const sessions = new Map<string, Session>();
const prefix = "lexnay-ceza-dm:";
export const isModerationDmComponent = (id: string) => id.startsWith(prefix) || isModerationDmEntry(id);
const panel = (title: string, content: string, controls: Record<string, unknown>[] = []) => ({ flags: componentsV2Flags, allowedMentions: { parse: [] }, components: [container(textDisplay(`## ${emojiMention(emojiler.common.message)} ${title}`), textDisplay(content), ...controls)] });
const row = (...components: Record<string, unknown>[]) => ({ type: 1, components });
const cid = (token: string, s: Session, action: string) => `${prefix}${token}:${s.revision}:${action}`;
function button(token: string, s: Session, action: string, label: string, icon: keyof typeof emojiler.common, style = 2) { return { type: 2, custom_id: cid(token, s, action), label, style, emoji: emojiObject(emojiler.common[icon]) }; }
async function render(guild: Guild, token: string, s: Session) {
  const settings = await getModerationDmSettings(guild.id), stats = moderationDmStats(guild.id);
  s.configRevision = settings.revision;
  const log = logDestination(await getGuildLogSettings(guild.id, true), "moderation");
  return panel("Ceza DM Ayarları", [
    `Durum: **${settings.enabled ? "Açık" : "Kapalı"}**`,
    `Gönderilemeyen DM logu: ${log ? `<#${log}>` : "Ayarlanmamış / kapalı. log-ayar panelinden Moderasyon logunu açın."}`,
    `Son 24 saat (denemeler dahil): **${stats.sent} gönderildi**, **${stats.failed} başarısız**, **${stats.disabled} kapalı**, **${stats.pending} sonucu bekleniyor/belirsiz**.`,
    `**Mesaj şablonu**\n${settings.template}`,
    `**Değişkenler:** ${moderationDmVariables.map(v => `\`{${v}}\``).join(", ")}`,
    "Ban/kick bildirimi işlemden önce, diğer ceza bildirimleri başarıdan sonra gider. DM hatası ceza işlemini durdurmaz. 90 günü aşan teslimat kayıtları sınırlı turlarla temizlenir; otomatik yeniden gönderim yapılmaz.",
    "Deneme yalnızca size gönderilir; sistem kapalı olsa da ayarı değiştirmeden denenebilir."
  ].join("\n\n"), [
    row(button(token, s, "toggle", settings.enabled ? "Ceza DM Kapat" : "Ceza DM Aç", settings.enabled ? "reject" : "active", 1), button(token, s, "template", "Mesajı Düzenle", "edit")),
    row(button(token, s, "preview", "Önizle", "search"), button(token, s, "test", "Kendime Deneme Gönder", "message")),
    row(button(token, s, "reset", "Varsayılan Mesaja Dön", "list"), button(token, s, "refresh", "Yenile", "refresh"))
  ]);
}
export async function showModerationDmPanel(source: Message | ChatInputCommandInteraction | ButtonInteraction): Promise<void> {
  if ("user" in source && !source.deferred && !source.replied) await source.deferReply({ flags: MessageFlags.Ephemeral });
  const respond = (p: unknown) => "user" in source ? source.editReply(p as never) : source.reply(p as never);
  if (!source.guild) { await respond(panel("Ceza DM", "Bu komut yalnızca sunucuda kullanılabilir.")); return; }
  const owner = "user" in source ? source.user.id : source.author.id;
  try { await requireModerationDmManager(source.guild, owner); }
  catch (error) { await respond(panel("Yetki Gerekli", error instanceof Error ? error.message : "Sunucuyu Yönet yetkisi gerekir.")); return; }
  for (const [id, old] of sessions) if (old.expires < Date.now()) sessions.delete(id);
  if (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
  const token = randomBytes(8).toString("hex"), s: Session = { owner, guild: source.guild.id, message: "", revision: 0, configRevision: 0, expires: Date.now() + 600_000, busy: false };
  const sent = await respond(await render(source.guild, token, s));
  s.message = "user" in source ? (await source.fetchReply()).id : (sent as Message).id;
  sessions.set(token, s);
}
export async function handleModerationDmComponent(interaction: Interaction): Promise<void> {
  if (!interaction.isButton() && !interaction.isModalSubmit()) return;
  if (interaction.isButton() && isModerationDmEntry(interaction.customId)) {
    if (interaction.customId !== moderationDmEntryButton(interaction.user.id).custom_id) {
      await interaction.reply({ ...panel("Ceza DM", "Bu ceza paneli size ait değil."), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
      return;
    }
    await showModerationDmPanel(interaction);
    return;
  }
  const [, token, rawRevision, action] = interaction.customId.split(":"), s = sessions.get(token ?? "");
  const reject = (content: string) => interaction.reply({ ...panel("Ceza DM", content), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
  if (!s || s.owner !== interaction.user.id || s.guild !== interaction.guildId || s.message !== interaction.message?.id || s.revision !== Number(rawRevision) || s.busy || s.expires < Date.now()) { await reject("Bu panel size ait değil, eski veya işlemi devam ediyor. Komutu yeniden açın."); return; }
  const guild = interaction.guild!; s.busy = true;
  try {
    const opensModal = interaction.isButton() && action === "template";
    if (!opensModal) await interaction.deferUpdate();
    await requireModerationDmManager(guild, s.owner);
    const current = await getModerationDmSettings(guild.id);
    if (action !== "refresh" && current.revision !== s.configRevision) throw new Error("Ayarlar başka panelden değişti. Önce Yenile kullanın.");
    if (opensModal) {
      await interaction.showModal({ custom_id: cid(token!, s, "save-template"), title: "Ceza DM Mesajı", components: [{ type: 1, components: [{ type: 4, custom_id: "template", label: "Mesaj (değişkenler panelde listelenir)", style: 2, value: current.template, required: true, max_length: 1200 }] }] } as never); return;
    }
    if (interaction.isButton()) {
      if (action === "toggle") await saveModerationDmSettings(guild.id, { enabled: !current.enabled }, s.configRevision);
      else if (action === "reset") await saveModerationDmSettings(guild.id, { template: defaultModerationDmTemplate }, s.configRevision);
      else if (action === "preview" || action === "test") {
        const input = { key: `dm-test:${interaction.id}`, targetId: s.owner, actorId: s.owner, action: "test", reason: "Bu bir ceza DM önizleme/deneme mesajıdır; gerçek bir ceza uygulanmadı.", phase: "after" as const, durationMs: 60_000, test: true };
        if (action === "preview") await interaction.followUp({ ...renderModerationDm(guild, current.template, input), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
        else {
          const result = await sendModerationDm(guild, input);
          await interaction.followUp({ ...panel("DM Denemesi", result.message), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
        }
      } else if (action !== "refresh") throw new Error("Geçersiz panel işlemi.");
    } else if (action === "save-template") {
      await saveModerationDmSettings(guild.id, { template: interaction.fields.getTextInputValue("template").trim() }, s.configRevision);
    } else throw new Error("Geçersiz form.");
    s.revision++;
    await interaction.editReply(await render(guild, token!, s) as never);
  } catch (error) {
    const payload = panel("Ceza DM İşlemi", error instanceof Error ? error.message : "İşlem tamamlanamadı.", [row(button(token!, s, "refresh", "Yenile", "refresh"))]);
    if (interaction.deferred || interaction.replied) await interaction.editReply(payload as never);
    else if (interaction.isButton()) await interaction.update(payload as never);
    else await interaction.reply({ ...panel("Ceza DM İşlemi", error instanceof Error ? error.message : "İşlem tamamlanamadı."), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
  } finally { s.busy = false; }
}
