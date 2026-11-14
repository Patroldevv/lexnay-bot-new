import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { AuditLogEvent, ButtonStyle, ChannelType, Collection, PermissionsBitField, PermissionFlagsBits as P, WebhookType } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-protection-test-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const api = await import("../src/utils/protectionPanel.ts");
const updateEvent = (await import("../src/events/messageUpdate.ts")).default;
const command = (await import("../src/commands/Koruma +/koruma.ts")).default;
const { closeDatabase } = await import("../src/database/index.ts");
const { flushGuildLogs } = await import("../src/utils/guildLogDelivery.ts");
const { normalizeRoleExemptions } = await import("../src/utils/protectionExemptions.ts");
after(async () => { await flushGuildLogs(); await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
function user(id) {
  return { id, username: "test-user", bot: false, displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png", toString: () => "<@" + id + ">" };
}
function fixture() {
  const guild = { id: String(800000000000000000n + BigInt(++sequence)), name: "Protection Test", ownerId: "810000000000000000", iconURL: () => null };
  const roles = new Collection();
  guild.roles = { cache: roles, fetch: async () => roles };
  const actor = { id: "820000000000000000", user: user("820000000000000000"), guild, permissions: new PermissionsBitField(P.ManageGuild) };
  const target = { id: "830000000000000000", user: user("830000000000000000"), guild, permissions: new PermissionsBitField(), moderatable: true, communicationDisabledUntilTimestamp: null, timeouts: [] };
  target.timeout = async (duration) => { target.timeouts.push(duration); target.communicationDisabledUntilTimestamp = Date.now() + duration; };
  target.roles = { cache: new Collection() };
  const bot = { id: "840000000000000000", user: { ...user("840000000000000000"), bot: true }, guild,
    permissions: new PermissionsBitField([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ManageMessages, P.ManageWebhooks, P.ViewAuditLog, P.ModerateMembers]) };
  const client = { user: bot.user };
  guild.client = client;
  guild.members = { me: bot, fetchMe: async () => bot, fetch: async (value) => {
    const id = typeof value === "string" ? value : value.user;
    return id === actor.id ? actor : id === bot.id ? bot : target;
  } };
  const sent = [];
  const hooks = new Collection();
  const channel = { id: "850000000000000000", guild, type: ChannelType.GuildText, name: "chat", rawPosition: 0, parentId: null,
    denied: new PermissionsBitField(), isThread: () => false, isTextBased: () => true, isSendable: () => true,
    permissionsFor: (member) => new PermissionsBitField(member.permissions.bitfield).remove(channel.denied),
    fetchWebhooks: async () => hooks, messages: { fetch: async () => new Collection() },
    send: async (payload) => { sent.push(payload); return { id: "warning", delete: async () => {} }; }
  };
  guild.channels = { cache: new Collection([[channel.id, channel]]), fetch: async (id) => id ? channel : new Collection([[channel.id, channel]]) };
  guild.fetchAuditLogs = async () => ({ entries: new Collection() });
  const f = { guild, actor, target, bot, client, channel, hooks, sent, messageNumber: 0 };
  f.role = (extra = {}) => {
    const role = { id: String(890000000000000000n + BigInt(++sequence)), name: "Test role", position: roles.size + 1, guild, ...extra };
    roles.set(role.id, role);
    return role;
  };
  f.message = (content, extra = {}) => {
    const message = { id: String(860000000000000000n + BigInt(++f.messageNumber)), guild, guildId: guild.id,
      channel, channelId: channel.id, client, content, author: target.user, member: target, partial: false,
      webhookId: null, applicationId: null, editedTimestamp: null, attachments: new Collection(), deleted: 0,
      delete: async () => { message.deleted++; }, ...extra };
    return message;
  };
  f.hook = (extra = {}) => {
    const hook = { id: String(870000000000000000n + BigInt(hooks.size)), channelId: channel.id, type: WebhookType.Incoming,
      name: "incoming", owner: target.user, applicationId: null, createdTimestamp: Date.now(), deleted: 0,
      delete: async () => { hook.deleted++; hooks.delete(hook.id); }, ...extra };
    hooks.set(hook.id, hook);
    return hook;
  };
  return f;
}
async function configure(f, patch) {
  return api.saveLinkProtectionSettings({ ...await api.getLinkProtectionSettings(f.guild.id, true), ...patch });
}
async function openPanel(f, help = false) {
  const view = { id: String(880000000000000000n + BigInt(++sequence)), payload: null, edits: [], async edit(payload) { this.payload = payload; this.edits.push(payload); return this; } };
  await api.showProtectionPanel({ guild: f.guild, author: f.actor.user, reply: async (payload) => view.edit(payload) }, f.client, help);
  return view;
}
function components(view) { return view.payload.components.flatMap((row) => row.components ?? row.toJSON().components); }
function id(view, action) { return components(view).find((component) => component.custom_id?.split(":")[1] === action)?.custom_id; }
function interaction(f, view, customId, values, extra = {}) {
  return { guild: f.guild, guildId: f.guild.id, user: f.actor.user, message: view, customId, values: values ?? [], replied: false, deferred: false,
    isButton: () => values === undefined, isStringSelectMenu: () => values !== undefined, isRoleSelectMenu: () => false, isModalSubmit: () => false,
    async reply(payload) { this.replied = true; this.response = payload; },
    async deferReply() { this.deferred = true; },
    async update(payload) { this.replied = true; await view.edit(payload); },
    async editReply(payload) { if (this.isModalSubmit()) { this.response = payload; return view; } return view.edit(payload); },
    async showModal(modal) { this.replied = true; this.modal = modal; }, ...extra };
}
async function click(f, view, action, values) {
  const current = interaction(f, view, id(view, action), values);
  await api.handleProtectionComponent(current, f.client);
  return current;
}

test("links include markdown, bare domains, Discord pages and invisible-character evasions", async () => {
  const f = fixture();
  await configure(f, { linkEnabled: true, linkMode: "discord" });
  for (const content of ["[go](https://discord.com/channels/123)", "(discord.gg/invite)", "https://canary.discord.com/x", "discord\u200B.gg/invite"]) {
    const message = f.message(content);
    assert.equal(await api.handleProtectionMessage(message, f.client), true, content);
    assert.equal(message.deleted, 1);
  }
  for (const content of ["https://discord.com.example.org/", "notdiscord.gg/test", "hello there"]) {
    const message = f.message(content);
    assert.equal(await api.handleProtectionMessage(message, f.client), false, content);
  }
  await configure(f, { linkMode: "all" });
  const bare = f.message("**example.com/test**");
  assert.equal(await api.handleProtectionMessage(bare, f.client), true);
});

test("editing a harmless message to a link is filtered even when logs are off", async () => {
  const f = fixture();
  await configure(f, { linkEnabled: true });
  const before = f.message("hello");
  const afterMessage = { ...before, content: "https://example.com", editedTimestamp: Date.now() };
  let deleted = 0;
  afterMessage.delete = async () => { deleted++; };
  await updateEvent.execute(f.client, before, afterMessage);
  await updateEvent.execute(f.client, before, afterMessage);
  assert.equal(deleted, 1);
});

test("spam remains blocked after triggering instead of resetting the counter", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 3, spamDuplicateLimit: 10 });
  const deletions = [];
  for (let i = 0; i < 10; i++) {
    const message = f.message("different " + i);
    await api.handleProtectionMessage(message, f.client);
    deletions.push(message.deleted);
  }
  assert.deepEqual(deletions, [0, 0, 0, 1, 1, 1, 1, 1, 1, 1]);
});

