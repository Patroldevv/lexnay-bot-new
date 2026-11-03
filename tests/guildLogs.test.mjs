import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { AuditLogEvent, ButtonStyle, ChannelType, Collection, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { emojiler } from "../src/emojiler.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-log-test-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const settingsApi = await import("../src/utils/guildLogSettings.ts");
const delivery = await import("../src/utils/guildLogDelivery.ts");
const events = await import("../src/utils/guildLogEvents.ts");
const archive = await import("../src/utils/guildLogArchive.ts");
const deleteAudit = await import("../src/utils/guildDeleteAudit.ts");
const panel = await import("../src/utils/guildLogPanel.ts");
const setup = await import("../src/utils/guildLogSetup.ts");
const { closeDatabase } = await import("../src/database/index.ts");
after(async () => { await deleteAudit.stopDeleteAuditTracking(); await delivery.flushGuildLogs(); await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
function user(id) { return { id, username: `user-${id}`, displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" }; }
function fixture(channelCount = 2) {
  const id = String(100000000000000000n + BigInt(++sequence));
  const sent = [];
  const actor = { id: "200000000000000000", user: user("200000000000000000"), permissions: new PermissionsBitField(PermissionFlagsBits.ManageGuild) };
  const bot = { id: "300000000000000000", user: user("300000000000000000"), permissions: new PermissionsBitField(PermissionFlagsBits.ViewAuditLog) };
  const guild = { id, name: "Test Guild", ownerId: "400000000000000000", iconURL: () => null, client: { user: bot.user }, memberCount: 10 };
  guild.members = { me: bot, fetchMe: async () => bot, fetch: async () => actor };
  guild.fetchAuditLogs = async () => ({ entries: new Collection() });
  const channels = new Collection();
  for (let index = 0; index < channelCount; index++) {
    const channelId = String(500000000000000000n + BigInt(index));
    const channel = { id: channelId, name: `channel-${index}`, type: ChannelType.GuildText, guild, rawPosition: index,
      parent: { name: "Test", position: 0 }, parentId: "600000000000000000", permissions: true,
      permissionsFor() { return new PermissionsBitField(this.permissions ? [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles] : []); },
      messages: { fetch: async () => new Collection() },
      isTextBased: () => true, isSendable: () => true,
      send: async (payload) => { sent.push({ channelId, ...payload }); return { id: `sent-${sent.length}` }; }
    };
    channels.set(channelId, channel);
  }
  guild.channels = { cache: channels, fetch: async (id) => id ? channels.get(id) ?? null : channels, fetchActiveThreads: async () => ({ threads: new Collection() }) };
  return { guild, actor, bot, sent, channels, destination: channels.first().id };
}
async function configure(f, patch = {}) {
  const settings = await settingsApi.getGuildLogSettings(f.guild.id, true);
  await settingsApi.saveGuildLogSettings({ ...settings, enabled: true, channelId: f.destination, ...patch });
}
function message(f, id, content, overrides = {}) {
  return { id, guild: f.guild, guildId: f.guild.id, channelId: f.destination, channel: f.channels.first(),
    content, author: f.actor.user, client: f.guild.client, partial: false, attachments: new Collection(),
    createdTimestamp: Date.now() - 10_000, editedTimestamp: null, url: `https://discord.com/channels/${f.guild.id}/${f.destination}/${id}`, ...overrides };
}
function fields(payload) { return payload.embeds[0].toJSON().fields; }

function setupFixture(channelCount = 2) {
  const f = fixture(channelCount);
  const P = PermissionFlagsBits;
  f.actor.permissions.add(P.ManageChannels);
  f.bot.permissions.add([P.ManageChannels, P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory]);
  f.creates = [];
  f.moves = [];
  f.positions = [];
  f.onCreate = async () => {};
  f.afterCreate = async () => {};
  f.guild.channels.create = async (options) => {
    await f.onCreate(options);
    const id = String(960000000000000000n + BigInt(f.creates.length));
    const parent = f.channels.get(options.parent);
    const overwrites = new Collection((options.permissionOverwrites ?? [...(parent?.permissionOverwrites.cache.values() ?? [])]).map((overwrite) => [overwrite.id, {
      ...overwrite, allow: new PermissionsBitField(overwrite.allow ?? []), deny: new PermissionsBitField(overwrite.deny ?? [])
    }]));
    const channel = {
      id, guild: f.guild, name: options.name, type: options.type, parentId: options.parent ?? null, topic: options.topic ?? null,
      rawPosition: options.position ?? 0, permissionOverwrites: { cache: overwrites },
      permissionsFor(member) {
        const result = new PermissionsBitField(member.permissions.bitfield);
        for (const overwrite of [this.permissionOverwrites.cache.get(f.guild.id), this.permissionOverwrites.cache.get(member.id)]) {
          if (overwrite) result.remove(overwrite.deny).add(overwrite.allow);
        }
        return result;
      },
      async setName(name) { this.name = name; return this; },
      async setPosition(position) { this.rawPosition = position; f.positions.push({ channel: this.id, position }); return this; },
      async setParent(parentId, options) { f.moves.push({ channel: this.id, parentId, ...options }); this.parentId = parentId; return this; },
      messages: { fetch: async () => new Collection() }, isTextBased: () => true, isSendable: () => true,
      async send(payload) { f.sent.push({ channelId: this.id, ...payload }); return { id: `sent-${f.sent.length}` }; }
    };
    f.channels.set(id, channel);
    f.creates.push(options);
    await f.afterCreate(channel);
    return channel;
  };
  f.guild.channels.setPositions = async (positions) => {
    f.positions.push(...positions);
    for (const { channel, position } of positions) f.channels.get(channel).rawPosition = position;
    return f.guild;
  };
  return f;
}

test("automatic setup creates private dedicated channels at the bottom and preserves existing settings", async () => {
  const f = setupFixture();
  f.channels.set("old-category", { id: "old-category", name: setup.autoLogCategoryName, type: ChannelType.GuildCategory, guild: f.guild, rawPosition: 0 });
  const original = { ...f.channels.first() };
  await configure(f, { disabledEvents: ["voice"] });
  const progress = [];
  const result = await setup.setupGuildLogs(f.guild, f.actor.id, async (value) => { progress.push(value); });
  assert.deepEqual({ created: result.created, reused: result.reused }, { created: 11, reused: 0 });
  assert.equal(f.creates.length, 12);
  assert.equal(f.channels.get(result.categoryId).name, setup.autoLogCategoryName);
  assert.equal(f.channels.get(result.categoryId).rawPosition, 1);
  assert.equal(f.channels.get("old-category").rawPosition, 0);
  assert.equal(f.channels.first().parentId, original.parentId);
  assert.equal(f.moves.length, 0);
  assert.equal(progress.at(-1).completed, 11);
  const settings = await settingsApi.getGuildLogSettings(f.guild.id, true);
  assert.equal(settings.enabled, true);
  assert.equal(settings.channelId, f.destination);
  assert.deepEqual(settings.disabledEvents, ["voice"]);
  assert.equal(new Set(Object.values(settings.channels)).size, 11);
  const everyone = { id: f.guild.id, permissions: new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]) };
  for (const [type, id] of Object.entries(settings.channels)) {
    const channel = f.channels.get(id);
    assert.equal(channel.parentId, result.categoryId);
    assert.equal(channel.name, setup.autoLogChannelNames[type]);
    assert.equal(channel.permissionsFor(everyone).has(PermissionFlagsBits.ViewChannel), false);
    assert.equal(channel.permissionsFor(f.bot).has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles]), true);
    assert.equal(channel.permissionsFor(f.actor).has(PermissionFlagsBits.ViewChannel), true);
    assert.equal(channel.permissionsFor(f.actor).has(PermissionFlagsBits.SendMessages), false);
  }
  await delivery.queueGuildLog(f.guild, "messageDelete", { title: "auto route" });
  await delivery.flushGuildLogs();
  assert.equal(f.sent[0].channelId, settings.channels.messageDelete);
});

test("automatic setup persists ownership across restart and never duplicates channels on retry", async () => {
  const f = setupFixture();
  const result = await setup.setupGuildLogs(f.guild, f.actor.id);
  const second = await setup.setupGuildLogs(f.guild, f.actor.id);
  assert.deepEqual(second, { categoryId: result.categoryId, created: 0, reused: 11 });
  assert.equal(f.creates.length, 12);
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
    `const {getGuildLogSetup}=await import('./src/utils/guildLogSetup.ts'); const s=await getGuildLogSetup('${f.guild.id}'); if(s.categoryId!=='${result.categoryId}' || Object.keys(s.channels).length!==11) process.exitCode=1; const {closeDatabase}=await import('./src/database/index.ts'); await closeDatabase();`
  ], { cwd: process.cwd(), env: process.env, encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);
});

