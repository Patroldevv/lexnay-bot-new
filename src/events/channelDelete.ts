import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logChannelChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.ChannelDelete> = {
  name: Events.ChannelDelete,
  async execute(_client, channel) {
    try {
      if ("guild" in channel) await logChannelChange(channel, "delete");
    } catch (error) {
      logger.error("channelDelete log failed.", error);
    }
  }
};

export default event;
