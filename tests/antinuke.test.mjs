import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AuditLogEvent,
  Collection,
  PermissionsBitField,
  PermissionFlagsBits as P
} from "discord.js";
import { and, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-an-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const antiNukeService = await import("../src/utils/antiNukeService.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { antinukeSettings, moderationCases } = await import("../src/database/schema/index.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 980000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const banCalls = [];
  const guild = {
    id: id(),
    name: "AntiNuke Test Guild",
    ownerId: "",
    iconURL: () => picture,
    bans: {
      create: async (targetId, options) => {
        banCalls.push({ targetId, options });
      }
    },
    channels: {
      cache: new Collection()
    },
    roles: {
      cache: new Collection()
    }
  };

  const members = new Collection();
  const roles = new Collection();

  function makeRole(name, position = 1, permissions = 0n) {
    const r = {
      id: id(),
      name,
      position,
      permissions: new PermissionsBitField(permissions),
      guild,
      comparePositionTo(other) {
        return this.position - (other?.position ?? 0);
      },
      setPermissions: async (newPerms) => {
        r.permissions = new PermissionsBitField(newPerms);
      }
    };
    roles.set(r.id, r);
    guild.roles.cache.set(r.id, r);
    return r;
  }

  const botRole = makeRole("Lexnay Bot", 100, P.Administrator);
  const adminRole = makeRole("Admin", 60, P.Administrator);
  const rogueRole = makeRole("RogueStaff", 40, P.ManageChannels | P.ManageRoles | P.BanMembers | P.KickMembers);
  const normalRole = makeRole("Member", 10, 0n);

  function member(name, bits = 0n, highestRole = normalRole) {
    const user = {
      id: id(),
      username: name,
      tag: `${name}#0000`,
      bot: false,
      displayAvatarURL: () => picture,
      send: async () => {}
    };
    const memberRoles = new Collection();
    memberRoles.set(highestRole.id, highestRole);
    const removedRoles = [];
    const m = {
      id: user.id,
      user,
      guild,
      permissions: new PermissionsBitField(bits),
      roles: {
        highest: highestRole,
        cache: memberRoles,
        remove: async (toRemove) => {
          if (Array.isArray(toRemove) || toRemove instanceof Collection) {
            for (const r of toRemove.values ? toRemove.values() : toRemove) {
              memberRoles.delete(r.id);
              removedRoles.push(r.id);
            }
          }
        }
      },
      kick: async () => {},
      ban: async () => {}
    };
    members.set(m.id, m);
    return { member: m, removedRoles };
  }

  const owner = member("ServerOwner", P.Administrator, makeRole("OwnerRole", 99, P.Administrator)).member;
  const bot = member("Lexnay", P.Administrator, botRole).member;
  bot.user.bot = true;

  const rogue = member("RogueAdmin", P.ManageChannels | P.ManageRoles | P.BanMembers | P.KickMembers, rogueRole);
  const trustedAdmin = member("TrustedAdmin", P.Administrator, adminRole).member;

  guild.ownerId = owner.id;
  guild.members = {
    me: bot,
    cache: members,
    async fetch(input) {
      const targetId = typeof input === "string" ? input : input?.user;
      const res = members.get(targetId);
      if (!res) throw { code: 10007, message: "Unknown Member" };
      return res;
    },
    async fetchMe() { return bot; }
  };

  const client = {
    user: bot.user,
    guilds: {
      cache: new Collection([[guild.id, guild]]),
      fetch: async (gId) => gId === guild.id ? guild : null
    },
    users: {
      cache: new Collection([
        [bot.id, bot.user],
        [owner.id, owner.user],
        [rogue.member.id, rogue.member.user],
        [trustedAdmin.id, trustedAdmin.user]
      ]),
      fetch: async (uId) => members.get(uId)?.user ?? null
    }
  };

  guild.client = client;

  return { guild, client, owner, bot, rogue, trustedAdmin, banCalls, makeRole, member };
}

test("getAntinukeSettings returns defaults and saveAntinukeSettings persists updates", async () => {
  const { guild } = fixture();

  let settings = await antiNukeService.getAntinukeSettings(guild.id);
  assert.equal(settings.enabled, false);
  assert.equal(settings.action, "roles_remove");
  assert.equal(settings.channelDeleteLimit, 3);
  assert.equal(settings.banLimit, 3);

  const updated = await antiNukeService.saveAntinukeSettings(guild.id, {
    enabled: true,
    action: "ban",
    channelDeleteLimit: 5,
    whitelistUserIds: ["123456"]
  });

  assert.equal(updated.enabled, true);
  assert.equal(updated.action, "ban");
  assert.equal(updated.channelDeleteLimit, 5);
  assert.deepEqual(updated.whitelistUserIds, ["123456"]);

  settings = await antiNukeService.getAntinukeSettings(guild.id);
  assert.equal(settings.enabled, true);
  assert.equal(settings.action, "ban");
  assert.equal(settings.channelDeleteLimit, 5);
  assert.deepEqual(settings.whitelistUserIds, ["123456"]);
});

test("isBypassed respects server owner, bot itself, whitelist users and whitelist roles", async () => {
  const { guild, owner, bot, rogue, trustedAdmin } = fixture();

  const settings = {
    ...antiNukeService.defaultAntinukeSettings(guild.id),
    enabled: true,
    whitelistUserIds: [trustedAdmin.id],
    whitelistRoleIds: []
  };

  // Owner is bypassed
  assert.equal(antiNukeService.isBypassed(guild, owner.id, settings, bot.id), true);

  // Bot itself is bypassed
  assert.equal(antiNukeService.isBypassed(guild, bot.id, settings, bot.id), true);

  // Whitelisted user is bypassed
  assert.equal(antiNukeService.isBypassed(guild, trustedAdmin.id, settings, bot.id), true);

  // Rogue admin is not bypassed
  assert.equal(antiNukeService.isBypassed(guild, rogue.member.id, settings, bot.id), false);
});

test("recordAndCheckRateLimit triggers sliding window threshold", () => {
  const guildId = id();
  const executorId = id();

  // Limit 3 within 10 seconds
  assert.equal(antiNukeService.recordAndCheckRateLimit(guildId, executorId, "channel_delete", 3, 10), false); // 1
  assert.equal(antiNukeService.recordAndCheckRateLimit(guildId, executorId, "channel_delete", 3, 10), false); // 2
  assert.equal(antiNukeService.recordAndCheckRateLimit(guildId, executorId, "channel_delete", 3, 10), false); // 3
  assert.equal(antiNukeService.recordAndCheckRateLimit(guildId, executorId, "channel_delete", 3, 10), true);  // 4 -> Triggered!
});

test("hasDangerousPermissionAdded accurately detects permission escalation", () => {
  const normalPerms = P.SendMessages | P.ViewChannel;
  const adminPerms = normalPerms | P.Administrator;
  const manageRolesPerms = normalPerms | P.ManageRoles;

  // Adding Administrator is dangerous
  assert.equal(antiNukeService.hasDangerousPermissionAdded(normalPerms, adminPerms), true);

  // Adding ManageRoles is dangerous
  assert.equal(antiNukeService.hasDangerousPermissionAdded(normalPerms, manageRolesPerms), true);

  // Normal change (adding EmbedLinks) is not dangerous
  assert.equal(antiNukeService.hasDangerousPermissionAdded(normalPerms, normalPerms | P.EmbedLinks), false);
});

test("handleAuditLogEntryForAntinuke penalizes rogue user and increments stats when limit breached", async () => {
  const { guild, client, rogue } = fixture();

  await antiNukeService.saveAntinukeSettings(guild.id, {
    enabled: true,
    action: "roles_remove",
    channelDeleteLimit: 2,
    windowSeconds: 10
  });

  const entry = {
    id: id(),
    action: AuditLogEvent.ChannelDelete,
    executorId: rogue.member.id,
    targetId: id(),
    createdTimestamp: Date.now()
  };

  // 1st channel delete
  await antiNukeService.handleAuditLogEntryForAntinuke(entry, guild, client);
  assert.equal(rogue.removedRoles.length, 0);

  // 2nd channel delete
  await antiNukeService.handleAuditLogEntryForAntinuke(entry, guild, client);
  assert.equal(rogue.removedRoles.length, 0);

  // 3rd channel delete -> Limit breached (limit: 2)!
  await antiNukeService.handleAuditLogEntryForAntinuke(entry, guild, client);

  // Rogue admin's roles should be removed
  assert.ok(rogue.removedRoles.length > 0);

  // Stats should be updated
  const settings = await antiNukeService.getAntinukeSettings(guild.id);
  assert.equal(settings.incidentCount, 1);
  assert.equal(settings.lastIncidentUserId, rogue.member.id);
  assert.equal(settings.lastIncidentType, "channel_delete");

  // Moderation case should be recorded
  const [modCase] = await db
    .select()
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guild.id),
      eq(moderationCases.targetId, rogue.member.id)
    ));
  assert.ok(modCase);
  assert.equal(modCase.metadata.antinuke, true);
  assert.equal(modCase.metadata.triggerType, "channel_delete");
});

