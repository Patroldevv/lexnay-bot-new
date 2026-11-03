import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-ceza-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const cezaDetail = await import("../src/utils/moderationCaseDetailPanel.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { moderationCaseLogs, moderationCases } = await import("../src/database/schema/index.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 950000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = {
    id: id(),
    name: "Ceza Bilgi Test Guild",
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
  const target = member("TargetUser", 0n, userRole);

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

test("parseCaseLookupInput parses local and global case numbers accurately", () => {
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["5"]), { number: 5, isGlobal: false });
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["#42"]), { number: 42, isGlobal: false });
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["global", "105"]), { number: 105, isGlobal: true });
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["global", "#105"]), { number: 105, isGlobal: true });
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["g", "88"]), { number: 88, isGlobal: true });
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["g:77"]), { number: 77, isGlobal: true });
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["global#99"]), { number: 99, isGlobal: true });
  assert.deepEqual(cezaDetail.parseCaseLookupInput(["100"], true), { number: 100, isGlobal: true });
  assert.equal(cezaDetail.parseCaseLookupInput([]), null);
  assert.equal(cezaDetail.parseCaseLookupInput(["invalid"]), null);
  assert.equal(cezaDetail.parseCaseLookupInput(["-5"]), null);
});

test("showModerationCaseDetail handles not found cases gracefully", async () => {
  const { guild, moderator } = fixture();
  const source = mockSource(moderator.user, guild);

  await cezaDetail.showModerationCaseDetail(source, guild.client, { number: 9999, isGlobal: false });
  assert.ok(source.payload);
  const text = JSON.stringify(source.payload);
  assert.match(text, /Ceza Bulunamadı/);
  assert.match(text, /#9999 numaralı ceza kaydı/);
});

test("showModerationCaseDetail respects permissions and displays case details", async () => {
  const { guild, target, moderator, regularUser } = fixture();

  const caseUuid = id();
  await db.insert(moderationCases).values({
    id: caseUuid,
    guildId: guild.id,
    caseNumber: 1,
    globalCaseNumber: 500,
    type: "warn",
    targetId: target.id,
    moderatorId: moderator.id,
    reason: "Gereksiz spam yapıldı",
    status: "active",
    createdAt: new Date(),
    metadata: {}
  });

  await db.insert(moderationCaseLogs).values({
    id: id(),
    caseId: caseUuid,
    guildId: guild.id,
    action: "warn",
    actorId: moderator.id,
    data: { reason: "Gereksiz spam yapıldı" },
    createdAt: new Date()
  });

  // 1. Regular user trying to view target's case -> Rejected
  const forbiddenSource = mockSource(regularUser.user, guild);
  await cezaDetail.showModerationCaseDetail(forbiddenSource, guild.client, { number: 1, isGlobal: false });
  assert.ok(forbiddenSource.payload);
  assert.match(JSON.stringify(forbiddenSource.payload), /Yetki Hatası/);

  // 2. Target user viewing their own case -> Allowed
  const targetSource = mockSource(target.user, guild);
  await cezaDetail.showModerationCaseDetail(targetSource, guild.client, { number: 1, isGlobal: false });
  assert.ok(targetSource.payload);
  assert.match(JSON.stringify(targetSource.payload), /Ceza Detayı: #1/);
  assert.match(JSON.stringify(targetSource.payload), /Gereksiz spam yapıldı/);

  // 3. Staff viewing target's case -> Allowed
  const staffSource = mockSource(moderator.user, guild);
  await cezaDetail.showModerationCaseDetail(staffSource, guild.client, { number: 1, isGlobal: false });
  assert.ok(staffSource.payload);
  const staffText = JSON.stringify(staffSource.payload);
  assert.match(staffText, /Ceza Detayı: #1/);
  assert.match(staffText, /Ceza İşlem Geçmişi/);
  assert.match(staffText, /Kopyalanabilir Bilgiler/);
});

test("showModerationCaseDetail supports global ID lookup across guilds", async () => {
  const { guild, target, moderator } = fixture();

  const foreignGuildId = id();
  const caseUuid = id();
  await db.insert(moderationCases).values({
    id: caseUuid,
    guildId: foreignGuildId,
    caseNumber: 99,
    globalCaseNumber: 777,
    type: "ban",
    targetId: target.id,
    moderatorId: moderator.id,
    reason: "Global ban test",
    status: "completed",
    createdAt: new Date(),
    metadata: {}
  });

  const staffSource = mockSource(moderator.user, guild);
  await cezaDetail.showModerationCaseDetail(staffSource, guild.client, { number: 777, isGlobal: true });
  assert.ok(staffSource.payload);
  const text = JSON.stringify(staffSource.payload);
  assert.match(text, /Ceza Detayı: #99/);
  assert.match(text, /Global: #777/);
  assert.match(text, /Global ban test/);
});

test("handleModerationCaseDetailComponent manages button interactions and refreshes", async () => {
  const { guild, target, moderator, regularUser } = fixture();

  const caseUuid = id();
  await db.insert(moderationCases).values({
    id: caseUuid,
    guildId: guild.id,
    caseNumber: 10,
    globalCaseNumber: 888,
    type: "timeout",
    targetId: target.id,
    moderatorId: moderator.id,
    reason: "Timeout detay testi",
    durationMs: 300_000,
    status: "active",
    createdAt: new Date(),
    metadata: {}
  });

  const staffSource = mockSource(moderator.user, guild);
  await cezaDetail.showModerationCaseDetail(staffSource, guild.client, { number: 10, isGlobal: false });

  // Extract session ID from action button
  const actionRow = staffSource.payload.components[1];
  const customId = actionRow.components[0].custom_id;
  assert.ok(cezaDetail.isModerationCaseDetailComponent(customId));
  const [, sessionId] = customId.split(":");

  // 1. Regular user clicks -> Unauthorized
  let unauthorizedReply = null;
  const unauthorizedInteraction = {
    customId: `lexnay-ceza:${sessionId}:refresh`,
    guild,
    user: regularUser.user,
    isButton: () => true,
    async reply(payload) {
      unauthorizedReply = payload;
      return payload;
    },
    async deferUpdate() {}
  };

  await cezaDetail.handleModerationCaseDetailComponent(unauthorizedInteraction, guild.client);
  assert.ok(unauthorizedReply);
  assert.match(JSON.stringify(unauthorizedReply), /Yetki Hatası/);

  // 2. Staff clicks refresh -> Updated payload
  let updatedPayload = null;
  const refreshInteraction = {
    customId: `lexnay-ceza:${sessionId}:refresh`,
    guild,
    user: moderator.user,
    isButton: () => true,
    async reply(payload) { return payload; },
    async update(payload) {
      updatedPayload = payload;
      return payload;
    },
    async deferUpdate() {}
  };

  await cezaDetail.handleModerationCaseDetailComponent(refreshInteraction, guild.client);
  assert.ok(updatedPayload);
  assert.match(JSON.stringify(updatedPayload), /Timeout detay testi/);

  // 3. Staff clicks sicil -> opens target's sicil panel
  let sicilOpened = null;
  const sicilInteraction = {
    customId: `lexnay-ceza:${sessionId}:sicil`,
    guild,
    user: moderator.user,
    isButton: () => true,
    async reply(payload) {
      sicilOpened = payload;
      return payload;
    },
    async update(payload) { return payload; },
    async deferUpdate() {}
  };

  await cezaDetail.handleModerationCaseDetailComponent(sicilInteraction, guild.client);
  assert.ok(sicilOpened);
  assert.match(JSON.stringify(sicilOpened), /Ceza Sicili/);
});
