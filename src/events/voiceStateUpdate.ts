import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { logVoiceChange } from "../utils/guildLogEvents.js";
import { logger } from "../utils/logger.js";
import { reconcileJailMember } from "../utils/jailService.js";
import {
  finishVoiceConditionSession,
  startVoiceConditionSession
} from "../utils/giveawayConditions.js";

const event: LexnayEvent<Events.VoiceStateUpdate> = {
  name: Events.VoiceStateUpdate,
  async execute(_client, oldState, newState) {
    if (newState.channelId && newState.channelId !== oldState.channelId && newState.member) {
      await reconcileJailMember(newState.member).catch((error) => logger.error("Jail ses kontrolü başarısız.", error));
    }
    await logVoiceChange(oldState, newState).catch((error) => logger.error("Voice log failed.", error));
    const userId = newState.id;
    const guildId = newState.guild.id;

    if (!oldState.channelId && newState.channelId) {
      startVoiceConditionSession(guildId, userId, newState.channelId);
      return;
    }

    if (oldState.channelId && !newState.channelId) {
      await finishVoiceConditionSession(guildId, userId);
      return;
    }

    if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
      await finishVoiceConditionSession(guildId, userId);
      startVoiceConditionSession(guildId, userId, newState.channelId);
    }
  }
};

export default event;
