import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logRoleChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildRoleUpdate> = {
  name: Events.GuildRoleUpdate,
  async execute(_client, before, after) {
    try {
      await logRoleChange(after, "update", before);
    } catch (error) {
      logger.error("roleUpdate log failed.", error);
    }
  }
};

export default event;
