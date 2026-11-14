import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { and, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-unwarn-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const mod = await import("../src/utils/moderationActions.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { moderationCases, moderationCaseLogs, moderationSettings } = await import("../src/database/schema/index.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 930000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = {
    id: id(),
    name: "Unwarn Test Guild",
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

  return { guild, owner, bot, moderator, target, innocent };
}

function mockSource(user, guild) {
  let repliedPayload = null;
  return {
    user,
    guild,
    guildId: guild.id,
    async reply(payload) {
      repliedPayload = payload;
      return payload;
    },
    get payload() {
      return repliedPayload;
    }
  };
}

test("parseUnwarnInput parses case IDs, mentions and reasons correctly", () => {
  // Case ID number
  const parsedCase = mod.parseUnwarnInput(["5", "Hatalı", "uyarı"]);
  assert.equal(parsedCase?.caseNumber, 5);
  assert.equal(parsedCase?.targetId, undefined);
  assert.equal(parsedCase?.reason, "Hatalı uyarı");

  // Hash prefix case ID
  const parsedHash = mod.parseUnwarnInput(["#42", "Affedildi"]);
  assert.equal(parsedHash?.caseNumber, 42);
  assert.equal(parsedHash?.targetId, undefined);
  assert.equal(parsedHash?.reason, "Affedildi");

  // User ID only
  const userId = "920000000000000001";
  const parsedUser = mod.parseUnwarnInput([userId, "Yanlış", "işlem"]);
  assert.equal(parsedUser?.targetId, userId);
  assert.equal(parsedUser?.caseNumber, undefined);
  assert.equal(parsedUser?.reason, "Yanlış işlem");

  // User mention + case number
  const parsedBoth = mod.parseUnwarnInput([`<@${userId}>`, "12", "Af"]);
  assert.equal(parsedBoth?.targetId, userId);
  assert.equal(parsedBoth?.caseNumber, 12);
  assert.equal(parsedBoth?.reason, "Af");

  // Empty or invalid input
  assert.equal(mod.parseUnwarnInput([]), null);
  assert.equal(mod.parseUnwarnInput(["abc"]), null);
});

test("startUnwarnConfirmation rejects non-existent cases and users without warns", async () => {
  const { guild, moderator, innocent } = fixture();
  const source = mockSource(moderator.user, guild);

  // Ceza ID doesn't exist
  await mod.startUnwarnConfirmation(source, guild.client, {
    caseNumber: 9999,
    reason: "Deneme"
  });
  assert.match(source.payload.embeds[0].data.title, /Ceza Bulunamadı/);

  // User has no active warns
  await mod.startUnwarnConfirmation(source, guild.client, {
    targetId: innocent.id,
    reason: "Deneme"
  });
  assert.match(source.payload.embeds[0].data.title, /Aktif Uyarı Bulunamadı/);
});

test("startUnwarnConfirmation opens confirmation panel when valid warn exists", async () => {
  const { guild, moderator, target } = fixture();

  // Insert an active warn directly
  await db.insert(moderationCases).values({
    id: id(),
    guildId: guild.id,
    caseNumber: 1,
    globalCaseNumber: 100,
    type: "warn",
    targetId: target.id,
    moderatorId: moderator.id,
    reason: "Spam yaptı",
    status: "active",
    createdAt: new Date(),
    metadata: { warnCount: 1 }
  });

  const source = mockSource(moderator.user, guild);
  await mod.startUnwarnConfirmation(source, guild.client, {
    caseNumber: 1,
    reason: "Af talebi kabul edildi"
  });

  assert.equal(source.payload.ephemeral, false);
  const embed = source.payload.embeds[0].data;
  assert.match(embed.title, /uyarısını kaldırmak istiyor musun/);
  assert.equal(embed.color, 0x2ecc71); // Green

  const components = source.payload.components[0].components;
  assert.equal(components.length, 3);
  assert.equal(components[2].label, "Ceza DM");
  assert.equal(components[0].label, "Evet");
  assert.equal(components[1].label, "Hayır");
});

test("handleModerationComponent revokes warn and records unwarn case upon confirmation", async () => {
  const { guild, moderator, target } = fixture();
  const warnCaseId = id();

  // Create an active warn
  await db.insert(moderationCases).values({
    id: warnCaseId,
    guildId: guild.id,
    caseNumber: 2,
    globalCaseNumber: 101,
    type: "warn",
    targetId: target.id,
    moderatorId: moderator.id,
    reason: "Küfür",
    status: "active",
    createdAt: new Date(),
    metadata: { warnCount: 1 }
  });

  const source = mockSource(moderator.user, guild);
  await mod.startUnwarnConfirmation(source, guild.client, {
    caseNumber: 2,
    reason: "Uyarı haksız yere verildi"
  });

  const yesCustomId = source.payload.components[0].components[0].custom_id;
  assert.ok(mod.isModerationComponent(yesCustomId));

  let editedPayload = null;
  const buttonInteraction = {
    customId: yesCustomId,
    guild,
    user: moderator.user,
    async deferUpdate() {},
    async editReply(payload) {
      editedPayload = payload;
      return payload;
    },
    async reply() {}
  };

  await mod.handleModerationComponent(buttonInteraction, guild.client);

  assert.ok(editedPayload, "Interaction should be answered with completed embed");
  assert.match(editedPayload.embeds[0].data.title, /İşlem tamamlandı/);

  // Verify the original warn case is revoked
  const [revokedCase] = await db
    .select()
    .from(moderationCases)
    .where(eq(moderationCases.id, warnCaseId));

  assert.equal(revokedCase?.status, "revoked");
  assert.ok(revokedCase?.revokedAt);
  assert.equal(revokedCase?.revokedBy, moderator.id);

  // Verify unwarn case was logged
  const unwarnCases = await db
    .select()
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guild.id),
      eq(moderationCases.type, "unwarn")
    ));

  assert.equal(unwarnCases.length, 1);
  assert.equal(unwarnCases[0]?.status, "revoked");
  assert.equal(unwarnCases[0]?.targetId, target.id);
  assert.equal(unwarnCases[0]?.metadata?.revokedCaseNumber, 2);

  // Verify active warns count decreased to 0
  const activeWarns = await db
    .select()
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guild.id),
      eq(moderationCases.targetId, target.id),
      eq(moderationCases.type, "warn"),
      eq(moderationCases.status, "active")
    ));

  assert.equal(activeWarns.length, 0);
});

test("unwarning an already revoked case is rejected", async () => {
  const { guild, moderator, target } = fixture();

  // Insert a revoked warn
  await db.insert(moderationCases).values({
    id: id(),
    guildId: guild.id,
    caseNumber: 3,
    globalCaseNumber: 102,
    type: "warn",
    targetId: target.id,
    moderatorId: moderator.id,
    reason: "Eski ihlal",
    status: "revoked",
    revokedAt: new Date(),
    revokedBy: moderator.id,
    createdAt: new Date(),
    metadata: { warnCount: 1 }
  });

  const source = mockSource(moderator.user, guild);
  await mod.startUnwarnConfirmation(source, guild.client, {
    caseNumber: 3,
    reason: "Tekrar kaldırma denemesi"
  });

  assert.match(source.payload.embeds[0].data.title, /Uyarı Aktif Değil/);
});
