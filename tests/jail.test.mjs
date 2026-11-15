import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { AuditLogEvent, Collection, PermissionsBitField, PermissionFlagsBits as P, ChannelType } from "discord.js";
import { eq, and } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-jail-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const api = await import("../src/utils/jailService.ts");
const panel = await import("../src/utils/jailPanel.ts");
const perms = await import("../src/utils/jailPermissions.ts");
const reset = await import("../src/utils/jailReset.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { jailEntries, jailQuarantines, moderationCases } = await import("../src/database/schema/index.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
let sequence = 800000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = { id: id(), name: "Jail Test", iconURL: () => picture };
  const calls = [];
  const roles = new Collection();
  function role(name, position, bits = 0n, managed = false, roleId = id()) {
    const value = { id: roleId, guild, name, position, managed, permissions: new PermissionsBitField(bits),
      comparePositionTo(other) { return this.position - other.position; },
      async delete() { calls.push({ roleDelete: this.id }); roles.delete(this.id); for (const channel of channels.values()) channel.permissionOverwrites.cache.delete(this.id); },
      async setPosition(pos) { this.position = pos; return this; } };
    roles.set(roleId, value); return value;
  }
  const everyone = role("everyone", 0, P.ViewChannel | P.SendMessages | P.Connect | P.ReadMessageHistory, false, guild.id);
  const base = role("Member", 1);
  const extra = role("Extra", 2);
  const staffRole = role("Jail Staff", 20);
  const adminRole = role("Admin", 80, P.Administrator);
  const botRole = role("Bot", 100, P.Administrator, true);
  const members = new Collection();
  function member(name, initialRoles = [base.id], bot = false) {
    const user = { id: id(), username: name, tag: name, bot, displayAvatarURL: () => picture };
    let assigned = new Set([guild.id, ...initialRoles]);
    const value = { id: user.id, user, guild, isCommunicationDisabled: () => false,
      get permissions() { return new PermissionsBitField([...assigned].reduce((sum, id) => sum | (roles.get(id)?.permissions.bitfield ?? 0n), 0n)); },
      voice: { channelId: null, channel: null, async disconnect() { calls.push("disconnect"); this.channelId = null; } },
      roles: {
        get cache() { return roles.filter((r) => assigned.has(r.id)); },
        get highest() { return this.cache.sort((a, b) => b.position - a.position).first(); },
        async set(ids) { calls.push({ set: [...ids] }); assigned = new Set([guild.id, ...ids]); return value; },
        async add(ids) { for (const id of Array.isArray(ids) ? ids : [ids]) assigned.add(id); calls.push({ add: ids }); return value; },
        async remove(ids) { for (const id of Array.isArray(ids) ? ids : [ids]) assigned.delete(id); calls.push({ remove: ids }); return value; }
      }
    };
    members.set(value.id, value); return value;
  }
  const owner = member("Owner", [adminRole.id]); guild.ownerId = owner.id;
  const staff = member("Staff", [staffRole.id]);
  const target = member("Target", [base.id, extra.id]);
  const outsider = member("Other");
  const bot = member("Bot", [botRole.id], true);
  const channels = new Collection();
  function channel(name, type = ChannelType.GuildText, parentId = null) {
    const overwrites = new Collection();
    const value = { id: id(), name, guild, type, parentId, position: channels.size, sent: [], isThread: () => false,
      isTextBased: () => type === ChannelType.GuildText, isSendable: () => type === ChannelType.GuildText,
      permissionsFor(subject) {
        if (subject.permissions.has(P.Administrator)) return new PermissionsBitField(PermissionsBitField.All);
        let bits = subject.permissions.bitfield;
        const all = overwrites.get(guild.id);
        if (all) bits = (bits & ~all.deny.bitfield) | all.allow.bitfield;
        let allow = 0n, deny = 0n;
        for (const roleId of subject.roles.cache.keys()) {
          if (roleId === guild.id) continue;
          const over = overwrites.get(roleId);
          if (over) { allow |= over.allow.bitfield; deny |= over.deny.bitfield; }
        }
        bits = (bits & ~deny) | allow;
        const personal = overwrites.get(subject.id);
        if (personal) bits = (bits & ~personal.deny.bitfield) | personal.allow.bitfield;
        return new PermissionsBitField(bits);
      },
      async send(payload) { this.sent.push(payload); return { id: id() }; },
      async delete() { calls.push({ channelDelete: this.id }); channels.delete(this.id); },
      permissionOverwrites: {
        cache: overwrites,
        async set(values) { calls.push({ channelSet: value.id }); overwrites.clear(); for (const o of values) put(o.id, o.allow, o.deny, o.type); return value; },
        async edit(id, options, meta) {
          calls.push({ overwrite: value.id, id });
          let allow = overwrites.get(id)?.allow.bitfield ?? 0n, deny = overwrites.get(id)?.deny.bitfield ?? 0n;
          for (const [key, setting] of Object.entries(options)) {
            assert.ok(key in P, "only supported overwrite flags");
            const bit = P[key]; allow &= ~bit; deny &= ~bit;
            if (setting === true) allow |= bit; if (setting === false) deny |= bit;
          }
          put(id, allow, deny, meta?.type ?? 0); return value;
        }
      }
    };
    function put(id, allow = 0n, deny = 0n, type = 0) {
      const over = { id, type, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny), async delete() { overwrites.delete(id); } };
      overwrites.set(id, over);
    }
    value.put = put;
    channels.set(value.id, value); return value;
  }
  const publicChannel = channel("public");
  const voice = channel("voice", ChannelType.GuildVoice);
  guild.roles = { cache: roles, async fetch(id) { return id ? roles.get(id) ?? null : roles; }, async create(options) { calls.push("roleCreate"); return role(options.name, 1, options.permissions); } };
  guild.members = { cache: members, me: bot, async fetchMe() { return bot; },
    async list({ after, limit = 1000 } = {}) { return new Collection(members.filter((m) => !after || m.id > after).first(limit).map((m) => [m.id, m])); },
    async fetch(input) { const result = members.get(typeof input === "string" ? input : input.user); if (!result) throw { code: 10007 }; return result; } };
  guild.channels = { cache: channels, async fetch(id) { return id ? channels.get(id) ?? null : channels; },
    async create(options) { calls.push("channelCreate"); const c = channel(options.name, options.type, options.parent); c.position = options.position ?? c.position;
      if (options.permissionOverwrites) await c.permissionOverwrites.set(options.permissionOverwrites); return c; } };
  const client = { user: bot.user, guilds: { cache: new Collection([[guild.id, guild]]) }, users: { cache: new Collection(), async fetch(id) { return members.get(id)?.user ?? bot.user; } } };
  guild.client = client;
  guild.fetchAuditLogs = async () => ({ entries: new Collection() });
  return { guild, roles, members, channels, role, member, channel, owner, staff, target, outsider, bot, base, extra, staffRole, adminRole, botRole, publicChannel, voice, calls, client };
}

async function setup(f) {
  await api.saveJailSettings(f.guild.id, { managerRoleIds: [f.staffRole.id], baseRoleId: f.base.id });
  return api.setupJail(f.guild, f.owner.id);
}
const where = (f) => and(eq(jailEntries.guildId, f.guild.id), eq(jailEntries.userId, f.target.id));
async function jail(f, input = {}) { return api.applyJail(f.guild, f.staff.id, { targetId: f.target.id, ...input }); }

test("auto setup creates private bottom category, chat/log, role above member and hides voice/text", async () => {
  const f = fixture(); const s = await setup(f);
  assert.ok(s.enabled && s.ready);
  assert.ok(f.roles.get(s.roleId).position > f.base.position);
  assert.equal(f.channels.get(s.categoryId).type, ChannelType.GuildCategory);
  assert.equal(f.channels.get(s.channelId).parentId, s.categoryId);
  const holder = f.member("Jailed", [s.roleId]);
  for (const c of [f.publicChannel, f.voice, f.channels.get(s.logChannelId)]) assert.equal(c.permissionsFor(holder).has(P.ViewChannel), false);
  const room = f.channels.get(s.channelId);
  assert.ok(room.permissionsFor(holder).has([P.ViewChannel, P.SendMessages]));
  assert.ok(room.permissionsFor(f.staff).has([P.ViewChannel, P.SendMessages]));
  assert.equal(room.permissionsFor(f.outsider).has(P.ViewChannel), false);
  f.members.delete(holder.id);
  const creations = f.calls.filter((v) => typeof v === "string").length;
  await api.setupJail(f.guild, f.owner.id);
  assert.equal(f.calls.filter((v) => typeof v === "string").length, creations);
});

test("setup failure remains disabled and retry reuses resources", async () => {
  const f = fixture();
  const edit = f.voice.permissionOverwrites.edit;
  f.voice.permissionOverwrites.edit = async () => { throw { code: 50013 }; };
  await assert.rejects(() => setup(f));
  const broken = await api.getJailSettings(f.guild.id);
  assert.equal(broken.ready, false); assert.equal(broken.enabled, false); assert.ok(broken.roleId);
  const size = f.channels.size;
  f.voice.permissionOverwrites.edit = edit;
  const fixed = await api.setupJail(f.guild, f.owner.id);
  assert.equal(fixed.roleId, broken.roleId); assert.equal(f.channels.size, size);
});

