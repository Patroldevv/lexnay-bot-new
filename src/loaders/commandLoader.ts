import { pathToFileURL } from "node:url";
import { readdir } from "node:fs/promises";
import { join, basename, dirname } from "node:path";
import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import type { LexnayCommand } from "../types/command.js";
import { logger } from "../utils/logger.js";

async function collectCommandFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const fullPath = join(directory, entry.name);

      if (entry.isDirectory()) {
        return collectCommandFiles(fullPath);
      }

      return entry.name.endsWith(".ts") || entry.name.endsWith(".js") ? [fullPath] : [];
    })
  );

  return files.flat();
}

export async function loadCommands(
  client: LexnayClient,
  commandsPath: string
): Promise<RESTPostAPIChatInputApplicationCommandsJSONBody[]> {
  const commandFiles = await collectCommandFiles(commandsPath);
  const payload: RESTPostAPIChatInputApplicationCommandsJSONBody[] = [];

  for (const commandFile of commandFiles) {
    const module = (await import(pathToFileURL(commandFile).href)) as { default?: LexnayCommand };
    const command = module.default;

    if (!command) {
      logger.warn(`Command file skipped because it has no default export: ${commandFile}`);
      continue;
    }

    command.help = { ...command.help, category: command.help?.category ?? basename(dirname(commandFile)).replace(/\s*\+$/, "") };

    if (command.slash) {
      client.commands.set(command.slash.data.name, command);
      client.slashCommands.set(command.slash.data.name, command);
      payload.push(command.slash.data);
    } else if (command.prefix && command.prefix.names.length > 0) {
      client.commands.set(command.prefix.names[0]!, command);
    }

    if (command.prefix) {
      for (const prefixName of command.prefix.names) {
        client.prefixCommands.set(prefixName.toLocaleLowerCase("tr-TR"), command);
      }
    }
  }

  const prefixCommandCount = new Set(client.prefixCommands.values()).size;
  logger.info(`${payload.length} slash komutu ve ${prefixCommandCount} prefix komutu yuklendi.`);
  return payload;
}
