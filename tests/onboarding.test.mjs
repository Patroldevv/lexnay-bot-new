import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, MessageFlags, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-onboarding-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const store = await import("../src/utils/onboarding.ts");
const panel = await import("../src/utils/onboardingPanel.ts");
const { sqlite, closeDatabase } = await import("../src/database/index.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
const nextId = (base) => String(BigInt(base) + BigInt(++sequence));
const DAY = 86_400_000;

function guildFixture(extra = {}) {
  const guild = { id: nextId("600000000000000000"), name: "Onay Test", ownerId: "610000000000000000", channels: { cache: new Collection() }, ...extra };
  const members = new Map();
  const member = (id, perms = []) => { const m = { id, permissions: new PermissionsBitField(perms) }; members.set(id, m); return m; };
  guild.members = { me: { id: "620000000000000000" }, fetchMe: async () => guild.members.me, fetch: async (id) => { const found = members.get(id); if (!found) throw new Error("unknown"); return found; } };
  return { guild, member };
}
const flat = (payload) => JSON.stringify(payload);
const hasButton = (payload, label) => flat(payload).includes(`"label":"${label}"`);

test("approval is stored per server, survives cache expiry and can be asked again by version", () => {
  const a = nextId("600000000000000000"), b = nextId("600000000000000000");
  assert.equal(store.isGuildApproved(a), false);
  store.approveGuild(a, "630000000000000001", 1_000);
  assert.equal(store.isGuildApproved(a), true); assert.equal(store.isGuildApproved(b), false);
  const state = store.getOnboarding(a, Date.now() + 120_000);
  assert.deepEqual([state.approved, state.acceptedBy, state.acceptedAt], [true, "630000000000000001", 1_000]);
  sqlite.prepare("UPDATE guild_onboarding SET version=0 WHERE guild_id=?").run(a);
  assert.equal(store.getOnboarding(a, Date.now() + 240_000).approved, false, "an older version must be approved again");
});

test("the welcome message is claimed once per server", () => {
  const id = nextId("600000000000000000");
  assert.equal(store.claimWelcome(id), true); assert.equal(store.claimWelcome(id), false);
});

test("servers that left are purged after the retention period, only when absent, without touching others", () => {
  const gone = nextId("600000000000000000"), kept = nextId("600000000000000000"), back = nextId("600000000000000000");
  const seed = (guild) => {
    sqlite.prepare("INSERT INTO stats_messages(guild_id,user_id,channel_id,day,count) VALUES(?,?,?,?,1)").run(guild, "u1", "c1", "2026-11-01");
    sqlite.prepare("INSERT INTO level_profiles(guild_id,user_id) VALUES(?,?)").run(guild, "u1");
    const id = "g-" + guild;
    sqlite.prepare("INSERT INTO giveaways(id,guild_id,channel_id,created_by,prize,requirements_json,boost_rules_json,starts_at,ends_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id, guild, "c", "u", "p", "{}", "[]", 1, 2, 3);
    sqlite.prepare("INSERT INTO giveaway_entries(giveaway_id,user_id,joined_at) VALUES(?,?,?)").run(id, "u1", 1);
    store.approveGuild(guild, "u1");
  };
  for (const guild of [gone, kept, back]) seed(guild);
  const count = (table, guild) => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE guild_id=?`).get(guild).n;
  const now = Date.now();
  store.markGuildLeft(gone, now - 31 * DAY); store.markGuildLeft(back, now - 31 * DAY);
  assert.equal(store.isGuildApproved(gone), true, "leaving does not by itself revoke the record before the purge");
  assert.deepEqual(store.purgeAbsentGuilds(() => false, now - 40 * DAY), [], "nothing is due before 30 days");
  assert.deepEqual(store.purgeAbsentGuilds((id) => id === back, now).sort(), [gone]);
  assert.equal(count("stats_messages", gone), 0); assert.equal(count("level_profiles", gone), 0); assert.equal(count("giveaways", gone), 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM giveaway_entries WHERE giveaway_id=?").get("g-" + gone).n, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM guild_onboarding WHERE guild_id=?").get(gone).n, 0);
  assert.equal(count("stats_messages", kept), 1); assert.equal(count("giveaways", kept), 1); assert.equal(store.isGuildApproved(kept), true);
  assert.equal(count("stats_messages", back), 1, "a server that returned is kept");
  assert.equal(sqlite.prepare("SELECT left_at FROM guild_onboarding WHERE guild_id=?").get(back).left_at, null);
  assert.deepEqual(store.purgeAbsentGuilds(() => false, now), []);
});

const command = (extra = {}) => ({ prefix: { names: ["x"], execute: async () => {} }, ...extra });
function prefixSource(f, authorId) { const replies = []; return { source: { guild: f.guild, guildId: f.guild.id, author: { id: authorId }, reply: async (payload) => { replies.push(payload); return {}; } }, replies }; }

test("commands are blocked until a manager approves; help, info and owner commands stay open", async () => {
  const f = guildFixture(); const admin = f.member("640000000000000001", [P.ManageGuild]); const plain = f.member("640000000000000002");
  const asAdmin = prefixSource(f, admin.id);
  assert.equal(await panel.blockUntilApproved(asAdmin.source, command()), true);
  assert.ok(hasButton(asAdmin.replies[0], "Okudum, Onaylıyorum")); assert.ok(hasButton(asAdmin.replies[0], "Veri ve Gizlilik"));
  const asPlain = prefixSource(f, plain.id);
  assert.equal(await panel.blockUntilApproved(asPlain.source, command()), true);
  assert.match(flat(asPlain.replies[0]), /henüz etkinleştirilmedi/); assert.ok(!hasButton(asPlain.replies[0], "Okudum, Onaylıyorum"));
  assert.equal(await panel.blockUntilApproved(asAdmin.source, command()), true);
  assert.equal(asAdmin.replies.length, 1, "a repeated prefix command inside 15 seconds is not echoed again");
  for (const open of [command({ skipOnboarding: true }), command({ ownerOnly: true })]) assert.equal(await panel.blockUntilApproved(prefixSource(f, plain.id).source, open), false);
  assert.equal(await panel.blockUntilApproved({ guild: null, author: { id: "1" }, reply: async () => {} }, command()), false, "direct messages are not gated");
  store.approveGuild(f.guild.id, admin.id);
  assert.equal(await panel.blockUntilApproved(prefixSource(f, plain.id).source, command()), false);
});

test("slash commands answer every time; strangers get a private notice", async () => {
  const f = guildFixture(); const plain = f.member("640000000000000012");
  const replies = [];
  const source = { guild: f.guild, guildId: f.guild.id, user: { id: plain.id }, reply: async (payload) => { replies.push(payload); } };
  assert.equal(await panel.blockUntilApproved(source, command()), true); assert.equal(await panel.blockUntilApproved(source, command()), true);
  assert.equal(replies.length, 2); assert.ok(replies.every((payload) => (payload.flags & MessageFlags.Ephemeral) !== 0));
});

function buttonInteraction(f, userId, customId) {
  const i = { guild: f.guild, guildId: f.guild.id, user: { id: userId }, customId, replies: [], updates: [], followUps: [],
    isButton: () => true, reply: async (payload) => { i.replies.push(payload); }, update: async (payload) => { i.updates.push(payload); }, followUp: async (payload) => { i.followUps.push(payload); } };
  return i;
}
test("only managers can approve, the approval sticks and the panel stops asking", async () => {
  const f = guildFixture(); const admin = f.member("650000000000000001", [P.Administrator]); const plain = f.member("650000000000000002");
  const denied = buttonInteraction(f, plain.id, "lexnay-onboard:approve");
  await panel.handleOnboardingComponent(denied, {});
  assert.match(flat(denied.replies[0]), /Sunucuyu Yönet/); assert.equal(store.isGuildApproved(f.guild.id), false);
  const page = buttonInteraction(f, plain.id, "lexnay-onboard:page:privacy");
  await panel.handleOnboardingComponent(page, {});
  assert.match(flat(page.replies[0]), /Veri ve Gizlilik/); assert.match(flat(page.replies[0]), /30 gün/); assert.ok((page.replies[0].flags & MessageFlags.Ephemeral) !== 0);
  const approve = buttonInteraction(f, admin.id, "lexnay-onboard:approve");
  await panel.handleOnboardingComponent(approve, {});
  assert.equal(store.isGuildApproved(f.guild.id), true); assert.equal(store.getOnboarding(f.guild.id).acceptedBy, admin.id);
  assert.ok(!hasButton(approve.updates[0], "Okudum, Onaylıyorum")); assert.match(flat(approve.followUps[0]), /bir daha istenmeyecek/);
  const again = buttonInteraction(f, admin.id, "lexnay-onboard:approve");
  await panel.handleOnboardingComponent(again, {});
  assert.equal(again.followUps.length, 0, "a second press does not repeat the confirmation");
  const bad = buttonInteraction(f, admin.id, "lexnay-onboard:page:nope"); await panel.handleOnboardingComponent(bad, {});
  assert.match(flat(bad.replies[0]), /Geçersiz/);
  assert.equal(panel.isOnboardingComponent("lexnay-onboard:approve"), true); assert.equal(panel.isOnboardingComponent("lexnay-stats:x"), false);
});

test("the welcome panel is posted once to a channel the bot can use", async () => {
  const sent = [];
  const channel = { isSendable: () => true, permissionsFor: () => new PermissionsBitField([P.ViewChannel, P.SendMessages, P.EmbedLinks]), send: async (payload) => { sent.push(payload); } };
  const f = guildFixture({ systemChannel: channel });
  await panel.sendWelcome(f.guild); await panel.sendWelcome(f.guild);
  assert.equal(sent.length, 1); assert.ok(hasButton(sent[0], "Okudum, Onaylıyorum"));
  const silent = guildFixture({ systemChannel: { ...channel, permissionsFor: () => new PermissionsBitField([P.ViewChannel]) } });
  await panel.sendWelcome(silent.guild);
  assert.equal(sent.length, 1, "no channel with send permission means no message and no crash");
  const approved = guildFixture({ systemChannel: channel });
  store.approveGuild(approved.guild.id, "1"); await panel.sendWelcome(approved.guild);
  assert.equal(sent.length, 1, "an approved server is not welcomed again");
});

test("the invite asks for specific permissions instead of Administrator", () => {
  assert.equal(panel.recommendedPermissions.has(P.Administrator), false);
  for (const needed of [P.ManageRoles, P.ModerateMembers, P.BanMembers, P.KickMembers, P.ManageChannels, P.ViewAuditLog, P.ManageMessages]) assert.equal(panel.recommendedPermissions.has(needed), true);
  const url = new URL(panel.inviteUrl());
  assert.equal(url.searchParams.get("permissions"), String(panel.recommendedPermissions.bitfield)); assert.notEqual(url.searchParams.get("permissions"), "8");
});

test("an interaction another process already answered is ignored quietly instead of logged as a failure", async () => {
  const event = (await import("../src/events/interactionCreate.ts")).default;
  const f = guildFixture(); const admin = f.member("640000000000000099", [P.ManageGuild]);
  const answered = Object.assign(new Error("Interaction has already been acknowledged."), { code: 40060 });
  const errors = []; const original = console.error; console.error = (...args) => errors.push(args.join(" "));
  try {
    const i = buttonInteraction(f, admin.id, "lexnay-onboard:approve");
    i.update = async () => { throw answered; }; i.replied = false;
    await event.execute({}, i);
  } finally { console.error = original; }
  assert.equal(errors.length, 0, "no error line for a duplicate answer");
  const real = Object.assign(new Error("boom"), { code: 50035 });
  const logged = []; console.error = (...args) => logged.push(args.join(" "));
  try {
    const j = buttonInteraction(f, admin.id, "lexnay-onboard:approve");
    j.update = async () => { throw real; }; j.reply = async () => {}; j.followUp = async () => {};
    await event.execute({}, j);
  } finally { console.error = original; }
  assert.ok(logged.some((line) => /Onay paneli işlenemedi/.test(line)), "other failures are still logged");
});
