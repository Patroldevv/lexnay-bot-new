import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logRoleChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildRoleDelete> = {
  name: Events.GuildRoleDelete,
  async execute(_client, role) {
    try {
      await logRoleChange(role, "delete");
    } catch (error) {
      logger.error("roleDelete log failed.", error);
    }
  }
};

export default event;