test("duration parsing accepts flexible prefixes and rejects invalid or excessive duration", () => {
  const uid = id();
  assert.deepEqual(api.parseJailInput([`<@${uid}>`, "2", "gün", "5", "saat", "spam"]), { targetId: uid, durationMs: 190800000, reason: "spam" });
  assert.equal(api.parseJailInput([uid, "spam"]).durationMs, undefined);
  for (const args of [["bad"], [uid, "0dk"], [uid, "366g"], [uid, "-1g"], [uid, "1saat", "366g"]]) assert.throws(() => api.parseJailInput(args));
  assert.equal(api.parseJailInput([uid, "süresiz", "123", "ihlali"]).reason, "123 ihlali");
});

test("jail saves original roles, respects personal overwrite isolation, disconnects voice and restores", async () => {
  const f = fixture(); const s = await setup(f);
  f.publicChannel.put(f.target.id, P.ViewChannel | P.AttachFiles, 0n, 1);
  f.target.voice.channelId = f.voice.id; f.target.voice.channel = f.voice;
  const entry = await jail(f, { reason: "Spam", durationMs: 100000 });
  assert.equal(entry.status, "active");
  assert.deepEqual(entry.roles.map((r) => r.id).sort(), [f.base.id, f.extra.id].sort());
  assert.equal(f.publicChannel.permissionsFor(f.target).has(P.ViewChannel), false);
  assert.ok(f.channels.get(s.channelId).permissionsFor(f.target).has([P.ViewChannel, P.SendMessages]));
  assert.ok(f.calls.includes("disconnect"));
  assert.deepEqual(await api.releaseJail(f.guild, f.staff.id, f.target.id), { pending: false });
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
  assert.ok(f.target.roles.cache.has(f.base.id) && f.target.roles.cache.has(f.extra.id));
  assert.ok(!f.target.roles.cache.has(s.roleId));
  assert.equal(f.publicChannel.permissionOverwrites.cache.get(f.target.id).allow.bitfield, P.ViewChannel | P.AttachFiles);
  const record = (await db.select().from(moderationCases).where(eq(moderationCases.id, entry.caseId)))[0];
  assert.equal(record.status, "revoked");
});

test("member-specific restoration preserves unrelated edits made while jailed", async () => {
  const f = fixture(); await setup(f);
  f.publicChannel.put(f.target.id, P.ViewChannel, 0n, 1);
  await jail(f);
  await f.publicChannel.permissionOverwrites.edit(f.target.id, { AttachFiles: false, ReadMessageHistory: true });
  await api.releaseJail(f.guild, f.staff.id, f.target.id);
  const over = f.publicChannel.permissionOverwrites.cache.get(f.target.id);
  assert.ok(over.allow.has([P.ViewChannel, P.ReadMessageHistory])); assert.ok(over.deny.has(P.AttachFiles));
});

test("unauthorized staff, self, owner, bots, administrators and equal/higher roles cannot be jailed", async () => {
  const f = fixture(); await setup(f);
  await assert.rejects(() => api.applyJail(f.guild, f.outsider.id, { targetId: f.target.id }), /yetkili/);
  for (const target of [f.staff, f.owner, f.bot, f.member("Admin", [f.adminRole.id]), f.member("Equal", [f.staffRole.id])]) {
    await assert.rejects(() => api.applyJail(f.guild, f.staff.id, { targetId: target.id }));
    assert.equal(await api.getJailEntry(f.guild.id, target.id), undefined);
  }
  await assert.rejects(() => api.releaseJail(f.guild, f.staff.id, f.target.id), /aktif jail kaydı yok/);
});

test("duplicate and simultaneous jail attempts produce a single case", async () => {
  const f = fixture(); await setup(f);
  const results = await Promise.allSettled([jail(f), jail(f)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await assert.rejects(() => jail(f), /zaten/);
  assert.equal((await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id))).length, 1);
});

test("saved pending operation recovers after a failed Discord mutation and restart", async () => {
  const f = fixture(); const s = await setup(f);
  const original = f.target.roles.set;
  f.target.roles.set = async () => { throw new Error("network"); };
  await assert.rejects(() => jail(f), /saklandı/);
  assert.equal((await api.getJailEntry(f.guild.id, f.target.id)).status, "applying");
  f.target.roles.set = original;
  const restarted = await import("../src/utils/jailService.ts?restart-pending");
  await restarted.sweepJails(f.client);
  assert.ok(f.target.roles.cache.has(s.roleId));
  assert.equal((await api.getJailEntry(f.guild.id, f.target.id)).status, "active");
});

test("startup sweeps overdue jail even when system disabled; repeat sweep has no duplicate release", async () => {
  const f = fixture(); await setup(f); await jail(f);
  await db.update(jailEntries).set({ expiresAt: new Date(Date.now() - 1000) }).where(where(f));
  await api.saveJailSettings(f.guild.id, { enabled: false });
  const restarted = await import("../src/utils/jailService.ts?restart-expired");
  assert.equal(await restarted.sweepJails(f.client), 1);
  assert.equal(await restarted.sweepJails(f.client), 0);
  assert.ok(f.target.roles.cache.has(f.base.id));
});

test("rejoin restores active jail; expiry while absent retains roles until member returns", async () => {
  const f = fixture(); const s = await setup(f); await jail(f);
  f.members.delete(f.target.id);
  await api.sweepJails(f.client);
  await f.target.roles.set([f.base.id]); f.members.set(f.target.id, f.target);
  await api.reconcileJailMember(f.target);
  assert.ok(f.target.roles.cache.has(s.roleId));
  f.members.delete(f.target.id);
  await db.update(jailEntries).set({ expiresAt: new Date(0) }).where(where(f));
  await api.sweepJails(f.client);
  assert.equal((await api.getJailEntry(f.guild.id, f.target.id)).status, "releasing");
  f.members.set(f.target.id, f.target); await api.reconcileJailMember(f.target);
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
  assert.ok(f.target.roles.cache.has(f.extra.id));
});

test("manual unjail while absent is retained and does not re-jail on rejoin", async () => {
  const f = fixture(); await setup(f); await jail(f);
  f.members.delete(f.target.id);
  assert.deepEqual(await api.releaseJail(f.guild, f.staff.id, f.target.id), { pending: true });
  f.members.set(f.target.id, f.target); await api.reconcileJailMember(f.target);
  assert.ok(f.target.roles.cache.has(f.extra.id));
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
});

test("new channels and manually removed jail roles are repaired", async () => {
  const f = fixture(); const s = await setup(f); await jail(f);
  const voice = f.channel("new voice", ChannelType.GuildVoice);
  await api.reconcileJailChannel(voice);
  assert.equal(voice.permissionsFor(f.target).has(P.ViewChannel), false);
  await f.target.roles.set([f.base.id]);
  await api.reconcileJailMember(f.target);
  assert.ok(f.target.roles.cache.has(s.roleId));
  assert.equal(f.target.roles.cache.has(f.base.id), false);
});

test("role permissions elevated during jail are not granted at release; hierarchy failure remains retryable", async () => {
  const f = fixture(); await setup(f); await jail(f);
  f.extra.permissions.add(P.Administrator);
  f.base.position = 101;
  await assert.rejects(() => api.releaseJail(f.guild, f.staff.id, f.target.id), /Rol iadesi/);
  assert.ok(await api.getJailEntry(f.guild.id, f.target.id));
  f.base.position = 1; await api.sweepJails(f.client);
  assert.ok(f.target.roles.cache.has(f.base.id)); assert.equal(f.target.roles.cache.has(f.extra.id), false);
});

test("expired mute role is not accidentally restored by unjail", async () => {
  const f = fixture(); await setup(f);
  const mute = f.role("Muted", 4); await f.target.roles.add(mute.id);
  await db.insert(moderationCases).values({ id: id(), guildId: f.guild.id, targetId: f.target.id, moderatorId: f.owner.id,
    type: "mute", caseNumber: 1, status: "expired", metadata: { muteRoleId: mute.id } });
  await jail(f); await api.releaseJail(f.guild, f.staff.id, f.target.id);
  assert.equal(f.target.roles.cache.has(mute.id), false);
});

