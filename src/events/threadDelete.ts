import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logChannelChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.ThreadDelete> = {
  name: Events.ThreadDelete,
  async execute(_client, thread) {
    try {
      await logChannelChange(thread, "delete");
    } catch (error) {
      logger.error("threadDelete log failed.", error);
    }
  }
};

export default event;
