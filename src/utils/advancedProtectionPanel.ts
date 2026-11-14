import { randomBytes } from "node:crypto";
import { ComponentType, MessageFlags, PermissionFlagsBits as P, TextInputStyle, type ChatInputCommandInteraction, type Guild, type Interaction, type Message } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { ProtectionInputError, describeStep, formatSteps, getAdvancedProtection, parseBotIds, parseSteps, saveAdvancedProtection, type AdvancedProtectionPatch } from "./advancedProtection.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { endRaid, raidBlocker, raidStatus } from "./raidService.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";

type Source = ChatInputCommandInteraction | Message;
type Session = { owner: string; guild: string; message: string; expires: number; busy: boolean };

const prefix = "lexnay-advprot:";
const sessions = new Map<string, Session>();
export const isAdvancedProtectionComponent = (id: string) => id.startsWith(prefix);

const onOff = (value: boolean) => (value ? "**Açık**" : "Kapalı");
const minutes = (value: number) => (value ? `${value} dk` : "süresiz");
const button = (id: string, label: string, style = 2, disabled = false) => ({ type: ComponentType.Button, custom_id: id, label, style, disabled });
const row = (...components: Record<string, unknown>[]) => ({ type: ComponentType.ActionRow, components });
const field = (id: string, label: string, value: string, required = true, style: TextInputStyle = TextInputStyle.Short) =>
  ({ type: ComponentType.ActionRow, components: [{ type: ComponentType.TextInput, custom_id: id, label, style, required, value, max_length: style === TextInputStyle.Paragraph ? 1500 : 12 }] });

export async function canManageAdvancedProtection(guild: Guild, userId: string): Promise<boolean> {
  if (isOwner(userId) || userId === guild.ownerId) return true;
  const member = await guild.members.fetch(userId).catch(() => null);
  return Boolean(member?.permissions.has(P.Administrator) || member?.permissions.has(P.ManageGuild));
}

async function render(guild: Guild, token: string) {
  const config = getAdvancedProtection(guild.id);
  const raid = raidStatus(guild.id);
  const blocker = await raidBlocker(guild.id);
  const id = (action: string) => `${prefix}${token}:${action}`;
  const raidLine = raid
    ? `🔴 **Raid modu AÇIK** — kalan ${Math.max(1, Math.ceil((raid.until - Date.now()) / 60_000))} dk, ${raid.jailed} üye jail'e alındı${raid.failed ? `, ${raid.failed} işlem başarısız` : ""}.`
    : "Raid modu şu an kapalı.";
  const sections = [
    `### Raid Koruması — ${onOff(config.raid.enabled)}\n${config.raid.windowSeconds} saniyede ${config.raid.joinLimit}'den fazla üye katılırsa ${config.raid.durationMinutes} dk boyunca yeni katılanlar otomatik jail'e alınır.\nJail süresi: **${minutes(config.raid.jailMinutes)}** · Hesap yaşı filtresi: **${config.raid.accountAgeDays ? `${config.raid.accountAgeDays} günden yeni hesaplar` : "tüm üyeler"}**\n${raidLine}${blocker ? `\n⚠️ ${blocker}` : ""}`,
    `### Kademeli Ceza — ${onOff(config.escalation.enabled)}\nKoruma kuralını ihlal edenler ${config.escalation.windowMinutes} dk içindeki ihlal sayısına göre cezalandırılır. Art arda gelen mesajlar ${config.escalation.strikeCooldownSeconds} sn içinde tek ihlal sayılır.\nUyarı işlemi moderasyon sicili oluşturur: ${onOff(config.escalation.recordWarns)}\n${config.escalation.steps.map(step => `• ${describeStep(step)}`).join("\n") || "Basamak tanımlı değil."}`,
    `### Bot Mesajı Taraması — ${onOff(config.bots.enabled)}\nLink, spam, etiket ve @everyone kuralları botlara da uygulanır (komut yanıtları hariç). İzinli bot: **${config.bots.allowedBotIds.length}**\nBotlarda yalnızca atma ve yasaklama basamakları uygulanır.`,
    `### Yetkili Flood Sınırı — ${onOff(config.staff.enabled)}\nMesajları Yönet vb. yetkisi olanlar normal limitlerden muaftır ancak spam limitinin **${config.staff.multiplier}** katını aşarsa mesajları silinir ve ${config.staff.timeoutSeconds} sn zamanaşımı denenir. Spam koruması açık olmalıdır.`
  ];
  return {
    flags: componentsV2Flags,
    allowedMentions: { parse: [] },
    components: [container(
      textDisplay("## Gelişmiş Koruma"), textDisplay(sections.join("\n\n")),
      row(button(id("raid-toggle"), config.raid.enabled ? "Raid Korumasını Kapat" : "Raid Korumasını Aç", config.raid.enabled ? 4 : 3), button(id("raid-settings"), "Raid Ayarları"), button(id("raid-end"), "Raid Modunu Bitir", 2, !raid)),
      row(button(id("esc-toggle"), config.escalation.enabled ? "Kademeli Cezayı Kapat" : "Kademeli Cezayı Aç", config.escalation.enabled ? 4 : 3), button(id("esc-warns"), config.escalation.recordWarns ? "Uyarı Sicilini Kapat" : "Uyarı Sicilini Aç"), button(id("esc-steps"), "Basamakları Düzenle")),
      row(button(id("bots-toggle"), config.bots.enabled ? "Bot Taramasını Kapat" : "Bot Taramasını Aç", config.bots.enabled ? 4 : 3), button(id("bots-allow"), "İzinli Botlar")),
      row(button(id("staff-toggle"), config.staff.enabled ? "Yetkili Sınırını Kapat" : "Yetkili Sınırını Aç", config.staff.enabled ? 4 : 3), button(id("staff-settings"), "Yetkili Ayarları"), button(id("refresh"), "Yenile"))
    )]
  };
}

