import { clip } from "./text.js";
import { ComponentType, MessageFlags, TextInputStyle, ButtonStyle, type Interaction } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { canControlRoom, describeRoom, panelPayloadFor, performRoomAction, type RoomAction } from "./tempVoiceService.js";
import { roomPrefix } from "./tempVoiceView.js";
import { getRoom } from "./tempVoiceStore.js";
import { logger } from "./logger.js";

export const isTempVoiceComponent = (id: string) => id.startsWith(roomPrefix);

const text = (content: string) => ({ flags: componentsV2Flags | MessageFlags.Ephemeral, components: [container(textDisplay(content))], allowedMentions: { parse: [] as never[] } });
const withControls = (content: string, controls: Record<string, unknown>[]) => ({ flags: componentsV2Flags | MessageFlags.Ephemeral, components: [container(textDisplay(content), ...controls)], allowedMentions: { parse: [] as never[] } });
const row = (...components: Record<string, unknown>[]) => ({ type: ComponentType.ActionRow, components });
const pickable = { permit: "İzin vermek", ban: "Engellemek", unban: "Engelini kaldırmak", kick: "Odadan atmak", transfer: "Sahipliği devretmek" } as const;
type Pickable = keyof typeof pickable;
const isPickable = (value: string): value is Pickable => value in pickable;

export async function handleTempVoiceComponent(interaction: Interaction, _client: LexnayClient): Promise<void> {
  if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
  const [channelId = "", action = ""] = interaction.customId.slice(roomPrefix.length).split(":");
  const guild = interaction.guild;
  const reply = (content: string) => (interaction.replied || interaction.deferred ? interaction.followUp(text(content) as never) : interaction.reply(text(content) as never));
  if (!guild) return;
  const room = getRoom(channelId);
  if (!room || room.guildId !== guild.id) { await reply("Bu oda artık yok."); return; }
  const userId = interaction.user.id;
  const id = (name: string) => `${roomPrefix}${channelId}:${name}`;

  // Anyone may read the info; claiming only needs presence. Everything else is for the owner and managers.
  if (action !== "info" && action !== "claim" && !(await canControlRoom(guild, room, userId))) { await reply("Bu işlemi yalnızca oda sahibi yapabilir."); return; }
  const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);

  const repaint = async (result: { ok: boolean; message: string }) => {
    const panel = await panelPayloadFor(guild, getRoom(channelId) ?? room);
    if (panel && interaction.isMessageComponent() && !interaction.message.flags.has(MessageFlags.Ephemeral)) await interaction.editReply(panel as never);
    if (!result.ok) await interaction.followUp(text(result.message) as never);
  };
  const run = async (request: RoomAction) => performRoomAction(guild, getRoom(channelId) ?? room, userId, request, false);

  try {
    if (interaction.isModalSubmit()) {
      const value = interaction.fields.getTextInputValue(action === "rename-submit" ? "name" : "limit").trim();
      let request: RoomAction;
      if (action === "rename-submit") request = { type: "rename", name: value };
      else if (action === "limit-submit") { if (!/^\d{1,2}$/.test(value)) { await reply("Limit 0–99 arasında bir sayı olmalı."); return; } request = { type: "limit", value: Number(value) }; }
      else { await reply("Geçersiz form."); return; }
      const result = await performRoomAction(guild, getRoom(channelId) ?? room, userId, request, !interaction.isFromMessage());
      if (!result.ok) { await reply(result.message); return; }
      const panel = await panelPayloadFor(guild, getRoom(channelId) ?? room);
      if (interaction.isFromMessage() && panel) await interaction.update(panel as never); else await reply(result.message);
      return;
    }

    if (interaction.isUserSelectMenu()) {
      const [, picked = ""] = action.split("pick-");
      if (!isPickable(picked)) { await reply("Geçersiz seçim."); return; }
      const result = await performRoomAction(guild, getRoom(channelId) ?? room, userId, { type: picked, userId: interaction.values[0]! });
      await interaction.update(text(result.message) as never);
      return;
    }

    if (interaction.isStringSelectMenu() && action === "bitrate") {
      await interaction.deferUpdate();
      await repaint(await run({ type: "bitrate", value: Number(interaction.values[0]) }));
      return;
    }

    if (!interaction.isButton()) return;
    if (isPickable(action)) {
      await interaction.reply(withControls(`${pickable[action]} istediğin üyeyi seç.`, [row({ type: ComponentType.UserSelect, custom_id: id(`pick-${action}`), placeholder: "Üye seç", min_values: 1, max_values: 1 })]) as never);
      return;
    }
    if (action === "rename" || action === "limit") {
      const current = action === "rename" ? (channel?.name ?? "") : String(channel && "userLimit" in channel ? channel.userLimit : 0);
      await interaction.showModal({ custom_id: id(`${action}-submit`), title: action === "rename" ? "Oda Adı" : "Kullanıcı Limiti", components: [{ type: ComponentType.ActionRow, components: [{
        type: ComponentType.TextInput, custom_id: action === "rename" ? "name" : "limit", label: action === "rename" ? "Yeni oda adı" : "Limit (0–99, 0 = sınırsız)",
        style: TextInputStyle.Short, required: true, value: clip(current, 100), max_length: action === "rename" ? 100 : 2 }] }] } as never);
      return;
    }
    if (action === "info") {
      const view = channel && channel.type === 2 ? describeRoom(guild, room, channel) : null;
      await interaction.reply(text(view
        ? `**${view.name}**\nSahip: <@${view.ownerId}> · Odada: ${view.members} · Limit: ${view.limit || "Sınırsız"} · ${Math.round(view.bitrate / 1000)} kbps\n${view.locked ? "Kilitli" : "Açık"} · ${view.hidden ? "Gizli" : "Görünür"} · İzinli ${view.permitted} · Engelli ${view.banned}`
        : "Oda bilgisi alınamadı.") as never);
      return;
    }
    if (action === "delete" || action === "reset") {
      await interaction.reply(withControls(action === "delete" ? "Oda silinecek ve içindekiler ayrılacak. Emin misin?" : "Odanın adı, limiti, kilidi ve tüm izin/engel listesi sıfırlanacak. Emin misin?",
        [row({ type: ComponentType.Button, custom_id: id(`${action}-yes`), label: action === "delete" ? "Evet, Sil" : "Evet, Sıfırla", style: ButtonStyle.Danger })]) as never);
      return;
    }
    if (action === "delete-yes" || action === "reset-yes") {
      const result = await performRoomAction(guild, getRoom(channelId) ?? room, userId, { type: action === "delete-yes" ? "delete" : "reset" });
      await interaction.update(text(result.message) as never);
      return;
    }
    const toggles: Record<string, (locked: boolean, hidden: boolean) => RoomAction> = {
      lock: (locked) => ({ type: locked ? "unlock" : "lock" }), hide: (_locked, hidden) => ({ type: hidden ? "show" : "hide" })
    };
    if (action === "lock" || action === "hide") {
      const view = channel && channel.type === 2 ? describeRoom(guild, room, channel) : null;
      if (!view) { await reply("Oda bulunamadı."); return; }
      await interaction.deferUpdate();
      await repaint(await run(toggles[action]!(view.locked, view.hidden)));
      return;
    }
    if (action === "claim") {
      await interaction.deferUpdate();
      await repaint(await run({ type: "claim" }));
      return;
    }
    await reply("Geçersiz işlem.");
  } catch (error) {
    logger.error(`Özel oda paneli işlenemedi (${channelId}/${action}).`, error);
    await reply("İşlem tamamlanamadı. Birazdan tekrar dene.").catch(() => null);
  }
}
