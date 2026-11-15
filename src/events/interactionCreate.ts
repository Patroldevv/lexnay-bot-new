import { handleWelcomeComponent, isWelcomeComponent } from "../utils/welcomePanel.js";
import { handleHelpComponent, isHelpComponent } from "../utils/helpPanel.js";
import { handleTimedRoleComponent, isTimedRoleComponent } from "../utils/timedRolePanel.js";
import { handleLevelComponent, isLevelComponent } from "../utils/levelPanel.js";
import { blockUntilApproved, handleOnboardingComponent, isOnboardingComponent } from "../utils/onboardingPanel.js";
import { handleProfanityComponent, isProfanityComponent } from "../utils/profanityPanel.js";
import { handleTempVoiceComponent, isTempVoiceComponent } from "../utils/tempVoicePanel.js";
import { handleTempVoiceAdminComponent, isTempVoiceAdminComponent } from "../utils/tempVoiceAdminPanel.js";
import { noteDuplicateAcknowledgement } from "../utils/errorReporter.js";
import { handleStatsComponent, isStatsComponent } from "../utils/statsPanel.js";
import { handleAdvancedProtectionComponent, isAdvancedProtectionComponent } from "../utils/advancedProtectionPanel.js";
import { handleModerationDmComponent, isModerationDmComponent } from "../utils/moderationDmPanel.js";
import { handleRolePanelAdmin, isRolePanelAdminComponent } from "../utils/rolePanelAdmin.js";
import { handlePublicRoleComponent, isPublicRoleComponent } from "../utils/rolePanelPublic.js";
import { Events, MessageFlags } from "discord.js";
import type {
  ButtonInteraction,
  UserSelectMenuInteraction,
  ChannelSelectMenuInteraction,
  ModalSubmitInteraction,
  RoleSelectMenuInteraction,
  StringSelectMenuInteraction
} from "discord.js";
import type { LexnayEvent } from "../types/event.js";
import { denyIfNotOwner, isOwner } from "../utils/ownerOnly.js";
import { logger } from "../utils/logger.js";
import { componentsV2Flags, infoPanel } from "../utils/componentsV2.js";
import { handleOwnerGuildButton, isOwnerGuildButton } from "../utils/ownerGuildPanel.js";
import { handleOwnerPanelComponent, isOwnerPanelComponent } from "../utils/ownerPanel.js";
import { handleMainMenuComponent, isMainMenuComponent } from "../utils/mainMenuPanel.js";
import { handleShardPanelComponent, isShardPanelComponent } from "../utils/shardPanel.js";
import { handlePingPanelComponent, isPingPanelComponent } from "../commands/Temel Altyapı/ping.js";
import {
  handleGiveawayComponent,
  handleGiveawayModal,
  isGiveawayComponent
} from "../utils/giveawayPanel.js";
import { handleModerationComponent, isModerationComponent } from "../utils/moderationActions.js";
import { handleBannedGuildsComponent, isBannedGuildsComponent } from "../utils/bannedGuildsPanel.js";
import { handleMemberLeaveComponent, isMemberLeaveComponent } from "../utils/memberLeavePanel.js";
import {
  handleModerationSettingsComponent,
  isModerationSettingsComponent
} from "../commands/Moderasyon +/yetkili-ayarla.js";
import { handleMuteSettingsComponent, isMuteSettingsComponent } from "../utils/muteActions.js";
import { handleProtectionComponent, isProtectionComponent } from "../utils/protectionPanel.js";
import { handleGuildLogComponent, isGuildLogComponent } from "../utils/guildLogPanel.js";
import { handleManagerAlertComponent, isManagerAlertComponent } from "../utils/managerAlerts.js";
import { handleJailComponent, isJailComponent } from "../utils/jailPanel.js";
import { handleServerHealthComponent, isServerHealthComponent } from "../utils/serverHealth.js";
import {
  handleModerationHistoryComponent,
  isModerationHistoryComponent
} from "../utils/moderationHistoryPanel.js";
import {
  handleModerationCaseDetailComponent,
  isModerationCaseDetailComponent
} from "../utils/moderationCaseDetailPanel.js";
import {
  handleCategoryComponent,
  isCategoryComponent
} from "../utils/punishmentCategories.js";
import {
  handleHoneypotComponent,
  isHoneypotComponent
} from "../utils/honeypotPanel.js";
import {
  handleTicketComponent,
  isTicketComponent
} from "../utils/ticketPanel.js";
import { handleTagRewardComponent, isTagRewardComponent } from "../utils/tagRewardPanel.js";
import { handleAutoRoleComponent, isAutoRoleComponent } from "../utils/autoRolePanel.js";
import {
  handleAutoResponderComponent,
  isAutoResponderComponent
} from "../utils/autoResponderPanel.js";

