import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { and, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-sicil-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const sicil = await import("../src/utils/moderationHistoryPanel.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { moderationCases, moderationSettings } = await import("../src/database/schema/index.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 940000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = {
    id: id(),
    name: "Sicil Test Guild",
    ownerId: "",
    iconURL: () => picture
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
    const user = { id: id(), username: name, tag: `${name}#0000`, displayAvatarURL: () => picture, send: async () => {} };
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
  const regularUser = member("RegularUser", 0n, userRole);
  const target = member("Troublemaker", 0n, userRole);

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
      cache: new Collection([
        [moderator.id, moderator.user],
        [regularUser.id, regularUser.user],
        [target.id, target.user]
      ]),
      async fetch(userId) {
        const m = members.get(userId);
        return m?.user ?? { id: userId, username: "FetchedUser", tag: "FetchedUser#0000", displayAvatarURL: () => picture };
      }
    }
  };

  return { guild, owner, bot, moderator, regularUser, target };
}

function mockSource(user, guild) {
  let repliedPayload = null;
  return {
    user,
    guild,
    guildId: guild.id,
    channelId: "123456789012345678",
    deferred: false,
    replied: false,
    async reply(payload) {
      repliedPayload = payload;
      return payload;
    },
    async editReply(payload) {
      repliedPayload = payload;
      return payload;
    },
    get payload() {
      return repliedPayload;
    }
  };
}

test("getMemberModerationStats calculates correct total, active and type breakdown", async () => {
  const { guild, target, moderator } = fixture();

  // Insert multiple test cases for target
  await db.insert(moderationCases).values([
    {
      id: id(),
      guildId: guild.id,
      caseNumber: 1,
      globalCaseNumber: 100,
      type: "warn",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Warn 1",
      status: "active",
      createdAt: new Date(),
      metadata: {}
    },
    {
      id: id(),
      guildId: guild.id,
      caseNumber: 2,
      globalCaseNumber: 101,
      type: "warn",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Warn 2 (Revoked)",
      status: "revoked",
      createdAt: new Date(),
      metadata: {}
    },
    {
      id: id(),
      guildId: guild.id,
      caseNumber: 3,
      globalCaseNumber: 102,
      type: "mute",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Mute 1",
      status: "active",
      createdAt: new Date(),
      metadata: {}
    },
    {
      id: id(),
      guildId: guild.id,
      caseNumber: 4,
      globalCaseNumber: 103,
      type: "timeout",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Timeout 1",
      durationMs: 600_000,
      status: "active",
      createdAt: new Date(),
      metadata: {}
    },
    {
      id: id(),
      guildId: guild.id,
      caseNumber: 5,
      globalCaseNumber: 104,
      type: "ban",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Ban 1",
      status: "completed",
      createdAt: new Date(),
      metadata: {}
    }
  ]);

  const stats = await sicil.getMemberModerationStats(guild.id, target.id);
  assert.equal(stats.total, 5);
  assert.equal(stats.active, 3); // case 1, 3, 4
  assert.equal(stats.warnTotal, 2);
  assert.equal(stats.warnActive, 1);
  assert.equal(stats.muteTotal, 1);
  assert.equal(stats.muteActive, 1);
  assert.equal(stats.timeoutTotal, 1);
  assert.equal(stats.timeoutActive, 1);
  assert.equal(stats.banTotal, 1);
});

test("showModerationHistoryPanel allows self query but restricts querying others to staff", async () => {
  const { guild, regularUser, target, moderator } = fixture();

  // 1. Regular user queries themselves -> allowed
  const selfSource = mockSource(regularUser.user, guild);
  await sicil.showModerationHistoryPanel(selfSource, guild.client, regularUser.id, "all");
  assert.ok(selfSource.payload);
  assert.ok(selfSource.payload.components.length > 0);

  // 2. Regular user queries another user -> rejected
  const forbiddenSource = mockSource(regularUser.user, guild);
  await sicil.showModerationHistoryPanel(forbiddenSource, guild.client, target.id, "all");
  assert.ok(forbiddenSource.payload);
  const errorTitle = forbiddenSource.payload.components[0].components[0].content;
  assert.match(errorTitle, /Yetki Hatası/);

  // 3. Staff queries another user -> allowed
  const staffSource = mockSource(moderator.user, guild);
  await sicil.showModerationHistoryPanel(staffSource, guild.client, target.id, "all");
  assert.ok(staffSource.payload);
  assert.ok(staffSource.payload.components.length > 0);
});

