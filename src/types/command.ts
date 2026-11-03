import type {
  ChatInputCommandInteraction,
  Message,
  RESTPostAPIChatInputApplicationCommandsJSONBody
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";

export interface LexnayCommand {
  slash?: {
    data: RESTPostAPIChatInputApplicationCommandsJSONBody;
    execute(interaction: ChatInputCommandInteraction, client: LexnayClient): Promise<void>;
  };
  prefix?: {
    names: string[];
    usage?: string;
    execute(message: Message, args: string[], client: LexnayClient): Promise<void>;
  };
  ownerOnly?: boolean;
}
