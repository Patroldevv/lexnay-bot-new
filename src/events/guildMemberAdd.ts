import { handleWelcomeEvent } from "../utils/welcomeService.js";
import { setLevelMemberPresent } from "../utils/levelService.js";
import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { trackInviteConditionStats } from "../utils/giveawayConditions.js";
import { logMemberJoin } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { handleJailMemberJoin } from "../utils/jailService.js";
import { recordHealthEvent } from "../utils/serverHealth.js";
import { handleRaidJoin } from "../utils/raidService.js";
import { handleAntinukeBotJoin } from "../utils/antiNukeService.js";
import { reconcileGuildTag } from "../utils/tagRewardService.js";
import { applyAutoRoles } from "../utils/autoRoleService.js";

const event: LexnayEvent<Events.GuildMemberAdd> = {
  name: Events.GuildMemberAdd,
  async execute(client, member) {
    await reconcileGuildTag(member).catch((error) => logger.error("Sunucu tagı ödülü katılımda eşitlenemedi.", error));
    await applyAutoRoles(member).catch((error) => logger.error("Otorol verilirken hata oluştu.", error));
    setLevelMemberPresent(member.guild.id, member.id, true);
    await recordHealthEvent(member.guild.id, "member", "join", { userId: member.id, metadata: {
      bot: member.user.bot,
      accountAgeDays: Math.max(0, Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000))
    } });
    await handleJailMemberJoin(member).catch((error) => logger.error("Jail katılım/karantina kontrolü başarısız.", error));
    await handleRaidJoin(member).catch((error) => logger.error("Raid koruması katılım kontrolü başarısız.", error));
    await handleAntinukeBotJoin(member, client).catch((error) => logger.error("Anti-Nuke bot join kontrolü başarısız.", error));
    await handleWelcomeEvent(member, "join").catch(error => logger.error("Karşılama katılım işlemi başarısız.", error));
    await logMemberJoin(member).catch((error) => logger.error("Member join log failed.", error));
    await trackInviteConditionStats(member.guild);
  }
};

export default event;