test("attachment-only spam is counted but edits and duplicate deliveries are not new messages", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 2 });
  const first = f.message("");
  await api.handleProtectionMessage(first, f.client);
  await api.handleProtectionMessage(first, f.client);
  for (let i = 1; i < 5; i++) await api.handleProtectionMessage({ ...first, content: "edit " + i, editedTimestamp: i }, f.client, true);
  const second = f.message("");
  await api.handleProtectionMessage(second, f.client);
  assert.equal(second.deleted, 0);
  const third = f.message("");
  await api.handleProtectionMessage(third, f.client);
  assert.equal(third.deleted, 1);
});

test("duplicate matching ignores invisible characters but does not truncate long distinct messages", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 20, spamDuplicateLimit: 2 });
  for (let i = 0; i < 3; i++) {
    const message = f.message("a".repeat(501) + i);
    await api.handleProtectionMessage(message, f.client);
    assert.equal(message.deleted, 0);
  }
  await api.handleProtectionMessage(f.message("hello"), f.client);
  await api.handleProtectionMessage(f.message("he\u200Bllo"), f.client);
  const duplicate = f.message("HELLO");
  await api.handleProtectionMessage(duplicate, f.client);
  assert.equal(duplicate.deleted, 1);
});

test("caps uses the exact threshold and handles Turkish letters", async () => {
  const f = fixture();
  await configure(f, { capsEnabled: true, capsPercent: 70, capsMinLetters: 4 });
  const justBelow = f.message("A".repeat(16) + "a".repeat(7));
  await api.handleProtectionMessage(justBelow, f.client);
  assert.equal(justBelow.deleted, 0);
  const upper = f.message("İSTANBUL ŞEHİR");
  await api.handleProtectionMessage(upper, f.client);
  assert.equal(upper.deleted, 1);
});

test("punctuation cannot bypass everyone protection and server owners remain covered", async () => {
  const f = fixture();
  f.guild.ownerId = f.target.id;
  f.target.permissions.add(P.Administrator);
  await configure(f, { everyoneEnabled: true, everyoneActions: ["delete"] });
  for (const content of ["(**@everyone**) hi", "(@here)!", "@everyone!"]) {
    const message = f.message(content);
    await api.handleProtectionMessage(message, f.client);
    assert.equal(message.deleted, 1, content);
  }
  const noHit = f.message("@everyoneElse");
  assert.equal(await api.handleProtectionMessage(noHit, f.client), false);
});

test("warnings describe failed deletion honestly and are rate-limited without skipping deletes", async () => {
  const f = fixture();
  await configure(f, { linkEnabled: true, linkActions: ["delete", "warn"] });
  let attempts = 0;
  for (let i = 0; i < 6; i++) await api.handleProtectionMessage(f.message("https://example.com/" + i, {
    delete: async () => { attempts++; throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); }
  }), f.client);
  assert.equal(attempts, 6);
  assert.equal(f.sent.length, 1);
  assert.match(JSON.stringify(f.sent[0].embeds[0].toJSON()), /Mesaj silinemedi/);
  assert.doesNotMatch(JSON.stringify(f.sent[0].embeds[0].toJSON()), /Mesaj silindi/);
  assert.deepEqual(f.sent[0].allowedMentions, { parse: [], repliedUser: false });
});

test("automatic timeout cannot shorten an existing longer timeout", async () => {
  const f = fixture();
  await configure(f, { mentionEnabled: true, mentionLimit: 1, mentionActions: ["timeout"], mentionTimeoutSeconds: 60 });
  f.target.communicationDisabledUntilTimestamp = Date.now() + 600_000;
  await api.handleProtectionMessage(f.message("<@900000000000000000><@900000000000000001>"), f.client);
  assert.deepEqual(f.target.timeouts, []);
  f.target.communicationDisabledUntilTimestamp = null;
  await api.handleProtectionMessage(f.message("<@900000000000000000><@900000000000000000>"), f.client);
  assert.deepEqual(f.target.timeouts, [60_000]);
});

test("strict webhook messages can still be removed when webhook management is denied", async () => {
  const f = fixture();
  await configure(f, { webhookEnabled: true, webhookActions: ["delete"] });
  f.channel.denied.add(P.ManageWebhooks);
  const message = f.message("payload", { webhookId: "870000000000000000" });
  await api.handleProtectionMessage(message, f.client);
  assert.equal(message.deleted, 1);
});

test("everyone webhook protection works in threads and independently of webhook protection", async () => {
  const f = fixture();
  await configure(f, { everyoneEnabled: true, everyoneActions: ["timeout"], webhookEnabled: false });
  const hook = f.hook();
  const thread = { ...f.channel, id: "thread", isThread: () => true, parent: f.channel };
  const message = f.message("(@everyone)", { webhookId: hook.id, channel: thread });
  await api.handleProtectionMessage(message, f.client);
  assert.equal(message.deleted, 1);
  assert.equal(hook.deleted, 1);
  assert.deepEqual(f.target.timeouts, []);
});

test("webhook modes distinguish existing incoming webhooks from application and follower messages", async () => {
  const f = fixture();
  await configure(f, { webhookEnabled: true, webhookMode: "suspicious", webhookActions: ["delete"] });
  const old = f.hook({ createdTimestamp: Date.now() - 60_000 });
  const oldMessage = f.message("old", { webhookId: old.id });
  assert.equal(await api.handleProtectionMessage(oldMessage, f.client), false);
  await configure(f, { webhookMode: "strict" });
  const incoming = f.message("old strict", { webhookId: old.id });
  await api.handleProtectionMessage(incoming, f.client);
  assert.equal(incoming.deleted, 1);
  const follower = f.hook({ id: "follower", type: WebhookType.ChannelFollower });
  assert.equal(await api.handleProtectionMessage(f.message("news", { webhookId: follower.id }), f.client), false);
  assert.equal(await api.handleProtectionMessage(f.message("app", { webhookId: "app", applicationId: "other-app" }), f.client), false);
  assert.equal(await api.handleProtectionMessage(f.message("self", { webhookId: f.bot.id, applicationId: f.bot.id }), f.client), false);
});