export async function showAdvancedProtectionPanel(source: Source): Promise<void> {
  const guild = source.guild;
  const user = "user" in source ? source.user : source.author;
  const respond = (payload: unknown) => ("user" in source ? source.reply(payload as never) : source.reply(payload as never));
  const text = (content: string) => ({ flags: componentsV2Flags, components: [container(textDisplay(content))], allowedMentions: { parse: [] } });
  if (!guild) { await respond(text("Bu komut yalnız sunucuda kullanılabilir.")); return; }
  if (!await canManageAdvancedProtection(guild, user.id)) { await respond(text("Gelişmiş koruma ayarları için **Sunucuyu Yönet** yetkisi gerekiyor.")); return; }
  for (const [key, value] of sessions) if (value.expires < Date.now()) sessions.delete(key);
  if (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
  const token = randomBytes(8).toString("hex");
  const result = await respond(await render(guild, token));
  const message = "user" in source ? await source.fetchReply() : (result as Message);
  sessions.set(token, { owner: user.id, guild: guild.id, message: message.id, expires: Date.now() + 600_000, busy: false });
}

export async function handleAdvancedProtectionComponent(interaction: Interaction, _client: LexnayClient): Promise<void> {
  if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
  const [token = "", action = ""] = interaction.customId.slice(prefix.length).split(":");
  const s = sessions.get(token);
  const reject = async (content: string) => {
    const payload = { flags: componentsV2Flags | MessageFlags.Ephemeral, components: [container(textDisplay(content))], allowedMentions: { parse: [] } };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload as never); else await interaction.reply(payload as never);
  };
  const messageId = interaction.isModalSubmit() ? interaction.message?.id : interaction.message.id;
  if (!s || s.owner !== interaction.user.id || s.guild !== interaction.guildId || s.expires < Date.now() || s.busy || (messageId && s.message !== messageId)) {
    await reject("Bu panel size ait değil, süresi doldu veya işlem sürüyor. Komutu yeniden çalıştırın."); return;
  }
  const guild = interaction.guild!;
  s.busy = true;
  try {
    if (!await canManageAdvancedProtection(guild, interaction.user.id)) { await reject("Bu işlem için güncel yönetim yetkiniz bulunmuyor."); return; }
    const config = getAdvancedProtection(guild.id);
    const save = (patch: AdvancedProtectionPatch) => saveAdvancedProtection(guild.id, patch);

    if (interaction.isButton()) {
      const forms: Record<string, { title: string; components: Record<string, unknown>[] }> = {
        "raid-settings": { title: "Raid Ayarları", components: [
          field("joinLimit", "Katılım limiti (2–100)", String(config.raid.joinLimit)),
          field("windowSeconds", "Zaman aralığı, saniye (3–300)", String(config.raid.windowSeconds)),
          field("durationMinutes", "Raid modu süresi, dakika (1–1440)", String(config.raid.durationMinutes)),
          field("jailMinutes", "Jail süresi, dakika (0 = süresiz)", String(config.raid.jailMinutes)),
          field("accountAgeDays", "Yalnız bu günden yeni hesap (0 = hepsi)", String(config.raid.accountAgeDays))] },
        "esc-steps": { title: "Kademeli Ceza Basamakları", components: [
          field("steps", "İhlal:işlem:saniye — virgülle ayırın", formatSteps(config.escalation.steps), true, TextInputStyle.Paragraph),
          field("windowMinutes", "İhlal penceresi, dakika (1–1440)", String(config.escalation.windowMinutes)),
          field("strikeCooldownSeconds", "Tek ihlal sayılma süresi, sn (5–600)", String(config.escalation.strikeCooldownSeconds))] },
        "bots-allow": { title: "İzinli Botlar", components: [field("ids", "Bot ID'leri (boşluk veya virgülle)", config.bots.allowedBotIds.join(" "), false, TextInputStyle.Paragraph)] },
        "staff-settings": { title: "Yetkili Flood Ayarları", components: [
          field("multiplier", "Limit çarpanı (2–10)", String(config.staff.multiplier)),
          field("timeoutSeconds", "Zamanaşımı süresi, saniye (10+)", String(config.staff.timeoutSeconds))] }
      };
      const form = forms[action];
      if (form) { await interaction.showModal({ custom_id: `${prefix}${token}:${action}-submit`, ...form } as never); return; }
      if (action === "raid-toggle") {
        if (!config.raid.enabled) {
          const blocker = await raidBlocker(guild.id);
          if (blocker) { await reject(blocker); return; }
        }
        save({ raid: { enabled: !config.raid.enabled } });
      } else if (action === "raid-end") {
        if (!endRaid(guild.id)) { await reject("Şu an açık bir raid modu yok."); return; }
      } else if (action === "esc-toggle") save({ escalation: { enabled: !config.escalation.enabled } });
      else if (action === "esc-warns") save({ escalation: { recordWarns: !config.escalation.recordWarns } });
      else if (action === "bots-toggle") save({ bots: { enabled: !config.bots.enabled } });
      else if (action === "staff-toggle") save({ staff: { enabled: !config.staff.enabled } });
      else if (action !== "refresh") { await reject("Geçersiz işlem."); return; }
    } else if (interaction.isModalSubmit()) {
      const value = (key: string) => interaction.fields.getTextInputValue(key).trim();
      const whole = (key: string) => { const raw = value(key); if (!/^\d+$/.test(raw)) throw new ProtectionInputError("Sayı alanlarına yalnızca tam sayı yazın."); return Number(raw); };
      if (action === "raid-settings-submit") save({ raid: { joinLimit: whole("joinLimit"), windowSeconds: whole("windowSeconds"), durationMinutes: whole("durationMinutes"), jailMinutes: whole("jailMinutes"), accountAgeDays: whole("accountAgeDays") } });
      else if (action === "esc-steps-submit") save({ escalation: { steps: parseSteps(value("steps")), windowMinutes: whole("windowMinutes"), strikeCooldownSeconds: whole("strikeCooldownSeconds") } });
      else if (action === "bots-allow-submit") save({ bots: { allowedBotIds: parseBotIds(value("ids")) } });
      else if (action === "staff-settings-submit") save({ staff: { multiplier: whole("multiplier"), timeoutSeconds: whole("timeoutSeconds") } });
      else { await reject("Geçersiz form."); return; }
    }
    s.expires = Date.now() + 600_000;
    const payload = await render(guild, token);
    if (interaction.isModalSubmit() && !interaction.isFromMessage()) await reject("Formun bağlı olduğu mesaj bulunamadı."); else await (interaction as { update(payload: never): Promise<unknown> }).update(payload as never);
  } catch (error) {
    // Validation errors are meant for the admin; unexpected failures are logged.
    const known = error instanceof ProtectionInputError;
    if (!known) logger.error("Gelişmiş koruma paneli işlenemedi.", error);
    await reject(known ? error.message : "İşlem tamamlanamadı. Birazdan tekrar deneyin.");
  } finally { s.busy = false; }
}