test("automatic setup repairs deleted channels and categories without touching manual channels", async () => {
  const f = setupFixture();
  const first = await setup.setupGuildLogs(f.guild, f.actor.id);
  const state = await setup.getGuildLogSetup(f.guild.id);
  f.channels.delete(state.channels.voice);
  const partial = await setup.setupGuildLogs(f.guild, f.actor.id);
  assert.equal(partial.created, 1);
  assert.equal(partial.reused, 10);
  f.channels.delete(first.categoryId);
  for (const channel of f.channels.values()) if (channel.parentId === first.categoryId) channel.parentId = null;
  const recreated = await setup.setupGuildLogs(f.guild, f.actor.id);
  assert.notEqual(recreated.categoryId, first.categoryId);
  assert.equal(recreated.created, 0);
  assert.equal(recreated.reused, 11);
  assert.equal(f.moves.length, 11);
  assert.ok(f.moves.every((move) => move.lockPermissions === false));
  assert.equal(f.channels.first().parentId, "600000000000000000");
});

test("partial setup leaves routes intact and resumes from saved channels", async () => {
  const f = setupFixture();
  await configure(f, { channels: { voice: f.destination } });
  f.onCreate = async () => { if (f.creates.length === 5) throw new Error("simulated network failure"); };
  await assert.rejects(setup.setupGuildLogs(f.guild, f.actor.id), /network failure/);
  assert.equal(f.creates.length, 5);
  const state = await setup.getGuildLogSetup(f.guild.id);
  assert.equal(Object.keys(state.channels).length, 4);
  assert.deepEqual((await settingsApi.getGuildLogSettings(f.guild.id, true)).channels, { voice: f.destination });
  f.onCreate = async () => {};
  const result = await setup.setupGuildLogs(f.guild, f.actor.id);
  assert.equal(result.reused, 4);
  assert.equal(result.created, 7);
  assert.equal(f.creates.length, 12);
});