test("a foreign-channel audit entry cannot assign blame to local webhook cleanup", async () => {
  const f = fixture();
  await configure(f, { webhookEnabled: true, webhookActions: ["delete", "timeout"] });
  const local = f.hook();
  f.guild.fetchAuditLogs = async () => ({ entries: new Collection([["audit", { id: "audit", targetId: "foreign-hook", executor: f.target.user, createdTimestamp: Date.now(), extra: null }]]) });
  await api.handleWebhookProtectionEvent(f.channel, f.client);
  assert.equal(local.deleted, 1);
  assert.deepEqual(f.target.timeouts, []);
});

test("verified webhook changes are handled and duplicate events cannot repeat the timeout", async () => {
  const f = fixture();
  await configure(f, { webhookEnabled: true, webhookMode: "suspicious", webhookActions: ["timeout"] });
  const hook = f.hook({ createdTimestamp: Date.now() - 60_000 });
  f.guild.fetchAuditLogs = async ({ type }) => ({ entries: new Collection(type === AuditLogEvent.WebhookUpdate ? [["audit", { id: "audit", targetId: hook.id, executor: f.target.user, createdTimestamp: Date.now(), extra: null }]] : []) });
  await api.handleWebhookProtectionEvent(f.channel, f.client);
  f.target.communicationDisabledUntilTimestamp = null;
  await api.handleWebhookProtectionEvent(f.channel, f.client);
  assert.deepEqual(f.target.timeouts, [60_000]);
});

test("settings persist in SQLite across process restart and remain guild-scoped", async () => {
  const f = fixture();
  await configure(f, { linkEnabled: true, linkMode: "discord", spamMessageLimit: 8, webhookMode: "suspicious" });
  const source = "const p=await import('./src/utils/protectionPanel.ts');const s=await p.getLinkProtectionSettings('" + f.guild.id + "');if(!s.linkEnabled||s.linkMode!=='discord'||s.spamMessageLimit!==8||s.webhookMode!=='suspicious')process.exitCode=1;const d=await import('./src/database/index.ts');await d.closeDatabase();";
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source], { cwd: process.cwd(), env: process.env, encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);
  assert.equal((await api.getLinkProtectionSettings(fixture().guild.id)).linkEnabled, false);
});

test("all seven panels use valid controls, Turkish choices and honest unavailable states", async () => {
  const f = fixture();
  const view = await openPanel(f);
  assert.match(JSON.stringify(view.payload.embeds[0].toJSON()), /Anti-Nuke/);
  for (const key of ["link", "spam", "caps", "emoji", "mention", "webhook", "everyone"]) {
    await click(f, view, "select", [key]);
    assert.ok(id(view, "toggle"));
    assert.ok(view.payload.embeds[0].length < 6000);
    await click(f, view, "options");
    assert.ok(id(view, "actions"));
    assert.equal(Boolean(id(view, "mode")), key === "link" || key === "webhook");
    assert.ok(view.payload.components.length <= 5);
    const all = components(view);
    assert.equal(new Set(all.map((component) => component.custom_id)).size, all.length);
    assert.ok(all.filter((component) => component.options).every((component) => component.options.length <= 25));
  }
  await click(f, view, "select", ["antinuke"]);
  assert.ok(id(view, "antinuke-toggle"));
  assert.ok(id(view, "antinuke-action"));
  assert.match(view.payload.embeds[0].data.description, /Sunucuyu sabote etmeye veya yetkilerini kötüye kullanmaya/);
});

test("panels block outsiders, stale buttons and revoked permissions", async () => {
  const f = fixture();
  const view = await openPanel(f);
  const outsider = interaction(f, view, id(view, "select"), ["link"], { user: f.target.user });
  await api.handleProtectionComponent(outsider, f.client);
  assert.match(outsider.response.embeds[0].data.description, /sana ait değil/);
  await click(f, view, "select", ["link"]);
  const staleId = id(view, "toggle");
  await click(f, view, "toggle");
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).linkEnabled, true);
  const stale = interaction(f, view, staleId);
  await api.handleProtectionComponent(stale, f.client);
  assert.match(stale.response.embeds[0].data.description, /Panel değişti/);
  f.actor.permissions.remove(P.ManageGuild);
  await click(f, view, "toggle");
  assert.match(view.payload.embeds[0].data.description, /yetkisi gerekiyor/);
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).linkEnabled, true);
});

test("another panel's update cannot be overwritten by stale settings", async () => {
  const f = fixture();
  const first = await openPanel(f);
  const second = await openPanel(f);
  await click(f, first, "select", ["link"]);
  await click(f, second, "select", ["spam"]);
  await click(f, first, "toggle");
  await click(f, second, "toggle");
  assert.match(second.payload.embeds[0].data.description, /başka bir panelde değişti/);
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).spamEnabled, false);
  await click(f, second, "refresh");
  await click(f, second, "toggle");
  const settings = await api.getLinkProtectionSettings(f.guild.id, true);
  assert.equal(settings.linkEnabled, true);
  assert.equal(settings.spamEnabled, true);
});

test("mode and actions update immediately, numeric modals validate and cannot overwrite a new view", async () => {
  const f = fixture();
  const view = await openPanel(f);
  await click(f, view, "select", ["link"]);
  await click(f, view, "options");
  await click(f, view, "mode", ["discord"]);
  await click(f, view, "actions", ["delete", "timeout"]);
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).linkMode, "discord");
  const opened = await click(f, view, "numbers");
  const modalData = opened.modal.toJSON();
  assert.equal(modalData.components.length, 1);
  const modal = interaction(f, view, modalData.custom_id, undefined, {
    isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => "60abc" }
  });
  await api.handleProtectionComponent(modal, f.client);
  assert.match(modal.response.embeds[0].data.description, /tam sayı/);
  const validOpened = await click(f, view, "numbers");
  const valid = interaction(f, view, validOpened.modal.toJSON().custom_id, undefined, {
    isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => "120" }
  });
  await api.handleProtectionComponent(valid, f.client);
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).linkTimeoutSeconds, 120);
  assert.match(valid.response.embeds[0].data.description, /kaydedildi/);
  const old = await click(f, view, "numbers");
  await click(f, view, "select", ["spam"]);
  const late = interaction(f, view, old.modal.toJSON().custom_id, undefined, { isButton: () => false, isModalSubmit: () => true });
  await api.handleProtectionComponent(late, f.client);
  assert.match(late.response.embeds[0].data.description, /Panel değişti/);
});