test("handleAntinukeBotJoin immediately bans unauthorized bot and penalizes the inviter", async () => {
  const { guild, client, rogue, banCalls } = fixture();

  await antiNukeService.saveAntinukeSettings(guild.id, {
    enabled: true,
    action: "roles_remove",
    botAddProtect: true
  });

  const rogueBotUser = {
    id: id(),
    username: "MaliciousRaidBot",
    tag: "MaliciousRaidBot#0000",
    bot: true
  };

  let botBanned = false;
  const rogueBotMember = {
    id: rogueBotUser.id,
    user: rogueBotUser,
    guild,
    ban: async () => { botBanned = true; },
    kick: async () => {}
  };

  guild.fetchAuditLogs = async ({ type }) => {
    if (type === AuditLogEvent.BotAdd) {
      return {
        entries: new Collection([[
          id(),
          {
            targetId: rogueBotUser.id,
            executorId: rogue.member.id,
            createdTimestamp: Date.now()
          }
        ]])
      };
    }
    return { entries: new Collection() };
  };

  await antiNukeService.handleAntinukeBotJoin(rogueBotMember, client);

  // The rogue bot should be banned
  assert.equal(botBanned, true);

  // The rogue staff inviter should be stripped of roles
  assert.ok(rogue.removedRoles.length > 0);
});

