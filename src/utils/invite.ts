import { PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { config } from "../config.js";

/** Permissions the bot actually uses; Administrator is not required. */
export const recommendedPermissions = new PermissionsBitField([
  P.ViewChannel, P.SendMessages, P.SendMessagesInThreads, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory, P.UseExternalEmojis,
  P.ManageRoles, P.ManageChannels, P.ManageNicknames, P.KickMembers, P.BanMembers, P.ModerateMembers, P.ManageMessages,
  P.ViewAuditLog, P.ManageWebhooks, P.MoveMembers
]);
// Manage Server is left out on purpose: it is only used for counting invites in giveaways, and without it the bot
// simply skips that feature. Servers that want invite requirements can grant it later.

export const inviteUrl = (): string =>
  `https://discord.com/oauth2/authorize?client_id=${config.clientId}&permissions=${recommendedPermissions.bitfield}&scope=bot%20applications.commands`;