test("settings controls disappear during async updates and concurrent clicks are rejected", async () => {
  const f = fixture();
  const view = await openPanel(f);
  await click(f, view, "select", ["link"]);
  const toggleId = id(view, "toggle");
  const original = f.guild.members.fetch;
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  let entered;
  const started = new Promise((resolve) => { entered = resolve; });
  f.guild.members.fetch = async (value) => { entered(); await wait; return original(value); };
  const running = api.handleProtectionComponent(interaction(f, view, toggleId), f.client);
  await started;
  assert.deepEqual(view.payload.components, []);
  const duplicate = interaction(f, view, toggleId);
  await api.handleProtectionComponent(duplicate, f.client);
  assert.match(duplicate.response.embeds[0].data.description, /işlem sürüyor/);
  release();
  await running;
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).linkEnabled, true);
});

test("prefix help now opens real help and panel return is available", async () => {
  const f = fixture();
  let payload;
  const source = { guild: f.guild, author: f.actor.user, reply: async () => ({ id: "help-message", edit: async (value) => { payload = value; return { id: "help-message" }; } }) };
  await command.prefix.execute(source, ["yardım"], f.client);
  assert.match(payload.embeds[0].data.title, /Yardımı/);
  assert.ok(payload.components[0].components.some((component) => component.label === "Geri"));
});

test("overlapping filters combine actions, delete once and apply the longest configured timeout", async () => {
  const f = fixture();
  await configure(f, { linkEnabled: true, linkActions: ["warn", "timeout"], linkTimeoutSeconds: 60,
    mentionEnabled: true, mentionLimit: 1, mentionActions: ["delete", "timeout"], mentionTimeoutSeconds: 180 });
  const message = f.message("https://example.com <@900000000000000000> <@900000000000000001>");
  await api.handleProtectionMessage(message, f.client);
  assert.equal(message.deleted, 1);
  assert.deepEqual(f.target.timeouts, [180_000]);
  assert.equal(f.sent.length, 1);
  assert.match(JSON.stringify(f.sent[0].embeds[0].toJSON()), /Mesaj silindi/);
});

test("changing spam settings starts a new counting window", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 10 });
  await api.handleProtectionMessage(f.message("one"), f.client);
  await api.handleProtectionMessage(f.message("two"), f.client);
  await configure(f, { spamEnabled: false });
  await configure(f, { spamEnabled: true });
  const fresh = f.message("fresh");
  await api.handleProtectionMessage(fresh, f.client);
  assert.equal(fresh.deleted, 0);
});

test("partial edited messages are fetched and checked; failed fetch does not crash", async () => {
  const f = fixture();
  await configure(f, { everyoneEnabled: true, everyoneActions: ["delete"] });
  const current = f.message("(@here)", { editedTimestamp: Date.now() });
  await updateEvent.execute(f.client, { partial: true }, { partial: true, fetch: async () => current });
  assert.equal(current.deleted, 1);
  await updateEvent.execute(f.client, { partial: true }, { partial: true, fetch: async () => { throw new Error("deleted"); } });
});

test("failed webhook cleanup does not claim the message or webhook was deleted", async () => {
  const f = fixture();
  await configure(f, { everyoneEnabled: true, everyoneActions: ["warn"] });
  const hook = f.hook({ delete: async () => { throw new Error("denied"); } });
  const message = f.message("@everyone", { webhookId: hook.id, delete: async () => { throw new Error("denied"); } });
  await api.handleProtectionMessage(message, f.client);
  assert.equal(f.sent.length, 1);
  assert.match(f.sent[0].embeds[0].data.description, /Mesaj silinemedi/);
  assert.doesNotMatch(f.sent[0].embeds[0].data.description, /Mesaj silindi/);
});

test("the log panel can open from an acknowledged protection interaction and return", async () => {
  const f = fixture();
  const view = await openPanel(f);
  const open = interaction(f, view, id(view, "select"), ["log"]);
  let acknowledgements = 0;
  open.update = async (payload) => { acknowledgements++; open.replied = true; await view.edit(payload); };
  await api.handleProtectionComponent(open, f.client);
  assert.equal(acknowledgements, 1);
  const backId = view.payload.components.flatMap((row) => row.toJSON().components).find((component) => component.custom_id?.startsWith("lexnay-protection:back:"))?.custom_id;
  assert.ok(backId);
  await api.handleProtectionComponent(interaction(f, view, backId), f.client);
  assert.ok(id(view, "select"));
});

test("bare URLs do not inflate caps ratio and normal moderators remain exempt", async () => {
  const f = fixture();
  await configure(f, { capsEnabled: true, linkEnabled: false });
  const address = f.message("EXAMPLE.COM/somepath");
  await api.handleProtectionMessage(address, f.client);
  assert.equal(address.deleted, 0);
  f.target.permissions.add(P.ManageMessages);
  const moderator = f.message("HELLO EVERYONE");
  await api.handleProtectionMessage(moderator, f.client);
  assert.equal(moderator.deleted, 0);
});

test("spam counting is isolated by channel and expires after its configured window", async () => {
  const f = fixture();
  await configure(f, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 10, spamWindowSeconds: 2 });
  await api.handleProtectionMessage(f.message("one"), f.client);
  await api.handleProtectionMessage(f.message("two"), f.client);
  const other = f.message("other", { channelId: "different-channel" });
  await api.handleProtectionMessage(other, f.client);
  assert.equal(other.deleted, 0);
  const original = Date.now;
  try {
    const later = original() + 2500;
    Date.now = () => later;
    const expired = f.message("expired");
    await api.handleProtectionMessage(expired, f.client);
    assert.equal(expired.deleted, 0);
  } finally { Date.now = original; }
});

test("one webhook audit entry does not leave other fresh webhooks unprotected", async () => {
  const f = fixture();
  await configure(f, { webhookEnabled: true, webhookActions: ["delete"] });
  const first = f.hook();
  const second = f.hook();
  f.guild.fetchAuditLogs = async () => ({ entries: new Collection([["audit", { id: "audit", targetId: first.id, executor: f.target.user, createdTimestamp: Date.now(), extra: null }]]) });
  await api.handleWebhookProtectionEvent(f.channel, f.client);
  assert.equal(first.deleted, 1);
  assert.equal(second.deleted, 1);
});

