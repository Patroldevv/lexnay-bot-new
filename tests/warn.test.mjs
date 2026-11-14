import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { and, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-warn-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const mod = await import("../src/utils/moderationActions.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { moderationCases, moderationCaseLogs, moderationSettings } = await import("../src/database/schema/index.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 920000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = {
    id: id(),
    name: "Warn Test Guild",
    ownerId: "",
    iconURL: () => picture,
    bans: { async fetch() { return null; } }
  };
  const members = new Collection();
  const roles = new Collection();

  function makeRole(name, position = 1) {
    const r = {
      id: id(),
      name,
      position,
      comparePositionTo(other) {
        return this.position - (other?.position ?? 0);
      }
    };
    roles.set(r.id, r);
    return r;
  }

  const botRole = makeRole("Lexnay Bot", 100);
  const modRole = makeRole("Mod", 50);
  const userRole = makeRole("User", 10);

  function member(name, bits = 0n, highestRole = userRole) {
    const user = { id: id(), username: name, displayAvatarURL: () => picture, send: async () => {} };
    const memberRoles = new Collection();
    memberRoles.set(highestRole.id, highestRole);
    const value = {
      id: user.id,
      user,
      guild,
      permissions: new PermissionsBitField(bits),
      roles: {
        highest: highestRole,
        cache: memberRoles
      }
    };
    members.set(value.id, value);
    return value;
  }

  const owner = member("ServerOwner", P.Administrator, makeRole("OwnerRole", 99));
  const bot = member("Lexnay", P.Administrator | P.ModerateMembers, botRole);
  const moderator = member("Staff", P.ModerateMembers, modRole);
  const target = member("Troublemaker", 0n, userRole);
  const innocent = member("Innocent", 0n, userRole);

  guild.ownerId = owner.id;
  guild.members = {
    me: bot,
    async fetch(input) {
      const targetId = typeof input === "string" ? input : input?.user;
      const res = members.get(targetId);
      if (!res) throw { code: 10007, message: "Unknown Member" };
      return res;
    },
    async fetchMe() { return bot; }
  };
  guild.client = {
    user: bot.user,
    guilds: {
      cache: new Collection([[guild.id, guild]]),
      async fetch(guildId) { return guildId === guild.id ? guild : null; }
    },
    users: {
      cache: new Collection([[moderator.id, moderator.user]]),
      async fetch(userId) {
        const m = members.get(userId);
        return m?.user ?? { id: userId, username: "FetchedUser", displayAvatarURL: () => picture };
      }
    }
  };

  return { guild, owner, bot, moderator, target, innocent, modRole, members };
}

function source(f, user = f.moderator.user) {
  const sent = [];
  return {
    sent,
    message: {
      guild: f.guild,
      guildId: f.guild.id,
      author: user,
      channelId: id(),
      async reply(payload) {
        const reply = { id: id(), payload };
        sent.push(reply);
        return reply;
      }
    }
  };
}

test("parseIdAndReason extracts user ID and normalizes reason", () => {
  const parsed = mod.parseIdAndReason(["<@123456789012345678>", "Spam", "yaptı"]);
  assert.equal(parsed?.targetId, "123456789012345678");
  assert.equal(parsed?.reason, "Spam yaptı");

  const invalid = mod.parseIdAndReason([]);
  assert.equal(invalid, null);
});

test("startWarnConfirmation creates confirmation panel for authorized staff", async () => {
  const f = fixture();
  const s = source(f);

  await mod.startWarnConfirmation(s.message, f.guild.client, {
    targetId: f.target.id,
    reason: "Kural ihlali"
  });

  assert.equal(s.sent.length, 1);
  const payload = s.sent[0].payload;
  assert.equal(payload.embeds?.length, 1);
  const embed = payload.embeds[0];
  assert.ok(embed.data.title?.includes("uyarmak istiyor musun?"));
  assert.equal(payload.components?.length, 1);
  const buttons = payload.components[0].components;
  assert.equal(buttons.length, 3);
  assert.equal(buttons[2].label, "Ceza DM");
  assert.ok(buttons[0].custom_id.includes(":yes"));
  assert.ok(buttons[1].custom_id.includes(":no"));
});

test("startWarnConfirmation rejects warning self or server owner", async () => {
  const f = fixture();
  const sSelf = source(f, f.moderator.user);

  await mod.startWarnConfirmation(sSelf.message, f.guild.client, {
    targetId: f.moderator.id,
    reason: "Kendini uyaramaz"
  });

  assert.equal(sSelf.sent.length, 1);
  assert.ok(sSelf.sent[0].payload.embeds[0].data.description.includes("Kendine işlem yapamazsın"));

  const sOwner = source(f, f.moderator.user);
  await mod.startWarnConfirmation(sOwner.message, f.guild.client, {
    targetId: f.owner.id,
    reason: "Ownerı uyaramaz"
  });

  assert.equal(sOwner.sent.length, 1);
  assert.ok(sOwner.sent[0].payload.embeds[0].data.description.includes("Sunucu sahibine işlem yapılamaz"));
});

test("handleModerationComponent creates active warn case upon approval", async () => {
  const f = fixture();
  const s = source(f);

  await mod.startWarnConfirmation(s.message, f.guild.client, {
    targetId: f.target.id,
    reason: "Reklam ve spam"
  });

  const payload = s.sent[0].payload;
  const yesButtonId = payload.components[0].components[0].custom_id;

  let updatePayload = null;
  const interaction = {
    customId: yesButtonId,
    user: f.moderator.user,
    guild: f.guild,
    deferred: false,
    replied: false,
    async deferUpdate() { this.deferred = true; },
    async editReply(reply) { updatePayload = reply; return reply; },
    async reply() {}
  };

  await mod.handleModerationComponent(interaction, f.guild.client);

  assert.ok(updatePayload, "Confirmation should edit message on success");
  assert.ok(updatePayload.embeds[0].data.title.includes("tamamlandı"));
  assert.ok(updatePayload.embeds[0].data.description.includes("Uyarı"));

  const cases = await db
    .select()
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, f.guild.id),
      eq(moderationCases.targetId, f.target.id),
      eq(moderationCases.type, "warn")
    ));

  assert.equal(cases.length, 1);
  assert.equal(cases[0].status, "active");
  assert.equal(cases[0].caseNumber, 1);
  assert.ok(cases[0].globalCaseNumber >= 1);
  assert.equal(cases[0].reason, "Reklam ve spam");

  const logs = await db
    .select()
    .from(moderationCaseLogs)
    .where(eq(moderationCaseLogs.caseId, cases[0].id));

  assert.equal(logs.length, 1);
  assert.equal(logs[0].action, "warn");
});

