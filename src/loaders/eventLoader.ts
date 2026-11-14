import { pathToFileURL } from "node:url";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ClientEvents } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import type { LexnayEvent } from "../types/event.js";
import { logger } from "../utils/logger.js";

export async function loadEvents(client: LexnayClient, eventsPath: string): Promise<void> {
  const entries = await readdir(eventsPath, { withFileTypes: true });
  const loadedEventNames: string[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || (!entry.name.endsWith(".ts") && !entry.name.endsWith(".js"))) {
      continue;
    }

    const eventPath = join(eventsPath, entry.name);
    const module = (await import(pathToFileURL(eventPath).href)) as { default?: LexnayEvent };
    const event = module.default;

    if (!event) {
      logger.warn(`Event file skipped because it has no default export: ${eventPath}`);
      continue;
    }

    const execute = async (...args: ClientEvents[typeof event.name]): Promise<void> => {
      try {
        await event.execute(client, ...args);
      } catch (error) {
        logger.error(`Event failed: ${event.name}`, error);
      }
    };

    if (event.once) {
      client.once(event.name, execute);
    } else {
      client.on(event.name, execute);
    }

    loadedEventNames.push(event.name);
  }

  client.loadedEvents = loadedEventNames;
  logger.info(`${loadedEventNames.length} event loaded.`);
}
