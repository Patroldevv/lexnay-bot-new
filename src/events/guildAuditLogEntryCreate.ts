import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logAuditEntry } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { handleAuditLogEntryForAntinuke } from "../utils/antiNukeService.js";
import { correlateLeaveFromAuditEntry } from "../utils/memberLeaveService.js";

const event: LexnayEvent<Events.GuildAuditLogEntryCreate> = {
  name: Events.GuildAuditLogEntryCreate,
  async execute(client, entry, guild) {
    try {
      await correlateLeaveFromAuditEntry(entry, guild);
      await logAuditEntry(entry, guild);
      await handleAuditLogEntryForAntinuke(entry, guild, client);
    } catch (error) {
      logger.error("guildAuditLogEntryCreate log failed.", error);
    }
  }
};

export default event;
