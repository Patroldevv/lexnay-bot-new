import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logRoleChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { handleAntinukeRoleUpdate } from "../utils/antiNukeService.js";

const event: LexnayEvent<Events.GuildRoleUpdate> = {
  name: Events.GuildRoleUpdate,
  async execute(client, before, after) {
    try {
      await logRoleChange(after, "update", before);
      await handleAntinukeRoleUpdate(before, after, client);
    } catch (error) {
      logger.error("roleUpdate log failed.", error);
    }
  }
};

export default event;
