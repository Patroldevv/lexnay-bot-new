import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { and, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-cat-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const catModule = await import("../src/utils/punishmentCategories.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { moderationCaseLogs, moderationCases, moderationSettings } = await import("../src/database/schema/index.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 960000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = {
    id: id(),
    name: "Kategori Test Guild",
    ownerId: "",
    iconURL: () => picture,
    bans: {
      create: async () => {}
    }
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
    const user = {
      id: id(),
      username: name,
      tag: `${name}#0000`,
      displayAvatarURL: () => picture,
      send: async () => {}
    };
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
      },
      timeout: async () => {},
      kick: async () => {}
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

test("parseLadderString parses ladder steps and duration tokens accurately", () => {
  const ladder = catModule.parseLadderString("warn, timeout:10dk, mute:1st, kick, ban");
  assert.equal(ladder.length, 5);

  assert.equal(ladder[0]?.step, 1);
  assert.equal(ladder[0]?.action, "warn");

  assert.equal(ladder[1]?.step, 2);
  assert.equal(ladder[1]?.action, "timeout");
  assert.equal(ladder[1]?.durationMs, 10 * 60 * 1000);

  assert.equal(ladder[2]?.step, 3);
  assert.equal(ladder[2]?.action, "mute");
  assert.equal(ladder[2]?.durationMs, 60 * 60 * 1000);

  assert.equal(ladder[3]?.step, 4);
  assert.equal(ladder[3]?.action, "kick");

  assert.equal(ladder[4]?.step, 5);
  assert.equal(ladder[4]?.action, "ban");

  const summary = catModule.formatLadderSummary(ladder);
  assert.match(summary, /1\. Uyarı/);
  assert.match(summary, /2\. Zamanaşımı \(10dk\)/);
  assert.match(summary, /5\. Kalıcı Yasaklama/);
});

test("getPunishmentCategories, savePunishmentCategories, loadDefaultCategories, presets and isCategoryRequired persist correctly", async () => {
  const { guild } = fixture();

  let categories = await catModule.getPunishmentCategories(guild.id);
  assert.equal(categories.length, 0);

  let isReq = await catModule.isCategoryRequired(guild.id);
  assert.equal(isReq, false);

  const defaults = await catModule.loadDefaultCategories(guild.id);
  assert.equal(defaults.length, 11);

  const spamCategory = defaults.find((c) => c.id === "spam");
  assert.ok(spamCategory);
  assert.equal(spamCategory.ladder[0]?.action, "warn");
  assert.equal(spamCategory.ladder[1]?.action, "timeout");
  assert.equal(spamCategory.ladder[1]?.durationMs, 10 * 60 * 1000); // 10 dakika spam timeout

  categories = await catModule.getPunishmentCategories(guild.id);
  assert.equal(categories.length, 11);

  const katiCats = await catModule.loadPresetCategories(guild.id, "kati");
  assert.ok(katiCats.length >= 7);
  const katiSpam = katiCats.find((c) => c.id === "spam");
  assert.equal(katiSpam?.ladder[0]?.action, "timeout");
  assert.equal(katiSpam?.ladder[0]?.durationMs, 10 * 60 * 1000);

  const hafifCats = await catModule.loadPresetCategories(guild.id, "hafif");
  assert.ok(hafifCats.length >= 5);

  await catModule.clearPunishmentCategories(guild.id);
  categories = await catModule.getPunishmentCategories(guild.id);
  assert.equal(categories.length, 0);

  await catModule.resetPunishmentCategories(guild.id);
  categories = await catModule.getPunishmentCategories(guild.id);
  assert.equal(categories.length, 11);

  await catModule.setCategoryRequired(guild.id, true);
  isReq = await catModule.isCategoryRequired(guild.id);
  assert.equal(isReq, true);
});

test("calculateEscalation escalates through steps and caps at max step", () => {
  const category = {
    id: "reklam",
    name: "Reklam",
    enabled: true,
    ladder: [
      { step: 1, action: "warn" },
      { step: 2, action: "timeout", durationMs: 60 * 60 * 1000 },
      { step: 3, action: "ban" }
    ]
  };

  const first = catModule.calculateEscalation(category, 0);
  assert.equal(first.nextInfractionCount, 1);
  assert.equal(first.step.action, "warn");
  assert.equal(first.isMax, false);

  const second = catModule.calculateEscalation(category, 1);
  assert.equal(second.nextInfractionCount, 2);
  assert.equal(second.step.action, "timeout");
  assert.equal(second.step.durationMs, 60 * 60 * 1000);
  assert.equal(second.isMax, false);

  const third = catModule.calculateEscalation(category, 2);
  assert.equal(third.nextInfractionCount, 3);
  assert.equal(third.step.action, "ban");
  assert.equal(third.isMax, true);

  const fourth = catModule.calculateEscalation(category, 3);
  assert.equal(fourth.nextInfractionCount, 4);
  assert.equal(fourth.step.action, "ban");
  assert.equal(fourth.isMax, true);
});

test("getCategoryInfractionCount counts active infractions and ignores revoked cases", async () => {
  const { guild, moderator, target } = fixture();
  const categoryId = "spam";

  await db.insert(moderationCases).values([
    {
      id: "case-1",
      guildId: guild.id,
      caseNumber: 1,
      globalCaseNumber: 1,
      type: "warn",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Spam 1",
      status: "active",
      createdAt: new Date(),
      metadata: { categoryId, infractionCount: 1 }
    },
    {
      id: "case-2",
      guildId: guild.id,
      caseNumber: 2,
      globalCaseNumber: 2,
      type: "timeout",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Spam 2",
      status: "revoked",
      createdAt: new Date(),
      metadata: { categoryId, infractionCount: 2 }
    },
    {
      id: "case-3",
      guildId: guild.id,
      caseNumber: 3,
      globalCaseNumber: 3,
      type: "timeout",
      targetId: target.id,
      moderatorId: moderator.id,
      reason: "Farklı kategori",
      status: "active",
      createdAt: new Date(),
      metadata: { categoryId: "kufur", infractionCount: 1 }
    }
  ]);

  const count = await catModule.getCategoryInfractionCount(guild.id, target.id, categoryId);
  assert.equal(count, 1);
});

test("handleCategoryComponent routes select and execute confirmation", async () => {
  const { guild, moderator, target } = fixture();
  await catModule.loadDefaultCategories(guild.id);
  const categories = await catModule.getPunishmentCategories(guild.id);

  const sessionId = "sess-test-1";
  const session = {
    id: sessionId,
    guildId: guild.id,
    actorId: moderator.id,
    targetId: target.id,
    customReason: "Test ihlal notu",
    expires: Date.now() + 60000,
    busy: false,
    type: "execute"
  };
  catModule.registerCategorySession(session);

  let updatedPayload = null;
  const selectInteraction = {
    customId: `lexnay-cat:${sessionId}:select-cat`,
    isButton: () => false,
    isStringSelectMenu: () => true,
    values: ["reklam"],
    user: moderator.user,
    guild,
    update: async (payload) => { updatedPayload = payload; },
    deferUpdate: async () => {},
    reply: async () => {}
  };

  await catModule.handleCategoryComponent(selectInteraction, guild.client);
  assert.ok(updatedPayload);
  assert.equal(session.selectedCategoryId, "reklam");

  let timeoutCalledWith = null;
  target.timeout = async (ms) => { timeoutCalledWith = ms; };

  let completedPayload = null;
  const executeInteraction = {
    customId: `lexnay-cat:${sessionId}:confirm-execute`,
    isButton: () => true,
    isStringSelectMenu: () => false,
    user: moderator.user,
    guild,
    update: async (payload) => { completedPayload = payload; },
    editReply: async (payload) => { completedPayload = payload; },
    deferUpdate: async () => {},
    reply: async () => {}
  };

  await catModule.handleCategoryComponent(executeInteraction, guild.client);
  assert.ok(completedPayload);
  assert.match(JSON.stringify(completedPayload), /Ceza Başarıyla Uygulandı/);

  const [savedCase] = await db
    .select()
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guild.id),
      eq(moderationCases.targetId, target.id)
    ));

  assert.ok(savedCase);
  assert.equal(savedCase.metadata.categoryId, "reklam");
  assert.equal(savedCase.metadata.infractionCount, 1);
});

