import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { trackInviteConditionStats } from "../utils/giveawayConditions.js";
import { logMemberJoin } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { handleJailMemberJoin } from "../utils/jailService.js";
import { recordHealthEvent } from "../utils/serverHealth.js";

const event: LexnayEvent<Events.GuildMemberAdd> = {
  name: Events.GuildMemberAdd,
  async execute(_client, member) {
    await recordHealthEvent(member.guild.id, "member", "join", { userId: member.id, metadata: {
      bot: member.user.bot,
      accountAgeDays: Math.max(0, Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000))
    } });
    await handleJailMemberJoin(member).catch((error) => logger.error("Jail katılım/karantina kontrolü başarısız.", error));
    await logMemberJoin(member).catch((error) => logger.error("Member join log failed.", error));
    await trackInviteConditionStats(member.guild);
  }
};

export default event;
