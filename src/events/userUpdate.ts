import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { reconcileTagUserUpdate } from "../utils/tagRewardService.js";

const event: LexnayEvent<Events.UserUpdate> = {
  name: Events.UserUpdate,
  async execute(client, before, after) {
    if (before.primaryGuild?.identityGuildId === after.primaryGuild?.identityGuildId && before.primaryGuild?.identityEnabled === after.primaryGuild?.identityEnabled && before.primaryGuild?.tag === after.primaryGuild?.tag) return;
    await reconcileTagUserUpdate(client, after.id, [before.primaryGuild?.identityGuildId, after.primaryGuild?.identityGuildId]);
  }
};
export default event;