test("lost Discord create responses recover the category and channel using persisted markers", async () => {
  for (const lostAt of [1, 4]) {
    const f = setupFixture();
    f.afterCreate = async () => { if (f.creates.length === lostAt) throw new Error("response lost"); };
    await assert.rejects(setup.setupGuildLogs(f.guild, f.actor.id), /response lost/);
    f.afterCreate = async () => {};
    await setup.setupGuildLogs(f.guild, f.actor.id);
    assert.equal(f.creates.length, 12);
    assert.equal(f.channels.filter((channel) => channel.type === ChannelType.GuildCategory).size, 1);
  }
});

test("setup preflight refuses insufficient permissions and channel capacity without side effects", async () => {
  const noActor = setupFixture();
  noActor.actor.permissions.remove(PermissionFlagsBits.ManageChannels);
  await assert.rejects(setup.setupGuildLogs(noActor.guild, noActor.actor.id), /yetkileri gerekiyor/);
  assert.equal(noActor.creates.length, 0);
  const noBot = setupFixture();
  noBot.bot.permissions.remove(PermissionFlagsBits.AttachFiles);
  await assert.rejects(setup.setupGuildLogs(noBot.guild, noBot.actor.id), /Dosya Ekle/);
  assert.equal(noBot.creates.length, 0);
  const full = setupFixture(489);
  await assert.rejects(setup.setupGuildLogs(full.guild, full.actor.id), /12 boş kanal/);
  assert.equal(full.creates.length, 0);
  assert.equal(await setup.getGuildLogSetup(full.guild.id), null);
});

test("permission revocation during setup prevents activation and retry reuses prepared channels", async () => {
  const f = setupFixture();
  await assert.rejects(setup.setupGuildLogs(f.guild, f.actor.id, async ({ completed }) => {
    if (completed === 11) f.actor.permissions.remove(PermissionFlagsBits.ManageChannels);
  }), /yetkileri gerekiyor/);
  assert.equal((await settingsApi.getGuildLogSettings(f.guild.id, true)).enabled, false);
  f.actor.permissions.add(PermissionFlagsBits.ManageChannels);
  assert.equal((await setup.setupGuildLogs(f.guild, f.actor.id)).created, 0);
});

test("automatic setup panel requires confirmation, removes controls and blocks simultaneous runs", async () => {
  const f = setupFixture();
  await configure(f);
  const view = await openedPanel(f);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "setup")));
  assert.equal(f.creates.length, 0);
  assert.ok(componentId(view, "install"));
  const installId = componentId(view, "install");
  const outsider = interaction(f, view, installId, undefined, user("920000000000000000"));
  await panel.handleGuildLogComponent(outsider);
  assert.match(outsider.replies[0].embeds[0].data.description, /sana ait değil/);
  let release;
  const barrier = new Promise((resolve) => { release = resolve; });
  let started;
  const entered = new Promise((resolve) => { started = resolve; });
  f.onCreate = async () => { started(); await barrier; };
  const installing = panel.handleGuildLogComponent(interaction(f, view, installId));
  await entered;
  assert.deepEqual(view.payload.components, []);
  const duplicate = interaction(f, view, installId);
  await panel.handleGuildLogComponent(duplicate);
  assert.match(duplicate.replies[0].embeds[0].data.description, /güncelleniyor/);
  await assert.rejects(setup.setupGuildLogs(f.guild, f.actor.id), /zaten sürüyor/);
  release();
  await installing;
  assert.equal(f.creates.length, 12);
  assert.ok(fields(view.payload).some((field) => field.name === "Kurulum Tamamlandı"));
  assert.ok(componentId(view, "setup"));
});

test("channel-specific permission denial prevents setup from bypassing the actor's access", async () => {
  const f = setupFixture();
  await setup.setupGuildLogs(f.guild, f.actor.id);
  const state = await setup.getGuildLogSetup(f.guild.id);
  const voice = f.channels.get(state.channels.voice);
  voice.permissionOverwrites.cache.get(f.actor.id).deny.add(PermissionFlagsBits.ManageChannels);
  await assert.rejects(setup.setupGuildLogs(f.guild, f.actor.id), /Kanalları Yönet izni yok/);
  assert.equal(f.creates.length, 12);
  assert.equal(f.moves.length, 0);
  voice.permissionOverwrites.cache.get(f.actor.id).deny.remove(PermissionFlagsBits.ManageChannels);
  assert.equal((await setup.setupGuildLogs(f.guild, f.actor.id)).reused, 11);
});

test("a full managed category rejects returning a moved log channel without moving other channels", async () => {
  const f = setupFixture();
  const result = await setup.setupGuildLogs(f.guild, f.actor.id);
  const state = await setup.getGuildLogSetup(f.guild.id);
  f.channels.get(state.channels.voice).parentId = null;
  for (let i = 0; i < 40; i++) f.channels.set(`manual-${i}`, {
    id: `manual-${i}`, name: `manual-${i}`, type: ChannelType.GuildText, parentId: result.categoryId, rawPosition: i
  });
  await assert.rejects(setup.setupGuildLogs(f.guild, f.actor.id), /en fazla 50 kanal/);
  assert.equal(f.creates.length, 12);
  assert.equal(f.moves.length, 0);
});