test("second warn increments active warn count", async () => {
  const f = fixture();
  const s1 = source(f);

  await mod.startWarnConfirmation(s1.message, f.guild.client, {
    targetId: f.target.id,
    reason: "İlk uyarı"
  });
  const yes1 = s1.sent[0].payload.components[0].components[0].custom_id;
  await mod.handleModerationComponent({
    customId: yes1,
    user: f.moderator.user,
    guild: f.guild,
    async deferUpdate() {},
    async editReply() {},
    async reply() {}
  }, f.guild.client);

  const s2 = source(f);
  await mod.startWarnConfirmation(s2.message, f.guild.client, {
    targetId: f.target.id,
    reason: "İkinci uyarı"
  });
  const confirmEmbed = s2.sent[0].payload.embeds[0];
  const activeWarnField = confirmEmbed.data.fields.find((field) => field.name.includes("Mevcut Aktif Uyarı"));
  assert.ok(activeWarnField, "Should display existing active warns in confirmation");
  assert.ok(activeWarnField.value.includes("1 uyarı"));

  const yes2 = s2.sent[0].payload.components[0].components[0].custom_id;
  let updatePayload2 = null;
  await mod.handleModerationComponent({
    customId: yes2,
    user: f.moderator.user,
    guild: f.guild,
    async deferUpdate() {},
    async editReply(reply) { updatePayload2 = reply; return reply; },
    async reply() {}
  }, f.guild.client);

  assert.ok(updatePayload2.embeds[0].data.description.includes("Toplam Aktif Uyarı: **2**"));
});

test('ceza DM off suppresses notification while a DM failure never cancels the warning', async () => {
 const { saveModerationDmSettings } = await import('../src/utils/moderationDmService.ts');
 const { sqlite } = await import('../src/database/index.ts');
 for (const enabled of [false, true]) {
  const f = fixture(); let sends = 0;
  f.target.user.send = async () => { sends++; throw { code: 50007 }; };
  await saveModerationDmSettings(f.guild.id, { enabled });
  const s = source(f); await mod.startWarnConfirmation(s.message, f.guild.client, { targetId: f.target.id, reason: 'Test' });
  const interaction = { customId: s.sent[0].payload.components[0].components[0].custom_id, user: f.moderator.user, guild: f.guild, deferUpdate: async () => {}, editReply: async () => {}, reply: async () => {} };
  await mod.handleModerationComponent(interaction, f.guild.client);
  assert.equal(sends, enabled ? 1 : 0);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM moderation_cases WHERE guild_id=? AND type=?').get(f.guild.id, 'warn').n, 1);
  assert.equal(sqlite.prepare('SELECT status FROM moderation_dm_deliveries WHERE guild_id=?').get(f.guild.id).status, enabled ? 'failed' : 'disabled');
 }
});

test('ban notification precedes the ban and explicitly describes a pending action', async () => {
 const f = fixture(), order = [], s = source(f);
 f.moderator.permissions = new PermissionsBitField(P.BanMembers);
 f.target.user.send = async p => { order.push('dm'); assert.match(JSON.stringify(p), /Uygulanacak/); };
 f.guild.bans.create = async () => { order.push('ban'); };
 await mod.startBanConfirmation(s.message, f.guild.client, { targetId: f.target.id, reason: 'Ban order test' });
 const i = { customId: s.sent[0].payload.components[0].components[0].custom_id, user: f.moderator.user, guild: f.guild, deferUpdate: async () => {}, editReply: async () => {}, reply: async () => {} };
 await mod.handleModerationComponent(i, f.guild.client);
 assert.deepEqual(order, ['dm', 'ban']);
});

test('expired tempban sends a removal notification only after unban succeeds', async () => {
 const f = fixture(), order = [];
 f.guild.bans.remove = async () => { order.push('unban'); };
 f.target.user.send = async p => { order.push('dm'); assert.match(JSON.stringify(p), /Kaldırıldı/); };
 await db.insert(moderationCases).values({ id: 'dm-expire-case', guildId: f.guild.id, caseNumber: 1, globalCaseNumber: 1, targetId: f.target.id, moderatorId: f.moderator.id, type: 'tempban', status: 'active', reason: 'expiry', durationMs: 1000, expiresAt: new Date(Date.now() - 60000) });
 assert.equal(await mod.sweepExpiredModerationCases(f.guild.client), 1);
 assert.deepEqual(order, ['unban', 'dm']);
 assert.equal(await mod.sweepExpiredModerationCases(f.guild.client), 0);
 assert.equal(order.length, 2);
});
