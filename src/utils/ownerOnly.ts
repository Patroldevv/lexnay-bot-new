import type { ChatInputCommandInteraction } from "discord.js";
import { config } from "../config.js";

export function isOwner(userId: string): boolean {
  return config.ownerIds.includes(userId);
}

export async function denyIfNotOwner(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (isOwner(interaction.user.id)) {
    return false;
  }

  await interaction.reply({
    content: "Bu komut sadece bot sahipleri tarafından kullanılabilir.",
    ephemeral: true
  });

  return true;
}
