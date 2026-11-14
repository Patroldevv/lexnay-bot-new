import { Client, Collection, Partials, type ClientOptions } from "discord.js";
import { lexnayIntents } from "./intents.js";
import { memoryOptimizedClientOptions } from "./sweepers.js";
import type { LexnayCommand } from "../types/command.js";
import { sanitizeBody } from "../utils/text.js";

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
    guardRequests(this.rest as unknown as Rest);
  }
}


export type Rest = { request: (options: { body?: unknown } & Record<string, unknown>) => Promise<unknown> };

/**
 * Last line of defence: whatever a panel builds, no request leaves with half an emoji in it.
 * Discord answers such a request with an error and the whole panel update is lost.
 */
export function guardRequests(rest: Rest): void {
  const original = rest.request.bind(rest);
  rest.request = (options) => original(options.body === undefined ? options : { ...options, body: sanitizeBody(options.body) });
}
