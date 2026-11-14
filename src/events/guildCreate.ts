import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logger } from "../utils/logger.js";
import { sendWelcome } from "../utils/onboardingPanel.js";

const event: LexnayEvent<Events.GuildCreate> = {
  name: Events.GuildCreate,
  async execute(_client, guild) {
    logger.info(`Sunucuya eklendi: ${guild.name} (${guild.id}), ${guild.memberCount} üye.`);
    await sendWelcome(guild).catch((error) => logger.error("Hoş geldiniz mesajı işlenemedi.", error));
  }
};

export default event;
