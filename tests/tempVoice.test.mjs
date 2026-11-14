import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType, Collection, MessageFlags, OverwriteType, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-tempvoice-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const store = await import("../src/utils/tempVoiceStore.ts");
const service = await import("../src/utils/tempVoiceService.ts");
const panel = await import("../src/utils/tempVoicePanel.ts");
const admin = await import("../src/utils/tempVoiceAdminPanel.ts");
const commands = await import("../src/utils/tempVoiceCommands.ts");
const stats = await import("../src/utils/statsService.ts");
const onboarding = await import("../src/utils/onboarding.ts");
const { resetCooldowns } = await import("../src/utils/cooldown.ts");
const { sqlite, closeDatabase } = await import("../src/database/index.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
const nextId = (base) => String(BigInt(base) + BigInt(++sequence));
const BOT = "900000000000000001";

function overwriteEntry(id, type, allow = 0n, deny = 0n) { return { id, type, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny) }; }

function makeWorld(options = {}) {
  const guild = { id: nextId("800000000000000000"), name: "Oda Test", ownerId: "810000000000000001", maximumBitrate: 96_000 };
  const botUser = { id: BOT, bot: true, username: "lexnay" };
  guild.client = { user: botUser };
  const bot = { id: BOT, user: botUser, guild, permissions: new PermissionsBitField(options.botPermissions ?? [P.ManageChannels, P.MoveMembers, P.ManageRoles, P.ViewChannel]) };
  const members = new Map([[BOT, bot]]);
  const channels = new Collection();
  guild.members = { me: bot, fetchMe: async () => bot, fetch: async (value) => { const id = typeof value === "string" ? value : value.user; const found = members.get(id); if (!found) throw Object.assign(new Error("Unknown Member"), { code: 10007 }); return found; } };

  const move = (member, channel) => {
    const previous = member.voice.channelId ? channels.get(member.voice.channelId) : null;
    previous?.members.delete(member.id);
    member.voice.channelId = channel ? channel.id : null;
    member.voice.channel = channel;
    channel?.members.set(member.id, member);
  };
  const makeMember = (id, perms = [], isBot = false) => {
    const member = { id, displayName: "Üye" + id.slice(-3), user: { id, bot: isBot, username: "user" + id.slice(-3) }, guild, permissions: new PermissionsBitField(perms), roles: { cache: new Collection() },
      voice: { channelId: null, channel: null } };
    member.voice.setChannel = async (channel) => { if (member.voice.failMove) throw new Error("not connected"); move(member, channel); };
    member.voice.disconnect = async () => { move(member, null); member.disconnects = (member.disconnects ?? 0) + 1; };
    members.set(id, member);
    return member;
  };
  const makeChannel = (opts) => {
    const channel = { id: nextId("820000000000000000"), type: opts.type, name: opts.name, userLimit: opts.userLimit ?? 0, bitrate: opts.bitrate ?? 64_000, guild, parentId: opts.parent ?? null, members: new Collection(), sent: [], deleted: false, edits: [] };
    channel.parent = opts.parent ? channels.get(opts.parent) ?? null : null;
    channel.permissionOverwrites = { cache: new Collection() };
    for (const entry of opts.permissionOverwrites ?? []) channel.permissionOverwrites.cache.set(entry.id, overwriteEntry(entry.id, entry.type, new PermissionsBitField(entry.allow ?? 0n).bitfield, new PermissionsBitField(entry.deny ?? 0n).bitfield));
    channel.permissionOverwrites.edit = async (id, perms) => {
      const entry = channel.permissionOverwrites.cache.get(id) ?? overwriteEntry(id, members.has(id) ? OverwriteType.Member : OverwriteType.Role);
      let allow = entry.allow.bitfield, deny = entry.deny.bitfield;
      for (const [name, value] of Object.entries(perms)) {
        const bit = P[name];
        allow &= ~bit; deny &= ~bit;
        if (value === true) allow |= bit; else if (value === false) deny |= bit;
      }
      if (!allow && !deny) channel.permissionOverwrites.cache.delete(id); else channel.permissionOverwrites.cache.set(id, overwriteEntry(id, entry.type, allow, deny));
    };
    channel.permissionOverwrites.delete = async (id) => { channel.permissionOverwrites.cache.delete(id); };
    channel.messages = { fetch: async (id) => ({ id, edit: async (payload) => { channel.panelEdits = (channel.panelEdits ?? 0) + 1; channel.lastPanel = payload; } }), delete: async (id) => { channel.removedMessages = [...(channel.removedMessages ?? []), id]; } };
    channel.send = async (payload) => { channel.sent.push(payload); return { id: nextId("830000000000000000") }; };
    channel.setName = async (name) => { channel.name = name; };
    channel.setUserLimit = async (value) => { channel.userLimit = value; };
    channel.setBitrate = async (value) => { channel.bitrate = value; };
    channel.edit = async (data) => { Object.assign(channel, { name: data.name ?? channel.name, userLimit: data.userLimit ?? channel.userLimit, bitrate: data.bitrate ?? channel.bitrate }); channel.edits.push(data); };
    channel.delete = async () => { channel.deleted = true; for (const member of [...channel.members.values()]) move(member, null); channels.delete(channel.id); };
    channel.toString = () => `<#${channel.id}>`;
    channels.set(channel.id, channel);
    return channel;
  };
  guild.channels = { cache: channels, fetch: async (id) => channels.get(id) ?? null, create: async (opts) => makeChannel(opts) };
  const category = makeChannel({ type: ChannelType.GuildCategory, name: "Odalar", permissionOverwrites: options.categoryOverwrites ?? [] });
  const hub = makeChannel({ type: ChannelType.GuildVoice, name: "Oda Oluştur", parent: category.id });
  hub.parent = category;
  const world = { guild, bot, category, hub, members, channels, makeMember, makeChannel, move };
  world.configure = (patch = {}) => store.saveTempVoiceSettings(guild.id, { enabled: true, hubChannelIds: [hub.id], categoryId: category.id, createCooldownSeconds: 0, ...patch });
  world.join = async (member, channel = hub) => {
    const oldState = { guild, channelId: member.voice.channelId, id: member.id, member };
    move(member, channel);
    await service.handleTempVoiceUpdate(oldState, { guild, channelId: channel?.id ?? null, channel, id: member.id, member });
  };
  world.leave = async (member) => {
    const oldState = { guild, channelId: member.voice.channelId, id: member.id, member };
    move(member, null);
    await service.handleTempVoiceUpdate(oldState, { guild, channelId: null, channel: null, id: member.id, member });
  };
  world.roomOf = (member) => store.roomOwnedBy(guild.id, member.id);
  world.channelOf = (room) => channels.get(room.channelId);
  onboarding.approveGuild(guild.id, "1");
  return world;
}
const text = (payload) => JSON.stringify(payload);

