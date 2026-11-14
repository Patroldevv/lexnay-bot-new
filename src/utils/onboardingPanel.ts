import { ButtonStyle, ChannelType, ComponentType, MessageFlags, PermissionFlagsBits as P, PermissionsBitField, type ChatInputCommandInteraction, type Guild, type Interaction, type Message } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import type { LexnayCommand } from "../types/command.js";
import { config } from "../config.js";
import { emojiMention, emojiler } from "../emojiler.js";
import { archiveRetentionDays } from "./guildLogArchive.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { safeHelpUrl } from "./helpPanel.js";
import { GUILD_RETENTION_DAYS, TERMS_VERSION, approveGuild, claimWelcome, getOnboarding, isGuildApproved, markGuildReturned } from "./onboarding.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";

type Source = ChatInputCommandInteraction | Message;
const prefix = "lexnay-onboard:";
export const isOnboardingComponent = (id: string) => id.startsWith(prefix);
const noticeCooldown = new Map<string, number>();

export { inviteUrl, recommendedPermissions } from "./invite.js";

const pages = [
  {
    id: "features", label: "Neler Yapar?", title: "Lexnay Neler Yapar?",
    body: [
      "**Moderasyon** — ban, kick, timeout, uyarı, ceza sicili, ceza DM'leri ve jail sistemi.",
      "**Koruma** — link, spam, büyük harf, emoji, etiket ve webhook filtreleri; Anti-Nuke, raid koruması, honeypot ve kademeli ceza.",
      "**Seviye ve İstatistik** — mesaj/ses XP'si, rank kartı, `l!u`, `l!me`, `l!top` istatistik kartları.",
      "**Topluluk** — çekiliş, destek talepleri (ticket), karşılama, rol panelleri, süreli roller, oto-cevap, AFK ve sunucu tagı ödülü.",
      "**Log** — mesaj, üye, rol, kanal ve ses olaylarının kayıtları.",
      "",
      "Koruma ve ceza sistemleri sunucu yöneticileri tarafından panellerden ayarlanır. Tüm komutlar için `l!yardım` yazın."
    ].join("\n")
  },
  {
    id: "privacy", label: "Veri ve Gizlilik", title: "Veri ve Gizlilik",
    body: [
      "**Hangi veriler işlenir?**",
      "• Botun çalışması için gerekli sunucu ayarları, ceza sicili, seviye/XP profilleri, bilet ve çekiliş kayıtları.",
      "• Etkinlik istatistikleri: üye, kanal ve gün bazında mesaj adedi ile ses süresi (en fazla 30 gün tutulur). Mesaj içeriği bu istatistiklerde saklanmaz.",
      "• Koruma sistemleri: kural ihlali sayaçları (üye ve kural bazında, 2 gün sonra silinir), isteğe bağlı küfür filtresi kelime listeleri ve ayarları.",
      "• Özel odalar: odanın sahibi, ve sahibin isteğe bağlı olarak hatırlanan oda ayarları (ad, limit, izinli/engelli üye kimlikleri).",
      `• Sunucuda mesaj silme/düzenleme logu açıksa, bu olayları göstermek için mesaj kopyası ${archiveRetentionDays} gün boyunca tutulur. Log kapalıysa mesaj içeriği saklanmaz.`,
      "",
      "**Mesaj içeriği neden okunur?** Koruma filtreleri, oto-cevap ve XP sistemi mesajı anlık işler; yalnızca yukarıda belirtilen amaçlarla kullanılır.",
      "**Paylaşım:** Veriler üçüncü taraf servislere gönderilmez. Bot yalnızca Discord'un kendi avatar sunucusuna erişir.",
      `**Silme:** Bot sunucudan çıkarılırsa o sunucunun verileri ${GUILD_RETENTION_DAYS} gün sonra kalıcı olarak silinir; bu sürede bot geri eklenirse silme iptal olur.`,
      "",
      "Onay, sunucunuzun bu bilgilendirmeyi okuduğunu ve botu bu koşullarla kullanmayı kabul ettiğini gösterir. Üyelerinizi botun mesaj ve ses etkinliğini işlediği konusunda bilgilendirmek sunucu yönetiminin sorumluluğundadır."
    ].join("\n")
  },
  {
    id: "setup", label: "Yetkiler ve Kurulum", title: "Yetkiler ve Kurulum",
    body: [
      "**Yönetici yetkisi gerekmez.** Bot yalnızca kullandığı yetkileri ister:",
      "Rolleri Yönet, Kanalları Yönet, Üyeleri At, Üyeleri Yasakla, Üyelere Zaman Aşımı Uygula, Mesajları Yönet, Denetim Kaydını Görüntüle, Webhook'ları Yönet, Üyeleri Taşı, Takma Adları Yönet ile mesaj gönderme yetkileri. Sunucuyu Yönet yalnızca çekilişlerdeki davet şartı için isteğe bağlıdır; verilmezse o özellik çalışmaz, bot geri kalan her şeyi yapar.",
      "",
      "**Önemli:** Bot rolünü, yönetmesini istediğiniz rollerin **üstüne** taşıyın. Jail, timeout, kick ve rol ödülleri rol sırasına bağlıdır.",
      "",
      "**Hızlı başlangıç**",
      "• `l!yardım` — tüm komutlar ve rehberler",
      "• `l!koruma` — koruma sistemleri · `l!raid` — raid ve kademeli ceza",
      "• `l!seviye panel` — seviye sistemi · `l!jail-ayar` — jail kurulumu",
      "• `l!bilgi` — bu bilgilendirmeyi tekrar açar"
    ].join("\n")
  }
] as const;

