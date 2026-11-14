import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuditLogEvent, Collection, MessageFlags, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { desc, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-bugfixes-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const { db, sqlite, closeDatabase } = await import("../src/database/index.ts");
const { moderationCases, moderationCaseLogs } = await import("../src/database/schema/index.ts");
const { createModerationCaseAtomic } = await import("../src/utils/moderationCaseStore.ts");
const { buildBannedGuildReasonPanel, buildBannedGuildsPanel, handleBannedGuildsComponent } = await import("../src/utils/bannedGuildsPanel.ts");
const { saveModerationManagerRoleIds } = await import("../src/utils/moderationActions.ts");
const { config } = await import("../src/config.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let seq = 950000000000000000n;
const nextId = () => String(++seq);
const avatarUrl = "https://cdn.discordapp.com/embed/avatars/0.png";

function makeGuildWithBan(name, bannedUserId, reason, options = {}) {
  const guildId = nextId();
  const ownerId = options.ownerId ?? nextId();
  const members = new Collection();
  const bans = new Collection([
    [bannedUserId, { user: { id: bannedUserId, username: "BannedUser", tag: "BannedUser#0000" }, reason }]
  ]);

  const botMember = {
    id: "999999999999999999",
    permissions: new PermissionsBitField([P.ViewAuditLog, P.BanMembers])
  };

  if (options.members) {
    for (const member of options.members) {
      members.set(member.id, member);
    }
  }

  return {
    id: guildId,
    name,
    ownerId,
    iconURL: () => avatarUrl,
    members: {
      me: botMember,
      cache: members,
      fetch: async (id) => members.get(id) ?? null
    },
    bans: {
      fetch: async (id) => {
        const found = bans.get(id);
        if (!found) throw { code: 10026, message: "Unknown Ban" };
        return found;
      }
    },
    fetchAuditLogs: async () => ({
      entries: new Collection([[
        nextId(),
        {
          target: { id: bannedUserId },
          reason,
          executorId: options.executorId ?? ownerId,
          createdAt: new Date(options.bannedAtMs ?? Date.now())
        }
      ]])
    })
  };
}

test("createModerationCaseAtomic allocates strictly sequential guild and global case numbers", async () => {
  const guildA = nextId();
  const guildB = nextId();
  const modId = nextId();

  const created = await Promise.all(
    Array.from({ length: 12 }, (_, index) =>
      Promise.resolve().then(() =>
        createModerationCaseAtomic({
          guildId: index % 2 === 0 ? guildA : guildB,
          type: "warn",
          targetId: nextId(),
          moderatorId: modId,
          reason: `Concurrent case ${index}`,
          buildLogs: ({ caseNumber, globalCaseNumber }) => [{
            action: "warn",
            actorId: modId,
            data: { caseNumber, globalCaseNumber, index }
          }]
        })
      )
    )
  );

  const guildACases = created.filter((item, idx) => idx % 2 === 0).map((c) => c.caseNumber).sort((a, b) => a - b);
  const guildBCases = created.filter((item, idx) => idx % 2 === 1).map((c) => c.caseNumber).sort((a, b) => a - b);
  const globalCases = created.map((c) => c.globalCaseNumber).sort((a, b) => a - b);

  assert.deepEqual(guildACases, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(guildBCases, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(globalCases, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

  // Verify idempotency via onConflictIgnore
  const idempotentKey = `alert-op-${nextId()}`;
  const first = createModerationCaseAtomic({
    id: idempotentKey,
    guildId: guildA,
    type: "timeout",
    targetId: nextId(),
    moderatorId: modId,
    onConflictIgnore: true,
    buildLogs: ({ caseNumber, globalCaseNumber }) => [{
      action: "timeout",
      actorId: modId,
      data: { caseNumber, globalCaseNumber }
    }]
  });
  const second = createModerationCaseAtomic({
    id: idempotentKey,
    guildId: guildA,
    type: "timeout",
    targetId: nextId(),
    moderatorId: modId,
    onConflictIgnore: true
  });

  assert.equal(first.inserted, true);
  assert.equal(second.inserted, false);
  assert.equal(second.caseNumber, first.caseNumber);
  assert.equal(second.globalCaseNumber, first.globalCaseNumber);

  const logs = await db.select().from(moderationCaseLogs).where(eq(moderationCaseLogs.caseId, idempotentKey));
  assert.equal(logs.length, 1);
  void sqlite;
  void moderationCases;
  void desc;
});

test("bannedGuildsPanel enforces authorization for third-party queries and aggregates across shards", async () => {
  const botOwnerId = config.ownerIds[0];
  const targetUserId = nextId();
  const regularUserId = nextId();
  const modUserId = nextId();
  const modRoleId = nextId();

  const modMember = {
    id: modUserId,
    permissions: new PermissionsBitField(),
    roles: { cache: new Collection([[modRoleId, { id: modRoleId }]]) }
  };

  const guildOnShard0 = makeGuildWithBan("Shard 0 Guild", targetUserId, "Kural ihlali", {
    members: [modMember]
  });
  const guildOnShard1 = makeGuildWithBan("Shard 1 Guild", targetUserId, "Uzak sunucuda ban", {
    bannedAtMs: Date.now() - 60_000
  });

  await saveModerationManagerRoleIds(guildOnShard0.id, [modRoleId]);

  const shard1Client = {
    user: { id: "999999999999999999", displayAvatarURL: () => avatarUrl },
    guilds: { cache: new Collection([[guildOnShard1.id, guildOnShard1]]) }
  };

  const shard0Client = {
    user: { id: "999999999999999999", displayAvatarURL: () => avatarUrl },
    guilds: {
      cache: new Collection([[guildOnShard0.id, guildOnShard0]]),
      fetch: async (id) => (id === guildOnShard0.id ? guildOnShard0 : null)
    },
    shard: {
      async broadcastEval(fn, options) {
        const res0 = await fn(shard0Client, options?.context);
        const res1 = await fn(shard1Client, options?.context);
        return [res0, res1];
      }
    }
  };

  // 1. Regular user querying ANOTHER user's multi-guild list is denied
  const deniedList = await buildBannedGuildsPanel(shard0Client, targetUserId, 0, regularUserId);
  assert.match(JSON.stringify(deniedList), /Yetki Gerekli/);

  // 2. Self-query aggregates bans from BOTH Shard 0 and Shard 1
  const selfList = await buildBannedGuildsPanel(shard0Client, targetUserId, 0, targetUserId);
  const selfText = JSON.stringify(selfList);
  assert.match(selfText, /Shard 0 Guild/);
  assert.match(selfText, /Shard 1 Guild/);
  assert.match(selfText, /Toplam Yasaklı Sunucu: \*\*2\*\*/);
  assert.doesNotMatch(selfText, /Yasaklayan Yetkili/, "a banned member is not told which staff member banned them");
  assert.match(selfText, /Sunucu yetkilisi/);

  // 3. Bot owner can query another user's multi-guild list across shards
  const ownerList = await buildBannedGuildsPanel(shard0Client, targetUserId, 0, botOwnerId);
  const ownerText = JSON.stringify(ownerList);
  assert.match(ownerText, /Shard 0 Guild/);
  assert.match(ownerText, /Shard 1 Guild/);

  // 4. Non-mod querying another user's single-guild ban reason is denied
  const deniedSingle = await buildBannedGuildReasonPanel(shard0Client, targetUserId, guildOnShard0.id, regularUserId);
  assert.match(JSON.stringify(deniedSingle), /Yetki Gerekli/);

  // 5. Configured moderation manager role CAN query single-guild ban reason for another user
  const modSingle = await buildBannedGuildReasonPanel(shard0Client, targetUserId, guildOnShard0.id, modUserId);
  assert.match(JSON.stringify(modSingle), /Kural ihlali/);

  // 6. Single-guild lookup also finds bans located on Shard 1 when viewer is self or bot owner
  const crossShardSingle = await buildBannedGuildReasonPanel(shard0Client, targetUserId, guildOnShard1.id, targetUserId);
  assert.match(JSON.stringify(crossShardSingle), /Uzak sunucuda ban/);

  // 7. Tampered refresh component click on another user's global ban panel is blocked for non-owner
  let replyPayload = null;
  await handleBannedGuildsComponent({
    customId: `lexnay-banned-guilds:refresh:${regularUserId}:${targetUserId}:0`,
    user: { id: regularUserId },
    isButton: () => true,
    reply: async (payload) => { replyPayload = payload; },
    deferUpdate: async () => {}
  }, shard0Client);
  assert.ok(replyPayload);
  assert.equal((replyPayload.flags & MessageFlags.Ephemeral) !== 0, true);
  assert.match(JSON.stringify(replyPayload.components), /Yetki Gerekli/);
});
