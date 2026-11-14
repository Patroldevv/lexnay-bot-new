import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuditLogEvent, Collection, MessageFlags, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { desc, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-member-leave-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const { db, closeDatabase } = await import("../src/database/index.ts");
const { memberLeaveLogs } = await import("../src/database/schema/index.ts");
const { createModerationCaseAtomic } = await import("../src/utils/moderationCaseStore.ts");
const { recordMemberLeave, correlateLeaveFromAuditEntry, correlateLeaveFromBanAdd } = await import("../src/utils/memberLeaveService.ts");
const { buildGuildLeaveListPanel, buildUserLeavePanel, handleMemberLeaveComponent, isMemberLeaveComponent } = await import("../src/utils/memberLeavePanel.ts");
const { saveModerationManagerRoleIds } = await import("../src/utils/moderationActions.ts");
const interactionCreate = (await import("../src/events/interactionCreate.ts")).default;
const guildMemberRemove = (await import("../src/events/guildMemberRemove.ts")).default;
const guildAuditLogEntryCreate = (await import("../src/events/guildAuditLogEntryCreate.ts")).default;
const guildBanAdd = (await import("../src/events/guildBanAdd.ts")).default;
const nedenCommand = (await import("../src/commands/Moderasyon +/neden.ts")).default;
const nedenAramizdaCommand = (await import("../src/commands/Moderasyon +/neden-aramızda-değil.ts")).default;

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let seq = 960000000000000000n;
const nextId = () => String(++seq);
const avatarUrl = "https://cdn.discordapp.com/embed/avatars/0.png";

function makeGuildFixture(options = {}) {
  const guildId = nextId();
  const ownerId = options.ownerId ?? nextId();
  const members = new Collection();
  const bans = new Collection();
  const banAuditEntries = new Collection();
  const kickAuditEntries = new Collection();

  const botPermissions = options.botPermissions ?? [P.ViewAuditLog, P.BanMembers, P.KickMembers, P.ManageGuild];
  const botMember = {
    id: "999999999999999999",
    user: { id: "999999999999999999", tag: "Lexnay#0000", displayAvatarURL: () => avatarUrl },
    permissions: new PermissionsBitField(botPermissions)
  };

  const guild = {
    id: guildId,
    name: options.name ?? "Leave Test Server",
    ownerId,
    iconURL: () => avatarUrl,
    members: {
      me: botMember,
      cache: members,
      fetch: async (id) => members.get(id) ?? null,
      fetchMe: async () => botMember
    },
    bans: {
      fetch: async (id) => {
        const found = bans.get(id);
        if (!found) throw { code: 10026, message: "Unknown Ban" };
        return found;
      }
    },
    fetchAuditLogs: async ({ type }) => {
      if (!botMember.permissions.has(P.ViewAuditLog)) {
        throw { code: 50013, message: "Missing Permissions" };
      }
      if (type === AuditLogEvent.MemberBanAdd) {
        return { entries: banAuditEntries };
      }
      if (type === AuditLogEvent.MemberKick) {
        return { entries: kickAuditEntries };
      }
      return { entries: new Collection() };
    }
  };

  function makeMember(name, bits = 0n, roleIds = []) {
    const uid = nextId();
    const user = {
      id: uid,
      username: name,
      tag: `${name}#0000`,
      bot: false,
      displayAvatarURL: () => avatarUrl
    };
    const roleMap = new Collection(roleIds.map((rid) => [rid, { id: rid }]));
    const member = {
      id: uid,
      user,
      guild,
      joinedAt: new Date(Date.now() - 86_400_000),
      joinedTimestamp: Date.now() - 86_400_000,
      permissions: new PermissionsBitField(bits),
      roles: { cache: roleMap }
    };
    members.set(uid, member);
    return member;
  }

  const client = {
    user: botMember.user,
    guilds: {
      cache: new Collection([[guild.id, guild]]),
      fetch: async (id) => (id === guild.id ? guild : null)
    },
    users: {
      cache: new Collection(),
      fetch: async () => null
    }
  };
  guild.client = client;

  return { guild, client, members, bans, banAuditEntries, kickAuditEntries, makeMember, botMember };
}

function collectNodeTypes(payload) {
  const types = [];
  const customIds = [];
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node.type === "number") types.push(node.type);
    if (typeof node.custom_id === "string") customIds.push(node.custom_id);
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  }
  walk(payload);
  return { types, customIds };
}

