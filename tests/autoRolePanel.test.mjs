import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, MessageFlags } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-otorol-panel-"));
process.env.SQLITE_PATH = join(directory, "db.sqlite");
const panel = await import("../src/utils/autoRolePanel.ts");
const service = await import("../src/utils/autoRoleService.ts");
const { closeDatabase } = await import("../src/database/index.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

function makeGuild(guildId = "700000000000000001", ownerId = "700000000000000002") {
  const roles = new Collection();
  for (let i = 1; i <= 30; i++) {
    const id = `70000000000000${String(100 + i)}`;
    const role = { id, name: `Role ${i}`, managed: false, position: i, permissions: new PermissionsBitField(0n) };
    roles.set(id, role);
  }
  const channels = new Collection();
  for (let i = 1; i <= 5; i++) {
    const id = `70000000000000${String(200 + i)}`;
    const ch = { id, name: `channel-${i}`, type: 0, position: i, permissionsFor: () => new PermissionsBitField(["ViewChannel", "SendMessages"]) };
    channels.set(id, ch);
  }
  const me = { permissions: new PermissionsBitField("ManageRoles"), roles: { highest: { position: 50 } } };
  const members = new Collection();
  const guild = {
    id: guildId, ownerId, name: "Test Server",
    members: { me, fetch: async (id) => members.get(id) ?? null, fetchMe: async () => me, cache: members },
    roles: { fetch: async (id) => id ? roles.get(id) ?? null : roles },
    channels: { fetch: async (id) => id ? channels.get(id) ?? null : channels },
  };
  const owner = { id: ownerId, permissions: new PermissionsBitField("ManageGuild") };
  members.set(ownerId, owner);
  return { guild, roles, channels, me, ownerId };
}

function makeSource(guild, userId, isSlash = true) {
  let replied = false, deferred = false, replyPayload = null, editPayload = null, fetchReplyId = "700000000000000999";
  if (isSlash) {
    return {
      guild,
      user: { id: userId },
      deferred, replied,
      deferReply: async () => { deferred = true; },
      reply: async (p) => { replied = true; replyPayload = p; return { id: fetchReplyId }; },
      editReply: async (p) => { editPayload = p; return { id: fetchReplyId }; },
      fetchReply: async () => ({ id: fetchReplyId }),
      get _replyPayload() { return replyPayload; },
      get _editPayload() { return editPayload; },
    };
  }
  return {
    guild,
    author: { id: userId },
    reply: async (p) => { replied = true; replyPayload = p; return { id: fetchReplyId }; },
    get _replyPayload() { return replyPayload; },
  };
}

function extractCustomIds(payload) {
  const ids = [];
  function walk(obj) {
    if (!obj) return;
    if (obj.custom_id) ids.push(obj.custom_id);
    if (Array.isArray(obj.components)) obj.components.forEach(walk);
    if (Array.isArray(obj)) obj.forEach(walk);
  }
  walk(payload);
  return ids;
}

function extractText(payload) {
  const texts = [];
  function walk(obj) {
    if (!obj) return;
    if (obj.content && typeof obj.content === "string") texts.push(obj.content);
    if (Array.isArray(obj.components)) obj.components.forEach(walk);
    if (Array.isArray(obj)) obj.forEach(walk);
  }
  walk(payload);
  return texts.join("\n");
}

test("panel opens with default disabled state", async () => {
  const { guild, ownerId } = makeGuild("700000000000000010");
  const source = makeSource(guild, ownerId);
  await panel.showAutoRolePanel(source);
  const text = extractText(source._editPayload);
  assert.match(text, /Kapalı/);
  assert.match(text, /Otorol/);
});

test("isAutoRoleComponent matches otorol prefix", () => {
  assert.ok(panel.isAutoRoleComponent("lexnay-otorol:abc:0:toggle"));
  assert.ok(!panel.isAutoRoleComponent("lexnay-tag:abc:0:system"));
});

test("non-owner user gets permission error", async () => {
  const { guild } = makeGuild("700000000000000011");
  const nonOwner = "700000000000000099";
  const source = makeSource(guild, nonOwner);
  await panel.showAutoRolePanel(source);
  const text = extractText(source._editPayload);
  assert.match(text, /Yetki/);
});

test("toggle enables system via button interaction", async () => {
  const guildId = "700000000000000012";
  const { guild, ownerId } = makeGuild(guildId);
  const source = makeSource(guild, ownerId);
  await panel.showAutoRolePanel(source);
  const ids = extractCustomIds(source._editPayload);
  const toggleId = ids.find(id => id.endsWith(":toggle"));
  assert.ok(toggleId, "toggle button not found");
  let editPayload = null;
  const interaction = {
    customId: toggleId,
    isMessageComponent: () => true, isModalSubmit: () => false,
    isButton: () => true, isStringSelectMenu: () => false,
    user: { id: ownerId }, guildId, guild,
    message: { id: "700000000000000999" },
    deferred: false, replied: false,
    deferUpdate: async () => {},
    editReply: async (p) => { editPayload = p; },
    reply: async (p) => { editPayload = p; },
    followUp: async () => {},
  };
  await panel.handleAutoRoleComponent(interaction);
  const text = extractText(editPayload);
  assert.match(text, /Açık/);
  const settings = await service.getAutoRoleSettings(guildId);
  assert.equal(settings.enabled, true);
});

test("humanOnly toggle switches filter", async () => {
  const guildId = "700000000000000013";
  const { guild, ownerId } = makeGuild(guildId);
  const source = makeSource(guild, ownerId);
  await panel.showAutoRolePanel(source);
  const ids = extractCustomIds(source._editPayload);
  const humanId = ids.find(id => id.endsWith(":human"));
  assert.ok(humanId);
  let editPayload = null;
  const interaction = {
    customId: humanId,
    isMessageComponent: () => true, isModalSubmit: () => false,
    isButton: () => true, isStringSelectMenu: () => false,
    user: { id: ownerId }, guildId, guild,
    message: { id: "700000000000000999" },
    deferred: false, replied: false,
    deferUpdate: async () => {},
    editReply: async (p) => { editPayload = p; },
    reply: async (p) => { editPayload = p; },
    followUp: async () => {},
  };
  await panel.handleAutoRoleComponent(interaction);
  const settings = await service.getAutoRoleSettings(guildId);
  assert.equal(settings.humanOnly, false);
});

test("delay modal saves valid delay", async () => {
  const guildId = "700000000000000014";
  const { guild, ownerId } = makeGuild(guildId);
  const source = makeSource(guild, ownerId);
  await panel.showAutoRolePanel(source);
  const ids = extractCustomIds(source._editPayload);
  const delayId = ids.find(id => id.endsWith(":delay"));
  assert.ok(delayId);
  let modalPayload = null;
  const showModalInteraction = {
    customId: delayId,
    isMessageComponent: () => true, isModalSubmit: () => false,
    isButton: () => true, isStringSelectMenu: () => false,
    user: { id: ownerId }, guildId, guild,
    message: { id: "700000000000000999" },
    deferred: false, replied: false,
    showModal: async (p) => { modalPayload = p; },
    deferUpdate: async () => {},
    editReply: async () => {},
    reply: async () => {},
    followUp: async () => {},
  };
  await panel.handleAutoRoleComponent(showModalInteraction);
  assert.ok(modalPayload, "modal should have been shown");

  const modalCustomId = modalPayload.custom_id;
  let editPayload = null;
  const modalSubmit = {
    customId: modalCustomId,
    isMessageComponent: () => false, isModalSubmit: () => true,
    isButton: () => false, isStringSelectMenu: () => false,
    user: { id: ownerId }, guildId, guild,
    message: { id: "700000000000000999" },
    deferred: false, replied: false,
    fields: { getTextInputValue: (id) => id === "delay" ? "60" : "" },
    deferUpdate: async () => {},
    editReply: async (p) => { editPayload = p; },
    reply: async (p) => { editPayload = p; },
    followUp: async () => {},
  };
  await panel.handleAutoRoleComponent(modalSubmit);
  const settings = await service.getAutoRoleSettings(guildId);
  assert.equal(settings.delaySeconds, 60);
});

test("delay modal rejects invalid value", async () => {
  const guildId = "700000000000000015";
  const { guild, ownerId } = makeGuild(guildId);
  const source = makeSource(guild, ownerId);
  await panel.showAutoRolePanel(source);
  const ids = extractCustomIds(source._editPayload);
  const delayId = ids.find(id => id.endsWith(":delay"));
  const showModalInteraction = {
    customId: delayId,
    isMessageComponent: () => true, isModalSubmit: () => false,
    isButton: () => true, isStringSelectMenu: () => false,
    user: { id: ownerId }, guildId, guild,
    message: { id: "700000000000000999" },
    deferred: false, replied: false,
    showModal: async () => {},
    deferUpdate: async () => {},
    editReply: async () => {},
    reply: async () => {},
    followUp: async () => {},
  };
  await panel.handleAutoRoleComponent(showModalInteraction);

  const modalCustomId = `lexnay-otorol:${delayId.split(":")[1]}:${delayId.split(":")[2]}:save-delay`;
  let errorPayload = null;
  const modalSubmit = {
    customId: modalCustomId,
    isMessageComponent: () => false, isModalSubmit: () => true,
    isButton: () => false, isStringSelectMenu: () => false,
    user: { id: ownerId }, guildId, guild,
    message: { id: "700000000000000999" },
    deferred: false, replied: false,
    fields: { getTextInputValue: () => "999" },
    deferUpdate: async () => {},
    editReply: async () => {},
    reply: async (p) => { errorPayload = p; },
    followUp: async (p) => { errorPayload = p; },
  };
  await panel.handleAutoRoleComponent(modalSubmit);
  const text = extractText(errorPayload);
  assert.match(text, /0–300/);
});

test("expired session is rejected", async () => {
  const guildId = "700000000000000016";
  const { guild, ownerId } = makeGuild(guildId);
  const source = makeSource(guild, ownerId);
  await panel.showAutoRolePanel(source);
  const ids = extractCustomIds(source._editPayload);
  const toggleId = ids.find(id => id.endsWith(":toggle"));
  const fakeExpiredId = toggleId.replace(toggleId.split(":")[2], "999");
  let rejectPayload = null;
  const interaction = {
    customId: fakeExpiredId,
    isMessageComponent: () => true, isModalSubmit: () => false,
    isButton: () => true, isStringSelectMenu: () => false,
    user: { id: ownerId }, guildId, guild,
    message: { id: "700000000000000999" },
    deferred: false, replied: false,
    deferUpdate: async () => {},
    editReply: async () => {},
    reply: async (p) => { rejectPayload = p; },
    followUp: async () => {},
  };
  await panel.handleAutoRoleComponent(interaction);
  const text = extractText(rejectPayload);
  assert.match(text, /ait değil|eski/);
});

test("prefix source works", async () => {
  const { guild, ownerId } = makeGuild("700000000000000017");
  const source = makeSource(guild, ownerId, false);
  await panel.showAutoRolePanel(source);
  const text = extractText(source._replyPayload);
  assert.match(text, /Otorol/);
});
