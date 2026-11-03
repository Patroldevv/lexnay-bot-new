import { Events } from "discord.js";
import { config } from "../config.js";
import type { LexnayEvent } from "../types/event.js";
import { isOwner } from "../utils/ownerOnly.js";
import { logger } from "../utils/logger.js";
import { incrementMessageConditionStats } from "../utils/giveawayConditions.js";
import { handleProtectionMessage } from "../utils/protectionPanel.js";
import { rememberLogMessage } from "../utils/guildLogEvents.js";

const event: LexnayEvent<Events.MessageCreate> = {
  name: Events.MessageCreate,
  async execute(client, message) {
    if (!message.guild) {
      return;
    }

    await rememberLogMessage(message).catch((error) => logger.error("Message log snapshot failed.", error));

    if (message.webhookId) {
      await handleProtectionMessage(message, client);
      return;
    }

    if (message.author.bot) {
      return;
    }

    await incrementMessageConditionStats(message.guild.id, message.author.id, message.channel.id);

    if (await handleProtectionMessage(message, client)) {
      return;
    }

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

    if (command.ownerOnly && !isOwner(message.author.id)) {
      await message.reply("Bu komut sadece bot sahipleri tarafından kullanılabilir.");
      return;
    }

    try {
      await command.prefix.execute(message, parts, client);
    } catch (error) {
      logger.error(`Prefix command failed: ${rawCommandName}`, error);
      await message.reply("Komut çalıştırılırken bir hata oluştu.");
    }
  }
};

export default event;
