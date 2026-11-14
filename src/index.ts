import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LexnayClient } from "./client/LexnayClient.js";
import { assertRuntimeConfig, config } from "./config.js";
import { loadCommands } from "./loaders/commandLoader.js";
import { loadEvents } from "./loaders/eventLoader.js";
import { closeDatabase } from "./database/index.js";
import { logger } from "./utils/logger.js";
import { installDiscordErrorReporter } from "./utils/errorReporter.js";

const rootDir = dirname(fileURLToPath(import.meta.url));

// A stray rejection in one handler must not take a whole shard down; it is logged and the bot keeps running.
process.on("unhandledRejection", (reason) => logger.error("Yakalanmamış promise hatası.", reason));
process.on("uncaughtException", (error) => logger.error("Yakalanmamış istisna.", error));

async function bootstrap(): Promise<void> {
  assertRuntimeConfig();
  installDiscordErrorReporter(() => process.env.SHARDS ?? "");

  const client = new LexnayClient();
  client.on("error", (error) => logger.error("Discord istemci hatası.", error));
  client.on("shardError", (error, shardId) => logger.error(`Shard ${shardId} bağlantı hatası.`, error));
  client.on("warn", (message) => logger.warn(`Discord uyarısı: ${message}`));
  await loadCommands(client, join(rootDir, "commands"));
  await loadEvents(client, join(rootDir, "events"));

  process.once("SIGINT", async () => {
    await closeDatabase();
    client.destroy();
    process.exit(0);
  });

  process.once("SIGTERM", async () => {
    await closeDatabase();
    client.destroy();
    process.exit(0);
  });

  await client.login(config.token);
}

bootstrap().catch((error) => {
  logger.error("Lexnay bootstrap failed.", error);
  process.exit(1);
});
