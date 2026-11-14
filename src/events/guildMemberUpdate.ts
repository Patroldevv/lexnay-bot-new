import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logMemberChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { reconcileJailMember } from "../utils/jailService.js";
import { reconcileGuildTag } from "../utils/tagRewardService.js";

const event: LexnayEvent<Events.GuildMemberUpdate> = {
  name: Events.GuildMemberUpdate,
  async execute(_client, before, after) {
    await reconcileGuildTag(after).catch((error) => logger.error("Sunucu tagı ödülü eşitlenemedi.", error));
    if (before.partial || !before.roles.cache.equals(after.roles.cache)) {
      await reconcileJailMember(after).catch((error) => logger.error("Jail rol kontrolü başarısız.", error));
    }
    try {
      await logMemberChange(before, after);
    } catch (error) {
      logger.error("guildMemberUpdate log failed.", error);
    }
  }
};

export default event;