test("settings are validated, repaired and kept per server", () => {
  const g1 = nextId("800000000000000000"), g2 = nextId("800000000000000000");
  assert.equal(store.getTempVoiceSettings(g1).enabled, false);
  assert.equal(store.getTempVoiceSettings(g1).nameTemplate, "{kullanici} odası");
  const saved = store.saveTempVoiceSettings(g1, { enabled: true, defaultLimit: 4, nameTemplate: "  Oda {no}  " });
  assert.equal(saved.nameTemplate, "Oda {no}"); assert.equal(saved.revision, 1); assert.equal(store.getTempVoiceSettings(g2).defaultLimit, 0);
  for (const bad of [{ defaultLimit: 100 }, { maxRooms: 0 }, { createCooldownSeconds: 601 }, { transferSeconds: 2 }, { nameTemplate: "  " }, { nameTemplate: "x".repeat(61) }, { hubChannelIds: ["1", "2"] }, { managerRoleIds: ["abc"] }]) {
    assert.throws(() => store.saveTempVoiceSettings(g1, bad), store.TempVoiceInputError, JSON.stringify(bad));
  }
  assert.equal(store.getTempVoiceSettings(g1).defaultLimit, 4, "a rejected save changes nothing");
  const repaired = store.normalizeTempVoiceSettings({ maxRooms: "x", hubChannelIds: ["123456789012345678", "bad", "123456789012345678"], nameTemplate: 5 });
  assert.deepEqual([repaired.maxRooms, repaired.hubChannelIds, repaired.nameTemplate], [50, ["123456789012345678"], "{kullanici} odası"]);
});

test("room names are cleaned and templated", () => {
  assert.equal(service.sanitizeRoomName("  @everyone <@123>​  Sohbet\n"), "everyone 123 Sohbet");
  assert.equal(service.sanitizeRoomName("​\u0000"), "Özel Oda"); assert.equal(service.sanitizeRoomName("", ""), "");
  assert.equal(service.sanitizeRoomName("a".repeat(150)).length, 100);
  assert.equal(service.renderRoomName("{kullanici} odası #{no}", { displayName: "Ali" }, "Sunucu", 3), "Ali odası #3");
  assert.equal(service.renderRoomName("{sunucu}", { displayName: "@@" }, "Test Sunucu", 1), "Test Sunucu");
});

test("joining the hub creates the owner's room with the category's rules, a panel and a database record", async () => {
  const w = makeWorld({ categoryOverwrites: [{ id: "850000000000000001", type: OverwriteType.Role, deny: P.ViewChannel }] });
  w.configure({ defaultLimit: 4 });
  const ali = w.makeMember("860000000000000001");
  await w.join(ali);
  const room = w.roomOf(ali); assert.ok(room, "a room record exists");
  const channel = w.channelOf(room);
  assert.equal(channel.name, `${ali.displayName} odası`); assert.equal(channel.userLimit, 4); assert.equal(channel.parentId, w.category.id);
  assert.equal(ali.voice.channelId, channel.id, "the owner was moved in");
  assert.ok(channel.permissionOverwrites.cache.get("850000000000000001").deny.has(P.ViewChannel), "the private category stays private");
  assert.ok(channel.permissionOverwrites.cache.get(ali.id).allow.has(P.Connect));
  assert.ok(channel.permissionOverwrites.cache.get(BOT).allow.has(P.MoveMembers));
  assert.equal(channel.sent.length, 1); assert.match(text(channel.sent[0]), /Odayı Devral/); assert.equal(store.getRoom(channel.id).panelMessageId !== null, true);
  assert.equal(w.hub.members.size, 0);
});

