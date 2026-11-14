import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const directory = mkdtempSync(join(tmpdir(), "lexnay-levels-"));
process.env.SQLITE_PATH = join(directory, "db.sqlite");
const service = await import("../src/utils/levelService.ts");
const { sqlite, closeDatabase } = await import("../src/database/index.ts");
after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});
function msg(guild = "a", user = "u") {
  return {
    guild: { id: guild },
    author: { id: user, bot: false },
    content: "Merhaba arkadaşlar",
    channelId: "c",
    member: { roles: { cache: new Map() } },
  };
}
test("level thresholds and guild isolated profiles", async () => {
  assert.equal(service.levelFromXp(149), 0);
  assert.equal(service.levelFromXp(150), 1);
  await service.adjustLevelXp("a", "isolated", 500, "staff", "test");
  assert.equal((await service.getLevelProfile("b", "isolated")).totalXp, 0);
  assert.equal((await service.getLevelProfile("a", "isolated")).level, 2);
});
test("default disabled and simultaneous text cooldown grants one award", async () => {
  assert.equal((await service.getLevelSettings("c")).enabled, false);
  await service.awardTextXp(msg("c"));
  assert.equal((await service.getLevelProfile("c", "u")).totalXp, 0);
  await service.saveLevelSettings("c", {
    enabled: true,
    textMin: 20,
    textMax: 20,
  });
  await Promise.all(
    Array.from({ length: 10 }, () => service.awardTextXp(msg("c"))),
  );
  assert.equal((await service.getLevelProfile("c", "u")).totalXp, 20);
});
test("bot, command, excluded roles/channel and blank messages do not award", async () => {
  await service.saveLevelSettings("filters", {
    enabled: true,
    excludedChannelIds: ["999999999999999991"],
    excludedRoleIds: ["999999999999999992"],
  });
  for (const patch of [
    { author: { id: "u", bot: true } },
    { content: "l!rank" },
    { content: " " },
    { channelId: "999999999999999991" },
    { member: { roles: { cache: new Map([["999999999999999992", {}]]) } } },
  ])
    await service.awardTextXp({ ...msg("filters"), ...patch });
  assert.equal((await service.getLevelProfile("filters", "u")).totalXp, 0);
});
test("voice daily cap and manual XP removal retain nonnegative consistent totals with audit", async () => {
  await service.saveLevelSettings("voice", {
    enabled: true,
    voiceRate: 5,
    voiceDailyMinutes: 1,
  });
  await service.awardVoiceXp("voice", "u", 120, Date.UTC(2026, 10, 7));
  await service.awardVoiceXp("voice", "u", 120, Date.UTC(2026, 10, 7));
  assert.equal((await service.getLevelProfile("voice", "u")).totalXp, 5);
  await service.adjustLevelXp("voice", "u", 10, "staff", "award");
  await service.adjustLevelXp("voice", "u", -100, "staff", "remove");
  const p = await service.getLevelProfile("voice", "u");
  assert.equal(p.totalXp, 0);
  assert.equal(p.textXp + p.voiceXp, 0);
  assert.ok(
    sqlite.prepare("select count(*) as n from level_audit_logs").get().n >= 3,
  );
  await assert.rejects(
    service.adjustLevelXp("voice", "u", NaN, "staff", "bad"),
  );
});
test("settings validated and deterministic paginated leaderboard", async () => {
  await assert.rejects(
    service.saveLevelSettings("a", { textMin: 80, textMax: 20 }),
  );
  await service.adjustLevelXp("board", "2", 200, "staff", "test");
  await service.adjustLevelXp("board", "1", 200, "staff", "test");
  const board = await service.getLevelLeaderboard("board", 0);
  assert.deepEqual(
    board.entries.map((x) => x.userId),
    ["1", "2"],
  );
});

