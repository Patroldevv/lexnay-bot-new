import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logRoleChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildRoleCreate> = {
  name: Events.GuildRoleCreate,
  async execute(_client, role) {
    try {
      await logRoleChange(role, "create");
    } catch (error) {
      logger.error("roleCreate log failed.", error);
    }
  }
};

export default event;
