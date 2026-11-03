import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-health-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const health = await import("../src/utils/serverHealth.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { guildHealthEvents, guildLogSettings, jailSettings, moderationCases, protectionSettings } = await import("../src/database/schema/index.ts");

after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 900000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = { id: id(), name: "Health Test", ownerId: "", iconURL: () => picture };
  const members = new Collection();
  function member(name, bits = 0n) {
    const user = { id: id(), username: name, displayAvatarURL: () => picture };
    const value = { id: user.id, user, permissions: new PermissionsBitField(bits) };
    members.set(value.id, value);
    return value;
  }
  const owner = member("Owner", P.Administrator);
  const manager = member("Manager", P.ManageGuild);
  const outsider = member("Outsider");
  guild.ownerId = owner.id;
  guild.members = { async fetch(input) { const result = members.get(typeof input === "string" ? input : input.user); if (!result) throw { code: 10007 }; return result; } };
  guild.client = { user: { id: id(), username: "Lexnay", displayAvatarURL: () => picture } };
  return { guild, owner, manager, outsider };
}

function source(f, user = f.manager.user) {
  const sent = [];
  return {
    sent,
    message: {
      guild: f.guild,
      author: user,
      channelId: id(),
      async reply(payload) { const reply = { id: id(), payload }; sent.push(reply); return reply; }
    }
  };
}

function flatComponents(payload) {
  const out = [];
  const visit = (component) => {
    if (!component) return;
    out.push(component);
    for (const child of component.components ?? []) visit(child);
    if (component.accessory) visit(component.accessory);
  };
  for (const component of payload.components ?? []) visit(component);
  return out;
}

function controls(payload) {
  return flatComponents(payload).filter((component) => component.custom_id);
}

function panelText(payload) {
  return flatComponents(payload).filter((component) => component.type === 10).map((component) => component.content).join("\n");
}

function validatePanel(payload) {
  assert.equal(payload.components.length, 1);
  assert.ok(payload.flags);
  const ids = controls(payload).map((control) => control.custom_id);
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(ids.every((customId) => customId.length <= 100));
  for (const row of flatComponents(payload).filter((component) => component.type === 1)) {
    assert.ok(row.components.length >= 1 && row.components.length <= 5);
  }
  assert.ok(panelText(payload).length <= 4000);
}

function component(f, reply, action, user = f.manager.user) {
  const custom = controls(reply.payload).find((control) => control.custom_id.endsWith(":" + action));
  assert.ok(custom, `control ${action} exists`);
  const received = [];
  const interaction = {
    customId: custom.custom_id,
    user,
    guild: f.guild,
    guildId: f.guild.id,
    channelId: reply.channelId ?? "channel",
    message: { id: reply.id },
    deferred: false,
    replied: false,
    async deferUpdate() { this.deferred = true; },
    async reply(payload) { received.push(payload); this.replied = true; },
    async followUp(payload) { received.push(payload); },
    async editReply(payload) { received.push(payload); reply.payload = payload; return reply; }
  };
  return { interaction, received };
}

test("health stats combine protection, member, quarantine, moderation and settings", async () => {
  const f = fixture();
  await db.insert(protectionSettings).values({ guildId: f.guild.id, linkEnabled: true, spamEnabled: true, managerAlertsEnabled: true });
  await db.insert(guildLogSettings).values({ guildId: f.guild.id, enabled: true, channelId: id(), updatedAt: new Date() });
  await db.insert(jailSettings).values({ guildId: f.guild.id, enabled: true, ready: true, quarantineEnabled: true, quarantineDays: 30 });
  await health.recordHealthEvent(f.guild.id, "protection", "link", { userId: f.outsider.id, channelId: id() });
  await health.recordHealthEvent(f.guild.id, "protection", "spam", { userId: f.outsider.id, channelId: id(), count: 3 });
  await health.recordHealthEvent(f.guild.id, "member", "join", { userId: f.outsider.id });
  await health.recordHealthEvent(f.guild.id, "quarantine", "applied", { userId: f.outsider.id });
  await db.insert(moderationCases).values({ id: id(), guildId: f.guild.id, caseNumber: 1, globalCaseNumber: 1, type: "timeout",
    targetId: f.outsider.id, moderatorId: f.owner.id, reason: "test", status: "active", createdAt: new Date(), metadata: {} });
  const stats = await health.getServerHealthStats(f.guild);
  assert.equal(stats.totals.protection, 4);
  assert.equal(stats.totals.newMembers, 1);
  assert.equal(stats.totals.quarantined, 1);
  assert.equal(stats.totals.moderation, 1);
  assert.equal(stats.activePunishments, 1);
  assert.ok(stats.score < 100);
});

test("health panel is components v2, owner-bound and supports detail views", async () => {
  const f = fixture();
  await health.recordHealthEvent(f.guild.id, "protection", "link", { userId: f.outsider.id, channelId: id() });
  const ui = source(f);
  await health.showServerHealthPanel(ui.message);
  const reply = ui.sent[0];
  reply.channelId = ui.message.channelId;
  validatePanel(reply.payload);
  assert.match(panelText(reply.payload), /Sunucu Sağlık Paneli/);
  assert.match(panelText(reply.payload), /Son 24 saat/);
  let request = component(f, reply, "protection");
  await health.handleServerHealthComponent(request.interaction);
  validatePanel(reply.payload);
  assert.match(panelText(reply.payload), /Koruma Sağlığı/);
  request = component(f, reply, "moderation");
  await health.handleServerHealthComponent(request.interaction);
  assert.match(panelText(reply.payload), /Moderasyon Sağlığı/);
  const foreign = component(f, reply, "members", f.outsider.user);
  await health.handleServerHealthComponent(foreign.interaction);
  assert.match(JSON.stringify(foreign.received), /sana ait değil/);
});

test("health command exports slash and prefix aliases", async () => {
  const { default: command } = await import("../src/commands/Koruma +/sunucu-saglik.ts");
  assert.equal(command.slash.data.name, "sunucu-saglik");
  assert.ok(command.prefix.names.includes("saglik"));
  assert.ok(command.prefix.names.includes("sağlık"));
});

test("old health events are ignored and invalid guild ids are rejected", async () => {
  const f = fixture();
  await db.insert(guildHealthEvents).values({ id: id(), guildId: f.guild.id, kind: "protection", key: "link", userId: null,
    channelId: null, count: 1, metadata: {}, createdAt: Date.now() - 31 * 86_400_000 });
  await health.recordHealthEvent("bad", "protection", "link");
  await health.recordHealthEvent(f.guild.id, "protection", "emoji");
  const rows = await db.select().from(guildHealthEvents).where(eq(guildHealthEvents.guildId, f.guild.id));
  assert.deepEqual(rows.map((row) => row.key).sort(), ["emoji", "link"]);
  assert.equal((await health.getServerHealthStats(f.guild)).totals.protection, 1);
});