test("handleAntinukeRoleUpdate reverts dangerous permissions and penalizes executor", async () => {
  const { guild, client, rogue, makeRole } = fixture();

  await antiNukeService.saveAntinukeSettings(guild.id, {
    enabled: true,
    action: "roles_remove",
    roleUpdateProtect: true
  });

  const targetRole = makeRole("MemberRole", 10, P.SendMessages);
  const beforeRole = {
    ...targetRole,
    permissions: new PermissionsBitField(P.SendMessages)
  };
  const afterRole = {
    ...targetRole,
    permissions: new PermissionsBitField(P.SendMessages | P.Administrator) // Rogue admin escalated role to Admin!
  };

  guild.fetchAuditLogs = async ({ type }) => {
    if (type === AuditLogEvent.RoleUpdate) {
      return {
        entries: new Collection([[
          id(),
          {
            targetId: targetRole.id,
            executorId: rogue.member.id,
            createdTimestamp: Date.now()
          }
        ]])
      };
    }
    return { entries: new Collection() };
  };

  await antiNukeService.handleAntinukeRoleUpdate(beforeRole, afterRole, client);

  // The permissions on targetRole should be reverted
  assert.equal((targetRole.permissions.bitfield & P.Administrator) === 0n, true);

  // The rogue admin's roles should be stripped
  assert.ok(rogue.removedRoles.length > 0);
});

test("notifyAdminsAntinuke dispatches emergency alert DMs to owner and admins", async () => {
  const { guild, client, owner, rogue } = fixture();

  const ownerDms = [];
  owner.user.send = async (payload) => {
    ownerDms.push(payload);
  };

  const notified = await antiNukeService.notifyAdminsAntinuke(guild, client, {
    executorId: rogue.member.id,
    executorTag: rogue.member.user.tag,
    triggerType: "channel_delete",
    action: "roles_remove",
    penaltySuccess: true,
    extraInfo: "3 kanal 10 saniyede silindi"
  });

  assert.ok(notified.includes(owner.id));
  assert.equal(ownerDms.length, 1);
  assert.match(ownerDms[0].content, /ACİL GÜVENLİK ALARMI • ANTİ-NUKE/);
  assert.match(ownerDms[0].content, /Toplu Kanal Silme/);
  assert.match(ownerDms[0].content, /Rolleri Alma \(Yetki Sıfırlama\)/);
  assert.match(ownerDms[0].content, /RogueAdmin/);
});

test("isExecutorBypassed fetches evicted members when whitelistRoleIds is configured", async () => {
  const f = fixture();
  const { guild, client, bot, makeRole, rolePermissions } = f;
  const whitelistedRole = makeRole("WhitelistedMod", 45, P.ManageChannels);
  const evictedUser = {
    id: id(),
    username: "EvictedStaff",
    tag: "EvictedStaff#0000",
    bot: false,
    displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png"
  };

  const fetchedMember = {
    id: evictedUser.id,
    user: evictedUser,
    guild,
    permissions: new PermissionsBitField(P.ManageChannels),
    roles: {
      highest: whitelistedRole,
      cache: new Collection([[whitelistedRole.id, whitelistedRole]])
    }
  };

  // Member is NOT in guild.members.cache (e.g. evicted by cache sweeper), only available via fetch.
  const originalFetch = guild.members.fetch;
  let fetchCalls = 0;
  guild.members.fetch = async (input) => {
    const targetId = typeof input === "string" ? input : input?.user;
    if (targetId === evictedUser.id) {
      fetchCalls += 1;
      return fetchedMember;
    }
    return originalFetch(input);
  };

  const settings = await antiNukeService.saveAntinukeSettings(guild.id, {
    enabled: true,
    channelDeleteLimit: 2,
    whitelistRoleIds: [whitelistedRole.id]
  });

  // Sync isBypassed sees only cache; async isExecutorBypassed fetches and bypasses cleanly.
  assert.equal(antiNukeService.isBypassed(guild, evictedUser.id, settings, bot.id), false);
  assert.equal(await antiNukeService.isExecutorBypassed(guild, evictedUser.id, settings, bot.id), true);
  assert.equal(fetchCalls, 1);
  void rolePermissions;

  // Triggering enough audit events must not create any moderation case when bypassed via fetched role.
  const beforeCases = await db.select().from(moderationCases);
  for (let i = 0; i < 4; i++) {
    await antiNukeService.handleAuditLogEntryForAntinuke({
      action: AuditLogEvent.ChannelDelete,
      executorId: evictedUser.id,
      target: { id: id(), name: `chan-${i}` },
      createdTimestamp: Date.now()
    }, guild, client);
  }
  const afterCases = await db.select().from(moderationCases);
  assert.equal(afterCases.length, beforeCases.length);
});
