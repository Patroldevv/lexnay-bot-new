import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Collection, PermissionsBitField, PermissionFlagsBits as P, WebhookType } from "discord.js";
import { eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-manager-alert-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const api = await import("../src/utils/managerAlerts.ts");
const protection = await import("../src/utils/protectionPanel.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { managerAlertActions: actions, managerAlertDeliveries: deliveries, managerAlertIncidents: incidents,
  managerAlertState: states, moderationCases } = await import("../src/database/schema/index.ts");
const { flushGuildLogs } = await import("../src/utils/guildLogDelivery.ts");
after(async () => { await api.flushManagerAlerts(); await flushGuildLogs(); await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
function fixture() {
  const guild = { id: String(710000000000000000n + BigInt(++sequence)), name: "Alert Test", ownerId: "720000000000000001", iconURL: () => null };
  guild.fetch = async () => guild;
  guild.roles = { fetch: async () => new Collection() };
  const members = new Collection();
  const mail = new Map();
  const calls = [];
  function member(id, bits, position, bot = false) {
    const user = { id, username: "user-" + id, tag: "user-" + id, bot, displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png",
      async send(payload) { const messages = mail.get(id) ?? []; const message = { id: String(++sequence), channelId: "dm-" + id, payload };
        messages.push(message); mail.set(id, messages); return message; } };
    const value = { id, user, guild, permissions: new PermissionsBitField(bits), roles: { highest: { position,
      comparePositionTo(role) { return this.position - role.position; } } }, communicationDisabledUntilTimestamp: null,
      async edit(data) { calls.push({ id, data }); value.communicationDisabledUntilTimestamp = data.communicationDisabledUntil.getTime(); return value; } };
    members.set(id, value);
    return value;
  }
  const owner = member(guild.ownerId, P.Administrator, 100);
  const admin = member("720000000000000002", P.Administrator, 80);
  const target = member("720000000000000003", 0n, 10);
  const manager = member("720000000000000004", P.ManageGuild, 40);
  const bot = member("720000000000000005", P.Administrator, 90, true);
  guild.members = { cache: members, me: bot, fetchMe: async () => bot,
    async fetch(input) { const id = typeof input === "string" ? input : input.user;
      const value = members.get(id); if (!value) throw Object.assign(new Error("Unknown member"), { code: 10007 }); return value; },
    list: async () => members };
  const hooks = new Collection();
  const channel = { id: "730000000000000001", guild, isThread: () => false, permissionsFor: (m) => m.permissions,
    fetchWebhooks: async () => hooks };
  guild.channels = { fetch: async (id) => id === channel.id ? channel : null, cache: new Collection([[channel.id, channel]]) };
  const client = { user: bot.user, guilds: { cache: new Collection([[guild.id, guild]]) } };
  guild.client = client;
  return { guild, client, owner, admin, target, manager, bot, members, mail, calls, channel, hooks,
    event: { channelId: channel.id, targetId: target.id, targetName: target.user.username, reason: "Spam Engel", content: "spam @everyone", outcome: "Mesaj silindi." } };
}
async function configure(f, patch = {}) {
  return protection.saveLinkProtectionSettings({ ...await protection.getLinkProtectionSettings(f.guild.id, true), ...patch });
}
async function notify(f, event = f.event) {
  await configure(f, { managerAlertsEnabled: true });
  await api.recordManagerAlert(f.guild, event);
  await api.flushManagerAlerts();
}
async function deliveryFor(f, user = f.admin) {
  const rows = await db.select().from(deliveries).where(eq(deliveries.guildId, f.guild.id));
  return rows.find((row) => row.userId === user.id);
}
function request(row, action, extra = {}) {
  return { token: row.id, revision: row.revision, userId: row.userId, channelId: row.channelId, messageId: row.messageId,
    action, incidentId: row.incidentIds[0], ...extra };
}
async function act(f, action, extra = {}, user = f.admin) {
  return api.executeManagerAlertRequest(f.client, request(await deliveryFor(f, user), action, extra));
}
async function confirmTimeout(f, seconds = 600, user = f.admin) {
  await act(f, "intervene", {}, user);
  await act(f, "duration", { seconds }, user);
}
function textOf(payload) { return JSON.stringify(payload.embeds); }

test("off by default; only human administrators and owner receive enabled alerts", async () => {
  const f = fixture();
  await api.recordManagerAlert(f.guild, f.event);
  await api.flushManagerAlerts();
  assert.equal(f.mail.size, 0);
  await notify(f);
  assert.deepEqual([...f.mail.keys()].sort(), [f.owner.id, f.admin.id].sort());
  const payload = f.mail.get(f.admin.id)[0].payload;
  assert.match(textOf(payload), /Spam Engel/);
  assert.match(textOf(payload), /Mesaj silindi/);
  assert.deepEqual(payload.allowedMentions.parse, []);
  const ids = payload.components.flatMap((r) => r.components).map((c) => c.custom_id).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => id.length <= 100));
});

test("repeated violations aggregate, wait for cooldown and survive module reload", async () => {
  const f = fixture();
  await notify(f);
  for (let i = 0; i < 12; i++) await api.recordManagerAlert(f.guild, f.event);
  await api.flushManagerAlerts();
  assert.equal(f.mail.get(f.admin.id).length, 1);
  const [incident] = await db.select().from(incidents).where(eq(incidents.guildId, f.guild.id));
  assert.equal(incident.count, 13);
  await db.update(states).set({ lastSentAt: 0 }).where(eq(states.guildId, f.guild.id));
  const restarted = await import("../src/utils/managerAlerts.ts?restart");
  await restarted.sweepManagerAlerts(f.client);
  await restarted.flushManagerAlerts();
  assert.equal(f.mail.get(f.admin.id).length, 2);
  assert.match(textOf(f.mail.get(f.admin.id)[1].payload), /13 ihlal/);
});

test("real message protection feeds DM alerts without requiring a log channel", async () => {
  const f = fixture();
  await configure(f, { managerAlertsEnabled: true, linkEnabled: true });
  let deleted = 0;
  const message = { id: "740000000000000001", guild: f.guild, guildId: f.guild.id, channel: f.channel, channelId: f.channel.id,
    member: f.target, author: f.target.user, client: f.client, content: "https://example.com", editedTimestamp: null,
    webhookId: null, partial: false, delete: async () => { deleted++; } };
  assert.equal(await protection.handleProtectionMessage(message, f.client), true);
  await api.flushManagerAlerts();
  assert.equal(deleted, 1);
  assert.match(textOf(f.mail.get(f.admin.id)[0].payload), /Link Engel/);
});

test("closed DMs do not stop other recipients; delivery status reports failures", async () => {
  const f = fixture();
  f.owner.user.send = async () => { throw { code: 50007 }; };
  await notify(f);
  assert.equal(f.mail.get(f.admin.id).length, 1);
  assert.match(await api.managerAlertStatus(f.guild.id), /1 gönderildi \/ 1 ulaştırılamadı/);
  assert.equal((await db.select().from(deliveries).where(eq(deliveries.guildId, f.guild.id))).length, 1);
});

test("unavailable member list falls back to known administrators and reports incomplete delivery", async () => {
  const f = fixture();
  f.guild.members.list = async () => { throw new Error("denied"); };
  await notify(f);
  assert.equal(f.mail.size, 2);
  assert.match(await api.managerAlertStatus(f.guild.id), /tam alınamadı/);
});

test("removed administrators cannot view evidence or confirm an earlier timeout", async () => {
  const f = fixture(); await notify(f); await confirmTimeout(f);
  f.admin.permissions.remove(P.Administrator);
  f.admin.permissions.add(P.ManageGuild);
  await assert.rejects(act(f, "timeout", { seconds: 600 }), /Yönetici/);
  assert.equal(f.calls.length, 0);
});

test("forged recipient, DM, message, incident, revision and expiry cannot authorize actions", async () => {
  const f = fixture(); await notify(f);
  const row = await deliveryFor(f);
  for (const patch of [{ userId: f.manager.id }, { channelId: "other" }, { messageId: "other" },
    { incidentId: "other" }, { revision: -1 }]) {
    await assert.rejects(api.executeManagerAlertRequest(f.client, request(row, "timeout", { seconds: 600, ...patch })));
  }
  await db.update(deliveries).set({ expiresAt: Date.now() - 1 }).where(eq(deliveries.id, row.id));
  await assert.rejects(act(f, "view"), /süresi/);
  assert.equal(f.calls.length, 0);
});

test("a direct timeout request cannot skip selecting a duration and confirmation", async () => {
  const f = fixture(); await notify(f);
  assert.match(textOf(await act(f, "timeout", { seconds: 600 })), /Önce süreyi/);
  assert.equal(f.calls.length, 0);
  await confirmTimeout(f, 600);
  assert.match(textOf(await act(f, "timeout", { seconds: 3600 })), /Önce süreyi/);
  assert.equal(f.calls.length, 0);
});

test("timeout uses the chosen duration, writes moderation history and is idempotent across administrators", async () => {
  const f = fixture(); await notify(f);
  await confirmTimeout(f); await confirmTimeout(f, 600, f.owner);
  await Promise.all([act(f, "timeout", { seconds: 600 }), act(f, "timeout", { seconds: 600 }, f.owner)]);
  assert.equal(f.calls.length, 1);
  assert.ok(f.target.communicationDisabledUntilTimestamp > Date.now() + 590_000);
  const records = await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id));
  assert.equal(records.length, 1);
  assert.equal(records[0].type, "timeout");
  assert.equal(records[0].metadata.source, "manager-alert");
  assert.match(f.calls[0].data.reason, /Yetkili:/);
});