test("recordMemberLeave accurately classifies left, kicked, banned, and unknown", async () => {
  // 1. Self leave when ViewAuditLog is allowed and no kick/ban entry exists
  const f = makeGuildFixture();
  const selfLeaver = f.makeMember("SelfLeaver");
  f.members.delete(selfLeaver.id);
  const leftRow = await recordMemberLeave(selfLeaver, { now: new Date("2026-11-10T10:00:00Z") });
  assert.ok(leftRow);
  assert.equal(leftRow.reasonType, "left");

  // 2. Kicked with audit log + moderation case enrichment
  const kickedUser = f.makeMember("KickedUser");
  f.members.delete(kickedUser.id);
  const mod = f.makeMember("Moderator", P.KickMembers);
  const kickAt = new Date("2026-11-10T10:05:00Z");
  const kickCase = createModerationCaseAtomic({
    guildId: f.guild.id,
    type: "kick",
    targetId: kickedUser.id,
    moderatorId: mod.id,
    reason: "Ses kanalında taşkınlık",
    status: "completed",
    createdAt: kickAt
  });
  const kickAuditId = nextId();
  f.kickAuditEntries.set(kickAuditId, {
    id: kickAuditId,
    action: AuditLogEvent.MemberKick,
    target: { id: kickedUser.id },
    executorId: mod.id,
    reason: "Audit kick reason",
    createdTimestamp: kickAt.getTime()
  });

  const kickRow = await recordMemberLeave(kickedUser, { now: kickAt });
  assert.ok(kickRow);
  assert.equal(kickRow.reasonType, "kicked");
  assert.equal(kickRow.reason, "Ses kanalında taşkınlık");
  assert.equal(kickRow.moderatorId, mod.id);
  assert.equal(kickRow.caseNumber, kickCase.caseNumber);
  assert.equal(kickRow.auditEntryId, kickAuditId);

  // If the same user rejoins later and leaves voluntarily, the old kickAuditId must NOT be reused!
  const laterLeftRow = await recordMemberLeave(kickedUser, { now: new Date("2026-11-10T10:15:00Z") });
  assert.ok(laterLeftRow);
  assert.equal(laterLeftRow.reasonType, "left");
  assert.equal(laterLeftRow.auditEntryId, null);

  // 3. Banned via ban list & MemberBanAdd audit log
  const bannedUser = f.makeMember("BannedUser");
  f.members.delete(bannedUser.id);
  const banAt = new Date("2026-11-10T10:20:00Z");
  f.bans.set(bannedUser.id, { user: bannedUser.user, reason: "Kalıcı spam banı" });
  const banAuditId = nextId();
  f.banAuditEntries.set(banAuditId, {
    id: banAuditId,
    action: AuditLogEvent.MemberBanAdd,
    target: { id: bannedUser.id },
    executorId: mod.id,
    reason: "Kalıcı spam banı",
    createdTimestamp: banAt.getTime()
  });
  const banRow = await recordMemberLeave(bannedUser, { now: banAt });
  assert.ok(banRow);
  assert.equal(banRow.reasonType, "banned");
  assert.equal(banRow.reason, "Kalıcı spam banı");
  assert.equal(banRow.moderatorId, mod.id);

  // 4. Unknown when bot lacks ViewAuditLog and no ban/case evidence exists
  const blindFixture = makeGuildFixture({ botPermissions: [P.SendMessages] });
  const unknownUser = blindFixture.makeMember("MysteryLeaver");
  blindFixture.members.delete(unknownUser.id);
  const unknownRow = await recordMemberLeave(unknownUser);
  assert.ok(unknownRow);
  assert.equal(unknownRow.reasonType, "unknown");
  assert.equal(unknownRow.hasAuditPermission, 0);
});