test("buildModerationHistoryPayload handles filtering and pagination", async () => {
  const { guild, target, moderator } = fixture();

  const session = {
    id: "test-session-1",
    guildId: guild.id,
    ownerId: moderator.id,
    targetId: target.id,
    page: 1,
    filter: "all",
    revision: 0,
    expires: Date.now() + 60000,
    busy: false
  };

  // Build payload with "all" filter
  const allPayload = await sicil.buildModerationHistoryPayload(guild, moderator.user, target.user, session);
  assert.ok(allPayload.components.length > 0);

  // Switch filter to "active"
  session.filter = "active";
  const activePayload = await sicil.buildModerationHistoryPayload(guild, moderator.user, target.user, session);
  assert.ok(activePayload.components.length > 0);

  // Switch filter to "jail" (which has 0 cases)
  session.filter = "jail";
  const jailPayload = await sicil.buildModerationHistoryPayload(guild, moderator.user, target.user, session);
  assert.ok(jailPayload.components.length > 0);
  const containerText = JSON.stringify(jailPayload.components);
  assert.match(containerText, /herhangi bir ceza bulunamadı/);
});

test("handleModerationHistoryComponent rejects unauthorized interaction and handles detail view", async () => {
  const { guild, target, moderator, regularUser } = fixture();

  // Insert a test case for target in this guild
  await db.insert(moderationCases).values({
    id: id(),
    guildId: guild.id,
    caseNumber: 1,
    globalCaseNumber: 999,
    type: "warn",
    targetId: target.id,
    moderatorId: moderator.id,
    reason: "Test detayı için ceza",
    status: "active",
    createdAt: new Date(),
    metadata: {}
  });

  const staffSource = mockSource(moderator.user, guild);
  await sicil.showModerationHistoryPanel(staffSource, guild.client, target.id, "all");

  // Extract the filter custom_id to get the active session ID
  const filterRow = staffSource.payload.components[1];
  const filterCustomId = filterRow.components[0].custom_id;
  assert.ok(sicil.isModerationHistoryComponent(filterCustomId));

  const [, sessionId, revisionStr] = filterCustomId.split(":");

  // 1. Regular user clicks -> rejected with unauthorized notice
  let unauthorizedReply = null;
  const unauthorizedInteraction = {
    customId: `lexnay-sicil:${sessionId}:${revisionStr}:refresh`,
    guild,
    user: regularUser.user,
    isButton: () => true,
    isStringSelectMenu: () => false,
    async reply(payload) {
      unauthorizedReply = payload;
      return payload;
    },
    async deferUpdate() {}
  };

  await sicil.handleModerationHistoryComponent(unauthorizedInteraction, guild.client);
  assert.ok(unauthorizedReply);
  assert.match(JSON.stringify(unauthorizedReply), /Yetki Hatası/);

  // 2. Staff selects detail view for Case #1 -> detail breakdown returned
  let detailReply = null;
  const detailInteraction = {
    customId: `lexnay-sicil:${sessionId}:${revisionStr}:detail`,
    guild,
    user: moderator.user,
    values: ["1"],
    isButton: () => false,
    isStringSelectMenu: () => true,
    async reply(payload) {
      detailReply = payload;
      return payload;
    },
    async deferUpdate() {}
  };

  await sicil.handleModerationHistoryComponent(detailInteraction, guild.client);
  assert.ok(detailReply);
  assert.match(JSON.stringify(detailReply), /Ceza Detayı: #1/);
  assert.match(JSON.stringify(detailReply), /Global ID/);
});