test("a member who already owns a room is moved back instead of getting a second one", async () => {
  const w = makeWorld(); w.configure();
  const ali = w.makeMember("860000000000000002");
  await w.join(ali); const first = w.roomOf(ali);
  w.move(ali, null);
  await w.join(ali);
  assert.equal(store.listRooms(w.guild.id).length, 1); assert.equal(ali.voice.channelId, first.channelId);
});

test("creation is refused when the system is off, the guild is not approved, limits are hit or roles are missing", async () => {
  const off = makeWorld();
  const a = off.makeMember("860000000000000003"); await off.join(a);
  assert.equal(store.listRooms(off.guild.id).length, 0, "disabled system creates nothing");
  const unapproved = makeWorld(); unapproved.configure();
  sqlite.prepare("DELETE FROM guild_onboarding WHERE guild_id=?").run(unapproved.guild.id);
  const b = unapproved.makeMember("860000000000000004");
  const outcome = await service.createRoom(unapproved.guild, b, unapproved.hub);
  assert.equal(outcome.ok, false); assert.equal(store.listRooms(unapproved.guild.id).length, 0);

  const full = makeWorld(); full.configure({ maxRooms: 1 });
  const c = full.makeMember("860000000000000005"), d = full.makeMember("860000000000000006");
  await full.join(c); await full.join(d);
  assert.equal(store.listRooms(full.guild.id).length, 1, "the room limit holds"); assert.equal(d.voice.channelId, null, "the refused member is not left in the hub");

  const gated = makeWorld(); gated.configure({ creatorRoleIds: ["870000000000000001"] });
  const e = gated.makeMember("860000000000000007"); await gated.join(e);
  assert.equal(store.listRooms(gated.guild.id).length, 0);
  e.roles.cache.set("870000000000000001", {}); await gated.join(e);
  assert.equal(store.listRooms(gated.guild.id).length, 1);

  const weak = makeWorld({ botPermissions: [P.ViewChannel] }); weak.configure();
  const f = weak.makeMember("860000000000000008"); await weak.join(f);
  assert.equal(store.listRooms(weak.guild.id).length, 0, "missing bot permissions are reported, not crashed on");
});

test("a short creation cooldown stops rapid re-creation", async () => {
  resetCooldowns();
  const w = makeWorld(); w.configure({ createCooldownSeconds: 30 });
  const ali = w.makeMember("860000000000000009");
  await w.join(ali); await w.leave(ali);
  assert.equal(store.listRooms(w.guild.id).length, 0, "the empty room is removed");
  await w.join(ali);
  assert.equal(store.listRooms(w.guild.id).length, 0, "the second creation inside the cooldown is refused"); assert.equal(ali.voice.channelId, null);
});

test("owners control their room; strangers, protected members and bots are handled safely", async () => {
  resetCooldowns();
  const w = makeWorld(); w.configure({ managerRoleIds: ["870000000000000002"] });
  const ali = w.makeMember("860000000000000010"), veli = w.makeMember("860000000000000011"), mod = w.makeMember("860000000000000012", [P.ManageChannels]), admin = w.makeMember("860000000000000013", [P.Administrator]);
  await w.join(ali); const room = w.roomOf(ali), channel = w.channelOf(room);
  w.move(veli, channel); w.move(admin, channel);
  const act = (who, action) => service.performRoomAction(w.guild, store.getRoom(room.channelId), who.id, action);

  assert.equal((await act(veli, { type: "lock" })).ok, false, "a stranger cannot lock");
  assert.equal((await act(ali, { type: "lock" })).ok, true); assert.ok(channel.permissionOverwrites.cache.get(w.guild.id).deny.has(P.Connect));
  assert.equal(service.describeRoom(w.guild, room, channel).locked, true);
  await act(ali, { type: "unlock" }); assert.equal(channel.permissionOverwrites.cache.has(w.guild.id), false, "unlock returns to inherited rules");
  await act(ali, { type: "hide" }); assert.ok(channel.permissionOverwrites.cache.get(w.guild.id).deny.has(P.ViewChannel));
  await act(ali, { type: "show" });
  assert.equal((await act(ali, { type: "limit", value: 100 })).ok, false); assert.equal((await act(ali, { type: "limit", value: 3 })).ok, true); assert.equal(channel.userLimit, 3);
  assert.equal((await act(ali, { type: "bitrate", value: 500 })).ok, false); assert.equal((await act(ali, { type: "bitrate", value: 96 })).ok, true); assert.equal(channel.bitrate, 96_000);
  assert.equal((await act(ali, { type: "rename", name: "  @Sohbet​  " })).ok, true); assert.equal(channel.name, "Sohbet");
  assert.equal((await act(ali, { type: "rename", name: "Yeni" })).ok, false, "renaming is rate limited");

  assert.equal((await act(ali, { type: "permit", userId: veli.id })).ok, true); assert.ok(channel.permissionOverwrites.cache.get(veli.id).allow.has(P.Connect));
  assert.equal((await act(ali, { type: "ban", userId: veli.id })).ok, true);
  assert.ok(channel.permissionOverwrites.cache.get(veli.id).deny.has(P.Connect)); assert.equal(veli.voice.channelId, null, "a banned member inside is disconnected");
  assert.equal((await act(ali, { type: "unban", userId: veli.id })).ok, true); assert.equal(channel.permissionOverwrites.cache.has(veli.id), false);
  assert.equal((await act(ali, { type: "ban", userId: admin.id })).ok, false, "administrators cannot be banned by an owner");
  assert.equal((await act(ali, { type: "ban", userId: ali.id })).ok, false); assert.equal((await act(ali, { type: "kick", userId: BOT })).ok, false);
  assert.equal((await act(ali, { type: "kick", userId: veli.id })).ok, false, "kicking someone who is not inside is refused");
  assert.equal((await act(mod, { type: "kick", userId: admin.id })).ok, true, "a member with Manage Channels manages any room"); assert.equal(admin.voice.channelId, null);
  const role = w.makeMember("860000000000000014"); role.roles.cache.set("870000000000000002", {});
  assert.equal((await act(role, { type: "lock" })).ok, true, "a configured manager role works");
});

