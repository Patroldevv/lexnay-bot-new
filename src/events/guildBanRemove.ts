import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logBanFallback } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildBanRemove> = {
  name: Events.GuildBanRemove,
  async execute(_client, ban) {
    try {
      await logBanFallback(ban, true);
    } catch (error) {
      logger.error("guildBanRemove log failed.", error);
    }
  }
};

export default event;
