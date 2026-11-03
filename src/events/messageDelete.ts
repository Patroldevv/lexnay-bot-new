import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logMessageDelete } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.MessageDelete> = {
  name: Events.MessageDelete,
  async execute(_client, message) {
    try {
      await logMessageDelete(message);
    } catch (error) {
      logger.error("messageDelete log failed.", error);
    }
  }
};

export default event;