test("current longer timeout is not shortened and produces no false moderation case", async () => {
  const f = fixture(); await notify(f); await confirmTimeout(f);
  f.target.communicationDisabledUntilTimestamp = Date.now() + 3_600_000;
  assert.match(textOf(await act(f, "timeout", { seconds: 600 })), /Değiştirilmedi/);
  assert.equal(f.calls.length, 0);
  assert.equal((await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id))).length, 0);
});

test("fresh hierarchy, target administrator and bot permission checks prevent privilege escalation", async () => {
  for (const change of [f => { f.target.roles.highest.position = 85; }, f => f.target.permissions.add(P.Administrator),
    f => f.bot.permissions.remove(P.Administrator), f => { f.guild.ownerId = f.target.id; }]) {
    const f = fixture(); await notify(f); await confirmTimeout(f); change(f);
    const result = await act(f, "timeout", { seconds: 600 });
    assert.match(textOf(result), /uygulanamaz|yüksek|yetkisi yok/);
    assert.equal(f.calls.length, 0);
  }
});

test("webhook messages never authorize timeout of the webhook owner", async () => {
  const f = fixture();
  await notify(f, { ...f.event, targetId: null, webhookId: "750000000000000001", reason: "Webhook saldırısı" });
  await act(f, "intervene");
  const payload = await act(f, "duration", { seconds: 600 });
  assert.match(textOf(payload), /doğrulanmamış/);
  assert.equal(f.calls.length, 0);
});

