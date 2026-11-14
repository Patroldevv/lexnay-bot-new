import { handleWelcomeEvent } from "../utils/welcomeService.js";
import { setLevelMemberPresent } from "../utils/levelService.js";
import { forgetTagRewardMember } from "../utils/tagRewardService.js";
import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logMemberLeave } from "../utils/guildLogEvents.js";
import { recordMemberLeave } from "../utils/memberLeaveService.js";
import { logger } from "../utils/logger.js";

const event: LexnayEvent<Events.GuildMemberRemove> = {
  name: Events.GuildMemberRemove,
  async execute(_client, member) {
    forgetTagRewardMember(member.guild.id, member.id);
    setLevelMemberPresent(member.guild.id, member.id, false);
    await handleWelcomeEvent(member, "leave").catch(error => logger.error("Karşılama ayrılma işlemi başarısız.", error));
    try {
      await recordMemberLeave(member);
    } catch (error) {
      logger.error("guildMemberRemove member leave record failed.", error);
    }
    try {
      await logMemberLeave(member);
    } catch (error) {
      logger.error("guildMemberRemove log failed.", error);
    }
  }
};

export default event;
