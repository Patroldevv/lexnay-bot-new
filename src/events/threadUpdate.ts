import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logChannelChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.ThreadUpdate> = {
  name: Events.ThreadUpdate,
  async execute(_client, before, after) {
    try {
      await logChannelChange(after, "update", before);
    } catch (error) {
      logger.error("threadUpdate log failed.", error);
    }
  }
};

export default event;