test("emoji and exemption settings migrate old databases and persist through a second process startup", () => {
  const path = join(directory, "legacy.sqlite");
  const legacy = new DatabaseSync(path);
  try {
    legacy.exec("CREATE TABLE protection_settings (guild_id text PRIMARY KEY, link_enabled integer, link_mode text, updated_at integer)");
    legacy.prepare("INSERT INTO protection_settings VALUES (?, ?, ?, ?)").run("legacy", 1, "discord", 12345);
  } finally { legacy.close(); }
  const run = (source) => {
    const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source], {
      cwd: process.cwd(), env: { ...process.env, SQLITE_PATH: path }, encoding: "utf8"
    });
    assert.equal(child.status, 0, child.stderr);
  };
  const setup = `
    import assert from 'node:assert/strict';
    const p = await import('./src/utils/protectionPanel.ts');
    const s = await p.getLinkProtectionSettings('legacy', true);
    assert.equal(s.linkEnabled, true);
    assert.equal(s.linkMode, 'discord');
  `;
  run(setup + `
    assert.equal(s.emojiEnabled, false);
    assert.equal(s.emojiMessageLimit, 10);
    assert.equal(s.emojiWindowLimit, 20);
    assert.equal(s.emojiWindowSeconds, 5);
    assert.deepEqual(s.emojiActions, ['delete']);
    assert.equal(s.emojiTimeoutSeconds, 60);
    assert.deepEqual(s.roleExemptions, {});
    await p.saveLinkProtectionSettings({ ...s, roleExemptions: { link: ['890000000000000001'] }, emojiEnabled: true, emojiMessageLimit: 7,
      emojiWindowLimit: 11, emojiWindowSeconds: 9, emojiActions: ['warn', 'timeout'], emojiTimeoutSeconds: 180 });
    await (await import('./src/database/index.ts')).closeDatabase();
  `);
  run(setup + `
    assert.equal(s.emojiEnabled, true);
    assert.equal(s.emojiMessageLimit, 7);
    assert.equal(s.emojiWindowLimit, 11);
    assert.equal(s.emojiWindowSeconds, 9);
    assert.deepEqual(s.emojiActions, ['warn', 'timeout']);
    assert.equal(s.emojiTimeoutSeconds, 180);
    assert.deepEqual(s.roleExemptions, { link: ['890000000000000001'] });
    assert.equal((await p.getLinkProtectionSettings('other')).emojiEnabled, false);
    await (await import('./src/database/index.ts')).closeDatabase();
  `);
});

test("simultaneous shard startups migrate emoji and exemption columns without resetting existing settings", async () => {
  const path = join(directory, "shards.sqlite");
  const legacy = new DatabaseSync(path);
  try {
    legacy.exec("PRAGMA journal_mode = WAL");
    legacy.exec("CREATE TABLE protection_settings (guild_id text PRIMARY KEY, link_enabled integer, link_mode text, updated_at integer)");
    legacy.prepare("INSERT INTO protection_settings VALUES (?, ?, ?, ?)").run("shards", 1, "discord", 12345);
  } finally { legacy.close(); }
  const source = `
    import assert from 'node:assert/strict';
    const p = await import('./src/utils/protectionPanel.ts');
    const s = await p.getLinkProtectionSettings('shards', true);
    assert.equal(s.linkEnabled, true);
    assert.equal(s.linkMode, 'discord');
    assert.equal(s.emojiMessageLimit, 10);
    assert.equal(s.emojiEnabled, false);
    assert.deepEqual(s.roleExemptions, {});
    await (await import('./src/database/index.ts')).closeDatabase();
  `;
  const results = await Promise.allSettled(Array.from({ length: 4 }, () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source], {
      cwd: process.cwd(), env: { ...process.env, SQLITE_PATH: path }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true
    });
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (data) => { errors += data; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(errors)));
  })));
  for (const result of results) assert.equal(result.status, "fulfilled", result.reason?.stack);
});

test("emoji filtering handles edits and repeated events through the real update handler", async () => {
  const f = fixture();
  const emoji = "\u{1F44D}\u{1F3FD}";
  await configure(f, { emojiEnabled: true, emojiMessageLimit: 2, emojiWindowLimit: 0 });
  const before = f.message(emoji.repeat(2));
  assert.equal(await api.handleProtectionMessage(before, f.client), false);
  const edited = { ...before, content: emoji.repeat(3), editedTimestamp: Date.now() };
  let deletions = 0;
  edited.delete = async () => { deletions++; };
  await updateEvent.execute(f.client, before, edited);
  await updateEvent.execute(f.client, before, edited);
  assert.equal(deletions, 1);
});

test("emoji rolling limits catch edits to several old messages without double counting", async () => {
  const f = fixture();
  const emoji = "<a:hello:1255807767877521458>";
  await configure(f, { emojiEnabled: true, emojiWindowLimit: 2 });
  for (let i = 0; i < 4; i++) {
    const edited = f.message(emoji, { editedTimestamp: Date.now() });
    assert.equal(await api.handleProtectionMessage(edited, f.client, true), i >= 2);
    await api.handleProtectionMessage(edited, f.client, true);
    assert.equal(edited.deleted, i >= 2 ? 1 : 0);
  }
});

test("emoji warning is rate-limited and reports failed deletion without mentioning users", async () => {
  const f = fixture();
  await configure(f, { emojiEnabled: true, emojiMessageLimit: 1, emojiActions: ["delete", "warn"] });
  let attempts = 0;
  for (let i = 0; i < 3; i++) await api.handleProtectionMessage(f.message("\u{1F600}".repeat(2), {
    delete: async () => { attempts++; throw Object.assign(new Error("denied"), { code: 50013 }); }
  }), f.client);
  assert.equal(attempts, 3);
  assert.equal(f.sent.length, 1);
  const embed = f.sent[0].embeds[0].toJSON();
  assert.match(embed.title, /Emoji/);
  assert.ok(embed.fields.some((field) => field.value === "2 / 1 emoji"));
  assert.match(JSON.stringify(embed), /Mesaj silinemedi/);
  assert.equal(embed.footer.icon_url, f.target.user.displayAvatarURL());
  assert.deepEqual(f.sent[0].allowedMentions, { parse: [], repliedUser: false });
});

test("emoji and other filters combine actions and preserve a longer existing timeout", async () => {
  const f = fixture();
  await configure(f, { emojiEnabled: true, emojiMessageLimit: 1, emojiActions: ["delete", "timeout"], emojiTimeoutSeconds: 180,
    linkEnabled: true, linkActions: ["delete", "warn", "timeout"], linkTimeoutSeconds: 60 });
  const content = "https://example.com " + "\u{1F600}".repeat(2);
  const hit = f.message(content);
  await api.handleProtectionMessage(hit, f.client);
  assert.equal(hit.deleted, 1);
  assert.deepEqual(f.target.timeouts, [180_000]);
  assert.equal(f.sent.length, 1);
  f.target.communicationDisabledUntilTimestamp = Date.now() + 600_000;
  await api.handleProtectionMessage(f.message(content), f.client);
  assert.deepEqual(f.target.timeouts, [180_000]);
});