test("delayed GuildAuditLogEntryCreate and GuildBanAdd events upgrade recent leave records", async () => {
  const f = makeGuildFixture({ botPermissions: [P.SendMessages, P.BanMembers] });
  const userA = f.makeMember("DelayedKick");
  const mod = f.makeMember("ModUser", P.KickMembers | P.BanMembers);
  f.members.delete(userA.id);

  // Simulate GuildMemberRemove firing BEFORE audit entry is created
  await guildMemberRemove.execute(f.client, userA);
  const [beforeAudit] = await db
    .select()
    .from(memberLeaveLogs)
    .where(eq(memberLeaveLogs.userId, userA.id))
    .orderBy(desc(memberLeaveLogs.leftAt))
    .limit(1);
  assert.equal(beforeAudit.reasonType, "unknown");

  // Delayed audit entry arrives
  const auditId = nextId();
  await guildAuditLogEntryCreate.execute(
    f.client,
    {
      id: auditId,
      action: AuditLogEvent.MemberKick,
      target: { id: userA.id },
      executorId: mod.id,
      reason: "Sonradan gelen denetim kaydı",
      createdTimestamp: Date.now()
    },
    f.guild
  );

  const [afterAudit] = await db
    .select()
    .from(memberLeaveLogs)
    .where(eq(memberLeaveLogs.id, beforeAudit.id));
  assert.equal(afterAudit.reasonType, "kicked");
  assert.equal(afterAudit.reason, "Sonradan gelen denetim kaydı");
  assert.equal(afterAudit.moderatorId, mod.id);

  // Also test GuildBanAdd upgrading a recent "unknown" leave without audit log permission
  const userB = f.makeMember("DelayedBan");
  f.members.delete(userB.id);
  await recordMemberLeave(userB);
  await guildBanAdd.execute(f.client, { guild: f.guild, user: userB.user, reason: "Ban event sebebi" });

  const [afterBanEvent] = await db
    .select()
    .from(memberLeaveLogs)
    .where(eq(memberLeaveLogs.userId, userB.id))
    .orderBy(desc(memberLeaveLogs.leftAt))
    .limit(1);
  assert.equal(afterBanEvent.reasonType, "banned");
  assert.equal(afterBanEvent.reason, "Ban event sebebi");
  void correlateLeaveFromAuditEntry;
  void correlateLeaveFromBanAdd;
});