function source(f, author = f.owner.user) {
  const sent = [];
  const message = { id: id(), guild: f.guild, channelId: f.publicChannel.id, author,
    async reply(payload) { const reply = { id: id(), payload }; sent.push(reply); return reply; } };
  return { message, sent };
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
function component(f, reply, action, user = f.owner.user, type = "button", values = []) {
  const custom = controls(reply.payload).find((c) => c.custom_id.endsWith(":" + action));
  assert.ok(custom, `control ${action} exists`);
  const received = [];
  const interaction = { customId: custom.custom_id, user, guild: f.guild, guildId: f.guild.id, channelId: f.publicChannel.id,
    message: { id: reply.id }, values, deferred: false, replied: false,
    isButton: () => type === "button", isRoleSelectMenu: () => type === "role", isChannelSelectMenu: () => type === "channel",
    isStringSelectMenu: () => type === "string", isModalSubmit: () => false,
    async deferUpdate() { this.deferred = true; }, async reply(payload) { received.push(payload); this.replied = true; },
    async followUp(payload) { received.push(payload); }, async editReply(payload) { received.push(payload); reply.payload = payload; return reply; } };
  return { interaction, received };
}
function validatePanel(payload) {
  const ids = controls(payload).map((c) => c.custom_id);
  assert.equal(ids.length, new Set(ids).size); assert.ok(ids.every((id) => id.length <= 100));
  assert.ok(payload.flags);
  assert.equal(payload.components.length, 1);
  assert.ok(flatComponents(payload).filter((component) => component.type === 10).every((component) => component.content.length <= 4000));
  assert.ok(flatComponents(payload).length <= 40);
  assert.ok(panelText(payload).length <= 4000);
  for (const row of flatComponents(payload).filter((c) => c.type === 1)) {
    assert.ok(row.components.length >= 1 && row.components.length <= 5);
    if (row.components.some((c) => c.type === 3)) assert.equal(row.components.length, 1);
  }
  for (const menu of controls(payload).filter((c) => c.type === 3)) {
    assert.ok(menu.options.length >= 1 && menu.options.length <= 25);
    assert.equal(new Set(menu.options.map((o) => o.value)).size, menu.options.length);
    assert.ok(menu.max_values >= 1 && menu.max_values <= menu.options.length);
    assert.ok(menu.options.filter((o) => o.default).length <= menu.max_values);
    assert.ok(menu.options.every((o) => o.label.length <= 100 && o.description.length <= 100));
  }
}

test("panel ownership, message binding, stale clicks and revoked permissions are enforced", async () => {
  const f = fixture(); await setup(f); const ui = source(f);
  await panel.showJailPanel(ui.message); const reply = ui.sent[0]; validatePanel(reply.payload);
  let request = component(f, reply, "toggle", f.outsider.user);
  await panel.handleJailComponent(request.interaction);
  assert.match(JSON.stringify(request.received), /sana ait değil/); assert.equal((await api.getJailSettings(f.guild.id)).enabled, true);
  request = component(f, reply, "toggle"); request.interaction.message.id = id();
  await panel.handleJailComponent(request.interaction); assert.match(JSON.stringify(request.received), /sana ait değil/);
  const stale = component(f, reply, "toggle");
  request = component(f, reply, "refresh"); await panel.handleJailComponent(request.interaction);
  assert.ok(request.received.some((v) => controls(v).length === 0));
  await panel.handleJailComponent(stale.interaction); assert.match(JSON.stringify(stale.received), /Panel güncellendi/);
  f.guild.ownerId = f.outsider.id; await f.owner.roles.set([f.base.id]);
  request = component(f, reply, "toggle"); await panel.handleJailComponent(request.interaction);
  assert.match(JSON.stringify(request.received), /yalnızca sunucu sahibi/);
  assert.equal((await api.getJailSettings(f.guild.id)).enabled, true);
});

test("paginated role menus expose all normal roles, 50 per page, and reject forged choices", async () => {
  const f = fixture(); await setup(f);
  for (let i = 0; i < 220; i++) f.role(`Role ${i}`, i + 3);
  const ui = source(f); await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  const request = component(f, reply, "roles"); await panel.handleJailComponent(request.interaction);
  const seen = [];
  for (;;) {
    validatePanel(reply.payload);
    const menus = controls(reply.payload).filter((r) => r.type === 3);
    assert.ok(menus.length <= 2);
    seen.push(...menus.flatMap((menu) => menu.options.map((o) => o.value)));
    const next = controls(reply.payload).find((c) => c.custom_id.endsWith(":next"));
    if (next.disabled) break;
    assert.equal(menus.length, 2);
    assert.equal(menus.reduce((n, menu) => n + menu.options.length, 0), 50);
    await panel.handleJailComponent(component(f, reply, "next").interaction);
  }
  const expected = [...f.roles.values()].filter((role) => role.id !== f.guild.id && !role.managed).map((role) => role.id);
  assert.deepEqual(seen.toSorted(), expected.toSorted());
  const invalid = component(f, reply, "pick-0", f.owner.user, "string", [f.guild.id]);
  await panel.handleJailComponent(invalid.interaction);
  assert.match(JSON.stringify(invalid.received), /açık menüdeki/);
});

test("concurrent panel toggle acts only once and changed settings require refresh", async () => {
  const f = fixture(); await setup(f); const ui = source(f); await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  const a = component(f, reply, "toggle"), b = component(f, reply, "toggle");
  await Promise.all([panel.handleJailComponent(a.interaction), panel.handleJailComponent(b.interaction)]);
  assert.equal((await api.getJailSettings(f.guild.id)).enabled, false);
  await api.saveJailSettings(f.guild.id, { enabled: true });
  const stale = component(f, reply, "toggle"); await panel.handleJailComponent(stale.interaction);
  assert.match(JSON.stringify(stale.received), /başka bir panelden/);
  assert.equal((await api.getJailSettings(f.guild.id)).enabled, true);
});

test("slash and prefix command definitions serialize and dispatch without default permission blocking custom staff", async () => {
  for (const name of ["jail", "unjail", "jail-ayar"]) {
    const { default: command } = await import(`../src/commands/Moderasyon +/${name}.ts`);
    assert.equal(command.slash.data.name, name); assert.ok(command.prefix.names.includes(name));
    if (name !== "jail-ayar") assert.equal(command.slash.data.default_member_permissions, undefined);
  }
});

test("deleted jail chat is recreated by repair and settings persist across module reload", async () => {
  const f = fixture(); const s = await setup(f);
  f.channels.delete(s.channelId);
  const fixed = await api.setupJail(f.guild, f.owner.id);
  assert.notEqual(fixed.channelId, s.channelId); assert.equal(fixed.roleId, s.roleId);
  const restarted = await import("../src/utils/jailService.ts?settings");
  assert.deepEqual(await restarted.getJailSettings(f.guild.id), fixed);
});

test("manual role with unrelated holders is rejected instead of silently isolating them", async () => {
  const f = fixture(); const selected = f.role("Existing jail", 3);
  await f.outsider.roles.add(selected.id);
  await api.saveJailSettings(f.guild.id, { managerRoleIds: [f.staffRole.id], baseRoleId: f.base.id, roleId: selected.id });
  await assert.rejects(() => api.setupJail(f.guild, f.owner.id), /ceza kaydı olmayan/);
  assert.equal(f.calls.filter((c) => c.channelSet).length, 0);
});

test("unremovable managed role with management permissions blocks jail", async () => {
  const f = fixture(); await setup(f);
  await f.target.roles.add(f.role("Integration", 5, P.ManageRoles, true).id);
  await assert.rejects(() => jail(f), /entegrasyon/);
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
});

test("managed role channel allow cannot bypass isolation", async () => {
  const f = fixture(); await setup(f);
  const integration = f.role("Booster", 5, 0n, true);
  await f.target.roles.add(integration.id);
  f.publicChannel.put(integration.id, P.ViewChannel);
  await jail(f);
  assert.ok(f.target.roles.cache.has(integration.id));
  assert.equal(f.publicChannel.permissionsFor(f.target).has(P.ViewChannel), false);
  await api.releaseJail(f.guild, f.staff.id, f.target.id);
  assert.equal(f.publicChannel.permissionOverwrites.cache.has(f.target.id), false);
});

test("a changed personal allow is repaired without replacing the original restoration snapshot", async () => {
  const f = fixture(); await setup(f); f.publicChannel.put(f.target.id, P.ViewChannel, 0n, 1);
  await jail(f);
  await f.publicChannel.permissionOverwrites.edit(f.target.id, { ViewChannel: true });
  await api.sweepJails(f.client);
  assert.equal(f.publicChannel.permissionsFor(f.target).has(P.ViewChannel), false);
  await api.releaseJail(f.guild, f.staff.id, f.target.id);
  assert.ok(f.publicChannel.permissionsFor(f.target).has(P.ViewChannel));
});

test("lost API permission does not erase recovery journal or classify member as absent", async () => {
  const f = fixture(); await setup(f); await jail(f);
  const original = f.guild.members.fetch;
  f.guild.members.fetch = async (input) => { if (input.user === f.target.id) throw { code: 50013 }; return original(input); };
  await api.sweepJails(f.client);
  assert.equal((await api.getJailEntry(f.guild.id, f.target.id)).status, "active");
  assert.ok((await api.getJailEntry(f.guild.id, f.target.id)).issue);
});

test("setup lock protects against actions during provisioning", async () => {
  const f = fixture(); await setup(f);
  let resume;
  const hold = api.withJailLock(f.guild.id, () => new Promise((resolve) => { resume = resolve; }));
  await assert.rejects(() => jail(f), /işlemi sürüyor/);
  await assert.rejects(() => api.setupJail(f.guild, f.owner.id), /işlemi sürüyor/);
  resume(); await hold;
});

test("channel lists are fetched once per guild in a stable sweep", async () => {
  const f = fixture(); await setup(f); await jail(f);
  const second = f.member("Second");
  await api.applyJail(f.guild, f.staff.id, { targetId: second.id });
  let fetches = 0; const fetch = f.guild.channels.fetch;
  f.guild.channels.fetch = async (...args) => { if (!args[0]) fetches++; return fetch(...args); };
  await api.sweepJails(f.client);
  assert.equal(fetches, 1);
});

test("prefix jail confirmation is single use, bound to author, with a readable duration", async () => {
  const f = fixture(); await setup(f); const ui = source(f, f.staff.user);
  await panel.runJailCommand(ui.message, "jail", [f.target.id, "1", "saat", "spam"]);
  const reply = ui.sent[0]; validatePanel(reply.payload);
  assert.match(panelText(reply.payload), /1 saat/);
  const execute = component(f, reply, "execute", f.staff.user);
  const duplicate = component(f, reply, "execute", f.staff.user);
  await panel.handleJailComponent(execute.interaction);
  assert.ok(await api.getJailEntry(f.guild.id, f.target.id));
  assert.equal(controls(reply.payload).length, 0);
  await panel.handleJailComponent(duplicate.interaction);
  assert.match(JSON.stringify(duplicate.received), /süresi doldu/);
});

test("unjail without an active record responds with a V2 notice and creates no confirmation", async () => {
  const f = fixture(); await setup(f); const ui = source(f, f.staff.user);
  await panel.runJailCommand(ui.message, "unjail", [f.target.id]);
  assert.match(panelText(ui.sent[0].payload), /aktif jail kaydı yok/);
  assert.equal(controls(ui.sent[0].payload).length, 0);
});

test("active punishments prevent role/channel settings from changing and invalid channel type is rejected", async () => {
  const f = fixture(); await setup(f); await jail(f);
  const ui = source(f); await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  let req = component(f, reply, "roles"); await panel.handleJailComponent(req.interaction);
  const s = await api.getJailSettings(f.guild.id);
  await panel.handleJailComponent(component(f, reply, "roles-base").interaction);
  req = component(f, reply, "pick-0", f.owner.user, "string", [f.extra.id]); await panel.handleJailComponent(req.interaction);
  assert.match(JSON.stringify(req.received), /kayıtlar varken/);
  assert.equal((await api.getJailSettings(f.guild.id)).baseRoleId, s.baseRoleId);
  req = component(f, reply, "channels"); await panel.handleJailComponent(req.interaction);
  f.publicChannel.type = ChannelType.GuildVoice;
  req = component(f, reply, "pick-0", f.owner.user, "string", [f.publicChannel.id]); await panel.handleJailComponent(req.interaction);
  assert.match(JSON.stringify(req.received), /metin kanalı/);
});

test("active records panel uses five records per page and keeps control IDs unique", async () => {
  const f = fixture(); const s = await setup(f);
  for (let i = 0; i < 7; i++) await db.insert(jailEntries).values({ guildId: f.guild.id, userId: id(), caseId: id(), roleId: s.roleId, status: "active", roles: [] });
  const ui = source(f); await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  let req = component(f, reply, "active"); await panel.handleJailComponent(req.interaction);
  validatePanel(reply.payload); assert.equal((panelText(reply.payload).match(/Durum:/g) ?? []).length, 5);
  req = component(f, reply, "next"); await panel.handleJailComponent(req.interaction);
  validatePanel(reply.payload); assert.equal((panelText(reply.payload).match(/Durum:/g) ?? []).length, 2);
});

test("staff roles can change during active jail and access is removed from former staff", async () => {
  const f = fixture(); const s = await setup(f); await jail(f);
  const newRole = f.role("New staff", 21); const newStaff = f.member("New staff", [newRole.id]);
  const ui = source(f); await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  let request = component(f, reply, "roles"); await panel.handleJailComponent(request.interaction);
  request = component(f, reply, "pick-0", f.owner.user, "string", [newRole.id]); await panel.handleJailComponent(request.interaction);
  const saved = await api.getJailSettings(f.guild.id);
  assert.ok(saved.enabled && saved.ready); assert.deepEqual(saved.managerRoleIds, [newRole.id]);
  const room = f.channels.get(s.channelId);
  assert.equal(room.permissionsFor(f.staff).has(P.ViewChannel), false);
  assert.ok(room.permissionsFor(newStaff).has(P.ViewChannel));
  assert.ok(room.permissionsFor(f.target).has(P.ViewChannel));
  await assert.rejects(() => api.releaseJail(f.guild, f.staff.id, f.target.id), /yetkili/);
});

test("manual personal channel allow is repaired immediately by channelUpdate reconciliation", async () => {
  const f = fixture(); await setup(f); await jail(f);
  f.publicChannel.put(f.target.id, P.ViewChannel, 0n, 1);
  await api.reconcileJailChannel(f.publicChannel);
  assert.equal(f.publicChannel.permissionsFor(f.target).has(P.ViewChannel), false);
});

const selectMenus = (reply) => controls(reply.payload).filter((c) => c.type === 3);
async function click(f, reply, action) {
  const request = component(f, reply, action);
  await panel.handleJailComponent(request.interaction);
  return request;
}
async function choose(f, reply, values, index = 0) {
  const request = component(f, reply, `pick-${index}`, f.owner.user, "string", values);
  await panel.handleJailComponent(request.interaction);
  return request;
}

test("staff choices survive other menus, page changes, role reordering and clearing one menu", async () => {
  const f = fixture();
  await api.saveJailSettings(f.guild.id, { managerRoleIds: [f.staffRole.id] });
  for (let i = 0; i < 160; i++) f.role(`Staff ${i}`, 200 + i);
  const ui = source(f); await panel.showJailPanel(ui.message, "roles"); const reply = ui.sent[0];
  const first = selectMenus(reply)[0].options[0].value;
  await choose(f, reply, [first]);
  assert.deepEqual(new Set((await api.getJailSettings(f.guild.id)).managerRoleIds), new Set([f.staffRole.id, first]));
  await click(f, reply, "next");
  const second = selectMenus(reply)[1].options[0].value;
  // The original first-page selection now sorts into the submitted page.
  f.roles.get(first).position = f.roles.get(second).position - 1;
  await choose(f, reply, [second], 1);
  assert.deepEqual(new Set((await api.getJailSettings(f.guild.id)).managerRoleIds), new Set([f.staffRole.id, first, second]));
  validatePanel(reply.payload);
  const menuIndex = selectMenus(reply).findIndex((menu) => menu.options.some((o) => o.value === second));
  const keep = selectMenus(reply)[menuIndex].options.filter((o) => o.default && o.value !== second).map((o) => o.value);
  await choose(f, reply, keep, menuIndex);
  assert.deepEqual(new Set((await api.getJailSettings(f.guild.id)).managerRoleIds), new Set([f.staffRole.id, first]));
  await click(f, reply, "prev");
  await click(f, reply, "next");
  assert.ok(selectMenus(reply).some((menu) => menu.options.some((o) => o.value === first && o.default)));
});

test("staff limit is global across menus and a full selection can be cleared", async () => {
  const f = fixture();
  for (let i = 0; i < 150; i++) f.role(`Staff ${i}`, 200 + i);
  const ui = source(f); await panel.showJailPanel(ui.message, "roles"); const reply = ui.sent[0];
  const selected = selectMenus(reply)[0].options.map((o) => o.value);
  await choose(f, reply, selected);
  validatePanel(reply.payload);
  assert.equal(selectMenus(reply)[1].disabled, true);
  assert.equal(selectMenus(reply)[0].disabled, false);
  const request = await choose(f, reply, [selectMenus(reply)[1].options[0].value], 1);
  assert.match(JSON.stringify(request.received), /En fazla 25/);
  assert.deepEqual((await api.getJailSettings(f.guild.id)).managerRoleIds, selected);
  await click(f, reply, "roles");
  await choose(f, reply, []);
  assert.deepEqual((await api.getJailSettings(f.guild.id)).managerRoleIds, []);
  validatePanel(reply.payload);
  assert.ok(selectMenus(reply).every((menu) => !menu.disabled));
});

test("all 150 normal roles are available for member and jail role selection across pages", async () => {
  const f = fixture();
  while (f.roles.filter((role) => role.id !== f.guild.id && !role.managed).size < 150) f.role("Same name", 5);
  const ui = source(f); await panel.showJailPanel(ui.message, "roles"); const reply = ui.sent[0];
  const totalPages = Math.ceil(150 / 50);
  for (const target of ["base", "role"]) {
    await click(f, reply, `roles-${target}`);
    assert.match(panelText(reply.payload), new RegExp(`150 rol.*1/${totalPages}`));
    assert.equal(selectMenus(reply).length, 2);
    const all = [];
    for (let page = 0; page < totalPages; page++) {
      all.push(...selectMenus(reply).flatMap((menu) => menu.options.map((o) => o.value)));
      if (page < totalPages - 1) await click(f, reply, "next");
    }
    assert.equal(new Set(all).size, 150);
    assert.equal(controls(reply.payload).find((c) => c.custom_id.endsWith(":next")).disabled, true);
    validatePanel(reply.payload);
  }
});

test("channel pagination exposes every text channel and preserves chat while selecting log", async () => {
  const f = fixture();
  for (let i = 0; i < 200; i++) f.channel(`channel-${i}`);
  const ui = source(f); await panel.showJailPanel(ui.message, "channels"); const reply = ui.sent[0];
  const seen = [];
  const totalPages = Math.ceil(201 / 50);
  for (let page = 0; page < totalPages; page++) {
    validatePanel(reply.payload);
    seen.push(...selectMenus(reply).flatMap((menu) => menu.options.map((o) => o.value)));
    if (page < totalPages - 1) await click(f, reply, "next");
  }
  assert.equal(seen.length, 201); assert.equal(new Set(seen).size, 201);
  assert.equal(seen.includes(f.voice.id), false);
  const chat = selectMenus(reply)[0].options[0].value;
  await choose(f, reply, [chat]);
  assert.equal((await api.getJailSettings(f.guild.id)).channelId, chat);
  await click(f, reply, "channels-log");
  await choose(f, reply, [f.publicChannel.id]);
  const settings = await api.getJailSettings(f.guild.id);
  assert.equal(settings.channelId, chat); assert.equal(settings.logChannelId, f.publicChannel.id);
  await click(f, reply, "channels-chat");
  for (let i = 0; i < totalPages - 1; i++) await click(f, reply, "next");
  assert.ok(selectMenus(reply)[0].options.some((o) => o.value === chat && o.default));
  const collision = await choose(f, reply, [chat]);
  assert.equal(collision.received.length, 2);
  await click(f, reply, "channels-log");
  for (let i = 0; i < totalPages - 1; i++) await click(f, reply, "next");
  const denied = await choose(f, reply, [chat]);
  assert.match(JSON.stringify(denied.received), /farklı olmalı/);
  assert.equal((await api.getJailSettings(f.guild.id)).logChannelId, f.publicChannel.id);
});

test("same role/channel choices leave a running setup and its revision intact", async () => {
  const f = fixture(); const before = await setup(f); await jail(f);
  const ui = source(f); await panel.showJailPanel(ui.message, "roles"); const reply = ui.sent[0];
  await choose(f, reply, [f.staffRole.id]);
  await click(f, reply, "roles-base"); await choose(f, reply, [before.baseRoleId]);
  await click(f, reply, "roles-role"); await choose(f, reply, [before.roleId]);
  await click(f, reply, "main"); await click(f, reply, "channels");
  await choose(f, reply, [before.channelId]);
  await click(f, reply, "channels-log"); await choose(f, reply, [before.logChannelId]);
  assert.deepEqual(await api.getJailSettings(f.guild.id), before);
});

test("select interactions enforce owner, revision, menu membership and busy lock", async () => {
  const f = fixture();
  for (let i = 0; i < 150; i++) f.role(`Staff ${i}`, 200 + i);
  const ui = source(f); await panel.showJailPanel(ui.message, "roles"); const reply = ui.sent[0];
  const value = selectMenus(reply)[0].options[0].value;
  const foreign = component(f, reply, "pick-0", f.outsider.user, "string", [value]);
  await panel.handleJailComponent(foreign.interaction);
  assert.match(JSON.stringify(foreign.received), /sana ait değil/);
  const stale = component(f, reply, "pick-0", f.owner.user, "string", [value]);
  await click(f, reply, "next");
  await panel.handleJailComponent(stale.interaction);
  assert.match(JSON.stringify(stale.received), /Panel güncellendi/);
  const forged = await choose(f, reply, [value]);
  assert.match(JSON.stringify(forged.received), /açık menüdeki/);
  await click(f, reply, "roles");
  const first = component(f, reply, "pick-0", f.owner.user, "string", [value]);
  const next = component(f, reply, "next");
  await Promise.all([panel.handleJailComponent(first.interaction), panel.handleJailComponent(next.interaction)]);
  assert.match(JSON.stringify(next.received), /işlem sürüyor/);
  assert.deepEqual((await api.getJailSettings(f.guild.id)).managerRoleIds, [value]);
});

test("refresh uses REST lists, clamps removed pages, and handles empty lists", async () => {
  const f = fixture();
  for (let i = 0; i < 160; i++) f.role(`Old role ${i}`, 200 + i);
  for (let i = 0; i < 160; i++) f.channel(`old-channel-${i}`);
  const ui = source(f); await panel.showJailPanel(ui.message, "roles"); const reply = ui.sent[0];
  await click(f, reply, "next"); await click(f, reply, "next");
  f.guild.roles.fetch = async () => new Collection([[f.guild.id, f.roles.get(f.guild.id)], [f.base.id, f.base]]);
  await click(f, reply, "refresh"); validatePanel(reply.payload);
  assert.match(panelText(reply.payload), /1 rol.*1\/1/);
  assert.deepEqual(selectMenus(reply)[0].options.map((o) => o.value), [f.base.id]);
  f.guild.roles.fetch = async () => new Collection();
  await click(f, reply, "refresh"); validatePanel(reply.payload);
  assert.equal(selectMenus(reply).length, 0);
  await click(f, reply, "main"); await click(f, reply, "channels");
  await click(f, reply, "next"); await click(f, reply, "next");
  f.guild.channels.fetch = async () => new Collection([[f.publicChannel.id, f.publicChannel]]);
  await click(f, reply, "refresh"); validatePanel(reply.payload);
  assert.match(panelText(reply.payload), /1 kanal.*1\/1/);
  f.guild.channels.fetch = async () => new Collection();
  await click(f, reply, "refresh"); validatePanel(reply.payload);
  assert.equal(selectMenus(reply).length, 0);
});

test("deleted or elevated roles are revalidated on submission and deleted staff does not block replacements", async () => {
  const f = fixture();
  const ui = source(f); await panel.showJailPanel(ui.message, "roles"); const reply = ui.sent[0];
  await click(f, reply, "roles-base");
  let adminBase = await choose(f, reply, [f.adminRole.id]);
  assert.match(JSON.stringify(adminBase.received), /Üye rolü yönetici/);
  assert.equal((await api.getJailSettings(f.guild.id)).baseRoleId, null);
  await click(f, reply, "roles"); await click(f, reply, "roles-base");
  f.extra.position = 200;
  const elevated = await choose(f, reply, [f.extra.id]);
  assert.match(JSON.stringify(elevated.received), /bot rolünün altında/);
  assert.equal((await api.getJailSettings(f.guild.id)).baseRoleId, null);
  await click(f, reply, "roles");
  const fetch = f.guild.roles.fetch;
  f.guild.roles.fetch = async () => (await fetch()).filter((role) => role.id !== f.extra.id);
  const deleted = await choose(f, reply, [f.extra.id]);
  assert.match(JSON.stringify(deleted.received), /Geçerli sunucu rolleri/);
  await api.saveJailSettings(f.guild.id, { managerRoleIds: [id()] });
  await click(f, reply, "refresh"); await click(f, reply, "roles"); await click(f, reply, "roles-staff");
  await choose(f, reply, [f.staffRole.id]);
  assert.deepEqual((await api.getJailSettings(f.guild.id)).managerRoleIds, [f.staffRole.id]);
});

test("auto setup explains missing mandatory roles before provisioning starts", async () => {
  const f = fixture();
  await assert.rejects(() => api.setupJail(f.guild, f.owner.id), /Üye rolü ve Jail yetkili rolü/);
  await api.saveJailSettings(f.guild.id, { baseRoleId: f.base.id });
  await assert.rejects(() => api.setupJail(f.guild, f.owner.id), /Jail yetkili rolü seçilmelidir/);
  assert.equal(f.calls.filter((call) => call === "roleCreate" || call === "channelCreate").length, 0);
  const ui = source(f); await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  await click(f, reply, "setup");
  assert.match(panelText(reply.payload), /Eksik Ayar/);
  assert.match(panelText(reply.payload), /Jail yetkili rolü seçilmeden otomatik kurulum başlamaz/);
  assert.match(panelText(reply.payload), /Jail ve üye rolleri normal sunucu rolü olmalı/);
  const install = await click(f, reply, "install");
  assert.match(JSON.stringify(install.received), /Jail yetkili rolü seçilmelidir/);
  assert.equal(f.calls.filter((call) => call === "roleCreate" || call === "channelCreate").length, 0);
});

async function resetSetup(f, actorId = f.owner.id, channelId = f.publicChannel.id) {
  const settings = await api.getJailSettings(f.guild.id);
  const plan = await reset.getJailResetPlan(f.guild, settings);
  return reset.resetJail(f.guild, actorId, plan.remove, settings.revision, channelId);
}
const deletions = (f) => f.calls.filter((call) => call.roleDelete || call.channelDelete);

test("reset deletes only journaled jail resources, resets settings, keeps case history and allows new setup", async () => {
  const f = fixture(); const s = await setup(f);
  assert.equal(s.managedResources.length, 4);
  await jail(f); await api.releaseJail(f.guild, f.staff.id, f.target.id);
  const cases = await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id));
  const result = await resetSetup(f);
  assert.equal(result.remove.length, 4);
  for (const resource of s.managedResources) assert.equal((resource.kind === "role" ? f.roles : f.channels).has(resource.id), false);
  assert.ok(f.roles.has(f.base.id)); assert.ok(f.roles.has(f.staffRole.id)); assert.ok(f.channels.has(f.publicChannel.id));
  assert.equal(f.publicChannel.permissionOverwrites.cache.has(s.roleId), false);
  const saved = await api.getJailSettings(f.guild.id);
  assert.ok(!saved.enabled && !saved.ready && !saved.resetPending);
  assert.deepEqual(saved.managedResources, []); assert.deepEqual(saved.managerRoleIds, []);
  for (const key of ["roleId", "baseRoleId", "channelId", "logChannelId", "categoryId", "imageUrl"]) assert.equal(saved[key], null);
  assert.ok(saved.revision > s.revision);
  assert.deepEqual(await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id)), cases);
  const next = await setup(f); assert.notEqual(next.roleId, s.roleId); assert.equal(next.managedResources.length, 4);
});

