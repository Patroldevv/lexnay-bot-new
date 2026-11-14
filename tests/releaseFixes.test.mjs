import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-release-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const stats = await import("../src/utils/statsService.ts");
const conditions = await import("../src/utils/giveawayConditions.ts");
const onboarding = await import("../src/utils/onboarding.ts");
const panel = await import("../src/utils/onboardingPanel.ts");
const { sqlite, closeDatabase } = await import("../src/database/index.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
const nextId = (base) => String(BigInt(base) + BigInt(++sequence));

test("bots in voice are not counted even after the member cache was swept", async () => {
  const guildId = nextId("500000000000000000");
  onboarding.approveGuild(guildId, "1");
  const humans = ["510000000000000001", "510000000000000002"], bot = "510000000000000003";
  const fetched = [];
  const guild = { id: guildId, afkChannelId: null,
    voiceStates: { cache: new Map([...humans, bot].map((id) => [id, { id, channelId: "520000000000000001", member: null }])) },
    members: { fetch: async (id) => { fetched.push(id); return { user: { bot: id === bot } }; } } };
  const now = Date.now();
  await stats.reconcileStatsVoice(guild, true, now);
  assert.deepEqual(sqlite.prepare("SELECT user_id FROM stats_voice_sessions WHERE guild_id=? ORDER BY user_id").all(guildId).map((row) => row.user_id), humans);
  await stats.reconcileStatsVoice(guild, false, now + 60_000);
  assert.equal(stats.getUserStats(guildId, bot, now + 60_000).voice[14], 0, "the music bot earns no voice time");
  assert.equal(stats.getUserStats(guildId, humans[0], now + 60_000).voice[14], 60);
  assert.equal(fetched.filter((id) => id === bot).length, 1, "the answer is remembered instead of fetched every minute");
});

test("an unapproved server records no voice activity", async () => {
  const guildId = nextId("500000000000000000");
  const guild = { id: guildId, afkChannelId: null, voiceStates: { cache: new Map([["510000000000000009", { id: "510000000000000009", channelId: "c", member: { user: { bot: false } } }]]) }, members: { fetch: async () => null } };
  await stats.reconcileStatsVoice(guild, true, Date.now());
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM stats_voice_sessions WHERE guild_id=?").get(guildId).n, 0);
});

function inviteGuild(guildId, { manageGuild = true, failing = false } = {}) {
  const calls = { fetch: 0 };
  return { calls, id: guildId, members: { me: { permissions: new PermissionsBitField(manageGuild ? [P.ManageGuild] : []) } },
    invites: { fetch: async () => { calls.fetch++; if (failing) throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); return new Collection([["abc", { code: "abc", uses: 1, inviter: { id: "530000000000000001" } }]]); } } };
}
function addGiveaway(guildId, requirements) {
  sqlite.prepare("INSERT INTO giveaways(id,guild_id,channel_id,created_by,prize,status,requirements_json,boost_rules_json,starts_at,ends_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run(nextId("540000000000000000"), guildId, "c", "u", "p", "active", JSON.stringify(requirements), "{}", 1, 2, 3);
}

test("invites are only fetched for servers with an active invite-based giveaway", async () => {
  const idle = inviteGuild(nextId("500000000000000000"));
  await conditions.trackInviteConditionStats(idle);
  assert.equal(idle.calls.fetch, 0, "no giveaway, no invite request on a member join");
  const plain = inviteGuild(nextId("500000000000000000")); addGiveaway(plain.id, { messages: 5 });
  await conditions.trackInviteConditionStats(plain);
  assert.equal(plain.calls.fetch, 0, "a giveaway without an invite requirement does not need invites");
  const active = inviteGuild(nextId("500000000000000000")); addGiveaway(active.id, { invites: 2 });
  await conditions.trackInviteConditionStats(active);
  assert.equal(active.calls.fetch, 1);
});

test("missing invite permission or a failing request never throws into the join handler", async () => {
  const denied = inviteGuild(nextId("500000000000000000"), { manageGuild: false }); addGiveaway(denied.id, { invites: 1 });
  await conditions.trackInviteConditionStats(denied); await conditions.primeGuildInviteSnapshot(denied);
  assert.equal(denied.calls.fetch, 0, "without Manage Server the request is not even attempted");
  const failing = inviteGuild(nextId("500000000000000000"), { failing: true }); addGiveaway(failing.id, { invites: 1 });
  await assert.doesNotReject(conditions.trackInviteConditionStats(failing));
  await assert.doesNotReject(conditions.primeGuildInviteSnapshot(failing));
});

test("startup priming handles servers one by one and skips those without need", async () => {
  const needy = inviteGuild(nextId("500000000000000000")); addGiveaway(needy.id, { invites: 3 });
  const other = inviteGuild(nextId("500000000000000000"));
  await conditions.primeInviteSnapshots({ guilds: { cache: new Collection([[needy.id, needy], [other.id, other]]) } });
  assert.equal(needy.calls.fetch, 1); assert.equal(other.calls.fetch, 0);
});

test("a server without a usable channel is welcomed on a later join", async () => {
  const unusable = { isSendable: () => true, permissionsFor: () => new PermissionsBitField([P.ViewChannel]) };
  const sent = [];
  const usable = { isSendable: () => true, permissionsFor: () => new PermissionsBitField([P.ViewChannel, P.SendMessages, P.EmbedLinks]), send: async (payload) => { sent.push(payload); } };
  const guild = { id: nextId("500000000000000000"), systemChannel: unusable, channels: { cache: new Collection() }, members: { me: { id: "1" }, fetchMe: async () => ({ id: "1" }) } };
  await panel.sendWelcome(guild);
  assert.equal(sent.length, 0);
  guild.systemChannel = usable;
  await panel.sendWelcome(guild);
  assert.equal(sent.length, 1, "the earlier failure did not use up the welcome");
  await panel.sendWelcome(guild);
  assert.equal(sent.length, 1);
});

test("cooldowns block repeats inside the window and release afterwards", async () => {
  const { hitCooldown, resetCooldowns } = await import("../src/utils/cooldown.ts");
  resetCooldowns();
  assert.equal(hitCooldown("a", 1000, 0), false); assert.equal(hitCooldown("a", 1000, 500), true);
  assert.equal(hitCooldown("b", 1000, 500), false, "keys are independent");
  assert.equal(hitCooldown("a", 1000, 1000), false, "free again once the window passed");
  assert.equal(hitCooldown("a", 1000, 1500), true, "and the new window is enforced");
});

test("the stats cards answer a rapid repeat with a short notice instead of recomputing", async () => {
  const { showUserStats } = await import("../src/utils/statsPanel.ts");
  const guildId = nextId("500000000000000000");
  const replies = [];
  const source = { guild: { id: guildId, members: { me: { id: "1" }, fetchMe: async () => ({ id: "1" }), fetch: async () => null } }, guildId, author: { id: nextId("550000000000000000") },
    channel: { permissionsFor: () => ({ has: () => true }) }, reply: async (payload) => { replies.push(payload); return { id: "m" }; } };
  await showUserStats(source, "560000000000000001");
  await showUserStats(source, "560000000000000001");
  assert.match(replies[0].content, /bulunamadı/, "the first request is processed");
  assert.match(replies[1].content, /birkaç saniye/, "the repeat is refused");
});

test("the invite does not ask for Manage Server, and the information page says what is optional and what is stored", async () => {
  const { recommendedPermissions } = await import("../src/utils/invite.ts");
  assert.equal(recommendedPermissions.has(P.ManageGuild), false); assert.equal(recommendedPermissions.has(P.Administrator), false);
  for (const needed of [P.ManageRoles, P.ModerateMembers, P.BanMembers, P.KickMembers, P.ManageChannels, P.MoveMembers, P.ViewAuditLog]) assert.equal(recommendedPermissions.has(needed), true);
  const replies = [];
  const guild = { id: nextId("500000000000000000"), ownerId: "1", members: { fetch: async () => null } };
  await panel.handleOnboardingComponent({ isButton: () => true, customId: "lexnay-onboard:page:privacy", guild, user: { id: "2" }, reply: async (p) => replies.push(p) }, {});
  await panel.handleOnboardingComponent({ isButton: () => true, customId: "lexnay-onboard:page:setup", guild, user: { id: "2" }, reply: async (p) => replies.push(p) }, {});
  const privacy = JSON.stringify(replies[0]), setup = JSON.stringify(replies[1]);
  assert.match(privacy, /ihlali sayaçları/); assert.match(privacy, /Özel odalar/); assert.match(privacy, /küfür filtresi/);
  assert.match(setup, /isteğe bağlı/);
});

test("the help guides point to the right ranking commands and cover the statistics cards", async () => {
  const { helpCatalog, helpGuides } = await import("../src/utils/helpCatalog.ts");
  const { loadCommands } = await import("../src/loaders/commandLoader.ts");
  const client = { commands: new Collection(), slashCommands: new Collection(), prefixCommands: new Collection() };
  await loadCommands(client, join(process.cwd(), "src", "commands"));
  const guides = helpGuides(helpCatalog(client, "owner"));
  const levels = guides.find((guide) => guide.id === "levels"), statsGuide = guides.find((guide) => guide.id === "stats");
  assert.ok(levels && statsGuide, "both guides exist");
  assert.ok(!levels.steps.join(" ").includes("top ile"), "the level guide no longer sends people to the statistics `top`");
  assert.ok(statsGuide.commands.length >= 3, "the statistics commands are resolved");
});

test("a long custom word list is shown in full instead of being cut off", async () => {
  const profanityPanel = await import("../src/utils/profanityPanel.ts");
  const profanity = await import("../src/utils/profanity.ts");
  const guildId = nextId("500000000000000000");
  const words = Array.from({ length: 200 }, (_, index) => `kelime${String(index).padStart(3, "0")}${"x".repeat(14)}`);
  profanity.saveProfanitySettings(guildId, { words });
  const guild = { id: guildId, ownerId: "5", members: { fetch: async () => null } };
  const out = [];
  await profanityPanel.handleProfanityComponent({ isMessageComponent: () => true, isModalSubmit: () => false, isButton: () => true, isChannelSelectMenu: () => false, isRoleSelectMenu: () => false, customId: "lexnay-prof:list", guild, user: { id: "5" },
    replied: false, deferred: false, reply: async function (p) { this.replied = true; out.push(p); }, followUp: async (p) => out.push(p) }, {});
  const shown = JSON.stringify(out);
  assert.ok(out.length >= 2, "the list continues in follow-up messages");
  for (const word of words) assert.ok(shown.includes(word), `missing ${word}`);
});
