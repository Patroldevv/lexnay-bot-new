import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logChannelChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { reconcileJailChannel } from "../utils/jailService.js";

const event: LexnayEvent<Events.ChannelUpdate> = {
  name: Events.ChannelUpdate,
  async execute(_client, before, after) {
    if ("guild" in after) await reconcileJailChannel(after).catch((error) => logger.error("Kanal jail izolasyonu başarısız.", error));
    try {
      if ("guild" in before && "guild" in after) await logChannelChange(after, "update", before);
    } catch (error) {
      logger.error("channelUpdate log failed.", error);
    }
  }
};

export default event;