test("emoji protection respects disabled state, exemptions and unavailable timeout permissions", async () => {
  const f = fixture();
  const content = "\u{1F600}".repeat(101);
  assert.equal(await api.handleProtectionMessage(f.message(content), f.client), false);
  await configure(f, { emojiEnabled: true, emojiActions: ["delete", "timeout"] });
  for (const permission of [P.ManageMessages, P.ManageGuild, P.Administrator]) {
    f.target.permissions.add(permission);
    assert.equal(await api.handleProtectionMessage(f.message(content), f.client), false);
    f.target.permissions.remove(permission);
  }
  f.guild.ownerId = f.target.id;
  assert.equal(await api.handleProtectionMessage(f.message(content), f.client), false);
  f.guild.ownerId = f.actor.id;
  assert.equal(await api.handleProtectionMessage(f.message(content, { author: { ...f.target.user, bot: true } }), f.client), false);
  assert.equal(await api.handleProtectionMessage(f.message(content, { webhookId: "incoming" }), f.client), false);
  f.bot.permissions.remove(P.ModerateMembers);
  const hit = f.message(content);
  await api.handleProtectionMessage(hit, f.client);
  assert.equal(hit.deleted, 1);
  assert.deepEqual(f.target.timeouts, []);
});

test("emoji panel saves limits and actions, protects interactions and resets changed counters", async () => {
  const f = fixture();
  const view = await openPanel(f);
  const overview = view.payload.embeds[0].toJSON();
  assert.match(overview.description, /0 \/ 7/);
  assert.doesNotMatch(overview.fields.find((field) => field.name.includes("Anti-Nuke")).value, /Emoji/);
  await click(f, view, "select", ["emoji"]);
  const toggleId = id(view, "toggle");
  const outsider = interaction(f, view, toggleId, undefined, { user: f.target.user });
  await api.handleProtectionComponent(outsider, f.client);
  assert.match(outsider.response.embeds[0].data.description, /sana ait değil/);
  assert.equal(components(view).find((c) => c.custom_id === toggleId).style, ButtonStyle.Secondary);
  await click(f, view, "toggle");
  const enabledButton = components(view).find((c) => c.custom_id === id(view, "toggle"));
  assert.equal(enabledButton.style, ButtonStyle.Success);
  assert.equal(enabledButton.emoji.id, "1271789124604661790");
  const stale = interaction(f, view, toggleId);
  await api.handleProtectionComponent(stale, f.client);
  assert.match(stale.response.embeds[0].data.description, /Panel değişti/);
  await click(f, view, "options");
  await click(f, view, "actions", ["delete", "warn", "timeout"]);
  const submit = async (values) => {
    const opened = await click(f, view, "numbers");
    const modal = opened.modal.toJSON();
    assert.equal(modal.components.length, 4);
    const i = interaction(f, view, modal.custom_id, undefined, {
      isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: (field) => values[field] }
    });
    await api.handleProtectionComponent(i, f.client);
    return i;
  };
  const valid = { messageLimit: "10", windowLimit: "2", windowSeconds: "5", timeout: "120" };
  for (const [field, value] of [["messageLimit", "0"], ["windowLimit", "501"], ["windowSeconds", "1"], ["timeout", "2419201"], ["messageLimit", "2.5"]]) {
    const invalid = await submit({ ...valid, [field]: value });
    assert.match(invalid.response.embeds[0].data.description, /tam sayı/);
    assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).emojiWindowLimit, 20);
  }
  await submit(valid);
  let saved = await api.getLinkProtectionSettings(f.guild.id, true);
  assert.equal(saved.emojiEnabled, true);
  assert.equal(saved.emojiWindowLimit, 2);
  assert.equal(saved.emojiTimeoutSeconds, 120);
  assert.deepEqual(saved.emojiActions, ["delete", "warn", "timeout"]);
  const emoji = "\u{1F600}";
  await api.handleProtectionMessage(f.message(emoji.repeat(2)), f.client);
  await submit({ ...valid, windowSeconds: "6" });
  assert.equal(await api.handleProtectionMessage(f.message(emoji), f.client), false);
  await submit({ ...valid, windowLimit: "0" });
  assert.match(JSON.stringify(view.payload.embeds[0].toJSON()), /toplam sınırı kapalı/);
  for (let i = 0; i < 4; i++) assert.equal(await api.handleProtectionMessage(f.message(emoji.repeat(10)), f.client), false);
  await click(f, view, "back");
  f.actor.permissions.remove(P.ManageGuild);
  await click(f, view, "toggle");
  saved = await api.getLinkProtectionSettings(f.guild.id, true);
  assert.equal(saved.emojiEnabled, true);
  assert.match(view.payload.embeds[0].data.description, /yetkisi gerekiyor/);
});

async function openExemptions(f, key = "link") {
  const view = await openPanel(f);
  await click(f, view, "select", [key]);
  await click(f, view, "roles");
  return view;
}

async function addExemptRoles(f, view, values, extra = {}) {
  const current = interaction(f, view, id(view, "roles-add"), values, {
    isRoleSelectMenu: () => true, isStringSelectMenu: () => false, ...extra
  });
  await api.handleProtectionComponent(current, f.client);
  return current;
}

test("each of the six message protections supports independent role exemptions", async () => {
  for (const [key, content] of [["link", "https://example.com"], ["spam", "repeat"], ["caps", "CAPS MESSAGE"],
    ["emoji", "\u{1F600}".repeat(11)], ["mention", ("<@830000000000000000> ").repeat(6)], ["everyone", "@everyone"]]) {
    const f = fixture(); const role = f.role();
    f.target.roles.cache.set(role.id, role);
    await configure(f, { [key + "Enabled"]: true, [key + "Actions"]: ["delete", "warn", "timeout"], roleExemptions: { [key]: [role.id] } });
    for (let i = 0; i < 6; i++) {
      const message = f.message(content);
      assert.equal(await api.handleProtectionMessage(message, f.client), false, key);
      assert.equal(message.deleted, 0, key);
    }
    assert.equal(f.sent.length, 0, key);
    assert.deepEqual(f.target.timeouts, [], key);
    f.target.roles.cache.clear();
    const protectedMessages = [];
    for (let i = 0; i < 6; i++) {
      const message = f.message(content); await api.handleProtectionMessage(message, f.client); protectedMessages.push(message);
    }
    assert.ok(protectedMessages.some((message) => message.deleted === 1), key);
  }
});

test("a link exemption does not exempt other rules or contribute its longer timeout", async () => {
  const f = fixture(); const role = f.role(); f.target.roles.cache.set(role.id, role);
  await configure(f, { linkEnabled: true, linkActions: ["delete", "timeout"], linkTimeoutSeconds: 600,
    everyoneEnabled: true, everyoneActions: ["delete", "timeout"], everyoneTimeoutSeconds: 60, roleExemptions: { link: [role.id] } });
  const message = f.message("https://example.com @everyone");
  assert.equal(await api.handleProtectionMessage(message, f.client), true);
  assert.equal(message.deleted, 1);
  assert.deepEqual(f.target.timeouts, [60_000]);
});