test("reset preserves manually selected roles/channels and a category holding an unrelated channel", async () => {
  const f = fixture(); const manual = f.role("Jailed", 4);
  const chat = f.channel("jail-sohbet"); const log = f.channel("jail-log");
  await api.saveJailSettings(f.guild.id, { managerRoleIds: [f.staffRole.id], baseRoleId: f.base.id,
    roleId: manual.id, channelId: chat.id, logChannelId: log.id });
  const s = await api.setupJail(f.guild, f.owner.id);
  const unrelated = f.channel("important", ChannelType.GuildText, s.categoryId);
  const result = await resetSetup(f);
  assert.equal(result.remove.length, 0); assert.equal(result.keep.length, 4);
  assert.equal(deletions(f).length, 0);
  assert.ok(f.roles.has(manual.id)); assert.ok(f.channels.has(chat.id)); assert.ok(f.channels.has(log.id)); assert.ok(f.channels.has(unrelated.id));
});

test("reset cannot run with active, applying or pending restoration records", async () => {
  for (const status of ["active", "applying", "releasing"]) {
    const f = fixture(); const s = await setup(f); await jail(f);
    await db.update(jailEntries).set({ status }).where(where(f));
    await assert.rejects(() => resetSetup(f), /iadesi bekleyen/);
    assert.equal(deletions(f).length, 0);
    assert.equal((await api.getJailSettings(f.guild.id)).enabled, true);
    assert.equal((await api.getJailSettings(f.guild.id)).roleId, s.roleId);
  }
});