const button = (id: string, label: string, style: ButtonStyle = ButtonStyle.Secondary, disabled = false) => ({ type: ComponentType.Button, custom_id: prefix + id, label, style, disabled });
const row = (...components: Record<string, unknown>[]) => ({ type: ComponentType.ActionRow, components });
const link = (label: string, url: string | null) => (url ? { type: ComponentType.Button, style: ButtonStyle.Link, label, url } : null);

export async function canApprove(guild: Guild, userId: string): Promise<boolean> {
  if (userId === guild.ownerId) return true;
  const member = await guild.members.fetch(userId).catch(() => null);
  return Boolean(member?.permissions.has(P.Administrator) || member?.permissions.has(P.ManageGuild));
}

/** Main panel: the short introduction, the approval button and the detail pages. */
export function onboardingPayload(guildId: string | null) {
  const state = guildId ? getOnboarding(guildId) : null;
  const icon = emojiMention(emojiler.bot.icon);
  const intro = state?.approved
    ? `${icon} **Lexnay** bu sunucuda etkin. ${state.acceptedBy ? `Onaylayan: <@${state.acceptedBy}>` : ""}${state.acceptedAt ? ` · <t:${Math.floor(state.acceptedAt / 1000)}:D>` : ""}\nAşağıdaki düğmelerle bilgilendirmeyi istediğiniz zaman tekrar okuyabilirsiniz.`
    : "Lexnay; moderasyon, koruma, seviye, çekiliş, destek ve topluluk araçlarını tek botta toplar.\n\n**Kullanmaya başlamadan önce** aşağıdaki bilgilendirmeyi (özellikler, veri kullanımı ve yetkiler) okuyup **Onayla** düğmesine basın. Onay yalnızca bir kez istenir; onaydan sonra komutlar herkes için açılır.\n\n-# Onay için **Sunucuyu Yönet** yetkisi gerekir.";
  const links = [link("Destek Sunucusu", safeHelpUrl(config.links.supportServerUrl)), link("Gizlilik Politikası", safeHelpUrl(config.links.privacyUrl)), link("Kullanım Koşulları", safeHelpUrl(config.links.termsUrl))].filter(Boolean) as Record<string, unknown>[];
  const rows = [row(...pages.map(page => button(`page:${page.id}`, page.label)))];
  const last = [...(state?.approved ? [] : [button("approve", "Okudum, Onaylıyorum", ButtonStyle.Success)]), ...links];
  if (last.length) rows.push(row(...last));
  return {
    flags: componentsV2Flags, allowedMentions: { parse: [] as never[] },
    components: [container(textDisplay(`## ${icon} Lexnay V2${state?.approved ? "" : " — Hoş Geldiniz"}`), textDisplay(intro), ...rows)]
  };
}

const text = (content: string, ephemeral = true) => ({ flags: componentsV2Flags | (ephemeral ? MessageFlags.Ephemeral : 0), components: [container(textDisplay(content))], allowedMentions: { parse: [] as never[] } });