test("failed setup can be retried from the same panel with fresh, unique controls", async () => {
  const f = setupFixture();
  await configure(f);
  const view = await openedPanel(f);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "setup")));
  const staleId = componentId(view, "install");
  f.onCreate = async () => { if (f.creates.length === 3) throw new Error("connection interrupted"); };
  await panel.handleGuildLogComponent(interaction(f, view, staleId));
  assert.match(view.payload.embeds[0].data.description, /Kurulum tamamlanmadı/);
  assert.equal(Object.keys((await settingsApi.getGuildLogSettings(f.guild.id, true)).channels).length, 0);
  f.onCreate = async () => {};
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "refresh")));
  const stale = interaction(f, view, staleId);
  await panel.handleGuildLogComponent(stale);
  assert.match(stale.replies[0].embeds[0].data.description, /eski/);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "install")));
  assert.equal(f.creates.length, 12);
  const ids = view.payload.components.flatMap((row) => row.toJSON().components).map((component) => component.custom_id);
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(view.payload.components.length <= 5);
  assert.ok(view.payload.embeds[0].length < 6000);
});

test("first automatic setup enables all routes and shows dedicated channels without a default channel", async () => {
  const f = setupFixture();
  const view = await openedPanel(f);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "setup")));
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "install")));
  assert.ok(fields(view.payload).some((field) => field.name === "Kurulum Tamamlandı"));
  assert.ok(fields(view.payload).some((field) => field.name === "Geçmiş Taraması"));
  assert.match(view.payload.embeds[0].data.description, /11 türe özel kanal/);
  assert.doesNotMatch(view.payload.embeds[0].data.description, /Kanal ayarlanmamış/);
  const state = await settingsApi.getGuildLogSettings(f.guild.id, true);
  assert.equal(state.channelId, null);
  assert.equal(state.enabled, true);
  assert.ok(Object.keys(setup.autoLogChannelNames).every((type) => settingsApi.logDestination(state, type)));
});

test("general log buttons are grouped by task with meaningful emojis and one primary action", async () => {
  for (const enabled of [false, true]) {
    const f = fixture();
    await configure(f, { enabled });
    const view = await openedPanel(f);
    const rows = view.payload.components.slice(1).map((row) => row.toJSON().components);
    const action = (component) => component.custom_id.startsWith("lexnay-protection:") ? "protection" : component.custom_id.split(":")[3];
    assert.deepEqual(rows.map((row) => row.map(action)), [
      ["setup", "pick", "toggle"], ["test", "scan", "refresh"], ["protection", "reset"]
    ]);
    const expectedEmojis = [
      emojiler.protection.system, emojiler.common.channel, enabled ? emojiler.common.active : emojiler.common.reject,
      emojiler.common.message, emojiler.common.time, emojiler.common.refresh, emojiler.protection.shield, emojiler.common.reject
    ];
    const buttons = rows.flat();
    assert.deepEqual(buttons.map((button) => button.emoji.id), expectedEmojis.map((emoji) => emoji.id));
    assert.equal(buttons.filter((button) => button.style === ButtonStyle.Primary).length, 1);
    assert.equal(rows[0][2].style, enabled ? ButtonStyle.Success : ButtonStyle.Secondary);
    assert.equal(rows[1][1].disabled, !enabled);
    assert.equal(rows[2][1].style, ButtonStyle.Danger);
    assert.equal(new Set(buttons.map((button) => button.custom_id)).size, buttons.length);
  }
});

test("per-type log buttons retain their actions and disabled state in the grouped layout", async () => {
  const f = fixture();
  await configure(f, { disabledEvents: ["voice"] });
  const view = await openedPanel(f);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "scope"), ["voice"]));
  const rows = view.payload.components.slice(1).map((row) => row.toJSON().components);
  assert.deepEqual(rows.map((row) => row.length), [2, 3, 2]);
  assert.equal(componentId(view, "setup"), undefined);
  assert.equal(rows[0][0].style, ButtonStyle.Primary);
  assert.equal(rows[0][1].emoji.id, emojiler.common.reject.id);
  assert.equal(rows[2][1].label, "Genel Kanalı Kullan");
  assert.equal(rows[2][1].disabled, true);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "toggle")));
  assert.equal(view.payload.components[1].toJSON().components[1].emoji.id, emojiler.common.active.id);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "test")));
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].channelId, f.destination);
});

test("channel pages respect 25 options, four menus and unique custom IDs", () => {
  for (const count of [0, 1, 25, 26, 75, 91, 100, 101, 200, 499]) {
    const f = fixture(count || 1);
    const channels = count ? [...f.channels.values()] : [];
    const seen = new Set();
    for (let page = 0; page < Math.max(1, Math.ceil(count / 100)); page++) {
      const rows = panel.buildChannelSelectRows(channels, { id: "test", revision: page, page }).map((row) => row.toJSON());
      assert.ok(rows.length <= 4);
      for (const row of rows) {
        const menu = row.components[0];
        assert.ok(menu.options.length >= 1 && menu.options.length <= 25);
        assert.ok(!seen.has(menu.custom_id));
        seen.add(menu.custom_id);
      }
      assert.equal(rows.flatMap((row) => row.components[0].options).length, Math.min(100, count - page * 100));
    }
  }
});

