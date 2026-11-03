import type { ActivityType, PresenceStatusData } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { config } from "../config.js";
import { logger } from "./logger.js";

let presenceTimer: NodeJS.Timeout | undefined;

function formatActivityText(client: LexnayClient, text: string): string {
  return text
    .replaceAll("{prefix}", config.prefix)
    .replaceAll("{guildCount}", client.guilds.cache.size.toString())
    .replaceAll("{userCount}", client.users.cache.size.toString())
    .replaceAll("{botName}", config.botName);
}

function setPresence(
  client: LexnayClient,
  text: string,
  activityType: ActivityType,
  status: PresenceStatusData
): void {
  client.user?.setPresence({
    status,
    activities: [
      {
        name: formatActivityText(client, text),
        type: activityType
      }
    ]
  });
}

export function startPresenceRotation(client: LexnayClient): void {
  if (!config.presence.enabled) {
    client.user?.setPresence({
      status: config.presence.status,
      activities: []
    });
    logger.info("Presence rotation is disabled.");
    return;
  }

  const activeActivities = config.presence.activities.filter(
    (activity) => activity.trim().length > 0
  );

  if (activeActivities.length === 0) {
    logger.warn("Presence rotation is enabled but no activity text is configured.");
    return;
  }

  let activityIndex = 0;
  const rotatePresence = (): void => {
    const activityText = activeActivities[activityIndex] ?? activeActivities[0]!;
    setPresence(client, activityText, config.presence.activityType, config.presence.status);
    activityIndex = (activityIndex + 1) % activeActivities.length;
  };

  rotatePresence();

  if (presenceTimer) {
    clearInterval(presenceTimer);
  }

  presenceTimer = setInterval(rotatePresence, config.presence.rotateEverySeconds * 1000);
  presenceTimer.unref();
  logger.info(
    `Presence rotation started with ${activeActivities.length} text(s), every ${config.presence.rotateEverySeconds}s.`
  );
}
