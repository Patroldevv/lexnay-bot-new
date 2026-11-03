import { ButtonStyle } from "discord.js";
import { emojiler, emojiObject } from "../emojiler.js";

export type MainMenuPage = "bot" | "shard" | "promotions" | "help";
type MainMenuOptionValue = MainMenuPage | "close";

const customIdPrefix = "lexnay-menu";

const emojis = emojiler.navigation;

const pages: Array<{
  id: MainMenuPage;
  label: string;
  emoji: { id?: string; name: string };
}> = [
  { id: "bot", label: "Bot", emoji: emojis.bot },
  { id: "shard", label: "Shard", emoji: emojis.shard },
  { id: "help", label: "Yardım Menüsü", emoji: emojis.help }
];

export function isMainMenuComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export function mainMenuRows(
  activePage: MainMenuPage,
  ownerId: string,
  extraButtons: Record<string, unknown>[] = [],
  refreshButtonCustomId = refreshCustomId(activePage, ownerId)
): Record<string, unknown>[] {
  const options: Array<{
    label: string;
    value: MainMenuOptionValue;
    default: boolean;
    emoji: { id?: string; name: string };
  }> = pages.map((page) => ({
    label: page.label,
    value: page.id,
    default: page.id === activePage,
    emoji: page.emoji
  }));
  const actionButtons = [
    button("Menüyü Güncelle", refreshButtonCustomId, ButtonStyle.Secondary, emojis.refresh),
    ...extraButtons
  ];

  return [
    ...(actionButtons.length > 0 ? [buttonRow(...actionButtons)] : []),
    {
      type: 1,
      components: [
        {
          type: 3,
          custom_id: selectCustomId(ownerId),
          placeholder: pages.find((page) => page.id === activePage)?.label ?? "Menü",
          min_values: 1,
          max_values: 1,
          options
        }
      ]
    }
  ];
}

export function readMainMenuAction(customId: string): {
  action: string;
  page?: MainMenuPage;
  ownerId?: string;
} {
  const [, action, pageOrOwner, maybeOwner] = customId.split(":");
  const result: {
    action: string;
    page?: MainMenuPage;
    ownerId?: string;
  } = {
    action: action ?? ""
  };

  if (isMainMenuPage(pageOrOwner)) {
    result.page = pageOrOwner;
  } else if (pageOrOwner) {
    result.ownerId = pageOrOwner;
  }

  if (maybeOwner) {
    result.ownerId = maybeOwner;
  }

  return result;
}

export function isMainMenuPage(value: string | undefined): value is MainMenuPage {
  return value === "bot" || value === "shard" || value === "promotions" || value === "help";
}

function selectCustomId(ownerId: string): string {
  return `${customIdPrefix}:select:${ownerId}`;
}

function refreshCustomId(page: MainMenuPage, ownerId: string): string {
  return `${customIdPrefix}:refresh:${page}:${ownerId}`;
}

function buttonRow(...buttons: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 1,
    components: buttons
  };
}

function button(
  label: string,
  customId: string,
  style: ButtonStyle,
  emojiData: { id: string; name: string }
): Record<string, unknown> {
  return {
    type: 2,
    label,
    style,
    custom_id: customId,
    emoji: emojiObject(emojiData)
  };
}
