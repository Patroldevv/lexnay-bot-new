import "dotenv/config";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ShardingManager } from "discord.js";
import { assertRuntimeConfig, config } from "./config.js";
import { logger } from "./utils/logger.js";
import { checkDatabaseConnection } from "./database/index.js";
import { printMasterShardBanner } from "./utils/banner.js";

assertRuntimeConfig();

const rootDir = dirname(fileURLToPath(import.meta.url));
const isTypeScriptRuntime = fileURLToPath(import.meta.url).endsWith(".ts");
const botEntry = join(rootDir, isTypeScriptRuntime ? "index.ts" : "index.js");

const manager = new ShardingManager(botEntry, {
  token: config.token,
  totalShards: config.sharding?.totalShards ?? "auto",
  respawn: true,
  execArgv: isTypeScriptRuntime ? ["--import", "tsx"] : process.execArgv
});

manager.on("shardCreate", (shard) => {
  logger.info(`Shard [${shard.id}] başlatıldı.`);
});

await manager.spawn({ timeout: 60_000 });

// Tüm shardlar ayağa kalktıktan sonra master feedback banner'ı en sonda basılır:
await new Promise((resolve) => setTimeout(resolve, 1500));
const isDbConnected = await checkDatabaseConnection();
await printMasterShardBanner(manager, isDbConnected);
