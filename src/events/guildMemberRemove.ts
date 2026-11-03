import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logMemberLeave } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildMemberRemove> = {
  name: Events.GuildMemberRemove,
  async execute(_client, member) {
    try {
      await logMemberLeave(member);
    } catch (error) {
      logger.error("guildMemberRemove log failed.", error);
    }
  }
};

export default event;