test("ownership moves by transfer, claim and automatic hand-over, and empty rooms disappear", async () => {
  resetCooldowns();
  const w = makeWorld(); w.configure({ transferSeconds: 30 });
  const ali = w.makeMember("860000000000000020"), veli = w.makeMember("860000000000000021");
  await w.join(ali); const room = w.roomOf(ali), channel = w.channelOf(room);
  w.move(veli, channel);
  const act = (who, action) => service.performRoomAction(w.guild, store.getRoom(room.channelId), who.id, action);
  assert.equal((await act(veli, { type: "claim" })).ok, false, "the owner is still inside");
  assert.equal((await act(ali, { type: "transfer", userId: veli.id })).ok, true); assert.equal(store.getRoom(room.channelId).ownerId, veli.id);
  assert.ok(channel.permissionOverwrites.cache.get(veli.id).allow.has(P.Connect)); assert.equal(channel.permissionOverwrites.cache.has(ali.id), false);
  assert.equal((await act(ali, { type: "lock" })).ok, false, "the former owner lost control");

  const t0 = Date.now();
  await w.leave(veli);
  assert.ok(store.getRoom(room.channelId).ownerLeftAt, "the absence of the owner is recorded");
  assert.equal(await service.sweepTempVoice({ guilds: { cache: new Collection([[w.guild.id, w.guild]]) } }, t0 + 5_000), 0, "too early to hand over");
  assert.equal(await service.sweepTempVoice({ guilds: { cache: new Collection([[w.guild.id, w.guild]]) } }, t0 + 60_000), 1);
  assert.equal(store.getRoom(room.channelId).ownerId, ali.id, "the remaining member became owner");
  await w.leave(ali);
  assert.equal(store.getRoom(room.channelId), null); assert.equal(channel.deleted, true);
});

test("an owner who returns in time keeps the room", async () => {
  const w = makeWorld(); w.configure();
  const ali = w.makeMember("860000000000000022"), veli = w.makeMember("860000000000000023");
  await w.join(ali); const room = w.roomOf(ali), channel = w.channelOf(room);
  w.move(veli, channel); await w.leave(ali);
  assert.ok(store.getRoom(room.channelId).ownerLeftAt);
  await w.join(ali, channel);
  assert.equal(store.getRoom(room.channelId).ownerLeftAt, null); assert.equal(store.getRoom(room.channelId).ownerId, ali.id);
});

test("the sweep forgets deleted channels and removes empty rooms; a manual delete clears hubs from the settings", async () => {
  const w = makeWorld(); w.configure();
  const a = w.makeMember("860000000000000024"), b = w.makeMember("860000000000000025");
  await w.join(a); await w.join(b);
  const [ra, rb] = [w.roomOf(a), w.roomOf(b)];
  w.channels.delete(ra.channelId);
  w.move(b, null); w.channelOf(rb).members.clear();
  const client = { guilds: { cache: new Collection([[w.guild.id, w.guild]]) } };
  await service.sweepTempVoice(client);
  assert.equal(store.listRooms(w.guild.id).length, 1, "a brand-new empty room survives the first sweep while its owner's voice state may still be on the way");
  await service.sweepTempVoice(client, Date.now() + 60_000);
  assert.equal(store.listRooms(w.guild.id).length, 0);
  service.forgetDeletedChannel(w.guild.id, w.hub.id);
  const settings = store.getTempVoiceSettings(w.guild.id);
  assert.deepEqual([settings.hubChannelIds, settings.enabled], [[], false], "without a hub the system switches itself off");
});

