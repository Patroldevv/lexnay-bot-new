import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logAuditEntry } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildAuditLogEntryCreate> = {
  name: Events.GuildAuditLogEntryCreate,
  async execute(_client, entry, guild) {
    try {
      await logAuditEntry(entry, guild);
    } catch (error) {
      logger.error("guildAuditLogEntryCreate log failed.", error);
    }
  }
};

export default event;
