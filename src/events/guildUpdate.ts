import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logGuildChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildUpdate> = {
  name: Events.GuildUpdate,
  async execute(_client, before, after) {
    try {
      await logGuildChange(before, after);
    } catch (error) {
      logger.error("guildUpdate log failed.", error);
    }
  }
};

export default event;