test("edits re-fetch current roles instead of trusting a previously exempt cached member", async () => {
  const f = fixture(); const role = f.role(); f.target.roles.cache.set(role.id, role);
  await configure(f, { linkEnabled: true, roleExemptions: { link: [role.id] } });
  const original = f.message("hello");
  const fresh = { ...f.target, roles: { cache: new Collection() } };
  const fetch = f.guild.members.fetch;
  f.guild.members.fetch = async (value) => value.user === f.target.id && value.force ? fresh : fetch(value);
  const edited = { ...original, content: "https://example.com", editedTimestamp: Date.now(), deleted: 0,
    delete: async () => { edited.deleted++; } };
  await updateEvent.execute(f.client, original, edited);
  assert.equal(edited.deleted, 1);
  f.target.roles.cache.clear(); fresh.roles.cache.set(role.id, role);
  const other = f.message("https://example.org", { editedTimestamp: Date.now() });
  assert.equal(await api.handleProtectionMessage(other, f.client, true), false);
  assert.equal(other.deleted, 0);
});

test("a role granted between detection and enforcement prevents deletion and timeout", async () => {
  const f = fixture(); const role = f.role();
  await configure(f, { linkEnabled: true, linkActions: ["delete", "timeout"], roleExemptions: { link: [role.id] } });
  const fetch = f.guild.members.fetch;
  f.guild.members.fetch = async (value) => {
    if (value.user === f.target.id && value.force) f.target.roles.cache.set(role.id, role);
    return fetch(value);
  };
  const message = f.message("https://example.com");
  assert.equal(await api.handleProtectionMessage(message, f.client), false);
  assert.equal(message.deleted, 0);
  assert.deepEqual(f.target.timeouts, []);
});

test("a newly configured exemption is rechecked before applying a queued timeout", async () => {
  const f = fixture(); const role = f.role(); f.target.roles.cache.set(role.id, role);
  await configure(f, { linkEnabled: true, linkActions: ["delete", "timeout"] });
  const message = f.message("https://example.com");
  message.delete = async () => {
    message.deleted++;
    await configure(f, { roleExemptions: { link: [role.id] } });
  };
  await api.handleProtectionMessage(message, f.client);
  assert.equal(message.deleted, 1);
  assert.deepEqual(f.target.timeouts, []);
});

test("exempt traffic is not retained in spam or emoji counters after the role is removed", async () => {
  const f = fixture(); const role = f.role();
  await configure(f, { spamEnabled: true, spamMessageLimit: 2, spamDuplicateLimit: 2,
    emojiEnabled: true, emojiMessageLimit: 100, emojiWindowLimit: 2, roleExemptions: { spam: [role.id], emoji: [role.id] } });
  await api.handleProtectionMessage(f.message("one \u{1F600}"), f.client);
  await api.handleProtectionMessage(f.message("two \u{1F600}"), f.client);
  f.target.roles.cache.set(role.id, role);
  for (let i = 0; i < 5; i++) assert.equal(await api.handleProtectionMessage(f.message("\u{1F600}".repeat(10)), f.client), false);
  f.target.roles.cache.clear();
  assert.equal(await api.handleProtectionMessage(f.message("three \u{1F600}"), f.client), false);
});

test("changing exemptions resets relevant counters and does not leave a cached bypass", async () => {
  const f = fixture(); const role = f.role(); f.target.roles.cache.set(role.id, role);
  await configure(f, { linkEnabled: true, spamEnabled: true, spamMessageLimit: 2, roleExemptions: { link: [role.id] } });
  const first = f.message("https://example.com");
  assert.equal(await api.handleProtectionMessage(first, f.client), false);
  await configure(f, { roleExemptions: {} });
  assert.equal(await api.handleProtectionMessage(first, f.client), true);
  await configure(f, { linkEnabled: false, roleExemptions: { spam: [role.id] } });
  await api.handleProtectionMessage(f.message("exempt"), f.client);
  await configure(f, { roleExemptions: {} });
  assert.equal(await api.handleProtectionMessage(f.message("ordinary"), f.client), false);
});

test("role exemptions never attribute webhook messages to an exempt creator", async () => {
  const f = fixture(); const role = f.role(); f.target.roles.cache.set(role.id, role);
  await configure(f, { everyoneEnabled: true, everyoneActions: ["delete"], roleExemptions: { everyone: [role.id] } });
  assert.equal(await api.handleProtectionMessage(f.message("@everyone"), f.client), false);
  const hook = f.hook();
  const webhookMessage = f.message("@everyone", { webhookId: hook.id });
  assert.equal(await api.handleProtectionMessage(webhookMessage, f.client), true);
  assert.equal(webhookMessage.deleted, 1);
  assert.equal(hook.deleted, 1);
});

test("normalization rejects @everyone, unknown systems, non-IDs and cross-guild member matches", async () => {
  const f = fixture(); const role = f.role();
  assert.deepEqual(normalizeRoleExemptions({ link: [f.guild.id, role.id, role.id, null, "bad"], webhook: [role.id], spam: "bad" }, f.guild.id), { link: [role.id] });
  assert.deepEqual(normalizeRoleExemptions([role.id], f.guild.id), {});
  assert.deepEqual(normalizeRoleExemptions(Object.create({ link: [role.id] }), f.guild.id), {});
  const other = fixture(); other.target.roles.cache.set(role.id, role);
  await configure(f, { linkEnabled: true, roleExemptions: { link: [role.id] } });
  const message = f.message("https://example.com", { member: other.target });
  assert.equal(await api.handleProtectionMessage(message, f.client), true);
  assert.deepEqual((await api.getLinkProtectionSettings(other.guild.id, true)).roleExemptions, {});
});

