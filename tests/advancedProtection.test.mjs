import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChannelType, Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-advprot-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const protection = await import("../src/utils/protectionPanel.ts");
const adv = await import("../src/utils/advancedProtection.ts");
const raid = await import("../src/utils/raidService.ts");
const escalation = await import("../src/utils/protectionEscalation.ts");
const panel = await import("../src/utils/advancedProtectionPanel.ts");
const { sqlite, closeDatabase } = await import("../src/database/index.ts");
const { flushGuildLogs } = await import("../src/utils/guildLogDelivery.ts");
after(async () => { await flushGuildLogs(); await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
const nextId = (base) => String(BigInt(base) + BigInt(++sequence));
const user = (id, bot = false) => ({ id, username: "u" + id.slice(-3), bot, createdTimestamp: Date.now() - 400 * 86_400_000, displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png", toString: () => `<@${id}>` });

function fixture() {
  const guild = { id: nextId("700000000000000000"), name: "Adv Test", ownerId: "710000000000000000", iconURL: () => null };
  const botUser = user("740000000000000000", true);
  const client = { user: botUser, users: { fetch: async () => ({ bot: false, send: async () => {} }) } };
  guild.client = client;
  const bot = { id: botUser.id, user: botUser, guild, permissions: new PermissionsBitField([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ManageMessages, P.ModerateMembers, P.KickMembers, P.BanMembers]) };
  const makeMember = (id, perms = [], isBot = false) => {
    const member = { id, user: user(id, isBot), guild, permissions: new PermissionsBitField(perms), roles: { cache: new Collection() }, moderatable: true, kickable: true,
      communicationDisabledUntilTimestamp: null, timeouts: [], kicked: 0, joinedTimestamp: Date.now() };
    member.timeout = async (ms) => { member.timeouts.push(ms); };
    member.kick = async () => { member.kicked++; };
    guild.members?.cache.set(id, member);
    return member;
  };
  const target = makeMember("730000000000000000");
  const members = new Map([[target.id, target], [bot.id, bot]]);
  guild.members = { me: bot, fetchMe: async () => bot, cache: new Collection(), fetch: async (value) => {
    const id = typeof value === "string" ? value : value.user;
    const found = members.get(id);
    if (!found) throw Object.assign(new Error("Unknown Member"), { code: 10007 });
    return found;
  } };
  guild.bans = { created: [], create: async (id, options) => { guild.bans.created.push({ id, options }); } };
  const sent = [];
  const channel = { id: "750000000000000000", guild, type: ChannelType.GuildText, name: "chat", parentId: null, isThread: () => false, isTextBased: () => true, isSendable: () => true,
    permissionsFor: (member) => new PermissionsBitField(member.permissions.bitfield), fetchWebhooks: async () => new Collection(),
    send: async (payload) => { sent.push(payload); return { id: "w", delete: async () => {} }; } };
  guild.channels = { cache: new Collection([[channel.id, channel]]), fetch: async () => channel };
  let counter = 0;
  const f = { guild, client, bot, target, channel, sent, members, makeMember };
  f.message = (content, extra = {}) => {
    const message = { id: nextId("760000000000000000") + String(++counter), guild, guildId: guild.id, channel, channelId: channel.id, client, content, author: target.user, member: target,
      partial: false, webhookId: null, editedTimestamp: null, attachments: new Collection(), deleted: 0, delete: async () => { message.deleted++; }, ...extra };
    return message;
  };
  return f;
}
const configure = async (f, patch) => protection.saveLinkProtectionSettings({ ...await protection.getLinkProtectionSettings(f.guild.id, true), ...patch });
const cases = (guildId, userId) => sqlite.prepare("SELECT type,reason,status FROM moderation_cases WHERE guild_id=? AND target_id=? ORDER BY case_number").all(guildId, userId);
const ageStrikes = (guildId, userId, ms) => sqlite.prepare("UPDATE protection_strikes SET created_at=created_at-? WHERE guild_id=? AND user_id=?").run(ms, guildId, userId);

test("settings default safely, validate strictly and persist per guild", () => {
  const g1 = nextId("700000000000000000"), g2 = nextId("700000000000000000");
  const defaults = adv.getAdvancedProtection(g1);
  assert.equal(defaults.raid.enabled, false); assert.equal(defaults.escalation.enabled, false); assert.equal(defaults.bots.enabled, false); assert.equal(defaults.staff.enabled, true);
  const saved = adv.saveAdvancedProtection(g1, { raid: { enabled: true, joinLimit: 5 } });
  assert.equal(saved.revision, 1); assert.equal(adv.getAdvancedProtection(g1).raid.joinLimit, 5); assert.equal(adv.getAdvancedProtection(g2).raid.joinLimit, 8);
  for (const bad of [{ raid: { joinLimit: 1 } }, { raid: { windowSeconds: 1000 } }, { staff: { multiplier: 11 } }, { escalation: { windowMinutes: 0 } }, { bots: { allowedBotIds: ["abc"] } }]) {
    assert.throws(() => adv.saveAdvancedProtection(g1, bad), adv.ProtectionInputError);
  }
  assert.equal(adv.getAdvancedProtection(g1).revision, 1);
  const repaired = adv.normalizeAdvancedProtection({ raid: { joinLimit: "x", enabled: "yes" }, escalation: { steps: [{ strikes: 2, action: "ban" }, { strikes: 2, action: "kick" }, { strikes: 0, action: "ban" }, { strikes: 3, action: "nope" }] } });
  assert.equal(repaired.raid.joinLimit, 8); assert.equal(repaired.raid.enabled, false); assert.deepEqual(repaired.escalation.steps, [{ strikes: 2, action: "kick", seconds: 0 }]);
});

test("step and bot id text is parsed with clear errors", () => {
  assert.deepEqual(adv.parseSteps("5:jail:3600, 3:timeout:600\n8:kick; 12:ban"), [
    { strikes: 3, action: "timeout", seconds: 600 }, { strikes: 5, action: "jail", seconds: 3600 }, { strikes: 8, action: "kick", seconds: 0 }, { strikes: 12, action: "ban", seconds: 0 }]);
  assert.deepEqual(adv.parseSteps("2:uyar, 4:at, 6:jail, 7:timeout"), [
    { strikes: 2, action: "warn", seconds: 0 }, { strikes: 4, action: "kick", seconds: 0 }, { strikes: 6, action: "jail", seconds: 0 }, { strikes: 7, action: "timeout", seconds: 600 }]);
  assert.equal(adv.formatSteps(adv.parseSteps("3:timeout:600, 5:jail, 8:kick")), "3:timeout:600, 5:jail, 8:kick");
  for (const bad of ["", "x:ban", "3:fly", "3:ban, 3:kick", "3:timeout:5", "3:timeout:abc", "0:ban", "1:ban,2:ban,3:ban,4:ban,5:ban,6:ban,7:ban,8:ban,9:ban,10:ban,11:ban"]) assert.throws(() => adv.parseSteps(bad), adv.ProtectionInputError, bad);
  assert.deepEqual(adv.parseBotIds("<@123456789012345678>, 223456789012345678\n123456789012345678"), ["123456789012345678", "223456789012345678"]);
  assert.throws(() => adv.parseBotIds("nope"), adv.ProtectionInputError);
  assert.deepEqual(adv.parseBotIds("  "), []);
});

test("a burst of violations is one strike and strikes expire with the window", () => {
  const g = nextId("700000000000000000"), u = "730000000000000001";
  const settings = { ...adv.getAdvancedProtection(g).escalation, enabled: true, strikeCooldownSeconds: 30, windowMinutes: 10 };
  const t0 = 1_000_000_000_000;
  assert.deepEqual(adv.registerStrike(g, u, "spam", settings, t0), { counted: true, count: 1 });
  assert.deepEqual(adv.registerStrike(g, u, "spam", settings, t0 + 5_000), { counted: false, count: 1 });
  assert.deepEqual(adv.registerStrike(g, u, "link", settings, t0 + 31_000), { counted: true, count: 2 });
  assert.deepEqual(adv.registerStrike(g, u, "link", settings, t0 + 11 * 60_000 + 40_000), { counted: true, count: 1 }, "older strikes fall out of the window");
  assert.equal(adv.pickStep(adv.defaultSteps, 3)?.action, "timeout"); assert.equal(adv.pickStep(adv.defaultSteps, 4), undefined);
  adv.clearStrikes(g, u);
  assert.equal(adv.registerStrike(g, u, "x", settings, t0 + 20 * 60_000).count, 1);
});

test("staff keep their exemption until they exceed a multiple of the spam limit", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 3, spamDuplicateLimit: 20 });
  f.target.permissions.add(P.ManageMessages);
  const deleted = [];
  for (let i = 0; i < 12; i++) { const message = f.message("distinct " + i); await protection.handleProtectionMessage(message, f.client); deleted.push(message.deleted); }
  assert.deepEqual(deleted, [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
  assert.ok(f.target.timeouts.length >= 1 && f.target.timeouts[0] === 300_000);
  // Disabling the staff limit restores the full exemption.
  const g = fixture();
  await configure(g, { spamEnabled: true, spamMessageLimit: 3 });
  g.target.permissions.add(P.ManageMessages);
  adv.saveAdvancedProtection(g.guild.id, { staff: { enabled: false } });
  for (let i = 0; i < 15; i++) { const message = g.message("distinct " + i); await protection.handleProtectionMessage(message, g.client); assert.equal(message.deleted, 0); }
  assert.equal(g.target.timeouts.length, 0);
});

test("role exemptions, owners and normal members behave as before with the staff limit on", async () => {
  const f = fixture();
  const saved = await configure(f, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 20, roleExemptions: { spam: ["777000000000000001"] } });
  assert.deepEqual(saved.roleExemptions.spam, ["777000000000000001"]);
  f.target.permissions.add(P.ManageMessages);
  f.target.roles.cache.set("777000000000000001", { id: "777000000000000001" });
  for (let i = 0; i < 12; i++) { const message = f.message("exempt " + i); await protection.handleProtectionMessage(message, f.client); assert.equal(message.deleted, 0); }
  const owner = fixture();
  await configure(owner, { spamEnabled: true, spamMessageLimit: 2 });
  owner.guild.ownerId = owner.target.id;
  for (let i = 0; i < 15; i++) { const message = owner.message("owner " + i); await protection.handleProtectionMessage(message, owner.client); assert.equal(message.deleted, 0); }
  const plain = fixture();
  await configure(plain, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 20 });
  const hits = [];
  for (let i = 0; i < 4; i++) { const message = plain.message("plain " + i); await protection.handleProtectionMessage(message, plain.client); hits.push(message.deleted); }
  assert.deepEqual(hits, [0, 0, 1, 1]);
});

test("bot messages are scanned only when enabled, with allow list and command replies excluded", async () => {
  const f = fixture();
  await configure(f, { linkEnabled: true, capsEnabled: true });
  const rogue = f.makeMember("790000000000000001", [P.Administrator], true);
  const post = (content, extra = {}) => f.message(content, { author: rogue.user, member: rogue, ...extra });
  const off = post("https://example.com"); await protection.handleProtectionMessage(off, f.client); assert.equal(off.deleted, 0);
  adv.saveAdvancedProtection(f.guild.id, { bots: { enabled: true } });
  const hit = post("https://example.com"); assert.equal(await protection.handleProtectionMessage(hit, f.client), true); assert.equal(hit.deleted, 1);
  const caps = post("THIS IS A LONG SHOUTING BOT MESSAGE"); await protection.handleProtectionMessage(caps, f.client); assert.equal(caps.deleted, 0);
  const reply = post("https://example.com/reply", { interactionMetadata: { id: "1" } }); await protection.handleProtectionMessage(reply, f.client); assert.equal(reply.deleted, 0);
  adv.saveAdvancedProtection(f.guild.id, { bots: { allowedBotIds: [rogue.id] } });
  const allowed = post("https://example.com/allowed"); await protection.handleProtectionMessage(allowed, f.client); assert.equal(allowed.deleted, 0);
  const own = post("https://example.com/self", { author: f.client.user, member: f.bot }); await protection.handleProtectionMessage(own, f.client); assert.equal(own.deleted, 0);
});

test("a bot that floods is deleted and eventually removed, but never warned or jailed", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 20, spamActions: ["delete", "warn"] });
  adv.saveAdvancedProtection(f.guild.id, { bots: { enabled: true }, escalation: { enabled: true, strikeCooldownSeconds: 5, steps: [{ strikes: 1, action: "jail", seconds: 0 }, { strikes: 2, action: "kick", seconds: 0 }] } });
  const rogue = f.makeMember("790000000000000002", [], true);
  f.members.set(rogue.id, rogue);
  const post = (i) => f.message("flood " + i, { author: rogue.user, member: rogue });
  for (let i = 0; i < 4; i++) await protection.handleProtectionMessage(post(i), f.client);
  assert.equal(rogue.kicked, 0, "jail step is skipped for bots");
  assert.equal(cases(f.guild.id, rogue.id).length, 0, "bots get no warn record");
  ageStrikes(f.guild.id, rogue.id, 60_000);
  await protection.handleProtectionMessage(post(9), f.client);
  assert.equal(rogue.kicked, 1);
  assert.deepEqual(cases(f.guild.id, rogue.id).map(c => c.type), ["kick"]);
});

