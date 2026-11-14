import { emojiObject, emojiler } from "../emojiler.js";

const entryPrefix = "lexnay-ceza-dm-open:";
export const isModerationDmEntry = (id: string) => id.startsWith(entryPrefix);
export function moderationDmEntryButton(ownerId: string) {
  return { type: 2, style: 2, custom_id: `${entryPrefix}${ownerId}`, label: "Ceza DM", emoji: emojiObject(emojiler.common.message) };
}
export const moderationDmEntryRow = (ownerId: string) => ({ type: 1, components: [moderationDmEntryButton(ownerId)] });
