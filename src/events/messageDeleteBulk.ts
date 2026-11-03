import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logMessageBulk } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.MessageBulkDelete> = {
  name: Events.MessageBulkDelete,
  async execute(_client, messages, channel) {
    try {
      if ("guild" in channel) await logMessageBulk(messages.values(), channel);
    } catch (error) {
      logger.error("messageDeleteBulk log failed.", error);
    }
  }
};

export default event;
