import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Message,
  RESTPostAPIChatInputApplicationCommandsJSONBody
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";

export interface LexnayCommand {
  slash?: {
    data: RESTPostAPIChatInputApplicationCommandsJSONBody;
    execute(interaction: ChatInputCommandInteraction, client: LexnayClient): Promise<void>;
    autocomplete?(interaction: AutocompleteInteraction, client: LexnayClient): Promise<void>;
  };
  prefix?: {
    names: string[];
    usage?: string;
    execute(message: Message, args: string[], client: LexnayClient): Promise<void>;
  };
  ownerOnly?: boolean;
  /** Usable before the server has approved the bot (help and information commands). */
  skipOnboarding?: boolean;
  help?: { category?: string; description?: string; examples?: string[] };
}