test("Components V2 panels support authorization, fallback history, pagination, and filtering via interactionCreate", async () => {
  const f = makeGuildFixture({ name: "V2 Panel Guild" });
  const modRoleId = nextId();
  await saveModerationManagerRoleIds(f.guild.id, [modRoleId]);

  const regularMember = f.makeMember("RegularMember");
  const modMember = f.makeMember("ModManager", 0n, [modRoleId]);

  // Create 5 departures so server list pagination triggers (> 4 items per page)
  for (let i = 0; i < 5; i++) {
    const leaver = f.makeMember(`Leaver-${i}`);
    f.members.delete(leaver.id);
    const leftTime = new Date(Date.now() - (5 - i) * 10_000);
    if (i === 0) {
      createModerationCaseAtomic({
        guildId: f.guild.id,
        type: "kick",
        targetId: leaver.id,
        moderatorId: modMember.id,
        reason: "Deneme atılma",
        status: "completed",
        createdAt: leftTime
      });
    }
    await recordMemberLeave(leaver, { now: leftTime });
  }

  // Fallback user: never recorded in member_leave_logs, but has an active ban in guild.bans
  const preTrackingBannedUser = f.makeMember("LegacyBanned");
  f.members.delete(preTrackingBannedUser.id);
  f.bans.set(preTrackingBannedUser.id, { user: preTrackingBannedUser.user, reason: "Eski manuel ban" });

  // 1. Regular user cannot view guild leave list or another user's leave status
  const deniedList = await buildGuildLeaveListPanel(f.client, { guildId: f.guild.id, viewerId: regularMember.id });
  assert.match(JSON.stringify(deniedList), /Yetki Gerekli/);

  const deniedOther = await buildUserLeavePanel(f.client, {
    guildId: f.guild.id,
    targetId: preTrackingBannedUser.id,
    viewerId: regularMember.id
  });
  assert.match(JSON.stringify(deniedOther), /Yetki Gerekli/);

  // 2. Regular user CAN query themselves (currently in guild)
  const selfInGuild = await buildUserLeavePanel(f.client, {
    guildId: f.guild.id,
    targetId: regularMember.id,
    viewerId: regularMember.id
  });
  const selfText = JSON.stringify(selfInGuild);
  assert.match(selfText, /Şu an sunucuda bulunuyor/);
  const v2Check = collectNodeTypes(selfInGuild);
  assert.ok(v2Check.types.includes(17)); // Container
  assert.ok(v2Check.types.includes(9));  // Section
  assert.ok(v2Check.types.includes(11)); // Thumbnail
  assert.ok(v2Check.types.includes(10)); // TextDisplay

  // 3. Moderator can query legacy banned user and see fallback record
  const legacyPanel = await buildUserLeavePanel(f.client, {
    guildId: f.guild.id,
    targetId: preTrackingBannedUser.id,
    viewerId: modMember.id
  });
  assert.match(JSON.stringify(legacyPanel), /Eski manuel ban/);
  assert.match(JSON.stringify(legacyPanel), /Yasaklandı/);

  // 4. Moderator can open guild list panel, filter, and paginate via interactionCreate
  const listPanel = await buildGuildLeaveListPanel(f.client, { guildId: f.guild.id, viewerId: modMember.id });
  const listMeta = collectNodeTypes(listPanel);
  assert.ok(listMeta.types.includes(3)); // StringSelectMenu
  assert.ok(listMeta.types.includes(2)); // Buttons
  assert.match(JSON.stringify(listPanel), /Sayfa: \*\*1\/2\*\*/);

  const nextBtnId = listMeta.customIds.find((cid) => cid.startsWith("lexnay-nl:p:") && cid.endsWith(":a:1"));
  assert.ok(nextBtnId);
  assert.equal(isMemberLeaveComponent(nextBtnId), true);

  let updatedPayload = null;
  await interactionCreate.execute(f.client, {
    user: modMember.user,
    guildId: f.guild.id,
    customId: nextBtnId,
    isChatInputCommand: () => false,
    isAutocomplete: () => false,
    isButton: () => true,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => false,
    isChannelSelectMenu: () => false,
    isRoleSelectMenu: () => false,
    isModalSubmit: () => false,
    update: async (payload) => { updatedPayload = payload; },
    reply: async () => {},
    deferUpdate: async () => {}
  });
  assert.ok(updatedPayload);
  assert.equal((updatedPayload.flags & MessageFlags.IsComponentsV2) !== 0, true);
  assert.match(JSON.stringify(updatedPayload.components), /Sayfa: \*\*2\/2\*\*/);

  const selectId = listMeta.customIds.find((cid) => cid.startsWith("lexnay-nl:f:"));
  assert.ok(selectId);
  let filteredPayload = null;
  await handleMemberLeaveComponent({
    customId: selectId,
    user: modMember.user,
    values: ["kicked"],
    isButton: () => false,
    isStringSelectMenu: () => true,
    update: async (payload) => { filteredPayload = payload; },
    reply: async () => {},
    deferUpdate: async () => {}
  }, f.client);
  assert.ok(filteredPayload);
  assert.match(JSON.stringify(filteredPayload.components), /Deneme atılma/);
  assert.match(JSON.stringify(filteredPayload.components), /Filtre: \*\*Atıldı\*\*/);

  // 5. Slash commands /neden & /neden-aramızda-değil work cleanly and have no "(yakında)" on aramızda-değil
  const commandOption = nedenCommand.slash.data.options.find((opt) => opt.name === "komut");
  const aramizdaChoice = commandOption.choices.find((c) => c.value === "aramızda-değil");
  assert.equal(aramizdaChoice.name, "Neden aramızda değil");

  let slashReply = null;
  await nedenCommand.slash.execute({
    user: modMember.user,
    guildId: f.guild.id,
    options: {
      getString: (name) => (name === "komut" ? "aramızda-değil" : name === "kullanıcı-id" ? preTrackingBannedUser.id : null)
    },
    reply: async (payload) => { slashReply = payload; }
  }, f.client);
  assert.ok(slashReply);
  assert.equal((slashReply.flags & MessageFlags.Ephemeral) !== 0, true);
  assert.equal((slashReply.flags & MessageFlags.IsComponentsV2) !== 0, true);
  assert.match(JSON.stringify(slashReply.components), /Eski manuel ban/);

  let dedicatedReply = null;
  await nedenAramizdaCommand.slash.execute({
    user: modMember.user,
    guildId: f.guild.id,
    options: {
      getUser: () => null,
      getString: () => null
    },
    reply: async (payload) => { dedicatedReply = payload; }
  }, f.client);
  assert.ok(dedicatedReply);
  assert.match(JSON.stringify(dedicatedReply.components), /Sunucu Kayıtları/);

  // 6. Prefix commands (!nedenaramızdadeğil & !neden aramızda-değil) and remote-guild self lookup
  let prefixReply = null;
  await nedenAramizdaCommand.prefix.execute({
    author: modMember.user,
    guildId: f.guild.id,
    mentions: { users: new Collection() },
    reply: async (payload) => { prefixReply = payload; }
  }, [preTrackingBannedUser.id], f.client);
  assert.ok(prefixReply);
  assert.match(JSON.stringify(prefixReply.components), /Eski manuel ban/);

  let crossGuildSelfReply = null;
  await nedenCommand.slash.execute({
    user: preTrackingBannedUser.user,
    guildId: "111111111111111111", // another server or DM
    options: {
      getString: (name) => (name === "komut" ? "aramızda-değil" : name === "sunucu-id" ? f.guild.id : null)
    },
    reply: async (payload) => { crossGuildSelfReply = payload; }
  }, f.client);
  assert.ok(crossGuildSelfReply);
  assert.match(JSON.stringify(crossGuildSelfReply.components), /Eski manuel ban/);
});
