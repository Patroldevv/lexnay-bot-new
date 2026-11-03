import { Client, Collection, Partials, type ClientOptions } from "discord.js";
import { lexnayIntents } from "./intents.js";
import { memoryOptimizedClientOptions } from "./sweepers.js";
import type { LexnayCommand } from "../types/command.js";

export class LexnayClient extends Client {
  public readonly commands = new Collection<string, LexnayCommand>();
  public readonly slashCommands = new Collection<string, LexnayCommand>();
  public readonly prefixCommands = new Collection<string, LexnayCommand>();
  public loadedEvents: string[] = [];

  public constructor(options: Partial<ClientOptions> = {}) {
    super({
      intents: lexnayIntents,
      partials: [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.User],
      ...memoryOptimizedClientOptions,
      ...options
    });
  }
}