test("SQLite settings survive a new process and stay guild-scoped", async () => {
  const f = fixture();
  await configure(f, { disabledEvents: ["voice"], channels: { messageUpdate: [...f.channels.keys()][1] } });
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
    `const {getGuildLogSettings}=await import('./src/utils/guildLogSettings.ts'); const s=await getGuildLogSettings('${f.guild.id}'); if(!s.enabled || s.channelId!=='${f.destination}' || !s.disabledEvents.includes('voice')) process.exitCode=1; const {closeDatabase}=await import('./src/database/index.ts'); await closeDatabase();`
  ], { cwd: process.cwd(), env: process.env, encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);
  const other = await settingsApi.getGuildLogSettings("999999999999999999");
  assert.equal(other.enabled, false);
  assert.equal(other.channelId, null);
});

test("routing, category disable and master disable are enforced", async () => {
  const f = fixture();
  const second = [...f.channels.keys()][1];
  await configure(f, { disabledEvents: ["voice"], channels: { messageUpdate: second } });
  await delivery.queueGuildLog(f.guild, "messageDelete", { title: "deleted" });
  await delivery.queueGuildLog(f.guild, "messageUpdate", { title: "edited" });
  await delivery.queueGuildLog(f.guild, "voice", { title: "must not send" });
  await delivery.flushGuildLogs();
  assert.deepEqual(f.sent.map((payload) => payload.channelId), [f.destination, second]);
  assert.deepEqual(f.sent[0].allowedMentions, { parse: [], repliedUser: false });
  await configure(f, { enabled: false });
  await delivery.queueGuildLog(f.guild, "messageDelete", { title: "disabled" });
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 2);
});

test("missing permissions do not crash or fall back to another channel", async () => {
  const f = fixture();
  await configure(f);
  f.channels.first().permissions = false;
  await delivery.queueGuildLog(f.guild, "member", { title: "member" });
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 0);
  assert.ok(delivery.lastLogFailure(f.guild.id));
});

test("delete uses a persisted snapshot; unknown content is reported honestly", async () => {
  const f = fixture();
  await configure(f);
  const original = message(f, "700000000000000000", "test @everyone **text**");
  await events.rememberLogMessage(original);
  await events.logMessageDelete({ ...original, partial: true, author: null, content: null });
  await events.logMessageDelete(message(f, "700000000000000001", null, { partial: true, author: null }));
  await delivery.flushGuildLogs();
  assert.ok(fields(f.sent[0]).find((field) => field.name === "Mesaj İçeriği").value.includes("test @\u200beveryone"));
  assert.ok(fields(f.sent[1]).find((field) => field.name === "Mesaj İçeriği").value.includes("arşivde yok"));
  assert.ok(!fields(f.sent[0]).some((field) => field.name === "İşlem Bilgisi"));
});

test("edits contain before/after, ignore preview updates and refresh deletion snapshot", async () => {
  const f = fixture();
  await configure(f);
  const original = message(f, "700000000000000002", "before");
  const edited = { ...original, content: "after", editedTimestamp: Date.now() };
  await events.rememberLogMessage(original);
  await events.logMessageUpdate({ ...original, partial: true }, edited);
  await events.logMessageUpdate(edited, edited);
  await events.logMessageDelete({ ...edited, partial: true, content: null });
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 2);
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Önce").value, "before");
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Sonra").value, "after");
  assert.equal(fields(f.sent[1]).find((field) => field.name === "Mesaj İçeriği").value, "after");
});

test("bulk deletion produces one summary and transcript", async () => {
  const f = fixture();
  await configure(f);
  const items = [message(f, "700000000000000003", "one"), message(f, "700000000000000004", "two")];
  for (const item of items) await events.rememberLogMessage(item);
  await events.logMessageBulk(items, f.channels.first());
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 1);
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Silinen Mesaj").value, "2");
  assert.match(f.sent[0].files[0].attachment.toString(), /one[\s\S]*two/);
  assert.match(f.sent[0].files[0].attachment.toString(), new RegExp(`Kullanıcı: user-${f.actor.id} \\(${f.actor.id}\\)`));
});

test("voice join, move, mute and leave are distinct", async () => {
  const f = fixture();
  await configure(f);
  const base = { id: f.actor.id, guild: f.guild, member: f.actor, channelId: null, selfMute: false };
  const joined = { ...base, channelId: f.destination };
  const moved = { ...joined, channelId: [...f.channels.keys()][1] };
  await events.logVoiceChange(base, joined);
  await events.logVoiceChange(joined, moved);
  await events.logVoiceChange(moved, { ...moved, selfMute: true });
  await events.logVoiceChange(moved, base);
  await delivery.flushGuildLogs();
  const titles = f.sent.map((payload) => payload.embeds[0].toJSON().title);
  assert.ok(titles[0].includes("Katıldı"));
  assert.ok(titles[1].includes("Kanalı Değişti"));
  assert.ok(titles[2].includes("Durumu Değişti"));
  assert.ok(titles[3].includes("Ayrıldı"));
});