test("reset checks administrator permissions, live role hierarchy and unrelated role holders before deleting", async () => {
  const f = fixture(); const s = await setup(f);
  await assert.rejects(() => resetSetup(f, f.staff.id), /yalnızca sunucu sahibi/);
  const role = f.roles.get(s.roleId); role.position = 101;
  await assert.rejects(() => resetSetup(f), /bot rolünün altında/);
  role.position = 3; role.permissions.add(P.ManageGuild);
  await assert.rejects(() => resetSetup(f), /izin eklenmiş/);
  role.permissions.remove(P.ManageGuild); await f.outsider.roles.add(role.id);
  await assert.rejects(() => resetSetup(f), /üyelerde bulunuyor/);
  assert.equal(deletions(f).length, 0);
});

test("reset rejects deletion of its panel channel or thread parent and changed confirmation revision", async () => {
  const f = fixture(); const s = await setup(f);
  await assert.rejects(() => resetSetup(f, f.owner.id, s.channelId), /panelin kanalı silinecek/);
  const thread = f.channel("thread", ChannelType.PublicThread, s.channelId); thread.isThread = () => true;
  await assert.rejects(() => resetSetup(f, f.owner.id, thread.id), /panelin kanalı silinecek/);
  const plan = await reset.getJailResetPlan(f.guild, s);
  await api.saveJailSettings(f.guild.id, { reason: "Changed" });
  await assert.rejects(() => reset.resetJail(f.guild, f.owner.id, plan.remove, s.revision, f.publicChannel.id), /ayarları değişti/);
  assert.equal(deletions(f).length, 0);
});

