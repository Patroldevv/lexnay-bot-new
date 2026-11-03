import { Events } from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { startPresenceRotation } from "../utils/presence.js";
import { printStartupBanner } from "../utils/banner.js";
import { checkDatabaseConnection } from "../database/index.js";
import { logger } from "../utils/logger.js";
import { primeInviteSnapshots } from "../utils/giveawayConditions.js";
import { sweepExpiredGiveaways } from "../utils/giveawayPanel.js";
import { sweepExpiredModerationCases } from "../utils/moderationActions.js";
import { sweepExpiredMuteCases } from "../utils/muteActions.js";
import { config } from "../config.js";
import { pruneLogArchive, restoreGuildLogArchives } from "../utils/guildLogArchive.js";
import { primeDeleteAuditTracking } from "../utils/guildDeleteAudit.js";
import { sweepManagerAlerts } from "../utils/managerAlerts.js";
import { sweepJails } from "../utils/jailService.js";

let moderationSweepRunning = false;

const event: LexnayEvent<Events.ClientReady> = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    const shardId = client.shard?.ids[0];
    const shardTag = shardId !== undefined ? `[Shard ${shardId}] ` : "";
    logger.info(`${shardTag}${client.user?.tag ?? "Lexnay"} hazır. (${client.guilds.cache.size} sunucu önbellekte)`);

    if (client.user?.id && client.user.id !== config.clientId) {
      logger.warn(`Config CLIENT_ID (${config.clientId}) token bot ID (${client.user.id}) ile eşleşmiyor.`);
    }

    if (!client.shard) {
      const isDbConnected = await checkDatabaseConnection();
      printStartupBanner(client, isDbConnected);
    }

    startPresenceRotation(client);
    const checkJails = () => sweepJails(client).catch((error) => logger.error("Jail kontrolü başarısız.", error));
    void checkJails();
    setInterval(() => { void checkJails(); }, 30_000).unref();
    const checkAlerts = () => sweepManagerAlerts(client).catch((error) => logger.error("Yönetici bildirim kontrolü başarısız.", error));
    void checkAlerts();
    setInterval(() => { void checkAlerts(); }, 30_000).unref();
    void primeDeleteAuditTracking(client).catch((error) => logger.error("Silme denetim kaydı başlangıç kontrolü başarısız.", error));
    void restoreGuildLogArchives(client).catch((error) => logger.error("Log arşivi başlangıç kontrolü başarısız.", error));
    setInterval(() => { void pruneLogArchive(true).catch((error) => logger.error("Log arşivi temizliği başarısız.", error)); }, 5 * 60_000).unref();
    await primeInviteSnapshots(client);
    await runGiveawaySweep(client);
    await runModerationSweep(client);
    setInterval(() => {
      void runGiveawaySweep(client);
      void runModerationSweep(client);
    }, 30_000).unref();
  }
};

async function runGiveawaySweep(client: Parameters<typeof sweepExpiredGiveaways>[0]): Promise<void> {
  try {
    const completedCount = await sweepExpiredGiveaways(client);
    if (completedCount > 0) {
      logger.info(`${completedCount} süresi dolan çekiliş otomatik sonlandırıldı.`);
    }
  } catch (error) {
    logger.error("Çekiliş zamanlayıcı kontrolü başarısız oldu.", error);
  }
}

async function runModerationSweep(client: Parameters<typeof sweepExpiredModerationCases>[0]): Promise<void> {
  if (moderationSweepRunning) {
    return;
  }

  moderationSweepRunning = true;

  try {
    const completedCount = (await sweepExpiredModerationCases(client)) + (await sweepExpiredMuteCases(client));
    if (completedCount > 0) {
      logger.info(`${completedCount} süresi dolan moderasyon işlemi otomatik tamamlandı.`);
    }
  } catch (error) {
    logger.error("Moderasyon zamanlayıcı kontrolü başarısız oldu.", error);
  } finally {
    moderationSweepRunning = false;
  }
}

export default event;