test("audit actor comes from the actual entry; duplicate entries do not log twice", async () => {
  const f = fixture();
  await configure(f);
  const entry = { id: "800000000000000000", action: AuditLogEvent.MemberKick, executorId: f.actor.id,
    executor: f.actor.user, targetId: "900000000000000000", reason: "test", createdTimestamp: Date.now() };
  await events.logAuditEntry(entry, f.guild);
  await events.logAuditEntry(entry, f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 1);
  assert.ok(fields(f.sent[0]).find((field) => field.name === "Yetkili").value.includes(f.actor.id));
});

test("long user text stays within Discord embed limits", () => {
  const f = fixture();
  const embed = delivery.buildGuildLogEmbed(f.guild, "messageUpdate", { title: "t".repeat(1000), description: "x".repeat(10000),
    fields: Array.from({ length: 30 }, () => ({ name: "n".repeat(1000), value: "v".repeat(10000) })), user: f.actor.user });
  const data = embed.toJSON();
  assert.ok(embed.length < 6000);
  assert.ok(data.fields.length <= 25);
  assert.ok(data.fields.every((field) => field.name.length <= 256 && field.value.length <= 1024));
});

async function openedPanel(f) {
  const panelMessage = { id: "910000000000000000", payload: null, async edit(payload) { this.payload = payload; return this; } };
  await panel.showGuildLogPanel({ guild: f.guild, author: f.actor.user, async reply(payload) { panelMessage.payload = payload; return panelMessage; } });
  return panelMessage;
}
function componentId(panelMessage, action) {
  return panelMessage.payload.components.flatMap((row) => row.toJSON().components).find((component) => component.custom_id?.split(":")[3] === action)?.custom_id;
}
function interaction(f, panelMessage, customId, values, who = f.actor.user) {
  const replies = [];
  return { guild: f.guild, guildId: f.guild.id, user: who, message: panelMessage, customId, values: values ?? [], replied: false, deferred: false, replies,
    isStringSelectMenu: () => values !== undefined,
    async reply(payload) { this.replied = true; replies.push(payload); },
    async update(payload) { this.replied = true; await panelMessage.edit(payload); },
    async editReply(payload) { return panelMessage.edit(payload); }
  };
}

test("panel blocks other users, stale clicks, revoked permissions and removed channels", async () => {
  const f = fixture(201);
  await configure(f);
  const view = await openedPanel(f);
  const pickId = componentId(view, "pick");
  const outsider = interaction(f, view, pickId, undefined, user("920000000000000000"));
  await panel.handleGuildLogComponent(outsider);
  assert.match(outsider.replies[0].embeds[0].data.description, /sana ait değil/);
  await panel.handleGuildLogComponent(interaction(f, view, pickId));
  assert.equal(view.payload.components.length, 5);
  const stale = interaction(f, view, pickId);
  await panel.handleGuildLogComponent(stale);
  assert.match(stale.replies[0].embeds[0].data.description, /eski/);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "next")));
  assert.equal(view.payload.components[0].toJSON().components[0].options[0].value, [...f.channels.keys()][100]);
  const chosen = view.payload.components[0].toJSON().components[0].options[0].value;
  f.channels.delete(chosen);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "channel"), [chosen]));
  assert.match(view.payload.embeds[0].data.description, /silinmiş/);
  assert.equal((await settingsApi.getGuildLogSettings(f.guild.id, true)).channelId, f.destination);
  f.actor.permissions = new PermissionsBitField();
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "refresh")));
  assert.match(view.payload.embeds[0].data.description, /yetkisi gerekiyor/);
});

test("panel saves a selected channel and updates the same message", async () => {
  const f = fixture();
  const view = await openedPanel(f);
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "pick")));
  await panel.handleGuildLogComponent(interaction(f, view, componentId(view, "channel"), [f.destination]));
  const saved = await settingsApi.getGuildLogSettings(f.guild.id, true);
  assert.equal(saved.channelId, f.destination);
  assert.equal(saved.enabled, true);
  assert.ok(componentId(view, "pick"));
  assert.ok(view.payload.embeds[0].data.description.includes(f.destination));
});

test("message author, avatar and content survive a process restart", async () => {
  const f = fixture();
  await configure(f);
  const original = message(f, "930000000000000000", "restart-test");
  await archive.rememberLogMessage(original);
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
    `const {getMessageSnapshot}=await import('./src/utils/guildLogArchive.ts'); const s=await getMessageSnapshot({id:'${original.id}',guildId:'${f.guild.id}',partial:true}); if(s?.content!=='restart-test' || s?.authorId!=='${f.actor.id}' || !s?.authorAvatar) process.exitCode=1; const {closeDatabase}=await import('./src/database/index.ts'); await closeDatabase();`
  ], { cwd: process.cwd(), env: process.env, encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);
  await events.logMessageDelete({ ...original, content: null, author: null, partial: true });
  await delivery.flushGuildLogs();
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Mesaj İçeriği").value, "restart-test");
  assert.equal(f.sent[0].embeds[0].data.footer.icon_url, f.actor.user.displayAvatarURL());
});