test("webhook intervention requires confirmation, scopes channel and deletes exactly once", async () => {
  const f = fixture();
  let removed = 0;
  const hook = { id: "750000000000000001", guildId: f.guild.id, channelId: f.channel.id, type: WebhookType.Incoming,
    owner: f.target.user, applicationId: null, delete: async () => { removed++; f.hooks.clear(); } };
  f.hooks.set(hook.id, hook);
  await notify(f, { ...f.event, targetId: null, webhookId: hook.id });
  await act(f, "webhook"); assert.equal(removed, 0);
  await act(f, "intervene"); await act(f, "confirm-webhook");
  await act(f, "webhook"); assert.equal(removed, 1);
  await act(f, "intervene", {}, f.owner); await act(f, "confirm-webhook", {}, f.owner);
  await act(f, "webhook", {}, f.owner); assert.equal(removed, 1);
});

test("a lost Discord response is not blindly retried", async () => {
  const f = fixture(); await notify(f); await confirmTimeout(f);
  let calls = 0;
  f.target.edit = async () => { calls++; throw new Error("connection reset"); };
  assert.match(textOf(await act(f, "timeout", { seconds: 600 })), /doğrulanamadı/);
  await confirmTimeout(f, 600, f.owner);
  await act(f, "timeout", { seconds: 600 }, f.owner);
  assert.equal(calls, 1);
});

