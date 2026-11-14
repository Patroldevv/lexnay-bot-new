import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logger } from "../utils/logger.js";
import { markGuildLeft } from "../utils/onboarding.js";

const event: LexnayEvent<Events.GuildDelete> = {
  name: Events.GuildDelete,
  async execute(_client, guild) {
    // An outage marks the server unavailable; only a real removal starts the retention clock.
    if (guild.available === false) return;
    try {
      markGuildLeft(guild.id);
      logger.info(`Sunucudan çıkarıldı: ${guild.name ?? guild.id} (${guild.id}); veriler 30 gün sonra silinecek.`);
    } catch (error) { logger.error("Sunucu ayrılışı kaydedilemedi.", error); }
  }
};

export default event;