test("history scanning archives existing messages, respects access and preserves newer edits", async () => {
  const f = fixture();
  await configure(f);
  const old = message(f, "930000000000000001", "old");
  const neverSeen = message(f, "930000000000000002", "preexisting");
  await archive.rememberLogMessage({ ...old, content: "newer edit", editedTimestamp: Date.now() });
  f.channels.first().messages.fetch = async () => new Collection([[old.id, old], [neverSeen.id, neverSeen]]);
  [...f.channels.values()][1].permissions = false;
  const result = await archive.scanGuildLogHistory(f.guild);
  assert.equal(result.channels, 1);
  assert.equal(result.skipped, 1);
  assert.equal((await archive.getMessageSnapshot({ ...old, partial: true })).content, "newer edit");
  assert.equal((await archive.getMessageSnapshot({ ...neverSeen, partial: true })).content, "preexisting");
  await archive.forgetLogMessage(old);
  await archive.rememberLogMessage(old);
  assert.equal(await archive.getMessageSnapshot({ ...old, partial: true }), null);
});

test("archive lookup cannot read another guild's content", async () => {
  const f = fixture();
  await configure(f);
  const original = message(f, "930000000000000003", "private");
  await archive.rememberLogMessage(original);
  assert.equal(await archive.getMessageSnapshot({ ...original, guildId: "999999999999999999", partial: true }), null);
});

test("a foreign guild channel cannot receive a log even with corrupt settings", async () => {
  const f = fixture();
  await configure(f);
  f.channels.first().guild = fixture().guild;
  await delivery.queueGuildLog(f.guild, "messageDelete", { title: "private" });
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 0);
});

test("delete audit records name the executor without claiming a specific message ID", async () => {
  const f = fixture();
  await configure(f);
  await events.logAuditEntry({ id: "940000000000000000", action: AuditLogEvent.MessageDelete, executorId: f.actor.id,
    executor: f.actor.user, targetId: "950000000000000000", extra: { count: 2, channel: { id: f.destination } }, createdTimestamp: Date.now() }, f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 1);
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Mesaj Sayısı").value, "2");
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Silen Yetkili").value, `<@${f.actor.id}>`);
  assert.ok(!fields(f.sent[0]).some((field) => field.name === "Mesaj ID"));
});

test("delete audit includes the archived message owner and content when safely matched", async () => {
  const f = fixture();
  await configure(f);
  const original = message(f, "940000000000000001", "audit matched content");
  await archive.rememberLogMessage(original);
  await events.logMessageDelete({ ...original, partial: true, author: null, content: null });
  await events.logAuditEntry({ id: "940000000000000002", action: AuditLogEvent.MessageDelete, executorId: f.actor.id,
    executor: f.actor.user, targetId: f.actor.id, extra: { count: 1, channel: { id: f.destination } }, createdTimestamp: Date.now() }, f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 2);
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Mesaj Sahibi").value, `<@${f.actor.id}> • \`${f.actor.id}\``);
  assert.equal(fields(f.sent[1]).find((field) => field.name === "Mesaj Sahibi").value, `<@${f.actor.id}> • \`${f.actor.id}\``);
  assert.equal(fields(f.sent[1]).find((field) => field.name === "Mesaj ID").value, `\`${original.id}\``);
  assert.equal(fields(f.sent[1]).find((field) => field.name === "Mesaj İçeriği").value, "audit matched content");
  assert.match(f.sent[1].embeds[0].data.description, /içerik aşağıya eklendi/);
});

test("burst queue stays bounded, preserves order and reports overflow", async () => {
  const f = fixture();
  await configure(f);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const send = f.channels.first().send;
  f.channels.first().send = async (payload) => { await gate; return send(payload); };
  for (let i = 0; i < 205; i++) await delivery.queueGuildLog(f.guild, "voice", { title: `event-${i}` });
  release();
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 200);
  assert.ok(f.sent[199].embeds[0].data.title.endsWith("event-199"));
  assert.ok(f.sent.some((payload) => fields(payload)?.some((field) => field.name === "Yoğunluk Bildirimi" && field.value.startsWith("5 "))));
});

test("old archive rows expire and bot output does not enter the message archive", async () => {
  const f = fixture();
  await configure(f);
  const original = message(f, "960000000000000000", "expire");
  await archive.rememberLogMessage(original);
  const { db } = await import("../src/database/index.ts");
  const { guildLogMessages } = await import("../src/database/schema/guildLogs.ts");
  const { eq } = await import("drizzle-orm");
  await db.update(guildLogMessages).set({ recordedAt: Date.now() - 31 * 86400000 }).where(eq(guildLogMessages.messageId, original.id));
  await archive.pruneLogArchive(true);
  assert.equal(await archive.getMessageSnapshot({ ...original, partial: true }), null);
  const botMessage = message(f, "960000000000000001", "bot log", { author: f.bot.user });
  await archive.rememberLogMessage(botMessage);
  assert.equal(await archive.getMessageSnapshot({ ...botMessage, partial: true }), null);
});

