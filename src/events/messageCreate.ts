import { awardTextXp, syncLevelRewards } from "../utils/levelService.js";
import { blockUntilApproved } from "../utils/onboardingPanel.js";
import { isGuildApproved } from "../utils/onboarding.js";
import { recordMessage } from "../utils/statsService.js";
import { notifyLevelUp } from "../utils/levelNotifications.js";
import { Events } from "discord.js";
import { config } from "../config.js";
import type { LexnayEvent } from "../types/event.js";
import { isOwner } from "../utils/ownerOnly.js";
import { hitCooldown } from "../utils/cooldown.js";
import { logger } from "../utils/logger.js";
import { incrementMessageConditionStats } from "../utils/giveawayConditions.js";
import { handleProtectionMessage } from "../utils/protectionPanel.js";
import { rememberLogMessage } from "../utils/guildLogEvents.js";
import { handleHoneypotMessage } from "../utils/honeypotService.js";
import { handleAutoResponderMessage } from "../utils/autoResponderService.js";
import { handleAfkMessage } from "../utils/afkService.js";

const event: LexnayEvent<Events.MessageCreate> = {
  name: Events.MessageCreate,
  async execute(client, message) {
    if (!message.guild) {
      return;
    }

    await rememberLogMessage(message).catch((error) => logger.error("Message log snapshot failed.", error));

    if (await handleHoneypotMessage(message, client)) {
      return;
    }

    if (message.webhookId) {
      await handleProtectionMessage(message, client).catch((error) => logger.error("Webhook mesajı koruma kontrolü başarısız.", error));
      return;
    }

    if (message.author.bot) {
      await handleProtectionMessage(message, client).catch((error) => logger.error("Bot mesajı koruma kontrolü başarısız.", error));
      return;
    }

    // A failure in one subsystem must not stop the others, or the command below.
    await incrementMessageConditionStats(message.guild.id, message.author.id, message.channel.id)
      .catch((error) => logger.error("Çekiliş mesaj sayacı başarısız.", error));

    const filtered = await handleProtectionMessage(message, client)
      .catch((error) => { logger.error("Mesaj koruma kontrolü başarısız.", error); return false; });
    if (filtered) {
      return;
    }

    if (isGuildApproved(message.guild.id)) try { recordMessage(message.guild.id, message.author.id, message.channelId); } catch (error) { logger.error("İstatistik kaydı başarısız.", error); }

    await awardTextXp(message).then(async result => {
      if (!result) return;
      if (message.member && result.profile.level !== result.previousLevel) await syncLevelRewards(message.member).catch(error => logger.error("Seviye rolü yeniden denenecek.", error));
      if (result.profile.level > result.previousLevel) await notifyLevelUp(message.guild!, message.author.id, result.profile.level);
    }).catch(error => logger.error("Seviye XP işlemi başarısız.", error));

    await handleAutoResponderMessage(message).catch((err) =>
      logger.error("Auto responder failed:", err)
    );

    await handleAfkMessage(message).catch((err) =>
      logger.error("AFK handler failed:", err)
    );

    if (!message.content.startsWith(config.prefix)) {
      return;
    }

    const parts = message.content
      .slice(config.prefix.length)
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const rawCommandName = parts.shift()?.toLocaleLowerCase("tr-TR");

    if (!rawCommandName) {
      return;
    }

    const command = client.prefixCommands.get(rawCommandName);

    if (!command?.prefix) {
      return;
    }

    // One command per member per second keeps repeated or scripted commands from flooding the bot.
    if (!isOwner(message.author.id) && hitCooldown(`cmd:${message.author.id}`, 1000)) {
      return;
    }

    if (command.ownerOnly && !isOwner(message.author.id)) {
      await message.reply("Bu komut sadece bot sahipleri tarafından kullanılabilir.").catch(() => null);
      return;
    }

    if (await blockUntilApproved(message, command)) return;

    try {
      await command.prefix.execute(message, parts, client);
    } catch (error) {
      logger.error(`Prefix command failed: ${rawCommandName}`, error);
      await message.reply("Komut çalıştırılırken bir hata oluştu.").catch(() => null);
    }
  }
};

export default event;