const event: LexnayEvent<Events.InteractionCreate> = {
  name: Events.InteractionCreate,
  async execute(client, interaction) {
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isWelcomeComponent(interaction.customId)) {
      try { await handleWelcomeComponent(interaction); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Karşılama paneli işlenemedi.", error); await replyInteractionError(interaction, "Karşılama paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isHelpComponent(interaction.customId)) {
      try { await handleHelpComponent(interaction, client); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Yardım paneli işlenemedi.", error); await replyInteractionError(interaction, "Yardım paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isTimedRoleComponent(interaction.customId)) {
      try { await handleTimedRoleComponent(interaction); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Süreli rol paneli işlenemedi.", error); await replyInteractionError(interaction, "Süreli rol paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isModalSubmit()) && isModerationDmComponent(interaction.customId)) {
      try { await handleModerationDmComponent(interaction); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Ceza DM paneli işlenemedi.", error); await replyInteractionError(interaction, "Ceza DM paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isAutoResponderComponent(interaction.customId)) {
      try {
        await handleAutoResponderComponent(interaction);
      } catch (error) {
        logger.error("Oto-cevap paneli işlenemedi.", error);
        await replyInteractionError(interaction, "Oto-cevap paneli işlenemedi.");
      }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && (isRolePanelAdminComponent(interaction.customId) || isPublicRoleComponent(interaction.customId))) {
      try {
        if (isRolePanelAdminComponent(interaction.customId)) await handleRolePanelAdmin(interaction);
        else await handlePublicRoleComponent(interaction);
      } catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Rol paneli işlenemedi.", error); await replyInteractionError(interaction, "Rol paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isRoleSelectMenu() || interaction.isChannelSelectMenu() || interaction.isModalSubmit()) && isTagRewardComponent(interaction.customId)) {
      try { await handleTagRewardComponent(interaction, client); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Sunucu tagı ödül paneli işlenemedi.", error); await replyInteractionError(interaction, "Sunucu tagı ödül paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isAutoRoleComponent(interaction.customId)) {
      try { await handleAutoRoleComponent(interaction); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Otorol paneli işlenemedi.", error); await replyInteractionError(interaction, "Otorol paneli işlenemedi."); }
      return;
    }
    // Checked by id first: only interactions that carry one can belong to these panels.
    const componentId = "customId" in interaction && typeof interaction.customId === "string" ? interaction.customId : "";
    if (isTempVoiceComponent(componentId)) {
      try { await handleTempVoiceComponent(interaction, client); }
      catch (error) { if (!isIgnorableInteractionError(error)) logger.error("Özel oda paneli işlenemedi.", error); }
      return;
    }
    if (isProfanityComponent(componentId)) {
      try { await handleProfanityComponent(interaction, client); }
      catch (error) { if (!isIgnorableInteractionError(error)) logger.error("Küfür filtresi paneli işlenemedi.", error); }
      return;
    }
    if (isTempVoiceAdminComponent(componentId)) {
      try { await handleTempVoiceAdminComponent(interaction, client); }
      catch (error) { if (!isIgnorableInteractionError(error)) logger.error("Özel oda ayar paneli işlenemedi.", error); }
      return;
    }
    if (interaction.isButton() && isOnboardingComponent(interaction.customId)) {
      try { await handleOnboardingComponent(interaction, client); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Onay paneli işlenemedi.", error); await replyInteractionError(interaction, "Onay paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isModalSubmit()) && isAdvancedProtectionComponent(interaction.customId)) {
      try { await handleAdvancedProtectionComponent(interaction, client); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Gelişmiş koruma paneli işlenemedi.", error); await replyInteractionError(interaction, "Gelişmiş koruma paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && isStatsComponent(interaction.customId)) {
      try { await handleStatsComponent(interaction, client); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("İstatistik paneli işlenemedi.", error); await replyInteractionError(interaction, "İstatistik paneli işlenemedi."); }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isRoleSelectMenu() || interaction.isChannelSelectMenu() || interaction.isModalSubmit()) && isLevelComponent(interaction.customId)) {
      try { await handleLevelComponent(interaction, client); }
      catch (error) { if (isIgnorableInteractionError(error)) return; logger.error("Seviye paneli işlenemedi.", error); await replyInteractionError(interaction, "Seviye paneli işlenemedi."); }
      return;
    }
    if (
      (interaction.isButton() ||
        interaction.isStringSelectMenu() ||
        interaction.isRoleSelectMenu() ||
        interaction.isChannelSelectMenu() ||
        interaction.isModalSubmit()) &&
      isTicketComponent(interaction.customId)
    ) {
      try {
        await handleTicketComponent(interaction, client);
      } catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Destek paneli işlenemedi.", error);
          await replyInteractionError(interaction, "Destek paneli işlenemedi.");
        }
      }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && isHoneypotComponent(interaction.customId)) {
      try {
        await handleHoneypotComponent(interaction, client);
      } catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("HoneyPot paneli işlenemedi.", error);
          await replyInteractionError(interaction, "HoneyPot paneli işlenemedi.");
        }
      }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && isCategoryComponent(interaction.customId)) {
      try {
        await handleCategoryComponent(interaction, client);
      } catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Ceza kategori paneli işlenemedi.", error);
          await replyInteractionError(interaction, "Ceza kategori paneli işlenemedi.");
        }
      }
      return;
    }
    if (interaction.isButton() && isModerationCaseDetailComponent(interaction.customId)) {
      try {
        await handleModerationCaseDetailComponent(interaction, client);
      } catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Ceza detay paneli işlenemedi.", error);
          await replyInteractionError(interaction, "Ceza detay paneli işlenemedi.");
        }
      }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && isModerationHistoryComponent(interaction.customId)) {
      try {
        await handleModerationHistoryComponent(interaction, client);
      } catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Moderasyon sicil paneli işlenemedi.", error);
          await replyInteractionError(interaction, "Sicil paneli işlenemedi. Komutu tekrar kullan.");
        }
      }
      return;
    }
    if ((interaction.isButton() || interaction.isRoleSelectMenu() || interaction.isChannelSelectMenu() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isJailComponent(interaction.customId)) {
      try { await handleJailComponent(interaction); }
      catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Jail paneli işlenemedi.", error);
          await replyInteractionError(interaction, "Jail paneli işlenemedi. Komutu tekrar kullan.");
        }
      }
      return;
    }
    if (interaction.isButton() && isServerHealthComponent(interaction.customId)) {
      try { await handleServerHealthComponent(interaction); }
      catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Sunucu sağlık paneli işlenemedi.", error);
          await replyInteractionError(interaction, "Sağlık paneli işlenemedi. Komutu tekrar kullan.");
        }
      }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && isManagerAlertComponent(interaction.customId)) {
      try { await handleManagerAlertComponent(interaction, client); }
      catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Yönetici DM müdahalesi başarısız.", error);
          await replyInteractionError(interaction, "Yönetici bildirimi işlenemedi.");
        }
      }
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && isGuildLogComponent(interaction.customId)) {
      try {
        await handleGuildLogComponent(interaction);
      } catch (error) {
        if (!isIgnorableInteractionError(error)) {
          logger.error("Guild log panel failed.", error);
          await replyInteractionError(interaction, "Log ayarları güncellenemedi.");
        }
      }
      return;
    }
    if (interaction.isButton() && isOwnerGuildButton(interaction.customId)) {
      if (!isOwner(interaction.user.id)) {
        await interaction.reply({
          components: infoPanel("Yetki Yok", [
            "Bu panel sadece bot sahipleri tarafından kullanılabilir."
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      try {
        await handleOwnerGuildButton(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Owner guild button failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Panel işlemi çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (
      (interaction.isButton() || interaction.isChannelSelectMenu() || interaction.isStringSelectMenu()) &&
      isOwnerPanelComponent(interaction.customId)
    ) {
      if (!isOwner(interaction.user.id)) {
        await interaction.deferUpdate().catch(() => null);
        return;
      }

      try {
        await handleOwnerPanelComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Owner panel button failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Owner panel işlemi çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) &&
      isShardPanelComponent(interaction.customId)
    ) {
      try {
        await handleShardPanelComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Shard panel component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Shard paneli güncellenirken bir hata oluştu.");
      }
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu()) &&
      isMainMenuComponent(interaction.customId)
    ) {
      try {
        await handleMainMenuComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Main menu component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Menü işlemi çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (interaction.isButton() && isPingPanelComponent(interaction.customId)) {
      try {
        await handlePingPanelComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Ping panel component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Ping paneli güncellenirken bir hata oluştu.");
      }
      return;
    }

    if (interaction.isButton() && isModerationComponent(interaction.customId)) {
      try {
        await handleModerationComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Moderation component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Moderasyon işlemi çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (interaction.isRoleSelectMenu() && isModerationSettingsComponent(interaction.customId)) {
      try {
        await handleModerationSettingsComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Moderation settings component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Moderasyon yetkili ayarı çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu()) &&
      isMuteSettingsComponent(interaction.customId)
    ) {
      try {
        await handleMuteSettingsComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Mute settings component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Mute ayar paneli çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isRoleSelectMenu() || interaction.isModalSubmit()) &&
      isProtectionComponent(interaction.customId)
    ) {
      try {
        await handleProtectionComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Protection panel component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Koruma paneli çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (interaction.isButton() && isBannedGuildsComponent(interaction.customId)) {
      try {
        await handleBannedGuildsComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Banned guilds component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Yasaklı sunucu paneli güncellenirken bir hata oluştu.");
      }
      return;
    }

    if ((interaction.isButton() || interaction.isStringSelectMenu()) && isMemberLeaveComponent(interaction.customId)) {
      try {
        await handleMemberLeaveComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Member leave component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Neden aramızda değil paneli güncellenirken bir hata oluştu.");
      }
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isRoleSelectMenu()) &&
      isGiveawayComponent(interaction.customId)
    ) {
      try {
        await handleGiveawayComponent(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Giveaway component failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Çekiliş paneli çalıştırılırken bir hata oluştu.");
      }
      return;
    }

    if (interaction.isModalSubmit() && isGiveawayComponent(interaction.customId)) {
      try {
        await handleGiveawayModal(interaction, client);
      } catch (error) {
        if (isIgnorableInteractionError(error)) {
          return;
        }

        logger.error(`Giveaway modal failed: ${interaction.customId}`, error);
        await replyInteractionError(interaction, "Çekiliş formu işlenirken bir hata oluştu.");
      }
      return;
    }

    if (interaction.isAutocomplete()) {
      const command = client.slashCommands.get(interaction.commandName);
      if (command?.slash?.autocomplete) {
        try {
          await command.slash.autocomplete(interaction, client);
        } catch (error) {
          logger.error(`Autocomplete error in ${interaction.commandName}:`, error);
        }
      }
      return;
    }

    if (!interaction.isChatInputCommand()) {
      return;
    }

    const command = client.slashCommands.get(interaction.commandName);

    if (!command?.slash) {
      await interaction.reply({
        content: "Komut bulunamadı.",
        ephemeral: true
      });
      return;
    }

    if (command.ownerOnly && (await denyIfNotOwner(interaction))) {
      return;
    }

    if (await blockUntilApproved(interaction, command)) {
      return;
    }

    try {
      await command.slash.execute(interaction, client);
    } catch (error) {
      if (isIgnorableInteractionError(error)) {
        return;
      }

      logger.error(`Command failed: ${interaction.commandName}`, error);

      const response = {
        content: "Komut çalıştırılırken bir hata oluştu.",
        ephemeral: true
      };

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(response).catch(() => null);
      } else {
        await interaction.reply(response).catch(() => null);
      }
    }
  }
};

async function replyInteractionError(
  interaction: ButtonInteraction | UserSelectMenuInteraction | ChannelSelectMenuInteraction | RoleSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction,
  message: string
): Promise<void> {
  const response = {
    components: infoPanel("İşlem Hatası", [message]) as never,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  };

  if (interaction.replied || interaction.deferred) {
    await interaction.followUp(response).catch(() => null);
    return;
  }

  await interaction.reply(response).catch(() => null);
}

function isIgnorableInteractionError(error: unknown): boolean {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code)
    : "";

  // 40060 usually means a second bot process with the same token answered first.
  if (code === "40060") noteDuplicateAcknowledgement();
  return code === "10062" || code === "40060";
}

export default event;