test("an owner's choices are remembered for the next room", async () => {
  resetCooldowns();
  const w = makeWorld(); w.configure();
  const ali = w.makeMember("860000000000000026"), veli = w.makeMember("860000000000000027"), ayse = w.makeMember("860000000000000028");
  await w.join(ali); let room = w.roomOf(ali), channel = w.channelOf(room);
  const act = (action) => service.performRoomAction(w.guild, store.getRoom(room.channelId), ali.id, action);
  await act({ type: "rename", name: "Benim Köşem" }); await act({ type: "limit", value: 6 }); await act({ type: "lock" }); await act({ type: "hide" });
  await act({ type: "permit", userId: veli.id }); await act({ type: "ban", userId: ayse.id });
  await w.leave(ali);
  await w.join(ali); room = w.roomOf(ali); channel = w.channelOf(room);
  assert.equal(channel.name, "Benim Köşem"); assert.equal(channel.userLimit, 6);
  assert.ok(channel.permissionOverwrites.cache.get(w.guild.id).deny.has(P.Connect)); assert.ok(channel.permissionOverwrites.cache.get(w.guild.id).deny.has(P.ViewChannel));
  assert.ok(channel.permissionOverwrites.cache.get(veli.id).allow.has(P.Connect)); assert.ok(channel.permissionOverwrites.cache.get(ayse.id).deny.has(P.Connect));
  // Resetting wipes the room and the remembered settings.
  await service.performRoomAction(w.guild, store.getRoom(room.channelId), ali.id, { type: "reset" });
  assert.equal(channel.name, `${ali.displayName} odası`); assert.equal(channel.permissionOverwrites.cache.has(veli.id), false); assert.deepEqual(store.getPrefs(w.guild.id, ali.id), {});
  const off = makeWorld(); off.configure({ rememberPrefs: false });
  const b = off.makeMember("860000000000000029"); await off.join(b);
  await service.performRoomAction(off.guild, off.roomOf(b), b.id, { type: "limit", value: 2 });
  assert.deepEqual(store.getPrefs(off.guild.id, b.id), {}, "nothing is stored when remembering is off");
});

test("voice time in any room is counted under one statistics entry", async () => {
  const w = makeWorld(); w.configure();
  const ali = w.makeMember("860000000000000030"); await w.join(ali);
  const channel = w.channelOf(w.roomOf(ali));
  const fake = { id: w.guild.id, afkChannelId: null, voiceStates: { cache: new Map([[ali.id, { id: ali.id, channelId: channel.id, member: { user: { bot: false } } }]]) }, members: { fetch: async () => null } };
  const now = Date.now();
  await stats.reconcileStatsVoice(fake, true, now);
  assert.equal(sqlite.prepare("SELECT channel_id FROM stats_voice_sessions WHERE guild_id=?").get(w.guild.id).channel_id, store.TEMPVOICE_BUCKET);
  await stats.reconcileStatsVoice(fake, false, now + 60_000);
  assert.equal(stats.getUserStats(w.guild.id, ali.id, now + 60_000).topVoiceChannel.id, store.TEMPVOICE_BUCKET);
});

function componentInteraction(w, user, customId, extra = {}) {
  const i = { guild: w.guild, guildId: w.guild.id, user: { id: user.id }, customId, replies: [], followUps: [], updates: [], edits: [], replied: false, deferred: false,
    message: { flags: new PermissionsBitField(0n), id: "m1" },
    isMessageComponent: () => !extra.modal, isModalSubmit: () => Boolean(extra.modal), isButton: () => !extra.select && !extra.modal && !extra.pickUser, isStringSelectMenu: () => Boolean(extra.select), isUserSelectMenu: () => Boolean(extra.pickUser), isFromMessage: () => true,
    reply: async function (payload) { this.replied = true; this.replies.push(payload); }, followUp: async function (payload) { this.followUps.push(payload); },
    update: async function (payload) { this.updates.push(payload); }, deferUpdate: async function () { this.deferred = true; }, editReply: async function (payload) { this.edits.push(payload); },
    showModal: async function (modal) { this.modal = modal; }, ...extra };
  i.message.flags = { has: () => false };
  return i;
}
const roomPanelButton = (channel) => (action) => `lexnay-tv:${channel.id}:${action}`;

