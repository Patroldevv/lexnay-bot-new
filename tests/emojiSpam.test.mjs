import assert from "node:assert/strict";
import { test } from "node:test";
import { EmojiSpamTracker, countMessageEmojis } from "../src/utils/emojiSpam.ts";

const smile = "\u{1F600}";
const settings = { emojiMessageLimit: 10, emojiWindowLimit: 20, emojiWindowSeconds: 5 };
const message = (id, content, extra = {}) => ({ guildId: "guild", channelId: "channel", author: { id: "user" }, id, content, ...extra });

test("Unicode sequences count as visible emoji, not separate code points", () => {
  for (const emoji of [smile, "\u{1F44D}\u{1F3FD}", "\u{1F1F9}\u{1F1F7}", "1\uFE0F\u20E3",
    "\u2764\uFE0F", "\u{1F469}\u200D\u{1F4BB}", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}",
    "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}"]) {
    assert.equal(countMessageEmojis(emoji), 1, JSON.stringify(emoji));
    assert.equal(countMessageEmojis(emoji.repeat(3)), 3, JSON.stringify(emoji));
  }
});

test("static, animated and repeated custom emoji combine with Unicode emoji", () => {
  const content = "<:hello:1255807767877521458><a:hello:1255807767877521458>" + smile;
  assert.equal(countMessageEmojis(content.repeat(2)), 6);
  assert.equal(countMessageEmojis("test 1234567890 # * :smile: <@1255807767877521458> <:invalid:123>"), 0);
  assert.equal(countMessageEmojis(smile + "\u200B" + smile + "\u200D" + smile), 3);
});

test("single-message limits are inclusive and the rolling limit can be disabled", () => {
  const tracker = new EmojiSpamTracker();
  const single = { ...settings, emojiWindowLimit: 0 };
  for (let i = 0; i < 50; i++) assert.equal(tracker.check(message(String(i), smile.repeat(10)), single, 1000).triggered, false);
  assert.equal(tracker.check(message("over", smile.repeat(11)), single, 1000).triggered, true);
});

test("rolling totals keep blocking through a flood but do not punish emoji-free messages", () => {
  const tracker = new EmojiSpamTracker();
  const small = { ...settings, emojiWindowLimit: 2 };
  for (let i = 0; i < 100; i++) {
    assert.equal(tracker.check(message(String(i), smile), small, 1000).triggered, i >= 2);
    assert.equal(tracker.check(message("text" + i, "hello"), small, 1000).triggered, false);
  }
});

test("window expires at the exact boundary and is isolated by user, guild and channel", () => {
  const tracker = new EmojiSpamTracker();
  const small = { ...settings, emojiWindowLimit: 1 };
  tracker.check(message("first", smile), small, 1000);
  for (const extra of [{ channelId: "other" }, { guildId: "other" }, { author: { id: "other" } }]) {
    assert.equal(tracker.check(message("other", smile, extra), small, 1000).triggered, false);
  }
  assert.equal(tracker.check(message("last", smile), small, 5999).triggered, true);
  assert.equal(tracker.check(message("last", smile), small, 6000).windowCount, 1);
  assert.equal(tracker.check(message("next", smile), small, 10999).triggered, false);
});

test("edits replace counts, duplicate deliveries do not extend the window, and removal subtracts", () => {
  const tracker = new EmojiSpamTracker();
  tracker.check(message("first", smile.repeat(3)), settings, 1000);
  for (let i = 0; i < 5; i++) assert.equal(tracker.check(message("first", "edit" + i + smile.repeat(3)), settings, 2000).windowCount, 3);
  assert.equal(tracker.check(message("second", smile), settings, 2000).windowCount, 4);
  assert.equal(tracker.check(message("first", smile.repeat(5)), settings, 2000).windowCount, 6);
  assert.equal(tracker.check(message("first", "no emoji"), settings, 2000).windowCount, 1);
  assert.equal(tracker.check(message("second", smile), settings, 6999).windowCount, 1);
  assert.equal(tracker.check(message("third", smile), settings, 7000).windowCount, 1);
});

test("old messages edited into emoji count and guild reset does not affect other guilds", () => {
  const tracker = new EmojiSpamTracker();
  const small = { ...settings, emojiWindowLimit: 1 };
  tracker.check(message("old-a", smile), small, 1000);
  tracker.check(message("old-b", smile, { guildId: "other" }), small, 1000);
  assert.equal(tracker.check(message("old-c", smile), small, 1000).triggered, true);
  tracker.resetGuild("guild");
  assert.equal(tracker.check(message("new-a", smile), small, 1000).triggered, false);
  assert.equal(tracker.check(message("new-b", smile, { guildId: "other" }), small, 1000).triggered, true);
});
