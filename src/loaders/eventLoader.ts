import { pathToFileURL } from "node:url";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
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

    if (event.once) {
      client.once(event.name, (...args) => event.execute(client, ...args));
    } else {
      client.on(event.name, (...args) => event.execute(client, ...args));
    }

    loadedEventNames.push(event.name);
  }

  client.loadedEvents = loadedEventNames;
  logger.info(`${loadedEventNames.length} event loaded.`);
}
