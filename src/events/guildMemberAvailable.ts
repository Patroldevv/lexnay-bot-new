import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { reconcileGuildTag } from "../utils/tagRewardService.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildMemberAvailable> = {
  name: Events.GuildMemberAvailable,
  async execute(_client, member) {
    try {
      const current = member.partial ? await member.fetch() : member;
      await reconcileGuildTag(current);
    } catch (error) { logger.error("Tag üye profili eşitlenemedi.", error); }
  }
};
export default event;
