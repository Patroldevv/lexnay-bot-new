import type { ChatInputCommandInteraction, Message } from "discord.js";
import { MessageFlags } from "discord.js";
import { prefixUsage } from "./commandUsage.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { canControlRoom, describeRoom, performRoomAction, resendPanel, roomForMember, type RoomAction } from "./tempVoiceService.js";
import { getTempVoiceSettings } from "./tempVoiceStore.js";

type Source = ChatInputCommandInteraction | Message;
export interface RoomCommandInput { text?: string; number?: number; userId?: string }

export const roomSubcommands = ["panel", "isim", "limit", "kilitle", "ac", "gizle", "goster", "izin", "engelle", "engel-kaldir", "at", "devret", "devral", "bitrate", "sifirla", "sil", "bilgi"] as const;
export type RoomSubcommand = typeof roomSubcommands[number];

const aliases: Record<string, RoomSubcommand> = {
  panel: "panel", isim: "isim", ad: "isim", name: "isim", rename: "isim", limit: "limit", kisi: "limit", kilitle: "kilitle", lock: "kilitle", ac: "ac", aç: "ac", unlock: "ac",
  gizle: "gizle", hide: "gizle", goster: "goster", göster: "goster", show: "goster", izin: "izin", permit: "izin", ekle: "izin", engelle: "engelle", ban: "engelle", yasakla: "engelle",
  "engel-kaldir": "engel-kaldir", engelkaldir: "engel-kaldir", unban: "engel-kaldir", at: "at", kick: "at", devret: "devret", transfer: "devret", devral: "devral", claim: "devral",
  bitrate: "bitrate", ses: "bitrate", kalite: "bitrate", sifirla: "sifirla", sıfırla: "sifirla", reset: "sifirla", sil: "sil", delete: "sil", kapat: "sil", bilgi: "bilgi", info: "bilgi"
};

export const roomUsage = [
  "**Oda komutları** (kendi odanda ya da odandayken kullan)",
  `\`${prefixUsage("oda")} panel\` — kontrol panelini gönderir`,
  `\`${prefixUsage("oda")} isim <ad>\` · \`limit <0-99>\` · \`bitrate <kbps>\``,
  `\`${prefixUsage("oda")} kilitle\` / \`ac\` · \`gizle\` / \`goster\``,
  `\`${prefixUsage("oda")} izin @üye\` · \`engelle @üye\` · \`engel-kaldir @üye\` · \`at @üye\``,
  `\`${prefixUsage("oda")} devret @üye\` · \`devral\` · \`sifirla\` · \`sil\` · \`bilgi\``
].join("\n");

const payload = (content: string, ephemeral: boolean) => ({ flags: componentsV2Flags | (ephemeral ? MessageFlags.Ephemeral : 0), components: [container(textDisplay(content))], allowedMentions: { parse: [] as never[] } });
const isInteraction = (source: Source): source is ChatInputCommandInteraction => "user" in source;

export function parseRoomCommand(args: string[], mentionedId?: string): { sub: RoomSubcommand | null; input: RoomCommandInput } {
  const sub = aliases[(args[0] ?? "").toLocaleLowerCase("tr-TR")] ?? null;
  const rest = args.slice(1);
  const rawId = (mentionedId ?? rest[0]?.replace(/[<@!>]/g, "") ?? "");
  const userId = /^\d{17,20}$/.test(rawId) ? rawId : undefined;
  const number = /^\d+$/.test(rest[0] ?? "") ? Number(rest[0]) : undefined;
  return { sub, input: { text: rest.join(" "), ...(number !== undefined ? { number } : {}), ...(userId ? { userId } : {}) } };
}

/** Shared by the slash and prefix versions of the room commands. */
export async function runRoomCommand(source: Source, sub: RoomSubcommand | null, input: RoomCommandInput): Promise<void> {
  const ephemeral = isInteraction(source);
  const say = async (content: string) => { await (source as { reply(payload: never): Promise<unknown> }).reply(payload(content, ephemeral) as never).catch(() => null); };
  const guild = source.guild;
  if (!guild) { await say("Bu komut yalnız sunucuda kullanılabilir."); return; }
  const userId = isInteraction(source) ? source.user.id : source.author.id;
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) { await say("Üye bilgisi alınamadı."); return; }
  if (!sub) { await say(roomUsage); return; }
  const room = roomForMember(guild, member);
  if (!room) {
    const settings = getTempVoiceSettings(guild.id);
    await say(settings.enabled && settings.hubChannelIds.length
      ? `Henüz bir odan yok. ${settings.hubChannelIds.map((id) => `<#${id}>`).join(" ")} kanalına girerek kendi odanı oluştur.`
      : "Bu sunucuda özel oda sistemi kapalı. Yöneticiler `l!ozeloda` ile kurabilir.");
    return;
  }
  if (sub === "bilgi") {
    const channel = guild.channels.cache.get(room.channelId);
    if (!channel || channel.type !== 2) { await say("Oda bilgisi alınamadı."); return; }
    const view = describeRoom(guild, room, channel);
    await say(`**${view.name}**\nSahip: <@${view.ownerId}> · Odada: ${view.members} · Limit: ${view.limit || "Sınırsız"} · ${Math.round(view.bitrate / 1000)} kbps\n${view.locked ? "Kilitli" : "Açık"} · ${view.hidden ? "Gizli" : "Görünür"} · İzinli ${view.permitted} · Engelli ${view.banned}`);
    return;
  }
  if (sub === "panel") {
    if (!await canControlRoom(guild, room, userId)) { await say("Paneli yalnızca oda sahibi gönderebilir."); return; }
    await say((await resendPanel(guild, room)).message);
    return;
  }
  const needUser = sub === "izin" || sub === "engelle" || sub === "engel-kaldir" || sub === "at" || sub === "devret";
  if (needUser && !input.userId) { await say(`Bir üye etiketle veya ID yaz. Örnek: \`${prefixUsage("oda")} ${sub} @üye\``); return; }
  let action: RoomAction;
  switch (sub) {
    case "isim": if (!input.text?.trim()) { await say(`Bir ad yaz. Örnek: \`${prefixUsage("oda")} isim Sohbet\``); return; } action = { type: "rename", name: input.text }; break;
    case "limit": if (input.number === undefined) { await say(`Bir sayı yaz (0 = sınırsız). Örnek: \`${prefixUsage("oda")} limit 5\``); return; } action = { type: "limit", value: input.number }; break;
    case "bitrate": if (input.number === undefined) { await say(`kbps cinsinden bir sayı yaz. Örnek: \`${prefixUsage("oda")} bitrate 96\``); return; } action = { type: "bitrate", value: input.number }; break;
    case "kilitle": action = { type: "lock" }; break;
    case "ac": action = { type: "unlock" }; break;
    case "gizle": action = { type: "hide" }; break;
    case "goster": action = { type: "show" }; break;
    case "izin": action = { type: "permit", userId: input.userId! }; break;
    case "engelle": action = { type: "ban", userId: input.userId! }; break;
    case "engel-kaldir": action = { type: "unban", userId: input.userId! }; break;
    case "at": action = { type: "kick", userId: input.userId! }; break;
    case "devret": action = { type: "transfer", userId: input.userId! }; break;
    case "devral": action = { type: "claim" }; break;
    case "sifirla": action = { type: "reset" }; break;
    default: action = { type: "delete" };
  }
  await say((await performRoomAction(guild, room, userId, action)).message);
}
