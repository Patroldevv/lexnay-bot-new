import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "./config.js";
import { logger } from "./utils/logger.js";

const keep = 10;

/** Consistent snapshot of the live database (safe while the bot runs); keeps the newest backups only. */
function backup(): void {
  const directory = join(dirname(config.databasePath), "backups");
  mkdirSync(directory, { recursive: true });
  const target = join(directory, `lexnay-${new Date().toISOString().replace(/[:.]/g, "-")}.sqlite`);
  const database = new DatabaseSync(config.databasePath);
  try { database.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`); } finally { database.close(); }
  const old = readdirSync(directory).filter((name) => /^lexnay-.*\.sqlite$/.test(name)).sort().slice(0, -keep);
  for (const name of old) rmSync(join(directory, name));
  logger.info(`Yedek alındı: ${target}${old.length ? ` (${old.length} eski yedek silindi)` : ""}`);
}

try { backup(); } catch (error) { logger.error("Veritabanı yedeği alınamadı.", error); process.exit(1); }
