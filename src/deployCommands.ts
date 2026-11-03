import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REST, Routes } from "discord.js";
import { LexnayClient } from "./client/LexnayClient.js";
import { assertRuntimeConfig, config } from "./config.js";
import { loadCommands } from "./loaders/commandLoader.js";
import { logger } from "./utils/logger.js";

const rootDir = dirname(fileURLToPath(import.meta.url));

async function deployCommands(): Promise<void> {
  assertRuntimeConfig();

  const client = new LexnayClient();
  const commands = await loadCommands(client, join(rootDir, "commands"));
  const rest = new REST({ version: "10" }).setToken(config.token);
  const route = Routes.applicationCommands(config.clientId);

  logger.info("Tum global slash komutlari kaldiriliyor.");
  await rest.put(route, { body: [] });
  logger.info("Global slash komutlari kaldirildi.");

  logger.info(`${commands.length} guncel global slash komutu deploy ediliyor.`);
  await rest.put(route, { body: commands });
  logger.info("Guncel global slash komutlari deploy edildi.");

  client.destroy();
}

deployCommands().catch((error) => {
  logger.error("Slash komut deploy islemi basarisiz oldu.", error);
  process.exit(1);
});
