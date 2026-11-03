import type { ClientEvents } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";

export interface LexnayEvent<EventName extends keyof ClientEvents = keyof ClientEvents> {
  name: EventName;
  once?: boolean;
  execute(client: LexnayClient, ...args: ClientEvents[EventName]): Promise<void> | void;
}
