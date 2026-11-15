import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-autorole-"));
process.env.SQLITE_PATH = join(directory, "db.sqlite");
const service = await import("../src/utils/autoRoleService.ts");
const { closeDatabase, sqlite } = await import("../src/database/index.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

function fixture(options = {}) {
  const guildId = options.guildId ?? "900000000000000001";
  const roles = new Collection();
  const makeRole = (id, pos = 2) => {
    const role = { id, name: `Role ${id}`, managed: false, position: pos, permissions: new PermissionsBitField(0n) };
    roles.set(id, role);
    return role;
  };
  const role1 = makeRole("900000000000000010", 2);
  const role2 = makeRole("900000000000000011", 3);
  const role3 = makeRole("900000000000000012", 4);
  let adds = 0, sends = 0;
  const memberRoles = new Collection();
  const me = { permissions: new PermissionsBitField("ManageRoles"), roles: { highest: { position: 10 } } };
  const channel = { isSendable: () => true, permissionsFor: () => new PermissionsBitField(["ViewChannel", "SendMessages"]), send: async () => { sends++; } };
  const member = {
    id: options.userId ?? "900000000000000020",
    guild: {
      id: guildId, name: "Test Server",
      members: { me, fetch: async (arg) => (typeof arg === "string" || arg?.user) ? member : me, fetchMe: async () => me },
      roles: { fetch: async (id) => id ? roles.get(id) ?? null : roles },
      channels: { fetch: async (id) => id === "900000000000000030" ? channel : null },
    },
    user: { bot: options.bot ?? false, id: options.userId ?? "900000000000000020" },
    roles: { cache: memberRoles, add: async (r) => { adds++; memberRoles.set(r.id, r); } },
  };
  return { member, role1, role2, role3, guildId, get adds() { return adds; }, get sends() { return sends; } };
}

test("settings default to disabled with empty roles", async () => {
  const settings = await service.getAutoRoleSettings("900000000000000001");
  assert.equal(settings.enabled, false);
  assert.deepEqual(settings.roleIds, []);
  assert.equal(settings.humanOnly, true);
  assert.equal(settings.delaySeconds, 0);
  assert.equal(settings.logChannelId, null);
  assert.equal(settings.revision, 0);
});

test("save persists and bumps revision", async () => {
  await service.saveAutoRoleSettings("900000000000000001", { enabled: true, roleIds: ["900000000000000010"] });
  const saved = await service.getAutoRoleSettings("900000000000000001");
  assert.equal(saved.enabled, true);
  assert.deepEqual(saved.roleIds, ["900000000000000010"]);
  assert.equal(saved.revision, 1);
});

test("revision mismatch throws", async () => {
  await assert.rejects(
    service.saveAutoRoleSettings("900000000000000001", { enabled: false }, 999),
    /başka bir panelden/
  );
});

test("rejects more than 10 roles", async () => {
  const ids = Array.from({ length: 11 }, (_, i) => `90000000000000${String(i).padStart(4, "0")}`);
  await assert.rejects(service.saveAutoRoleSettings("900000000000000099", { roleIds: ids }), /10/);
});

test("rejects duplicate role IDs", async () => {
  await assert.rejects(
    service.saveAutoRoleSettings("900000000000000099", { roleIds: ["900000000000000010", "900000000000000010"] }),
    /birden fazla/
  );
});

test("rejects invalid delay", async () => {
  await assert.rejects(service.saveAutoRoleSettings("900000000000000099", { delaySeconds: 500 }), /300/);
  await assert.rejects(service.saveAutoRoleSettings("900000000000000099", { delaySeconds: -1 }), /300/);
});

test("applyAutoRoles grants configured roles to human member", async () => {
  const f = fixture();
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id], humanOnly: true }, undefined);
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 1);
  assert.ok(f.member.roles.cache.has(f.role1.id));
});

test("applyAutoRoles skips bot when humanOnly is true", async () => {
  const f = fixture({ bot: true, guildId: "900000000000000002" });
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id], humanOnly: true });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 0);
});

test("applyAutoRoles grants roles to bot when humanOnly is false", async () => {
  const f = fixture({ bot: true, guildId: "900000000000000003" });
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id], humanOnly: false });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 1);
});

test("applyAutoRoles grants multiple roles", async () => {
  const f = fixture({ guildId: "900000000000000004" });
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id, f.role2.id, f.role3.id] });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 3);
});

test("applyAutoRoles skips already held roles", async () => {
  const f = fixture({ guildId: "900000000000000005" });
  f.member.roles.cache.set(f.role1.id, f.role1);
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id, f.role2.id] });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 1);
});

test("applyAutoRoles skips jailed members", async () => {
  const f = fixture({ guildId: "900000000000000006" });
  sqlite.prepare("INSERT OR IGNORE INTO jail_entries(guild_id,user_id,case_id,role_id,status,roles_json) VALUES(?,?,?,?,?,?)").run(f.guildId, f.member.id, "test-case", "900000000000000099", "active", "[]");
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id] });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 0);
  sqlite.prepare("DELETE FROM jail_entries WHERE guild_id=? AND user_id=?").run(f.guildId, f.member.id);
});

test("applyAutoRoles does nothing when disabled", async () => {
  const f = fixture({ guildId: "900000000000000007" });
  await service.saveAutoRoleSettings(f.guildId, { enabled: false, roleIds: [f.role1.id] });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 0);
});

test("logs role assignment to configured channel", async () => {
  const f = fixture({ guildId: "900000000000000008" });
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id], logChannelId: "900000000000000030" });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 1);
  assert.equal(f.sends, 1);
});

test("skips roles above bot hierarchy", async () => {
  const f = fixture({ guildId: "900000000000000009" });
  f.role1.position = 15; // above bot's highest (10)
  await service.saveAutoRoleSettings(f.guildId, { enabled: true, roleIds: [f.role1.id, f.role2.id] });
  await service.applyAutoRoles(f.member);
  assert.equal(f.adds, 1); // only role2 added
});
