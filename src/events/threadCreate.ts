import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logChannelChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.ThreadCreate> = {
  name: Events.ThreadCreate,
  async execute(_client, thread, newlyCreated) {
    try {
      if (newlyCreated) await logChannelChange(thread, "create");
    } catch (error) {
      logger.error("threadCreate log failed.", error);
    }
  }
};

export default event;
