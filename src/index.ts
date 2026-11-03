import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LexnayClient } from "./client/LexnayClient.js";
import { assertRuntimeConfig, config } from "./config.js";
import { loadCommands } from "./loaders/commandLoader.js";
import { loadEvents } from "./loaders/eventLoader.js";
import { closeDatabase } from "./database/index.js";
import { logger } from "./utils/logger.js";

const rootDir = dirname(fileURLToPath(import.meta.url));

async function bootstrap(): Promise<void> {
  assertRuntimeConfig();

  const client = new LexnayClient();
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
