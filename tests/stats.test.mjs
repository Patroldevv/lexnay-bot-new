import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const directory = mkdtempSync(join(tmpdir(), "lexnay-stats-"));
process.env.SQLITE_PATH = join(directory, "db.sqlite");
const stats = await import("../src/utils/statsService.ts");
const { sqlite, closeDatabase } = await import("../src/database/index.ts");
const { renderUserCard, renderOverviewCard, renderListCard } = await import("../src/utils/statsCard.ts");
const { safeName, formatCompact, formatHours } = await import("../src/utils/cardKit.ts");
const { parseUserTarget } = await import("../src/utils/statsTarget.ts");
const { loadImage } = await import("@napi-rs/canvas");
const { approveGuild } = await import("../src/utils/onboarding.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
const DAY = 86_400_000;
const now = Date.UTC(2026, 10, 14, 12);
const G = "100000000000000001";
const user = n => `2000000000000000${String(n).padStart(2, "0")}`;
const channel = n => `3000000000000000${String(n).padStart(2, "0")}`;

test("messages aggregate by range, rank by total and expose the busiest channel", () => {
  for (let i = 0; i < 5; i++) stats.recordMessage(G, user(1), channel(1), now);
  for (let i = 0; i < 3; i++) stats.recordMessage(G, user(1), channel(2), now - 3 * DAY);
  stats.recordMessage(G, user(1), channel(1), now - 20 * DAY);
  for (let i = 0; i < 2; i++) stats.recordMessage(G, user(2), channel(2), now);
  const s = stats.getUserStats(G, user(1), now);
  assert.deepEqual(s.messages, { 1: 5, 7: 8, 14: 8 });
  assert.equal(s.rank.messages, 1);
  assert.equal(stats.getUserStats(G, user(2), now).rank.messages, 2);
  assert.equal(stats.getUserStats(G, user(9), now).rank.messages, null);
  assert.deepEqual(s.topTextChannel, { id: channel(1), value: 5 });
  assert.equal(s.dailyMessages.length, 14);
  assert.equal(s.dailyMessages.at(-1), 5);
  assert.equal(s.dailyMessages.reduce((a, b) => a + b, 0), 8);
});

test("top lists are paged, ordered and scoped to a guild", () => {
  stats.recordMessage("100000000000000002", user(5), channel(1), now);
  const page = stats.getTopMembers("messages", G, 14, 0, 1, now);
  assert.equal(page.total, 2); assert.equal(page.pages, 2);
  assert.deepEqual(page.rows, [{ id: user(1), value: 8 }]);
  assert.deepEqual(stats.getTopMembers("messages", G, 14, 99, 1, now).rows, [{ id: user(2), value: 2 }]);
  assert.deepEqual(stats.getTopChannels("messages", G, 1, 0, 10, now).rows, [{ id: channel(1), value: 5 }, { id: channel(2), value: 2 }]);
});

test("voice reconcile credits only the last heartbeat and snapshots current members", async () => {
  approveGuild(G, "720000000000000001");
  const state = (id, channelId, bot = false) => [id, { id, channelId, member: { user: { bot } } }];
  const guild = { id: G, afkChannelId: channel(9), voiceStates: { cache: new Map([state(user(1), channel(3)), state(user(2), channel(9)), state(user(3), channel(3), true)]) } };
  await stats.reconcileStatsVoice(guild, true, now);
  assert.deepEqual(sqlite.prepare("SELECT user_id FROM stats_voice_sessions WHERE guild_id=?").all(G).map(r => r.user_id), [user(1)]);
  await stats.reconcileStatsVoice(guild, false, now + 60_000);
  assert.equal(stats.getUserStats(G, user(1), now + 60_000).voice[1], 60);
  await stats.reconcileStatsVoice(guild, false, now + 60_000 + 10 * 60_000); // long gap is capped
  assert.equal(stats.getUserStats(G, user(1), now + 700_000).voice[14], 150);
  guild.voiceStates.cache.clear();
  await stats.reconcileStatsVoice(guild, false, now + 700_000 + 30_000);
  assert.equal(stats.getUserStats(G, user(1), now + 730_000).voice[14], 220);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM stats_voice_sessions WHERE guild_id=?").get(G).n, 0);
});

test("pruning removes rows older than the retention window", () => {
  stats.recordMessage(G, user(7), channel(1), now - 40 * DAY);
  stats.pruneStats(now);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM stats_messages WHERE user_id=?").get(user(7)).n, 0);
});

test("name sanitizing keeps readable text and drops emoji and decoration", () => {
  assert.equal(safeName("╭ˇ💬₊˚ৎ ˒ sohbet"), "sohbet");
  assert.equal(safeName("˚₊୨ৎ Hedef 1"), "Hedef 1");
  assert.equal(safeName("Çağrı Şimşek"), "Çağrı Şimşek");
  assert.equal(safeName("💬💬", "kanal"), "kanal");
  assert.equal(formatCompact(3430), "3,43k"); assert.equal(formatHours(15768), "4,38");
});

test("target parsing accepts mentions and raw IDs only", () => {
  assert.equal(parseUserTarget({ mentions: { users: { first: () => ({ id: "1" }) } } }, []), "1");
  const none = { mentions: { users: { first: () => undefined } } };
  assert.equal(parseUserTarget(none, ["<@!123456789012345678>"]), "123456789012345678");
  assert.equal(parseUserTarget(none, ["abc"]), null);
  assert.equal(parseUserTarget(none, []), null);
});

test("all stat cards render bounded PNGs, including empty and extreme data", async () => {
  const item = (name, value) => ({ name, value });
  const empty = stats.getUserStats(G, user(50), now);
  const png = await renderUserCard({ displayName: "", username: "", guildName: "", createdAt: 0, joinedAt: null, stats: empty, textChannel: null, voiceChannel: null, avatar: Buffer.from("bad") });
  const image = await loadImage(png);
  assert.deepEqual([image.width, image.height], [1296, 712]);
  const long = "Ş".repeat(300);
  assert.ok((await renderUserCard({ displayName: long, username: long, guildName: long, createdAt: now, joinedAt: now, stats: stats.getUserStats(G, user(1), now), textChannel: long, voiceChannel: long })).length < 2_000_000);
  const overview = await loadImage(await renderOverviewCard({ guildName: "G", range: 14, messageMembers: [item("a", "1")], messageChannels: [], voiceMembers: [], voiceChannels: [] }));
  assert.deepEqual([overview.width, overview.height], [1200, 650]);
  const list = await loadImage(await renderListCard({ guildName: "G", range: 7, title: "Top", kind: "voice", items: Array.from({ length: 10 }, (_, i) => item(`u${i}`, "1")), offset: 10 }));
  assert.deepEqual([list.width, list.height], [1200, 560]);
});