test("partial reset persists across restart, blocks reprovisioning, and retries only remaining resources", async () => {
  const f = fixture(); const s = await setup(f);
  const chat = f.channels.get(s.channelId); const remove = chat.delete;
  chat.delete = async () => { throw { code: 50013 }; };
  await assert.rejects(() => resetSetup(f));
  const pending = await api.getJailSettings(f.guild.id);
  assert.ok(pending.resetPending && !pending.enabled && !pending.ready);
  assert.equal(f.roles.has(s.roleId), false);
  assert.equal(pending.managedResources.length, 4);
  await assert.rejects(() => api.setupJail(f.guild, f.owner.id), /Yarım kalan sıfırlama/);
  const restarted = await import("../src/utils/jailReset.ts?restart");
  const plan = await restarted.getJailResetPlan(f.guild, pending); assert.equal(plan.remove.length, 3);
  chat.delete = remove;
  await restarted.resetJail(f.guild, f.owner.id, plan.remove, pending.revision, f.publicChannel.id);
  assert.equal((await api.getJailSettings(f.guild.id)).resetPending, false);
  assert.equal(deletions(f).filter((call) => call.roleDelete === s.roleId).length, 1);
  assert.equal(f.channels.has(s.categoryId), false);
});

test("legacy ownership requires exact bot creation action and jail reason; missing audit leaves resources intact", async () => {
  const f = fixture(); const s = await setup(f);
  await api.saveJailSettings(f.guild.id, { managedResources: [] });
  f.guild.fetchAuditLogs = async ({ type }) => ({ entries: new Collection([
    [id(), { targetId: s.roleId, action: AuditLogEvent.RoleCreate, executorId: f.bot.id, reason: `Jail kurulumu | Yetkili: ${f.owner.id}` }],
    [id(), { targetId: s.channelId, action: AuditLogEvent.ChannelCreate, executorId: f.owner.id, reason: "Jail kurulumu" }],
    [id(), { targetId: s.logChannelId, action: AuditLogEvent.ChannelCreate, executorId: f.bot.id, reason: "Log kurulumu" }],
    [id(), { targetId: s.categoryId, action: AuditLogEvent.ChannelUpdate, executorId: f.bot.id, reason: "Jail kurulumu" }]
  ].filter(([, entry]) => entry.action === type)) });
  const result = await resetSetup(f);
  assert.deepEqual(result.remove, [{ id: s.roleId, kind: "role" }]);
  assert.ok(f.channels.has(s.channelId) && f.channels.has(s.logChannelId) && f.channels.has(s.categoryId));
  const other = fixture(); const old = await setup(other);
  await api.saveJailSettings(other.guild.id, { managedResources: [] });
  other.guild.fetchAuditLogs = async () => { throw { code: 50013 }; };
  const kept = await resetSetup(other);
  assert.equal(kept.remove.length, 0); assert.equal(kept.keep.length, 4);
  assert.ok(other.roles.has(old.roleId));
});

test("reset never deletes newly discovered resources absent from the approved summary", async () => {
  const f = fixture(); const s = await setup(f);
  const plan = await reset.getJailResetPlan(f.guild, s);
  await assert.rejects(() => reset.resetJail(f.guild, f.owner.id, plan.remove.slice(1), s.revision, f.publicChannel.id), /kaynaklar değişti/);
  assert.equal(deletions(f).length, 0);
});

test("reset confirmation is bound to owner/message, cancellation does nothing, and execution is single use", async () => {
  const f = fixture(); await setup(f); const ui = source(f);
  await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  await click(f, reply, "reset"); validatePanel(reply.payload);
  assert.match(panelText(reply.payload), /4.*kaynak silinecek/);
  const foreign = component(f, reply, "reset-confirm", f.outsider.user);
  await panel.handleJailComponent(foreign.interaction);
  assert.match(JSON.stringify(foreign.received), /sana ait değil/);
  await click(f, reply, "main"); assert.equal(deletions(f).length, 0);
  await click(f, reply, "reset");
  const confirm = component(f, reply, "reset-confirm"), duplicate = component(f, reply, "reset-confirm");
  await Promise.all([panel.handleJailComponent(confirm.interaction), panel.handleJailComponent(duplicate.interaction)]);
  assert.equal(deletions(f).length, 4);
  assert.match(panelText(reply.payload), /Jail Sıfırlandı/);
  assert.equal(controls(reply.payload).length, 0);
  await panel.handleJailComponent(duplicate.interaction);
  assert.match(JSON.stringify(duplicate.received), /süresi doldu/);
});

test("reset migration preserves old settings and adds persistent defaults on repeated startup", () => {
  const path = join(directory, "old-jail.sqlite");
  const legacy = new DatabaseSync(path);
  legacy.exec("CREATE TABLE jail_settings (guild_id text PRIMARY KEY, enabled integer NOT NULL DEFAULT 0, ready integer NOT NULL DEFAULT 0, manager_role_ids text NOT NULL DEFAULT '[]', base_role_id text, role_id text, category_id text, channel_id text, log_channel_id text, reason text NOT NULL DEFAULT 'legacy', notice text NOT NULL DEFAULT 'notice', image_url text, issue text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 0)");
  legacy.prepare("INSERT INTO jail_settings (guild_id, role_id, enabled, ready) VALUES (?, ?, 1, 1)").run("legacy", "legacy-role");
  legacy.close();
  const script = `
    import assert from 'node:assert/strict';
    const { getJailSettings } = await import('./src/utils/jailService.ts');
    const { closeDatabase } = await import('./src/database/index.ts');
    const settings = await getJailSettings('legacy');
    assert.equal(settings.roleId, 'legacy-role');
    assert.ok(settings.enabled && settings.ready);
    assert.deepEqual(settings.managedResources, []);
    assert.equal(settings.resetPending, false);
    assert.equal(settings.quarantineEnabled, false);
    assert.equal(settings.quarantineDays, 30);
    assert.equal(settings.quarantineSince, null);
    await closeDatabase();
  `;
  for (let attempt = 0; attempt < 2; attempt++) {
    const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
      cwd: process.cwd(), env: { ...process.env, SQLITE_PATH: path }, encoding: "utf8"
    });
    assert.equal(child.status, 0, child.stderr || child.stdout);
  }
});