test("voice settlement claims session exactly once and fractional awards accumulate", async () => {
  await service.saveLevelSettings("claim", { enabled: true });
  sqlite
    .prepare("INSERT INTO level_voice_sessions VALUES(?,?,?,?,?)")
    .run("claim", "user", "channel", 100, 1);
  const now = Date.UTC(2026, 10, 7);
  await service.awardVoiceXp("claim", "user", 60, now, 100);
  await service.awardVoiceXp("claim", "user", 60, now, 100);
  assert.equal((await service.getLevelProfile("claim", "user")).voiceXp, 5);
  await service.awardVoiceXp("claim", "fraction", 6, now);
  await service.awardVoiceXp("claim", "fraction", 6, now);
  assert.equal((await service.getLevelProfile("claim", "fraction")).voiceXp, 1);
});
test("custom curve and membership exclude departed users from leaderboard", async () => {
  await service.saveLevelSettings("curve", { levelBase: 10, levelGrowth: 10 });
  await service.adjustLevelXp("curve", "u", 60, "staff", "test");
  assert.equal((await service.getLevelProfile("curve", "u")).level, 2);
  service.setLevelMemberPresent("curve", "u", false);
  assert.equal((await service.getLevelLeaderboard("curve", 0)).total, 0);
  await assert.rejects(service.saveLevelSettings("curve", { levelGrowth: 0 }));
});
test("message replay beyond cooldown remains suppressed in bounded dedupe", async () => {
  await service.saveLevelSettings("replay", {
    enabled: true,
    textMin: 20,
    textMax: 20,
  });
  const message = { ...msg("replay"), id: "message-id" };
  await service.awardTextXp(message);
  sqlite
    .prepare("UPDATE level_profiles SET last_text_xp_at=0 WHERE guild_id=?")
    .run("replay");
  await service.awardTextXp(message);
  assert.equal((await service.getLevelProfile("replay", "u")).totalXp, 20);
});
test("unsafe role rewards and disabled systems cannot grant roles", async () => {
  const { PermissionsBitField, PermissionFlagsBits: P } =
    await import("discord.js");
  const roleId = "999999999999999993";
  await service.saveLevelSettings("rewards", { enabled: true });
  await service.saveLevelReward("rewards", 1, roleId);
  await service.adjustLevelXp("rewards", "u", 150, "staff", "test");
  let grants = 0;
  const member = {
    id: "u",
    guild: {
      id: "rewards",
      members: {
        me: {
          permissions: new PermissionsBitField(P.ManageRoles),
          roles: { highest: { position: 10 } },
        },
      },
      roles: {
        fetch: async () => ({
          id: roleId,
          managed: false,
          position: 1,
          permissions: new PermissionsBitField(P.ManageRoles),
        }),
      },
    },
    roles: {
      cache: new Map(),
      add: async () => {
        grants++;
      },
      remove: async () => {},
    },
  };
  await service.syncLevelRewards(member);
  assert.equal(grants, 0);
  await service.saveLevelSettings("rewards", { enabled: false });
  await service.syncLevelRewards(member);
  assert.equal(grants, 0);
});

test("reward replacement removes only tracked roles, deletion clears assignment and pending", async () => {
  const { PermissionsBitField, PermissionFlagsBits: P } =
    await import("discord.js");
  const first = "999999999999999994",
    second = "999999999999999995";
  const cache = new Map();
  const roles = new Map(
    [first, second].map((id) => [
      id,
      {
        id,
        position: 1,
        managed: false,
        permissions: new PermissionsBitField(0n),
      },
    ]),
  );
  const member = {
    id: "u",
    guild: {
      id: "replace",
      members: {
        me: {
          permissions: new PermissionsBitField(P.ManageRoles),
          roles: { highest: { position: 10 } },
        },
      },
      roles: { fetch: async (id) => roles.get(id) },
    },
    roles: {
      cache,
      add: async (role) => {
        cache.set(role.id, role);
      },
      remove: async (role) => {
        cache.delete(role.id);
      },
    },
  };
  await service.saveLevelSettings("replace", { enabled: true });
  await service.adjustLevelXp("replace", "u", 150, "staff", "test");
  await service.saveLevelReward("replace", 1, first);
  await service.syncLevelRewards(member);
  assert.equal(cache.has(first), true);
  await service.saveLevelReward("replace", 1, second);
  await service.syncLevelRewards(member);
  assert.equal(cache.has(first), false);
  assert.equal(cache.has(second), true);
  await service.saveLevelReward("replace", 1, null);
  await service.syncLevelRewards(member);
  assert.equal(cache.has(second), false);
  assert.equal(
    sqlite
      .prepare(
        "SELECT reward_pending AS n FROM level_profiles WHERE guild_id=?",
      )
      .get("replace").n,
    0,
  );
  assert.equal(
    sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM level_reward_assignments WHERE guild_id=?",
      )
      .get("replace").n,
    0,
  );
});
test("settings revision CAS rejects concurrent stale panel write", async () => {
  const s = await service.getLevelSettings("cas");
  const writes = await Promise.allSettled([
    service.saveLevelSettings("cas", { enabled: true }, "staff", s.revision),
    service.saveLevelSettings("cas", { enabled: false }, "staff", s.revision),
  ]);
  assert.equal(writes.filter((w) => w.status === "fulfilled").length, 1);
  assert.equal((await service.getLevelSettings("cas")).enabled, true);
});

test("reward edits enforce transactional revision and identify actor",async()=>{
 const settings=await service.getLevelSettings('reward-cas');
 await service.saveLevelReward('reward-cas',1,'800000000000000001','admin',settings.revision);
 await assert.rejects(service.saveLevelReward('reward-cas',1,'800000000000000002','admin',settings.revision));
 assert.equal((await service.getLevelRewards('reward-cas'))[0].roleId,'800000000000000001');
});
