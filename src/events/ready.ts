import { sweepTimedRoles } from "../utils/timedRoleService.js";
import { sweepLevelRewards } from "../utils/levelRewardWorker.js";
import { sweepTagRewards } from "../utils/tagRewardService.js";
import { reportEvent } from "../utils/errorReporter.js";
import { sweepTempVoice } from "../utils/tempVoiceService.js";
import { purgeAbsentGuilds } from "../utils/onboarding.js";
import { pruneStrikes } from "../utils/advancedProtection.js";
import { startStatsTracking } from "../utils/statsService.js";
import { startLevelVoice } from "../utils/levelVoice.js";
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
import { initAfkCache } from "../utils/afkService.js";

let moderationSweepRunning = false;

const event: LexnayEvent<Events.ClientReady> = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    const shardId = client.shard?.ids[0];
    const shardTag = shardId !== undefined ? `[Shard ${shardId}] ` : "";
    logger.info(`${shardTag}${client.user?.tag ?? "Lexnay"} hazır. (${client.guilds.cache.size} sunucu önbellekte)`);

    reportEvent("Shard Hazır", `${client.user?.tag ?? "Lexnay"} hazır: ${client.guilds.cache.size} sunucu.`);

    if (client.user?.id && client.user.id !== config.clientId) {
      logger.warn(`Config CLIENT_ID (${config.clientId}) token bot ID (${client.user.id}) ile eşleşmiyor.`);
    }

    if (!client.shard) {
      const isDbConnected = await checkDatabaseConnection();
      printStartupBanner(client, isDbConnected);
    }

    startPresenceRotation(client);
    await initAfkCache().catch(error => logger.error("AFK önbellek yükleme hatası:", error));
    const checkTimedRoles = () => sweepTimedRoles(client).catch(error => logger.error("Süreli rol kontrolü başarısız.", error));
    void checkTimedRoles();
    setInterval(() => { void checkTimedRoles(); }, 30_000).unref();
    let tagSweepRunning = false;
    const checkTagRewards = async () => {
      if (tagSweepRunning) return;
      tagSweepRunning = true;
      try { await sweepTagRewards(client); }
      catch (error) { logger.error("Tag ödül kontrolü başarısız.", error); }
      finally { tagSweepRunning = false; }
    };
    void checkTagRewards();
    setInterval(() => { void checkTagRewards(); }, 30_000).unref();
    const sweepAbsentGuilds = () => { try { purgeAbsentGuilds((id) => client.guilds.cache.has(id)); } catch (error) { logger.error("Ayrılan sunucu temizliği başarısız.", error); } };
    setTimeout(sweepAbsentGuilds, 60_000).unref();
    setInterval(sweepAbsentGuilds, 6 * 3_600_000).unref();
    const checkTempVoice = () => sweepTempVoice(client).catch((error) => logger.error("Özel oda taraması başarısız.", error));
    void checkTempVoice();
    setInterval(() => { void checkTempVoice(); }, 30_000).unref();
    try { pruneStrikes(); } catch (error) { logger.error("Koruma ihlal temizliği başarısız.", error); }
    setInterval(() => { try { pruneStrikes(); } catch (error) { logger.error("Koruma ihlal temizliği başarısız.", error); } }, 6 * 3_600_000).unref();
    await startStatsTracking(client).catch(error => logger.error("İstatistik takibi başlatılamadı.", error));
    await startLevelVoice(client).catch(error => logger.error("Seviye ses başlangıcı başarısız.", error));
    let levelRewardsRunning = false;
    const checkLevelRewards = async () => {
      if (levelRewardsRunning) return;
      levelRewardsRunning = true;
      try { await sweepLevelRewards(client); }
      catch (error) { logger.error("Seviye ödül kontrolü başarısız.", error); }
      finally { levelRewardsRunning = false; }
    };
    void checkLevelRewards();
    setInterval(() => { void checkLevelRewards(); }, 30_000).unref();
    const checkJails = () => sweepJails(client).catch((error) => logger.error("Jail kontrolü başarısız.", error));
    void checkJails();
    setInterval(() => { void checkJails(); }, 30_000).unref();
    const checkAlerts = () => sweepManagerAlerts(client).catch((error) => logger.error("Yönetici bildirim kontrolü başarısız.", error));
    void checkAlerts();
    setInterval(() => { void checkAlerts(); }, 30_000).unref();
    void primeDeleteAuditTracking(client).catch((error) => logger.error("Silme denetim kaydı başlangıç kontrolü başarısız.", error));
    void restoreGuildLogArchives(client).catch((error) => logger.error("Log arşivi başlangıç kontrolü başarısız.", error));
    setInterval(() => { void pruneLogArchive(true).catch((error) => logger.error("Log arşivi temizliği başarısız.", error)); }, 5 * 60_000).unref();
    // Invite snapshots can take long on large bots; they must not delay the expiry sweeps below.
    void primeInviteSnapshots(client).catch((error) => logger.error("Davet snapshot başlangıcı başarısız.", error));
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