test("missing channel permission aborts reset before any role or channel is deleted", async () => {
  const f = fixture(); const s = await setup(f);
  const log = f.channels.get(s.logChannelId);
  log.permissionsFor = () => new PermissionsBitField(P.ViewChannel);
  await assert.rejects(() => resetSetup(f), /silinemiyor/);
  assert.equal(deletions(f).length, 0);
  assert.deepEqual(await api.getJailSettings(f.guild.id), s);
});

test("reset confirmation rechecks a punishment created after the summary and guild operation lock", async () => {
  const f = fixture(); const s = await setup(f); const plan = await reset.getJailResetPlan(f.guild, s);
  await jail(f);
  await assert.rejects(() => reset.resetJail(f.guild, f.owner.id, plan.remove, s.revision, f.publicChannel.id), /iadesi bekleyen/);
  let resume;
  const hold = api.withJailLock(f.guild.id, () => new Promise((resolve) => { resume = resolve; }));
  await assert.rejects(() => resetSetup(f), /işlemi sürüyor/);
  resume(); await hold;
  assert.equal(deletions(f).length, 0);
});

test("category gains an unrelated child during cleanup and is preserved on the final check", async () => {
  const f = fixture(); const s = await setup(f); const plan = await reset.getJailResetPlan(f.guild, s);
  let extra;
  const result = await reset.resetJail(f.guild, f.owner.id, plan.remove, s.revision, f.publicChannel.id, async (text) => {
    if (text.includes("kategorisi")) extra = f.channel("unrelated", ChannelType.GuildText, s.categoryId);
  });
  assert.ok(f.channels.has(extra.id) && f.channels.has(s.categoryId));
  assert.ok(result.keep.some((resource) => resource.id === s.categoryId));
  assert.equal(result.remove.length, 3);
});

const day = 86_400_000;
function joined(member, ageDays = 10, joinedAt = Date.now()) {
  member.joinedTimestamp = joinedAt;
  member.user.createdTimestamp = joinedAt - ageDays * day;
  return member;
}
const quarantineRow = async (f, userId = f.target.id) => (await db.select().from(jailQuarantines)
  .where(and(eq(jailQuarantines.guildId, f.guild.id), eq(jailQuarantines.userId, userId))))[0];
async function quarantineSetup(f) {
  await setup(f);
  return api.saveJailSettings(f.guild.id, { quarantineEnabled: true });
}

test("quarantine defaults off and uses exact account age at join, not membership age", async () => {
  const f = fixture(); const initial = await setup(f);
  joined(f.target, 1);
  assert.equal(initial.quarantineDays, 30); assert.equal(initial.quarantineEnabled, false);
  await api.handleJailMemberJoin(f.target);
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
  const s = await api.saveJailSettings(f.guild.id, { quarantineEnabled: true });
  const now = Date.now(); joined(f.target, 30, now);
  assert.equal(api.isQuarantineCandidate(f.target, s), false);
  f.target.user.createdTimestamp++;
  assert.equal(api.isQuarantineCandidate(f.target, s), true);
  joined(f.target, 300, now);
  assert.equal(api.isQuarantineCandidate(f.target, s), false);
  joined(f.target, 1, s.quarantineSince.getTime() - 1);
  assert.equal(api.isQuarantineCandidate(f.target, s), false);
  f.target.joinedTimestamp = null;
  assert.equal(api.isQuarantineCandidate(f.target, s), false);
  for (const quarantineDays of [0, -1, 1.2, 366, NaN]) await assert.rejects(() => api.saveJailSettings(f.guild.id, { quarantineDays }), /tam sayı/);
});

test("new accounts are quarantined with journal, isolation, bot attribution and a distinct notice", async () => {
  const f = fixture(); const s = await quarantineSetup(f); joined(f.target);
  await api.handleJailMemberJoin(f.target);
  const entry = await api.getJailEntry(f.guild.id, f.target.id);
  assert.equal(entry.status, "active"); assert.equal(entry.expiresAt, null);
  assert.deepEqual(entry.roles.map((r) => r.id).sort(), [f.base.id, f.extra.id].sort());
  assert.equal(f.publicChannel.permissionsFor(f.target).has(P.ViewChannel), false);
  assert.equal(f.voice.permissionsFor(f.target).has(P.ViewChannel), false);
  assert.ok(f.channels.get(s.channelId).permissionsFor(f.target).has([P.ViewChannel, P.SendMessages]));
  const record = (await db.select().from(moderationCases).where(eq(moderationCases.id, entry.caseId)))[0];
  assert.equal(record.moderatorId, f.bot.id); assert.equal(record.metadata.source, "quarantine");
  assert.equal(record.metadata.accountAgeDays, 30); assert.match(record.reason, /10 gün/);
  assert.match(JSON.stringify(f.channels.get(s.channelId).sent), /Hesap İncelemesi/);
  assert.doesNotMatch(JSON.stringify(f.channels.get(s.channelId).sent), /● Yetkili:/, "the member in jail never sees who acted");
  assert.match(JSON.stringify(f.channels.get(s.logChannelId).sent), /● Yetkili:/, "staff still see it in the log channel");
  const logPayload = JSON.stringify(f.channels.get(s.logChannelId).sent);
  assert.match(logPayload, /Yeni Hesap Karantinası/);
  assert.match(logPayload, /Hesap Açılışı/);
  assert.match(logPayload, /Sunucuya Katılım/);
  assert.match(logPayload, /Karantina Sınırı/);
});