test("disable revokes DM intervention and personal close does not disable guild protection", async () => {
  const f = fixture(); await notify(f);
  await act(f, "close");
  assert.equal(await deliveryFor(f), undefined);
  assert.equal((await protection.getLinkProtectionSettings(f.guild.id, true)).managerAlertsEnabled, true);
  await configure(f, { managerAlertsEnabled: false });
  await assert.rejects(act(f, "view", {}, f.owner), /kapatıldı/);
});

test("DM test is sent only to requester and requires administrator permission", async () => {
  const f = fixture();
  await assert.rejects(api.sendManagerAlertTest(f.guild, f.manager.user), /Yönetici/);
  await api.sendManagerAlertTest(f.guild, f.admin.user);
  assert.deepEqual([...f.mail.keys()], [f.admin.id]);
  assert.match(textOf(f.mail.get(f.admin.id)[0].payload), /Test Bildirimi/);
});

test("turning notifications off and on never reauthorizes an older DM", async () => {
  const f = fixture(); await notify(f);
  await configure(f, { managerAlertsEnabled: false });
  await configure(f, { managerAlertsEnabled: true });
  await assert.rejects(act(f, "view"), /eski DM/);
});

test("pending Discord operations are reconciled after restart without reapplying punishment", async () => {
  const f = fixture(); await notify(f);
  const delivery = await deliveryFor(f);
  await db.insert(actions).values({ id: "interrupted-" + f.guild.id, guildId: f.guild.id, incidentId: delivery.incidentIds[0], kind: "timeout",
    actorId: f.admin.id, targetId: f.target.id, status: "pending", until: Date.now() + 600_000, createdAt: Date.now() - 180_000 });
  await api.sweepManagerAlerts(f.client);
  await api.flushManagerAlerts();
  const [operation] = await db.select().from(actions).where(eq(actions.guildId, f.guild.id));
  assert.equal(operation.status, "uncertain");
  assert.match(operation.result, /aktif timeout yok/);
  const restarted = await import("../src/utils/managerAlerts.ts?dm-restart");
  const payload = await restarted.executeManagerAlertRequest(f.client, request(delivery, "view"));
  assert.match(textOf(payload), /yanıtı kaydedilemedi/);
  assert.equal(f.calls.length, 0);
});

test("a large guild is paginated without caching all members", async () => {
  const f = fixture();
  const first = new Collection(Array.from({ length: 1000 }, (_, i) => [String(760000000000000000n + BigInt(i)), f.target]));
  let calls = 0;
  f.guild.members.list = async (options) => {
    assert.equal(options.cache, false);
    if (++calls === 1) return first;
    assert.equal(options.after, first.lastKey());
    return new Collection([[f.admin.id, f.admin]]);
  };
  await notify(f);
  assert.equal(calls, 2);
  assert.equal(f.mail.get(f.admin.id).length, 1);
});

test("incident menus never exceed 25 choices and remaining attackers get a later batch", async () => {
  const f = fixture(); await notify(f);
  for (let i = 0; i < 30; i++) await api.recordManagerAlert(f.guild, { ...f.event, channelId: String(770000000000000000n + BigInt(i)) });
  await api.flushManagerAlerts();
  await db.update(states).set({ lastSentAt: 0 }).where(eq(states.guildId, f.guild.id));
  await api.sweepManagerAlerts(f.client); await api.flushManagerAlerts();
  const payload = f.mail.get(f.admin.id)[1].payload;
  assert.equal(payload.components[0].components[0].options.length, 25);
  await db.update(states).set({ lastSentAt: 0 }).where(eq(states.guildId, f.guild.id));
  await api.sweepManagerAlerts(f.client); await api.flushManagerAlerts();
  assert.equal(f.mail.get(f.admin.id)[2].payload.components[0].components[0].options.length, 5);
});