test("the room panel serves the owner, refuses strangers and walks through forms and confirmations", async () => {
  resetCooldowns();
  const w = makeWorld(); w.configure();
  const ali = w.makeMember("860000000000000040"), veli = w.makeMember("860000000000000041");
  await w.join(ali); const room = w.roomOf(ali), channel = w.channelOf(room); w.move(veli, channel);
  const id = roomPanelButton(channel);
  const stranger = componentInteraction(w, veli, id("lock")); await panel.handleTempVoiceComponent(stranger, {});
  assert.match(text(stranger.replies[0]), /yalnızca oda sahibi/); assert.equal(channel.permissionOverwrites.cache.has(w.guild.id), false);

  const lock = componentInteraction(w, ali, id("lock")); await panel.handleTempVoiceComponent(lock, {});
  assert.ok(channel.permissionOverwrites.cache.get(w.guild.id).deny.has(P.Connect)); assert.match(text(lock.edits[0]), /Kilidi Aç/, "the panel is repainted with the new state");
  const unlock = componentInteraction(w, ali, id("lock")); await panel.handleTempVoiceComponent(unlock, {});
  assert.equal(channel.permissionOverwrites.cache.has(w.guild.id), false);

  const rename = componentInteraction(w, ali, id("rename")); await panel.handleTempVoiceComponent(rename, {});
  assert.equal(rename.modal.title, "Oda Adı"); assert.ok(rename.modal.components.every((r) => r.components[0].label.length <= 45));
  const submit = componentInteraction(w, ali, id("rename-submit"), { modal: true, fields: { getTextInputValue: () => "Yeni Ad" } }); await panel.handleTempVoiceComponent(submit, {});
  assert.equal(channel.name, "Yeni Ad"); assert.equal(submit.updates.length, 1);
  const badLimit = componentInteraction(w, ali, id("limit-submit"), { modal: true, fields: { getTextInputValue: () => "abc" } }); await panel.handleTempVoiceComponent(badLimit, {});
  assert.match(text(badLimit.replies[0]), /0–99/);
  const limit = componentInteraction(w, ali, id("limit-submit"), { modal: true, fields: { getTextInputValue: () => "7" } }); await panel.handleTempVoiceComponent(limit, {});
  assert.equal(channel.userLimit, 7);

  const pick = componentInteraction(w, ali, id("kick")); await panel.handleTempVoiceComponent(pick, {});
  assert.match(text(pick.replies[0]), /Üye seç/); assert.match(text(pick.replies[0]), /lexnay-tv:.*:pick-kick/);
  const chosen = componentInteraction(w, ali, id("pick-kick"), { pickUser: true, values: [veli.id] }); await panel.handleTempVoiceComponent(chosen, {});
  assert.equal(veli.voice.channelId, null); assert.match(text(chosen.updates[0]), /odadan çıkarıldı/);

  const bitrate = componentInteraction(w, ali, id("bitrate"), { select: true, values: ["64"] }); await panel.handleTempVoiceComponent(bitrate, {});
  assert.equal(channel.bitrate, 64_000);
  const info = componentInteraction(w, veli, id("info")); await panel.handleTempVoiceComponent(info, {}); assert.match(text(info.replies[0]), /Sahip/);
  const ask = componentInteraction(w, ali, id("delete")); await panel.handleTempVoiceComponent(ask, {});
  assert.match(text(ask.replies[0]), /Emin misin/); assert.equal(channel.deleted, false, "deleting needs a confirmation");
  const yes = componentInteraction(w, ali, id("delete-yes")); await panel.handleTempVoiceComponent(yes, {});
  assert.equal(channel.deleted, true); assert.equal(store.getRoom(channel.id), null);
  const gone = componentInteraction(w, ali, id("lock")); await panel.handleTempVoiceComponent(gone, {});
  assert.match(text(gone.replies[0]), /artık yok/);
  assert.equal(panel.isTempVoiceComponent("lexnay-tv:1:x"), true); assert.equal(panel.isTempVoiceComponent("lexnay-tva:x"), false);
});

function adminInteraction(w, user, customId, extra = {}) {
  const i = { guild: w.guild, guildId: w.guild.id, user: { id: user.id }, customId, replies: [], followUps: [], updates: [], edits: [], replied: false, deferred: false,
    isMessageComponent: () => !extra.modal, isModalSubmit: () => Boolean(extra.modal), isButton: () => !extra.channels && !extra.roles && !extra.modal, isChannelSelectMenu: () => Boolean(extra.channels), isRoleSelectMenu: () => Boolean(extra.roles), isFromMessage: () => true,
    reply: async function (payload) { this.replied = true; this.replies.push(payload); }, followUp: async function (payload) { this.followUps.push(payload); }, update: async function (payload) { this.updates.push(payload); },
    deferUpdate: async function () { this.deferred = true; }, editReply: async function (payload) { this.edits.push(payload); }, showModal: async function (modal) { this.modal = modal; }, ...extra };
  return i;
}