test("warn actions leave a moderation record once per minute", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 20, spamActions: ["delete", "warn"] });
  for (let i = 0; i < 6; i++) await protection.handleProtectionMessage(f.message("warn me " + i), f.client);
  const rows = cases(f.guild.id, f.target.id);
  assert.deepEqual(rows.map(row => row.type), ["warn"]);
  assert.match(rows[0].reason, /Koruma/);
  const quiet = fixture();
  await configure(quiet, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 20, spamActions: ["delete"] });
  for (let i = 0; i < 6; i++) await protection.handleProtectionMessage(quiet.message("quiet " + i), quiet.client);
  assert.equal(cases(quiet.guild.id, quiet.target.id).length, 0);
  adv.saveAdvancedProtection(f.guild.id, { escalation: { recordWarns: false } });
  assert.equal(escalation.recordProtectionWarn(f.guild, "730000000000000009", "x", [], Date.now() + 120_000), true);
});

test("repeat offenders climb the ladder: timeout, then kick with a record for each", async () => {
  const f = fixture();
  await configure(f, { linkEnabled: true });
  adv.saveAdvancedProtection(f.guild.id, { escalation: { enabled: true, recordWarns: false, strikeCooldownSeconds: 5, steps: adv.parseSteps("2:timeout:60, 3:kick") } });
  const violate = async () => { const message = f.message("https://example.com/" + sequence++); assert.equal(await protection.handleProtectionMessage(message, f.client), true); return message; };
  await violate();
  assert.equal(f.target.timeouts.length, 0);
  await violate();
  assert.equal(f.target.timeouts.length, 0, "a second message inside the cooldown is the same incident");
  ageStrikes(f.guild.id, f.target.id, 60_000);
  await violate();
  assert.deepEqual(f.target.timeouts, [60_000]);
  ageStrikes(f.guild.id, f.target.id, 60_000);
  await violate();
  assert.equal(f.target.kicked, 1);
  assert.deepEqual(cases(f.guild.id, f.target.id).map(c => c.type), ["timeout", "kick"]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM protection_strikes WHERE guild_id=? AND user_id=?").get(f.guild.id, f.target.id).n, 0);
});

test("a ban step bans by id and an unreachable member does not crash the check", async () => {
  const f = fixture();
  const outcome = async (step, member) => escalation.applyViolationConsequences({ guild: f.guild, member, userId: "730000000000000044", isBot: false, reason: "test", actions: ["delete"], ruleKeys: ["spam"], channelId: f.channel.id });
  adv.saveAdvancedProtection(f.guild.id, { escalation: { enabled: true, strikeCooldownSeconds: 5, steps: adv.parseSteps("1:ban") } });
  const ban = await outcome(null, null);
  assert.equal(ban?.ok, true); assert.equal(f.guild.bans.created[0].id, "730000000000000044");
  adv.saveAdvancedProtection(f.guild.id, { escalation: { steps: adv.parseSteps("1:timeout:60") } });
  const gone = await escalation.applyViolationConsequences({ guild: f.guild, member: null, userId: "730000000000000045", isBot: false, reason: "t", actions: [], ruleKeys: ["link"], channelId: f.channel.id });
  assert.equal(gone?.ok, false);
  const locked = f.makeMember("730000000000000046"); locked.moderatable = false;
  const refused = await escalation.applyViolationConsequences({ guild: f.guild, member: locked, userId: locked.id, isBot: false, reason: "t", actions: [], ruleKeys: ["link"], channelId: f.channel.id });
  assert.equal(refused?.ok, false); assert.equal(locked.timeouts.length, 0);
  const protectedOwner = await escalation.applyViolationConsequences({ guild: f.guild, member: null, userId: f.guild.ownerId, isBot: false, reason: "t", actions: [], ruleKeys: ["link"], channelId: f.channel.id });
  assert.equal(protectedOwner, null);
});

function jailReady(guildId) {
  sqlite.prepare("INSERT INTO jail_settings(guild_id,enabled,ready,role_id) VALUES(?,1,1,?) ON CONFLICT(guild_id) DO UPDATE SET enabled=1,ready=1,role_id=excluded.role_id").run(guildId, "780000000000000001");
}
test("raid mode starts on a join burst and jails every joiner while it lasts", async () => {
  raid.resetRaidState();
  const f = fixture();
  jailReady(f.guild.id);
  adv.saveAdvancedProtection(f.guild.id, { raid: { enabled: true, joinLimit: 2, windowSeconds: 10, durationMinutes: 5 } });
  const joiner = (n) => f.makeMember("79100000000000000" + n);
  const t = Date.now();
  await raid.handleRaidJoin(joiner(1), t); await raid.handleRaidJoin(joiner(2), t + 100);
  assert.equal(raid.raidStatus(f.guild.id, t + 200), null, "two joins stay within the limit");
  await raid.handleRaidJoin(joiner(3), t + 200);
  const state = raid.raidStatus(f.guild.id, t + 300);
  assert.ok(state); assert.equal(state.jailed + state.failed, 3, "all joiners in the burst are targeted");
  await raid.handleRaidJoin(joiner(4), t + 400);
  assert.equal(raid.raidStatus(f.guild.id, t + 500).jailed + raid.raidStatus(f.guild.id, t + 500).failed, 4);
  await raid.handleRaidJoin({ ...joiner(5), user: user("791000000000000005", true) }, t + 600);
  assert.equal(state.jailed + state.failed, 4, "bots are ignored");
  assert.equal(raid.endRaid(f.guild.id), true); assert.equal(raid.raidStatus(f.guild.id, t + 700), null);
  assert.equal(raid.endRaid(f.guild.id), false);
});

test("raid mode needs a ready jail system and can spare old accounts", async () => {
  raid.resetRaidState();
  const blocked = fixture();
  adv.saveAdvancedProtection(blocked.guild.id, { raid: { enabled: true, joinLimit: 2 } });
  assert.match(await raid.raidBlocker(blocked.guild.id), /jail/i);
  const t = Date.now();
  for (let i = 0; i < 5; i++) await raid.handleRaidJoin(blocked.makeMember("79200000000000000" + i), t + i);
  assert.equal(raid.raidStatus(blocked.guild.id, t + 10), null, "no jail system, no raid mode");
  const f = fixture();
  jailReady(f.guild.id);
  assert.equal(await raid.raidBlocker(f.guild.id), null);
  adv.saveAdvancedProtection(f.guild.id, { raid: { enabled: true, joinLimit: 2, accountAgeDays: 30 } });
  const fresh = (n) => { const m = f.makeMember("79300000000000000" + n); m.user.createdTimestamp = Date.now() - 86_400_000; return m; };
  const old = f.makeMember("793000000000000099");
  await raid.handleRaidJoin(old, t); await raid.handleRaidJoin(fresh(1), t + 1); await raid.handleRaidJoin(fresh(2), t + 2);
  const state = raid.raidStatus(f.guild.id, t + 3);
  assert.ok(state); assert.equal(state.jailed + state.failed, 2, "the old account is spared");
  adv.saveAdvancedProtection(f.guild.id, { raid: { enabled: false } });
  const off = fixture(); jailReady(off.guild.id);
  for (let i = 0; i < 6; i++) await raid.handleRaidJoin(off.makeMember("79400000000000000" + i), t + i);
  assert.equal(raid.raidStatus(off.guild.id, t + 10), null, "disabled raid protection never triggers");
});

function panelHarness(f, permissions = [P.ManageGuild]) {
  const admin = f.makeMember("720000000000000000", permissions);
  f.members.set(admin.id, admin);
  let posted = null;
  const source = { guild: f.guild, author: admin.user, reply: async (payload) => { posted = payload; return { id: "9000000000000000" + (++sequence) }; } };
  const interaction = (view, customId, extra = {}) => ({ guild: f.guild, guildId: f.guild.id, user: admin.user, customId, message: { id: view.id }, replied: false, deferred: false,
    isMessageComponent: () => !extra.modal, isButton: () => !extra.modal, isModalSubmit: () => Boolean(extra.modal), isFromMessage: () => true,
    reply: async function (payload) { this.replied = true; this.response = payload; }, update: async function (payload) { this.replied = true; this.updated = payload; },
    followUp: async function (payload) { this.followed = payload; }, showModal: async function (modal) { this.modal = modal; }, ...extra });
  return { admin, source, interaction, get posted() { return posted; } };
}
const buttonId = (payload, action) => payload.components[0].components.flatMap(c => c.components ?? []).find(c => c.custom_id?.endsWith(":" + action))?.custom_id;

test("the panel refuses members without server management permission", async () => {
  const f = fixture();
  const h = panelHarness(f, [P.SendMessages]);
  await panel.showAdvancedProtectionPanel(h.source);
  assert.match(JSON.stringify(h.posted), /Sunucuyu Yönet/);
  assert.equal(panel.isAdvancedProtectionComponent("lexnay-advprot:a:b"), true);
  assert.equal(panel.isAdvancedProtectionComponent("lexnay-stats:a:b"), false);
});

test("panel buttons and modals change settings for the session owner only", async () => {
  const f = fixture();
  const h = panelHarness(f);
  let replyId = "";
  h.source.reply = async (payload) => { h.last = payload; replyId = "9100000000000000" + (++sequence); return { id: replyId }; };
  await panel.showAdvancedProtectionPanel(h.source);
  const view = { id: replyId };
  const press = async (action, extra) => { const i = h.interaction(view, buttonId(h.last, action) ?? h.last.__id, extra); await panel.handleAdvancedProtectionComponent(i, f.client); if (i.updated) h.last = i.updated; return i; };

  const raidAttempt = await press("raid-toggle");
  assert.match(JSON.stringify(raidAttempt.response), /jail/i); assert.equal(adv.getAdvancedProtection(f.guild.id).raid.enabled, false);
  jailReady(f.guild.id);
  await press("raid-toggle"); assert.equal(adv.getAdvancedProtection(f.guild.id).raid.enabled, true);
  await press("esc-toggle"); assert.equal(adv.getAdvancedProtection(f.guild.id).escalation.enabled, true);
  await press("esc-warns"); assert.equal(adv.getAdvancedProtection(f.guild.id).escalation.recordWarns, false);
  await press("bots-toggle"); assert.equal(adv.getAdvancedProtection(f.guild.id).bots.enabled, true);
  await press("staff-toggle"); assert.equal(adv.getAdvancedProtection(f.guild.id).staff.enabled, false);
  assert.match(JSON.stringify(h.last), /Gelişmiş Koruma/);
  const none = await press("raid-end"); assert.match(JSON.stringify(none.response), /raid modu yok/);

  const open = await press("esc-steps"); assert.equal(open.modal.title, "Kademeli Ceza Basamakları");
  assert.ok(open.modal.components.every(row => row.components[0].label.length <= 45), "modal labels fit Discord's limit");
  const submit = async (modalAction, values) => {
    const i = h.interaction(view, `${buttonId(h.last, "refresh").split(":").slice(0, 2).join(":")}:${modalAction}`, { modal: true, fields: { getTextInputValue: (key) => values[key] } });
    await panel.handleAdvancedProtectionComponent(i, f.client); if (i.updated) h.last = i.updated; return i;
  };
  const bad = await submit("esc-steps-submit", { steps: "3:fly", windowMinutes: "60", strikeCooldownSeconds: "30" });
  assert.match(JSON.stringify(bad.response), /işlem uyar/); assert.equal(adv.getAdvancedProtection(f.guild.id).escalation.steps.length, 3);
  await submit("esc-steps-submit", { steps: "2:timeout:120, 4:ban", windowMinutes: "30", strikeCooldownSeconds: "20" });
  const steps = adv.getAdvancedProtection(f.guild.id).escalation; assert.deepEqual(steps.steps.map(s => s.action), ["timeout", "ban"]); assert.equal(steps.windowMinutes, 30);
  const text = await submit("raid-settings-submit", { joinLimit: "x", windowSeconds: "10", durationMinutes: "5", jailMinutes: "0", accountAgeDays: "0" });
  assert.match(JSON.stringify(text.response), /tam sayı/);
  await submit("raid-settings-submit", { joinLimit: "6", windowSeconds: "20", durationMinutes: "15", jailMinutes: "120", accountAgeDays: "7" });
  assert.deepEqual(adv.getAdvancedProtection(f.guild.id).raid, { enabled: true, joinLimit: 6, windowSeconds: 20, durationMinutes: 15, jailMinutes: 120, accountAgeDays: 7 });
  await submit("bots-allow-submit", { ids: "<@123456789012345678> 223456789012345678" });
  assert.equal(adv.getAdvancedProtection(f.guild.id).bots.allowedBotIds.length, 2);
  await submit("staff-settings-submit", { multiplier: "4", timeoutSeconds: "600" });
  assert.equal(adv.getAdvancedProtection(f.guild.id).staff.multiplier, 4);

  const stranger = { ...h.interaction(view, buttonId(h.last, "refresh")), user: user("729999999999999999") };
  await panel.handleAdvancedProtectionComponent(stranger, f.client);
  assert.match(JSON.stringify(stranger.response), /size ait değil/);
  h.admin.permissions = new PermissionsBitField();
  const revoked = h.interaction(view, buttonId(h.last, "refresh"));
  await panel.handleAdvancedProtectionComponent(revoked, f.client);
  assert.match(JSON.stringify(revoked.response), /yetkiniz/);
});
