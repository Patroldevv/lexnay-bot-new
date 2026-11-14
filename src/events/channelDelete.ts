import { forgetDeletedChannel } from "../utils/tempVoiceService.js";
import { Events } from "discord.js";
import { eq } from "drizzle-orm";
import type { LexnayEvent } from "../types/event.js";
import { db } from "../database/index.js";
import { tickets } from "../database/schema/tickets.js";
import { logChannelChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { getHoneypotSettings, saveHoneypotSettings } from "../utils/honeypotService.js";
import { getTicketByChannel } from "../utils/ticketService.js";

const event: LexnayEvent<Events.ChannelDelete> = {
  name: Events.ChannelDelete,
  async execute(_client, channel) {
    try {
      if ("guild" in channel) {
        try { forgetDeletedChannel(channel.guild.id, channel.id); } catch (error) { logger.error("Özel oda kaydı temizlenemedi.", error); }
        await logChannelChange(channel, "delete");
        const settings = await getHoneypotSettings(channel.guild.id);
        if (settings.channelId === channel.id) {
          await saveHoneypotSettings(channel.guild.id, {
            channelId: null,
            warningMessageId: null,
            enabled: false
          });
        }

        const ticket = await getTicketByChannel(channel.id);
        if (ticket && ticket.status !== "closed") {
          await db
            .update(tickets)
            .set({
              status: "closed",
              closedReason: "Kanal Discord üzerinden manuel silindi",
              closedAt: new Date()
            })
            .where(eq(tickets.id, ticket.id));
          logger.info(`[Ticket] Manuel silinen bilet kanalı veritabanında kapatıldı: #${ticket.ticketNumber}`);
        }
      }
    } catch (error) {
      logger.error("channelDelete log failed.", error);
    }
  }
};

export default event;
