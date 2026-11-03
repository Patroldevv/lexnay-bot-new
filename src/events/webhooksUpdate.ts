import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { handleWebhookProtectionEvent } from "../utils/protectionPanel.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.WebhooksUpdate> = {
  name: Events.WebhooksUpdate,
  async execute(client, channel) {
    try {
      await handleWebhookProtectionEvent(channel, client);
    } catch (error) {
      logger.error(`Webhook protection event failed: ${channel.guild.id}/${channel.id}`, error);
    }
  }
};

export default event;