test("the setup panel needs permission, validates input and can set everything up automatically", async () => {
  const w = makeWorld();
  const boss = w.makeMember("860000000000000050", [P.ManageGuild]), nobody = w.makeMember("860000000000000051");
  const replies = []; await admin.showTempVoiceAdminPanel({ guild: w.guild, author: nobody.user, reply: async (p) => replies.push(p) });
  assert.match(text(replies[0]), /Sunucuyu Yönet/);
  await admin.showTempVoiceAdminPanel({ guild: w.guild, author: boss.user, reply: async (p) => replies.push(p) });
  assert.match(text(replies[1]), /Özel Oda Sistemi/); assert.match(text(replies[1]), /Seçilmedi/);

  const denied = adminInteraction(w, nobody, "lexnay-tva:toggle"); await admin.handleTempVoiceAdminComponent(denied, {});
  assert.match(text(denied.replies[0]), /Sunucuyu Yönet/);
  const early = adminInteraction(w, boss, "lexnay-tva:toggle"); await admin.handleTempVoiceAdminComponent(early, {});
  assert.match(text(early.replies[0]), /oluşturma kanalı/); assert.equal(store.getTempVoiceSettings(w.guild.id).enabled, false);

  const before = w.channels.size;
  const setup = adminInteraction(w, boss, "lexnay-tva:setup"); await admin.handleTempVoiceAdminComponent(setup, {});
  assert.equal(w.channels.size, before + 2, "a category and a hub channel were created");
  const created = store.getTempVoiceSettings(w.guild.id);
  assert.equal(created.enabled, true); assert.equal(created.hubChannelIds.length, 1); assert.ok(created.categoryId);
  assert.match(text(setup.edits[0]), /Özel Oda Sistemi/); assert.match(text(setup.followUps[0]), /Kurulum tamamlandı/);

  const form = adminInteraction(w, boss, "lexnay-tva:settings"); await admin.handleTempVoiceAdminComponent(form, {});
  assert.equal(form.modal.components.length, 5); assert.ok(form.modal.components.every((r) => r.components[0].label.length <= 45));
  const values = { nameTemplate: "{kullanici} Odası", defaultLimit: "5", maxRooms: "20", createCooldownSeconds: "15", transferSeconds: "45" };
  const submit = (override = {}) => adminInteraction(w, boss, "lexnay-tva:settings-submit", { modal: true, fields: { getTextInputValue: (k) => ({ ...values, ...override })[k] } });
  const bad = submit({ defaultLimit: "abc" }); await admin.handleTempVoiceAdminComponent(bad, {}); assert.match(text(bad.replies[0]), /tam sayı/);
  const tooBig = submit({ maxRooms: "999" }); await admin.handleTempVoiceAdminComponent(tooBig, {}); assert.match(text(tooBig.replies[0]), /1–200/);
  const good = submit(); await admin.handleTempVoiceAdminComponent(good, {});
  assert.deepEqual([store.getTempVoiceSettings(w.guild.id).defaultLimit, store.getTempVoiceSettings(w.guild.id).maxRooms, store.getTempVoiceSettings(w.guild.id).transferSeconds], [5, 20, 45]);

  const voice = w.makeChannel({ type: ChannelType.GuildVoice, name: "Başka" }), cat = w.makeChannel({ type: ChannelType.GuildCategory, name: "Kategori" }), text1 = w.makeChannel({ type: ChannelType.GuildText, name: "yazı" });
  const pickHubs = adminInteraction(w, boss, "lexnay-tva:hubs", { channels: true, values: [voice.id] }); await admin.handleTempVoiceAdminComponent(pickHubs, {});
  assert.deepEqual(store.getTempVoiceSettings(w.guild.id).hubChannelIds, [voice.id]);
  const wrongHub = adminInteraction(w, boss, "lexnay-tva:hubs", { channels: true, values: [text1.id] }); await admin.handleTempVoiceAdminComponent(wrongHub, {});
  assert.match(text(wrongHub.replies[0]), /ses kanalları/);
  const pickCategory = adminInteraction(w, boss, "lexnay-tva:category", { channels: true, values: [cat.id] }); await admin.handleTempVoiceAdminComponent(pickCategory, {});
  assert.equal(store.getTempVoiceSettings(w.guild.id).categoryId, cat.id);
  const roles = adminInteraction(w, boss, "lexnay-tva:managers", { roles: true, values: ["870000000000000010"] }); await admin.handleTempVoiceAdminComponent(roles, {});
  assert.deepEqual(store.getTempVoiceSettings(w.guild.id).managerRoleIds, ["870000000000000010"]);
  const everyone = adminInteraction(w, boss, "lexnay-tva:creators", { roles: true, values: [w.guild.id] }); await admin.handleTempVoiceAdminComponent(everyone, {});
  assert.match(text(everyone.replies[0]), /@everyone/);
  await admin.handleTempVoiceAdminComponent(adminInteraction(w, boss, "lexnay-tva:view-hubs"), {});
  await admin.handleTempVoiceAdminComponent(adminInteraction(w, boss, "lexnay-tva:prefs-toggle"), {});
  assert.equal(store.getTempVoiceSettings(w.guild.id).rememberPrefs, false);
  assert.equal(admin.isTempVoiceAdminComponent("lexnay-tva:x"), true);
});

test("room commands parse aliases and arguments and run the same actions as the panel", async () => {
  resetCooldowns();
  assert.deepEqual(commands.parseRoomCommand(["kilitle"]), { sub: "kilitle", input: { text: "" } });
  assert.equal(commands.parseRoomCommand(["LOCK"]).sub, "kilitle"); assert.equal(commands.parseRoomCommand(["nope"]).sub, null);
  assert.equal(commands.parseRoomCommand(["limit", "5"]).input.number, 5);
  assert.equal(commands.parseRoomCommand(["engelle", "<@123456789012345678>"]).input.userId, "123456789012345678");
  assert.equal(commands.parseRoomCommand(["isim", "Çok", "Güzel", "Oda"]).input.text, "Çok Güzel Oda");

  const w = makeWorld(); w.configure();
  const ali = w.makeMember("860000000000000060"), veli = w.makeMember("860000000000000061");
  const say = async (who, sub, input = {}) => { const out = []; await commands.runRoomCommand({ guild: w.guild, author: who.user, reply: async (p) => out.push(p) }, sub, input); return text(out[0]); };
  assert.match(await say(ali, "limit", { number: 5 }), /Henüz bir odan yok/, "no room yet: the player is pointed to the hub");
  assert.match(await say(ali, null), /Oda komutları/);
  await w.join(ali); const channel = w.channelOf(w.roomOf(ali));
  assert.match(await say(ali, "limit", { number: 5 }), /limiti \*\*5\*\*/); assert.equal(channel.userLimit, 5);
  assert.match(await say(ali, "limit", {}), /Bir sayı yaz/); assert.match(await say(ali, "izin", {}), /üye etiketle/);
  assert.match(await say(ali, "kilitle"), /kilitlendi/); assert.match(await say(ali, "ac"), /kilidi açıldı/);
  assert.match(await say(ali, "isim", { text: "Merhaba" }), /Merhaba/); assert.equal(channel.name, "Merhaba");
  assert.match(await say(ali, "bilgi"), /Sahip/);
  assert.match(await say(ali, "panel"), /gönderildi/); assert.equal(channel.sent.length, 2, "a new panel was posted");
  assert.ok(channel.removedMessages.length >= 1, "and the old one removed");
  w.move(veli, channel);
  assert.match(await say(veli, "kilitle"), /yalnızca oda sahibi/);
  assert.match(await say(ali, "devret", { userId: veli.id }), /devredildi/); assert.equal(store.getRoom(channel.id).ownerId, veli.id);
  assert.match(await say(ali, "sil"), /yalnızca oda sahibi|artık/i, "the former owner cannot delete: they are not in a room of their own");
});

