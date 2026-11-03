import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logMessageUpdate } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { handleProtectionMessage } from "../utils/protectionPanel.js";

const event: LexnayEvent<Events.MessageUpdate> = {
  name: Events.MessageUpdate,
  async execute(client, before, after) {
    const current = after.partial ? await after.fetch().catch(() => null) : after;
    if (!current) return;
    try {
      await logMessageUpdate(before, current);
    } catch (error) {
      logger.error("messageUpdate log failed.", error);
    }
    if (current.editedTimestamp && (before.partial || before.content !== current.content)) {
      await handleProtectionMessage(current, client, true).catch((error) => logger.error("messageUpdate protection failed.", error));
    }
  }
};

export default event;
