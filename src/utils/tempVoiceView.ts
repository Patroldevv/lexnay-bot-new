import { clip } from "./text.js";
import { ButtonStyle, ComponentType } from "discord.js";
import { emojiMention, emojiObject, emojiler, type LexnayEmoji } from "../emojiler.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";

export interface RoomView {
  channelId: string; name: string; ownerId: string; ownerPresent: boolean; locked: boolean; hidden: boolean;
  limit: number; bitrate: number; maxBitrate: number; members: number; createdAt: number; permitted: number; banned: number; remembers: boolean;
}

export const roomPrefix = "lexnay-tv:";
export const bitrateChoices = [32, 64, 96, 128, 256, 384];

const button = (view: RoomView, action: string, label: string, emoji: LexnayEmoji, style: ButtonStyle = ButtonStyle.Secondary) =>
  ({ type: ComponentType.Button, custom_id: `${roomPrefix}${view.channelId}:${action}`, label, style, emoji: emojiObject(emoji) });
const row = (...components: Record<string, unknown>[]) => ({ type: ComponentType.ActionRow, components });

export function roomPanelPayload(view: RoomView) {
  const icon = emojiMention(emojiler.common.channel);
  const bitrateKbps = Math.round(view.bitrate / 1000);
  const text = [
    `**Sahip:** <@${view.ownerId}>${view.ownerPresent ? "" : " *(odada değil)*"}`,
    `**Durum:** ${view.locked ? "Kilitli" : "Açık"} · ${view.hidden ? "Gizli" : "Herkese görünür"}`,
    `**Limit:** ${view.limit ? view.limit : "Sınırsız"} · **Ses:** ${bitrateKbps} kbps · **Odada:** ${view.members}`,
    `**İzinli:** ${view.permitted} · **Engelli:** ${view.banned}${view.remembers ? " · Ayarların hatırlanır" : ""}`,
    `Oluşturuldu <t:${Math.floor(view.createdAt / 1000)}:R>`,
    "",
    "-# Yalnızca oda sahibi kontrol edebilir. Sahip odadan ayrılırsa oda otomatik devredilir; sahip yokken **Odayı Devral** ile de sahip olabilirsin."
  ].join("\n");
  const choices = bitrateChoices.filter((kbps) => kbps * 1000 <= view.maxBitrate);
  if (!choices.length) choices.push(Math.max(8, Math.floor(view.maxBitrate / 1000)));
  return {
    flags: componentsV2Flags, allowedMentions: { parse: [] as never[] },
    components: [container(
      textDisplay(`## ${icon} ${clip(view.name, 80)}`), textDisplay(text),
      row(button(view, "rename", "İsim", emojiler.common.edit), button(view, "limit", "Limit", emojiler.common.user),
        button(view, "lock", view.locked ? "Kilidi Aç" : "Kilitle", view.locked ? emojiler.common.approve : emojiler.common.warning, view.locked ? ButtonStyle.Success : ButtonStyle.Secondary),
        button(view, "hide", view.hidden ? "Göster" : "Gizle", emojiler.common.search), button(view, "info", "Bilgi", emojiler.common.list)),
      row(button(view, "permit", "İzin Ver", emojiler.common.approve), button(view, "ban", "Engelle", emojiler.common.deny, ButtonStyle.Danger),
        button(view, "unban", "Engeli Kaldır", emojiler.common.refresh), button(view, "kick", "At", emojiler.common.reject), button(view, "transfer", "Devret", emojiler.common.moderationUser)),
      row({ type: ComponentType.StringSelect, custom_id: `${roomPrefix}${view.channelId}:bitrate`, placeholder: "Ses kalitesi", min_values: 1, max_values: 1,
        options: choices.map((kbps) => ({ label: `${kbps} kbps`, value: String(kbps), default: Math.abs(kbps - bitrateKbps) < 1 })) }),
      row(button(view, "claim", "Odayı Devral", emojiler.common.active), button(view, "reset", "Sıfırla", emojiler.common.refresh), button(view, "delete", "Odayı Sil", emojiler.common.reject, ButtonStyle.Danger))
    )]
  };
}