test("a hub's own permission rules are not copied into rooms, and a failed move cleans up the room", async () => {
  const w = makeWorld(); w.configure({ categoryId: null });
  w.hub.permissionOverwrites.cache.set(w.guild.id, overwriteEntry(w.guild.id, OverwriteType.Role, 0n, P.Speak));
  const ali = w.makeMember("860000000000000070");
  await w.join(ali);
  const channel = w.channelOf(w.roomOf(ali));
  assert.equal(channel.permissionOverwrites.cache.get(w.guild.id)?.deny.has(P.Speak) ?? false, false, "members can speak in their room");
  const veli = w.makeMember("860000000000000071"); veli.voice.failMove = true;
  const before = store.listRooms(w.guild.id).length, channelsBefore = w.channels.size;
  const outcome = await service.createRoom(w.guild, veli, w.hub);
  assert.equal(outcome.ok, false); assert.equal(store.listRooms(w.guild.id).length, before, "no orphan record");
  assert.equal(w.channels.size, channelsBefore, "and the created channel was removed again");
});

test("every invite link asks for the listed permissions and never for Administrator", async () => {
  const { inviteUrl, recommendedPermissions } = await import("../src/utils/invite.ts");
  assert.equal(new URL(inviteUrl()).searchParams.get("permissions"), String(recommendedPermissions.bitfield));
  const { readFileSync, readdirSync } = await import("node:fs");
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const offenders = walk(fileURLToPath(new URL("../src", import.meta.url))).filter((file) => file.endsWith(".ts") && /permissions=8(?!\d)/.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders, [], "no source file hardcodes an Administrator invite");
});

test("room names go through the profanity filter at creation, rename and reset", async () => {
  resetCooldowns();
  const prof = await import("../src/utils/profanity.ts");
  const w = makeWorld(); w.configure();
  prof.saveProfanitySettings(w.guild.id, { enabled: true });
  const ali = w.makeMember("860000000000000080"); ali.displayName = "siktir";
  await w.join(ali); const room = w.roomOf(ali), channel = w.channelOf(room);
  assert.match(channel.name, /^Özel Oda \d+$/, "a profane nickname never becomes a channel name");
  const act = (action) => service.performRoomAction(w.guild, store.getRoom(room.channelId), ali.id, action);
  const refused = await act({ type: "rename", name: "orospu çocukları" });
  assert.equal(refused.ok, false); assert.match(refused.message, /uygunsuz/); assert.notEqual(channel.name, "orospu çocukları");
  assert.equal((await act({ type: "rename", name: "Temiz Oda" })).ok, true, "a refused name does not use up the rename cooldown");
  store.savePrefs(w.guild.id, ali.id, { name: "s1kt1r" });
  await w.leave(ali); await w.join(ali);
  const again = w.channelOf(w.roomOf(ali));
  assert.notEqual(again.name, "s1kt1r", "a remembered profane name is ignored"); assert.match(again.name, /^Özel Oda \d+$/);
  store.savePrefs(w.guild.id, ali.id, {});
  ali.displayName = "Ali";
  await service.performRoomAction(w.guild, w.roomOf(ali), ali.id, { type: "reset" });
  assert.equal(again.name, "Ali odası", "a clean template is used on reset");
  prof.saveProfanitySettings(w.guild.id, { filterRoomNames: false });
  const free = w.makeMember("860000000000000081");
  await w.join(free); const open = w.channelOf(w.roomOf(free));
  assert.equal((await service.performRoomAction(w.guild, store.getRoom(open.id), free.id, { type: "rename", name: "orospu" })).ok, true, "with the room-name filter off, only messages are filtered");
  const off = makeWorld(); off.configure();
  const b = off.makeMember("860000000000000082"); await off.join(b);
  assert.equal((await service.performRoomAction(off.guild, off.roomOf(b), b.id, { type: "rename", name: "orospu" })).ok, true, "and nothing is filtered while the filter is off");
});
