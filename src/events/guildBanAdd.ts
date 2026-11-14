import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logBanFallback } from "../utils/guildLogEvents.js";
import { correlateLeaveFromBanAdd } from "../utils/memberLeaveService.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildBanAdd> = {
  name: Events.GuildBanAdd,
  async execute(_client, ban) {
    try {
      await correlateLeaveFromBanAdd(ban);
      await logBanFallback(ban, false);
    } catch (error) {
      logger.error("guildBanAdd log failed.", error);
    }
  }
};

export default event;