export async function showOnboarding(source: Source): Promise<void> {
  const payload = onboardingPayload(source.guildId);
  if ("user" in source) await source.reply(payload as never); else await source.reply(payload as never);
}

/**
 * Blocks commands in servers that have not approved the bot yet.
 * Returns true when the command must not run (a reply has already been sent).
 */
export async function blockUntilApproved(source: Source, command: LexnayCommand): Promise<boolean> {
  const guild = source.guild;
  if (!guild || command.skipOnboarding || command.ownerOnly || isGuildApproved(guild.id)) return false;
  const user = "user" in source ? source.user : source.author;
  if (isOwner(user.id) && command.ownerOnly) return false;
  const interaction = "user" in source;
  if (!interaction) {
    // Prefix commands answer at most once per 15 seconds per member, so a spammed command is not echoed.
    const key = `${guild.id}:${user.id}`, now = Date.now();
    if (now - (noticeCooldown.get(key) ?? 0) < 15_000) return true;
    for (const [id, at] of noticeCooldown) if (now - at >= 15_000) noticeCooldown.delete(id);
    if (noticeCooldown.size >= 5000) noticeCooldown.delete(noticeCooldown.keys().next().value!);
    noticeCooldown.set(key, now);
  }
  const approver = await canApprove(guild, user.id);
  const payload = approver
    ? onboardingPayload(guild.id)
    : text("Lexnay bu sunucuda henüz etkinleştirilmedi. Bir sunucu yöneticisinin `l!bilgi` yazıp bilgilendirmeyi onaylaması gerekiyor.", interaction);
  await (source as { reply(payload: never): Promise<unknown> }).reply(payload as never).catch(() => null);
  return true;
}

export async function handleOnboardingComponent(interaction: Interaction, _client: LexnayClient): Promise<void> {
  if (!interaction.isButton()) return;
  const [kind = "", name = ""] = interaction.customId.slice(prefix.length).split(":");
  if (kind === "page") {
    const page = pages.find(item => item.id === name);
    if (!page) { await interaction.reply(text("Geçersiz sayfa.") as never); return; }
    await interaction.reply(text(`## ${page.title}\n${page.body}`) as never); return;
  }
  const guild = interaction.guild;
  if (kind !== "approve" || !guild) { await interaction.reply(text("Geçersiz işlem.") as never); return; }
  if (!await canApprove(guild, interaction.user.id)) { await interaction.reply(text("Onay vermek için **Sunucuyu Yönet** yetkisi gerekiyor.") as never); return; }
  if (isGuildApproved(guild.id)) { await interaction.update(onboardingPayload(guild.id) as never); return; }
  approveGuild(guild.id, interaction.user.id);
  logger.info(`Lexnay onaylandı: ${guild.name} (${guild.id}) — ${interaction.user.id}, sürüm ${TERMS_VERSION}.`);
  await interaction.update(onboardingPayload(guild.id) as never);
  await interaction.followUp(text("✅ Lexnay bu sunucuda etkinleştirildi. Başlamak için `l!yardım` yazın; bu onay bir daha istenmeyecek.") as never).catch(() => null);
}

/** Posts the welcome panel once when the bot joins a server. */
export async function sendWelcome(guild: Guild): Promise<void> {
  markGuildReturned(guild.id);
  if (isGuildApproved(guild.id)) return;
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!me) return;
  const canSend = (channel: unknown): channel is Extract<NonNullable<typeof guild.systemChannel>, { send: unknown }> => {
    const target = channel as { isSendable?: () => boolean; permissionsFor?: (member: typeof me) => PermissionsBitField | null } | null;
    return Boolean(target?.isSendable?.() && target.permissionsFor?.(me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks]));
  };
  const channel = [guild.systemChannel, ...guild.channels.cache.filter(item => item.type === ChannelType.GuildText).values()].find(canSend);
  if (!channel) { logger.warn(`Hoş geldiniz mesajı gönderilecek kanal bulunamadı (${guild.id}).`); return; }
  // Claimed only once a channel exists, so a server without a usable channel is retried on the next join.
  if (!claimWelcome(guild.id)) return;
  await channel.send(onboardingPayload(guild.id) as never).catch(error => logger.warn(`Hoş geldiniz mesajı gönderilemedi (${guild.id}): ${String(error)}`));
}