test("DM gateway interactions route to the owning guild shard and serialize the result", async () => {
  const f = fixture(); await notify(f);
  const delivery = await deliveryFor(f);
  const client = { guilds: { cache: new Collection() }, shard: { count: 2,
    async broadcastEval(evaluate, options) {
      assert.equal(typeof options.shard, "number");
      assert.equal(options.context.request.userId, f.admin.id);
      const remoteFunction = Function("return (" + evaluate.toString() + ")")();
      return remoteFunction(f.client, options.context);
    } } };
  const interaction = { guildId: null, user: f.admin.user, channelId: delivery.channelId, message: { id: delivery.messageId },
    customId: `lexnay-alert:intervene:${delivery.id}:0:${delivery.incidentIds[0]}`,
    isStringSelectMenu: () => false, async update(payload) { this.loading = payload; }, async editReply(payload) { this.result = payload; },
    async reply(payload) { this.denied = payload; } };
  await api.handleManagerAlertComponent(interaction, client);
  assert.equal(interaction.denied, undefined);
  assert.deepEqual(interaction.loading.components, []);
  assert.ok(interaction.result.components.some((row) => row.components.some((c) => c.placeholder === "Timeout süresi seç")));
});

test("manager panel uses distinct controls, persists settings and blocks non-administrator mutations", async () => {
  const f = fixture();
  async function open(user) {
    const view = { id: "panel-" + (++sequence), edits: [], async edit(payload) { this.payload = payload; this.edits.push(payload); return this; } };
    await protection.showProtectionPanel({ guild: f.guild, author: user, reply: (payload) => view.edit(payload) }, f.client);
    return view;
  }
  async function click(view, user, action, values) {
    const customId = view.payload.components.flatMap((r) => r.components).find((c) => c.custom_id?.split(":")[1] === action).custom_id;
    const interaction = { customId, guild: f.guild, guildId: f.guild.id, user, message: view, values: values ?? [],
      isButton: () => values === undefined, isStringSelectMenu: () => values !== undefined, isModalSubmit: () => false,
      async update(payload) { this.replied = true; await view.edit(payload); }, async editReply(payload) { await view.edit(payload); },
      async reply(payload) { this.denied = payload; } };
    await protection.handleProtectionComponent(interaction, f.client);
    return interaction;
  }
  const view = await open(f.admin.user);
  await click(view, f.admin.user, "select", ["manager-alert"]);
  const controls = view.payload.components.flatMap((r) => r.components);
  assert.ok(!controls[0].options.find((o) => o.value === "manager-alert").label.includes("Yakında"));
  const toggle = controls.find((c) => c.custom_id?.includes(":alert-toggle:"));
  assert.equal(toggle.style, 2);
  assert.equal(new Set(controls.map((c) => c.custom_id)).size, controls.length);
  assert.ok(view.payload.components.length <= 5);
  await click(view, f.admin.user, "alert-toggle");
  assert.equal(view.payload.components.flatMap((r) => r.components).find((c) => c.custom_id?.includes(":alert-toggle:")).style, 3);
  await click(view, f.admin.user, "alert-cooldown", ["300"]);
  assert.equal((await protection.getLinkProtectionSettings(f.guild.id, true)).managerAlertCooldownSeconds, 300);
  const other = await open(f.manager.user);
  await click(other, f.manager.user, "select", ["manager-alert"]);
  await click(other, f.manager.user, "alert-toggle");
  assert.match(JSON.stringify(other.payload.embeds), /Yönetici/);
  assert.equal((await protection.getLinkProtectionSettings(f.guild.id, true)).managerAlertsEnabled, true);
});

test("role-exempt violations produce no manager DM but unrelated protections still notify", async () => {
  const f = fixture(); const roleId = "780000000000000001";
  f.target.roles.cache = new Collection([[roleId, { id: roleId }]]);
  await configure(f, { linkEnabled: true, managerAlertsEnabled: true, everyoneEnabled: true, everyoneActions: ["delete"],
    roleExemptions: { link: [roleId] } });
  const message = { id: "740000000000000002", guild: f.guild, guildId: f.guild.id, channel: f.channel, channelId: f.channel.id,
    member: f.target, author: f.target.user, client: f.client, content: "https://example.com", editedTimestamp: null,
    webhookId: null, partial: false, delete: async () => {} };
  assert.equal(await protection.handleProtectionMessage(message, f.client), false);
  await api.flushManagerAlerts();
  assert.equal(f.mail.size, 0);
  assert.equal(await protection.handleProtectionMessage({ ...message, id: "740000000000000003", content: "@everyone" }, f.client), true);
  await api.flushManagerAlerts();
  assert.match(textOf(f.mail.get(f.admin.id)[0].payload), /Toplu Etiket/);
});