test("native role picker handles large guilds and selected roles paginate within Discord limits", async () => {
  const f = fixture(); const roles = Array.from({ length: 220 }, (_, i) => f.role({ name: "role " + i }));
  const view = await openExemptions(f);
  for (let i = 0; i < 100; i += 25) await addExemptRoles(f, view, roles.slice(i, i + 25).map((role) => role.id));
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link.length, 100);
  assert.equal(id(view, "roles-add"), undefined);
  for (let page = 0; page < 4; page++) {
    if (page) await click(f, view, "roles-next");
    const all = components(view);
    assert.equal(new Set(all.map((c) => c.custom_id)).size, all.length);
    assert.ok(view.payload.components.length <= 5);
    assert.ok(view.payload.components.every((row) => row.components.length <= 5));
    assert.ok(all.every((c) => c.custom_id.length <= 100));
    assert.ok(all.filter((c) => c.options).every((c) => c.options.length <= 25));
    const removal = all.find((c) => c.custom_id === id(view, "roles-remove"));
    assert.equal(removal.options.length, 25);
    assert.match(view.payload.embeds[0].data.description, new RegExp("Sayfa " + (page + 1) + "/4"));
  }
  const selected = components(view).find((c) => c.custom_id === id(view, "roles-remove")).options.map((o) => o.value);
  await click(f, view, "roles-remove", selected);
  assert.match(view.payload.embeds[0].data.description, /Sayfa 3\/3/);
  assert.equal(components(view).find((c) => c.custom_id === id(view, "roles-add")).type, 6);
});

test("role refresh reflects renames and lets deleted selections be removed", async () => {
  const f = fixture(); const role = f.role(); const removed = f.role();
  const view = await openExemptions(f);
  await addExemptRoles(f, view, [role.id, removed.id]);
  role.name = "renamed"; f.guild.roles.cache.delete(removed.id);
  await click(f, view, "refresh");
  const menu = components(view).find((c) => c.custom_id === id(view, "roles-remove"));
  assert.equal(menu.options.find((o) => o.value === role.id).label, "renamed");
  assert.equal(menu.options.find((o) => o.value === removed.id).label, "Silinmiş rol");
  await click(f, view, "roles-remove", [removed.id]);
  assert.deepEqual((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link, [role.id]);
});

test("duplicate additions do not replace existing roles and invalid role selections are rejected", async () => {
  const f = fixture(); const a = f.role(); const b = f.role(); const view = await openExemptions(f);
  await addExemptRoles(f, view, [a.id]);
  await addExemptRoles(f, view, [a.id, b.id]);
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link.length, 2);
  for (const bad of [f.guild.id, "123456789012345678", "not-a-role"]) {
    await addExemptRoles(f, view, [bad]);
    assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link.length, 2);
    await click(f, view, "refresh");
  }
});

test("clear-all requires confirmation and affects only the selected protection", async () => {
  const f = fixture(); const role = f.role();
  await configure(f, { roleExemptions: { link: [role.id], caps: [role.id] } });
  const view = await openExemptions(f);
  await click(f, view, "roles-clear");
  assert.equal(id(view, "roles-add"), undefined);
  assert.equal(id(view, "roles-remove"), undefined);
  await click(f, view, "back");
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link.length, 1);
  await click(f, view, "roles-clear");
  await click(f, view, "roles-clear-confirm");
  assert.deepEqual((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions, { caps: [role.id] });
});

test("exemption changes require ownership, fresh permission and current settings revision", async () => {
  const f = fixture(); const a = f.role(); const b = f.role();
  const first = await openExemptions(f); const second = await openExemptions(f);
  const denied = await addExemptRoles(f, first, [a.id], { user: f.target.user });
  assert.match(denied.response.embeds[0].data.description, /sana ait değil/);
  await addExemptRoles(f, first, [a.id]);
  await addExemptRoles(f, second, [b.id]);
  assert.match(second.payload.embeds[0].data.description, /başka bir panelde değişti/);
  assert.deepEqual((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link, [a.id]);
  f.actor.permissions.remove(P.ManageGuild);
  await addExemptRoles(f, first, [b.id]);
  assert.match(first.payload.embeds[0].data.description, /yetkisi gerekiyor/);
});

test("role fetching hides active controls and concurrent panel clicks cannot change another system", async () => {
  const f = fixture(); const role = f.role(); const view = await openExemptions(f);
  let release; let entered;
  const started = new Promise((resolve) => { entered = resolve; });
  const blocked = new Promise((resolve) => { release = resolve; });
  const fetch = f.guild.roles.fetch;
  f.guild.roles.fetch = async () => { entered(); await blocked; return fetch(); };
  const stale = interaction(f, view, id(view, "select"), ["caps"]);
  const running = addExemptRoles(f, view, [role.id]);
  await started;
  assert.deepEqual(view.payload.components, []);
  await api.handleProtectionComponent(stale, f.client);
  assert.match(stale.response.embeds[0].data.description, /işlem sürüyor/);
  release(); await running;
  assert.deepEqual((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions, { link: [role.id] });
});

test("native role selections are dispatched by interactionCreate", async () => {
  const f = fixture(); const role = f.role(); const view = await openExemptions(f);
  const selected = interaction(f, view, id(view, "roles-add"), [role.id], {
    isRoleSelectMenu: () => true, isStringSelectMenu: () => false, isChannelSelectMenu: () => false, isChatInputCommand: () => false
  });
  const event = (await import("../src/events/interactionCreate.ts")).default;
  await event.execute(f.client, selected);
  assert.deepEqual((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link, [role.id]);
});

test("permission loss during a role-list refresh prevents saving exemptions", async () => {
  const f = fixture(); const role = f.role(); const view = await openExemptions(f);
  f.guild.roles.fetch = async () => { f.actor.permissions.remove(P.ManageGuild); return f.guild.roles.cache; };
  await addExemptRoles(f, view, [role.id]);
  assert.deepEqual((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions, {});
  assert.match(view.payload.embeds[0].data.description, /yetkisi gerekiyor/);
});

test("removing roles outside the shown page and replaying old selections are rejected", async () => {
  const f = fixture(); const roles = Array.from({ length: 30 }, () => f.role());
  await configure(f, { roleExemptions: { link: roles.map((role) => role.id) } });
  const view = await openExemptions(f);
  const visible = components(view).find((c) => c.custom_id === id(view, "roles-remove")).options.map((o) => o.value);
  const hidden = roles.find((role) => !visible.includes(role.id));
  await click(f, view, "roles-remove", [hidden.id]);
  assert.match(view.payload.embeds[0].data.description, /bu sayfada/);
  await click(f, view, "refresh");
  const old = interaction(f, view, id(view, "roles-remove"), [visible[0]]);
  await click(f, view, "roles-next");
  await api.handleProtectionComponent(old, f.client);
  assert.match(old.response.embeds[0].data.description, /Panel değişti/);
  assert.equal((await api.getLinkProtectionSettings(f.guild.id, true)).roleExemptions.link.length, 30);
});

test("protection system select menu does not label Anti-Nuke as Yakında", async () => {
  const f = fixture();
  const view = await openPanel(f);
  const systemMenu = components(view).find((component) => component.custom_id === id(view, "select"));
  assert.ok(systemMenu);
  const antinukeOption = systemMenu.options.find((option) => option.value === "antinuke");
  assert.ok(antinukeOption);
  assert.equal(antinukeOption.label, "Anti-Nuke");
});
