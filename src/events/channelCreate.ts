import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logChannelChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { reconcileJailChannel } from "../utils/jailService.js";

const event: LexnayEvent<Events.ChannelCreate> = {
  name: Events.ChannelCreate,
  async execute(_client, channel) {
    await reconcileJailChannel(channel).catch((error) => logger.error("Yeni kanal jail izolasyonu başarısız.", error));
    try {
      await logChannelChange(channel, "create");
    } catch (error) {
      logger.error("channelCreate log failed.", error);
    }
  }
};

export default event;