test("rapid edits followed by deletion keep the correct before/after sequence", async () => {
  const f = fixture();
  await configure(f);
  const original = message(f, "970000000000000000", "original");
  await archive.rememberLogMessage(original);
  const partial = { ...original, partial: true, content: null };
  await Promise.all([
    events.logMessageUpdate(partial, { ...original, content: "first", editedTimestamp: Date.now() }),
    events.logMessageUpdate(partial, { ...original, content: "second", editedTimestamp: Date.now() + 1 }),
    events.logMessageDelete(partial)
  ]);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 3);
  assert.equal(fields(f.sent[1]).find((field) => field.name === "Önce").value, "first");
  assert.equal(fields(f.sent[2]).find((field) => field.name === "Mesaj İçeriği").value, "second");
});

function deletionAudit(f, id, count, createdTimestamp = Date.now()) {
  return { id, action: AuditLogEvent.MessageDelete, executorId: f.actor.id, executor: f.actor.user,
    targetId: "950000000000000000", extra: { count, channel: { id: f.destination } }, createdTimestamp };
}

test("an older audit entry's increased count is logged without replaying previous deletions", async () => {
  const f = fixture();
  await configure(f);
  const old = deletionAudit(f, "980000000000000000", 3, Date.now() - 3600000);
  await deleteAudit.logDeleteAuditEntry(old, f.guild, true);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 0);
  await events.logAuditEntry({ ...old, extra: { ...old.extra, count: 5 } }, f.guild);
  await events.logAuditEntry({ ...old, extra: { ...old.extra, count: 5 } }, f.guild);
  await events.logAuditEntry({ ...old, extra: { ...old.extra, count: 4 } }, f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 1);
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Mesaj Sayısı").value, "2");
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Kayıttaki Toplam").value, "5");
  assert.ok(f.sent[0].embeds[0].data.timestamp > new Date(old.createdTimestamp).toISOString());
});

test("REST recovers a missed audit event and shares deduplication with the gateway", async () => {
  const f = fixture();
  await configure(f);
  await deleteAudit.reconcileDeleteAudit(f.guild, true);
  const entry = deletionAudit(f, "980000000000000001", 1);
  f.guild.fetchAuditLogs = async ({ type }) => ({ entries: new Collection(type === entry.action ? [[entry.id, entry]] : []) });
  await deleteAudit.reconcileDeleteAudit(f.guild);
  await events.logAuditEntry(entry, f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 1);
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Silen Yetkili").value, `<@${f.actor.id}>`);
});

test("first REST read seeds historical records instead of attributing them to a new deletion", async () => {
  const f = fixture();
  await configure(f);
  const entry = deletionAudit(f, "980000000000000002", 10, Date.now() - 86400000);
  f.guild.fetchAuditLogs = async ({ type }) => ({ entries: new Collection(type === entry.action ? [[entry.id, entry]] : []) });
  await deleteAudit.reconcileDeleteAudit(f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 0);
  entry.extra.count = 11;
  await deleteAudit.reconcileDeleteAudit(f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 1);
  assert.equal(fields(f.sent[0]).find((field) => field.name === "Mesaj Sayısı").value, "1");
});

test("a missing audit permission is explained and prevents unsuccessful REST calls", async () => {
  const f = fixture();
  await configure(f);
  f.bot.permissions = new PermissionsBitField();
  let requests = 0;
  f.guild.fetchAuditLogs = async () => { requests++; return { entries: new Collection() }; };
  await deleteAudit.reconcileDeleteAudit(f.guild);
  assert.equal(requests, 0);
  assert.match(deleteAudit.deleteAuditInformation(f.guild), /Denetim Kaydını Gör izni gerekiyor/);
});

test("deletions without a Discord audit record do not produce a fabricated moderator", async () => {
  const f = fixture();
  await configure(f);
  await deleteAudit.reconcileDeleteAudit(f.guild, true);
  await events.logMessageDelete(message(f, "980000000000000003", "my message"));
  await deleteAudit.reconcileDeleteAudit(f.guild);
  await delivery.flushGuildLogs();
  assert.equal(f.sent.length, 1);
  assert.ok(!fields(f.sent[0]).some((field) => field.name === "Silen Yetkili"));
  assert.ok(!fields(f.sent[0]).some((field) => field.name === "İşlem Bilgisi"));
});

test("delete bursts share polling and the follow-up catches a delayed audit entry", async (t) => {
  await deleteAudit.stopDeleteAuditTracking();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => deleteAudit.stopDeleteAuditTracking());
  const f = fixture();
  await configure(f);
  let entry = null;
  let requests = 0;
  f.guild.fetchAuditLogs = async ({ type }) => {
    requests++;
    return { entries: new Collection(entry && type === entry.action ? [[entry.id, entry]] : []) };
  };
  for (let i = 0; i < 20; i++) await deleteAudit.requestDeleteAuditCheck(f.guild);
  assert.equal(requests, 0);
  t.mock.timers.tick(1500);
  await deleteAudit.reconcileDeleteAudit(f.guild);
  assert.equal(requests, 2);
  entry = deletionAudit(f, "980000000000000004", 1);
  t.mock.timers.tick(4000);
  await deleteAudit.reconcileDeleteAudit(f.guild);
  await delivery.flushGuildLogs();
  assert.equal(requests, 4);
  assert.equal(f.sent.length, 1);
});