test("buildCategoryDetailPayload generates components V2 layout and handleCategoryComponent handles detail toggling", async () => {
  const { guild, moderator } = fixture();
  await catModule.loadDefaultCategories(guild.id);
  const categories = await catModule.getPunishmentCategories(guild.id);
  const category = categories[0];
  assert.ok(category);

  const sessionId = "sess-manage-1";
  const session = {
    id: sessionId,
    guildId: guild.id,
    actorId: moderator.id,
    expires: Date.now() + 60000,
    busy: false,
    type: "manage",
    page: 0
  };
  catModule.registerCategorySession(session);

  const detailPayload = catModule.buildCategoryDetailPayload(guild, moderator.user, category, sessionId);
  assert.ok(detailPayload);
  assert.equal(detailPayload.components[0].type, 17);
  assert.match(JSON.stringify(detailPayload), /Kategori Detayı/);

  // Test toggling category enabled via button
  let toggledPayload = null;
  const toggleInteraction = {
    customId: `lexnay-cat:${sessionId}:toggle-cat:${category.id}`,
    isButton: () => true,
    isStringSelectMenu: () => false,
    user: moderator.user,
    guild,
    update: async (payload) => { toggledPayload = payload; },
    deferUpdate: async () => {},
    reply: async () => {}
  };

  await catModule.handleCategoryComponent(toggleInteraction, guild.client);
  assert.ok(toggledPayload);

  let updatedCategories = await catModule.getPunishmentCategories(guild.id);
  const toggledCat = updatedCategories.find((c) => c.id === category.id);
  assert.equal(toggledCat.enabled, false);

  // Test deleting category via button
  let deletedPayload = null;
  const deleteInteraction = {
    customId: `lexnay-cat:${sessionId}:delete-cat:${category.id}`,
    isButton: () => true,
    isStringSelectMenu: () => false,
    user: moderator.user,
    guild,
    update: async (payload) => { deletedPayload = payload; },
    deferUpdate: async () => {},
    reply: async () => {}
  };

  await catModule.handleCategoryComponent(deleteInteraction, guild.client);
  assert.ok(deletedPayload);

  updatedCategories = await catModule.getPunishmentCategories(guild.id);
  assert.equal(updatedCategories.some((c) => c.id === category.id), false);
});