test("staff unjail restores roles and preserves approval through rejoin and actual process restart", async () => {
  const f = fixture(); const s = await quarantineSetup(f); joined(f.target);
  await api.handleJailMemberJoin(f.target);
  const entry = await api.getJailEntry(f.guild.id, f.target.id);
  await assert.rejects(() => api.releaseJail(f.guild, f.outsider.id, f.target.id), /yetkili/);
  await api.releaseJail(f.guild, f.staff.id, f.target.id);
  assert.ok(f.target.roles.cache.has(f.base.id)); assert.ok(f.target.roles.cache.has(f.extra.id));
  assert.equal(f.target.roles.cache.has(s.roleId), false);
  assert.equal((await quarantineRow(f)).status, "approved");
  assert.equal((await db.select().from(moderationCases).where(eq(moderationCases.id, entry.caseId)))[0].metadata.source, "quarantine");
  joined(f.target, 10); await api.handleJailMemberJoin(f.target); await api.sweepJails(f.client);
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import { eq } from 'drizzle-orm';
    const { getJailSettings } = await import('./src/utils/jailService.ts');
    const { db, closeDatabase } = await import('./src/database/index.ts');
    const { jailQuarantines } = await import('./src/database/schema/jail.ts');
    const settings = await getJailSettings('${f.guild.id}');
    assert.equal(settings.quarantineEnabled, true);
    assert.equal(settings.quarantineSince.getTime(), ${s.quarantineSince.getTime()});
    const rows = await db.select().from(jailQuarantines).where(eq(jailQuarantines.guildId, '${f.guild.id}'));
    assert.equal(rows[0].status, 'approved');
    await closeDatabase();
  `], { cwd: process.cwd(), env: { ...process.env }, encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr || child.stdout);
});

test("concurrent joins during guild work persist and the next sweep applies each exactly once", async () => {
  const f = fixture(); await quarantineSetup(f);
  const newcomers = [joined(f.target), ...Array.from({ length: 4 }, () => joined(f.member("New")))];
  let resume;
  const hold = api.withJailLock(f.guild.id, () => new Promise((resolve) => { resume = resolve; }));
  await Promise.all(newcomers.map((m) => api.handleJailMemberJoin(m)));
  assert.equal((await db.select().from(jailQuarantines).where(eq(jailQuarantines.guildId, f.guild.id))).length, 5);
  assert.equal((await api.jailEntriesForGuild(f.guild.id)).length, 0);
  resume(); await hold;
  await api.sweepJails(f.client);
  await Promise.all(newcomers.map((m) => api.handleJailMemberJoin(m)));
  await api.sweepJails(f.client);
  assert.equal((await api.jailEntriesForGuild(f.guild.id)).length, 5);
  assert.equal((await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id))).length, 5);
});

test("startup scans all REST pages and catches offline joins using age at join even after 30 days", async () => {
  const f = fixture(); const s = await quarantineSetup(f);
  const since = new Date(Date.now() - 40 * day);
  await api.saveJailSettings(f.guild.id, { quarantineSince: since });
  for (let n = 0; n < 1001; n++) joined(f.member("Existing"), 2, since.getTime() - day);
  joined(f.target, 10, Date.now() - 31 * day);
  const last = joined(f.member("Last page"), 1);
  const oldAccount = joined(f.member("Old account"), 100);
  let pages = 0; const list = f.guild.members.list;
  f.guild.members.list = async (options) => { pages++; return list(options); };
  const restarted = await import("../src/utils/jailService.ts?quarantine-offline");
  await restarted.sweepJails(f.client);
  assert.equal(pages, 2);
  for (const member of [f.target, last]) assert.ok(member.roles.cache.has(s.roleId));
  assert.equal(await api.getJailEntry(f.guild.id, oldAccount.id), undefined);
  assert.equal((await api.jailEntriesForGuild(f.guild.id)).length, 2);
  await restarted.sweepJails(f.client); assert.equal(pages, 2);
});

test("failed startup listing retries and failed quarantine mutation recovers from the journal", async () => {
  const f = fixture(); await quarantineSetup(f); joined(f.target);
  const list = f.guild.members.list; f.guild.members.list = async () => { throw { code: 50013 }; };
  await api.sweepJails(f.client);
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
  f.guild.members.list = list;
  const set = f.target.roles.set; f.target.roles.set = async () => { throw new Error("network"); };
  await api.sweepJails(f.client);
  assert.equal((await api.getJailEntry(f.guild.id, f.target.id)).status, "applying");
  f.target.roles.set = set;
  const restarted = await import("../src/utils/jailService.ts?quarantine-retry");
  await restarted.sweepJails(f.client);
  assert.equal((await api.getJailEntry(f.guild.id, f.target.id)).status, "active");
  assert.equal((await quarantineRow(f)).status, "applied");
  assert.equal((await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id))).length, 1);
});

test("bots, owners, admins, jail staff and disabled or incomplete installations are excluded", async () => {
  const f = fixture(); const s = await quarantineSetup(f);
  for (const member of [f.owner, f.bot, f.staff, f.member("Admin", [f.adminRole.id])]) {
    joined(member); await api.handleJailMemberJoin(member);
    assert.equal(await api.getJailEntry(f.guild.id, member.id), undefined);
  }
  joined(f.target);
  for (const patch of [{ enabled: false }, { ready: false }, { resetPending: true }, { quarantineEnabled: false }]) {
    assert.equal(api.isQuarantineCandidate(f.target, { ...s, ...patch }), false);
  }
  await api.saveJailSettings(f.guild.id, { quarantineEnabled: false });
  await api.handleJailMemberJoin(f.target); await api.sweepJails(f.client);
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
});

test("turning quarantine off keeps existing jail; approval persists while the member is absent", async () => {
  const f = fixture(); const s = await quarantineSetup(f); joined(f.target);
  await api.handleJailMemberJoin(f.target);
  await api.saveJailSettings(f.guild.id, { quarantineEnabled: false });
  await api.sweepJails(f.client); assert.ok(f.target.roles.cache.has(s.roleId));
  f.members.delete(f.target.id);
  assert.deepEqual(await api.releaseJail(f.guild, f.staff.id, f.target.id), { pending: true });
  await api.saveJailSettings(f.guild.id, { quarantineEnabled: true });
  f.members.set(f.target.id, f.target); joined(f.target); await f.target.roles.set([]);
  await api.handleJailMemberJoin(f.target);
  assert.equal(await api.getJailEntry(f.guild.id, f.target.id), undefined);
  assert.ok(f.target.roles.cache.has(f.base.id)); assert.equal((await quarantineRow(f)).status, "approved");
});

test("quarantine panel enforces ownership and revisions, removes busy controls and validates age", async () => {
  const f = fixture(); await setup(f); const ui = source(f);
  await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  assert.deepEqual(controls(reply.payload).slice(0, 4).map((c) => c.custom_id.split(":").at(-1)), ["toggle", "quarantine", "roles", "channels"]);
  await click(f, reply, "quarantine"); validatePanel(reply.payload);
  assert.match(panelText(reply.payload), /30 gün/);
  assert.match(panelText(reply.payload), /üyelik süresine değil/);
  assert.equal(controls(reply.payload).find((c) => c.custom_id.endsWith(":quarantine-toggle")).style, 2);
  const foreign = component(f, reply, "quarantine-toggle", f.outsider.user);
  await panel.handleJailComponent(foreign.interaction);
  assert.match(JSON.stringify(foreign.received), /sana ait değil/);
  const a = component(f, reply, "quarantine-toggle"), b = component(f, reply, "quarantine-toggle");
  await Promise.all([panel.handleJailComponent(a.interaction), panel.handleJailComponent(b.interaction)]);
  assert.equal((await api.getJailSettings(f.guild.id)).quarantineEnabled, true);
  assert.equal(controls(a.received[0]).length, 0);
  assert.equal(controls(reply.payload).find((c) => c.custom_id.endsWith(":quarantine-toggle")).style, 3);
  const modal = component(f, reply, "quarantine-age"); let form;
  modal.interaction.showModal = async (value) => { form = value.toJSON(); };
  await panel.handleJailComponent(modal.interaction);
  const submission = component(f, reply, "quarantine-age");
  Object.assign(submission.interaction, { customId: form.custom_id, isButton: () => false, isModalSubmit: () => true,
    fields: { getTextInputValue: () => "14" } });
  await panel.handleJailComponent(submission.interaction);
  assert.equal((await api.getJailSettings(f.guild.id)).quarantineDays, 14);
  assert.match(panelText(reply.payload), /14 gün/); validatePanel(reply.payload);
  await panel.handleJailComponent(submission.interaction);
  assert.match(JSON.stringify(submission.received), /Panel güncellendi/);
  const invalid = component(f, reply, "quarantine-age");
  Object.assign(invalid.interaction, { customId: invalid.interaction.customId.replace(/quarantine-age$/, "save-quarantine"), isButton: () => false,
    isModalSubmit: () => true, fields: { getTextInputValue: () => "0" } });
  await panel.handleJailComponent(invalid.interaction);
  assert.match(JSON.stringify(invalid.received), /tam sayı/);
  assert.equal((await api.getJailSettings(f.guild.id)).quarantineDays, 14);
});

test("quarantine controls require an active setup and current administrator permission", async () => {
  const f = fixture(); const ui = source(f); await panel.showJailPanel(ui.message); const reply = ui.sent[0];
  await click(f, reply, "quarantine");
  assert.equal(controls(reply.payload).find((c) => c.custom_id.endsWith(":quarantine-toggle")).disabled, true);
  const unready = await click(f, reply, "quarantine-toggle");
  assert.match(JSON.stringify(unready.received), /Önce jail kurulumunu/);
  const admin = f.member("Panel admin", [f.adminRole.id]);
  const other = source(f, admin.user); await panel.showJailPanel(other.message, "quarantine");
  await admin.roles.set([f.base.id]);
  const request = component(f, other.sent[0], "quarantine-age", admin.user);
  let opened = false; request.interaction.showModal = async () => { opened = true; };
  await panel.handleJailComponent(request.interaction);
  assert.equal(opened, false); assert.match(JSON.stringify(request.received), /yalnızca sunucu sahibi/);
});

test("jail reset clears quarantine approvals and pending work without removing case history", async () => {
  const f = fixture(); await quarantineSetup(f); joined(f.target);
  await api.handleJailMemberJoin(f.target); await api.releaseJail(f.guild, f.staff.id, f.target.id);
  await resetSetup(f);
  const settings = await api.getJailSettings(f.guild.id);
  assert.equal(settings.quarantineEnabled, false); assert.equal(settings.quarantineDays, 30); assert.equal(settings.quarantineSince, null);
  assert.equal(await quarantineRow(f), undefined);
  assert.equal((await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id))).length, 1);
});

test("age changes apply only to subsequent joins and keep existing quarantines", async () => {
  const f = fixture(); await quarantineSetup(f);
  const oldSince = new Date(Date.now() - 10 * day);
  await api.saveJailSettings(f.guild.id, { quarantineSince: oldSince });
  joined(f.target, 2, oldSince.getTime() + day); await api.handleJailMemberJoin(f.target);
  const previouslyAllowed = joined(f.member("Previously allowed"), 40, oldSince.getTime() + day);
  const changed = await api.saveJailSettings(f.guild.id, { quarantineDays: 60 });
  assert.ok(changed.quarantineSince.getTime() > oldSince.getTime());
  await api.sweepJails(f.client);
  assert.equal(await api.getJailEntry(f.guild.id, previouslyAllowed.id), undefined);
  assert.ok(await api.getJailEntry(f.guild.id, f.target.id));
  const next = joined(f.member("New eligible"), 40); await api.handleJailMemberJoin(next);
  assert.ok(await api.getJailEntry(f.guild.id, next.id));
});

test("forged quarantine toggle cannot change the global jail toggle from the main panel", async () => {
  const f = fixture(); await setup(f); const ui = source(f); await panel.showJailPanel(ui.message);
  const forged = component(f, ui.sent[0], "toggle");
  forged.interaction.customId = forged.interaction.customId.replace(/:toggle$/, ":quarantine-toggle");
  await panel.handleJailComponent(forged.interaction);
  const settings = await api.getJailSettings(f.guild.id);
  assert.equal(settings.enabled, true); assert.equal(settings.quarantineEnabled, false);
});

test('jail DM is sent once, category-style suppression prevents duplicates, and global off suppresses release', async () => {
 const { saveModerationDmSettings } = await import('../src/utils/moderationDmService.ts');
 const f = fixture(), dms = []; f.target.user.send = async p => dms.push(p);
 await setup(f); await jail(f);
 assert.equal(dms.length, 1);
 await api.reconcileJailMember(f.target); assert.equal(dms.length, 1);
 await api.releaseJail(f.guild, f.staff.id, f.target.id); assert.equal(dms.length, 2);
 await jail(f, { notifyDm: false }); assert.equal(dms.length, 2);
 await saveModerationDmSettings(f.guild.id, { enabled: false });
 await api.releaseJail(f.guild, f.staff.id, f.target.id); assert.equal(dms.length, 2);
});
